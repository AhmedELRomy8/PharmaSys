from decimal import Decimal
from hashlib import sha256
from typing import Literal

from sqlalchemy.ext.asyncio import AsyncSession

from app.commands.returns import Kind, ReturnRequest
from app.core.errors import DomainError
from app.models import User
from app.operations_models import (
    InvoiceReturn,
    Supplier,
    SupplierEntry,
)
from app.repositories import return_repository as returns
from app.repositories.account_cash import open_shift_id, post_account_cash
from app.repositories.directory_repository import lock_directory
from app.services.return_lines import calculate, describe_lines
from app.services.transactions import posting as post_transaction


async def search(kind: Kind, user: User, db: AsyncSession, q: str, before: int | None):
    return await returns.search(db, user.pharmacy_id, kind, q.strip(), before)


async def invoice_lines(db, kind, invoice, lock=False):
    rows, previous, moved = await returns.invoice_lines(db, kind, invoice, lock)
    return describe_lines(kind, rows, previous, moved)


async def voucher(db, record):
    rows = await returns.voucher_rows(db, record)
    cash = None
    if record.method == "CREDIT":
        cash = -(await returns.refund_amount(db, record) or Decimal(0))
    return {
        "id": record.id,
        "number": f"RET-{record.id:06d}",
        "total": record.total,
        "net": record.net,
        "method": record.method,
        "cash_refund": cash,
        "created_at": record.created_at,
        "reason": record.reason,
        "operator": await returns.operator(db, record),
        "lines": [
            {
                "name": name,
                "batch": batch,
                "unit_label": label,
                "quantity": line.quantity,
                "counter_quantity": line.counter_quantity,
                "amount": line.amount,
                "non_stock": unit == "cash",
            }
            for line, name, label, batch, unit in rows
        ],
    }


async def detail(kind: Kind, invoice_id: int, user: User, db: AsyncSession):
    invoice = await returns.load_invoice(db, kind, invoice_id, user.pharmacy_id)
    history = await returns.history(db, kind, invoice_id)
    return {
        "reference": invoice.invoice_number if kind == "sales" else invoice.reference,
        "method": invoice.payment_method if kind == "sales" else invoice.method,
        "total": invoice.total,
        "delivery_fee": invoice.delivery_fee if kind == "sales" else 0,
        "lines": [line for _, _, line in await invoice_lines(db, kind, invoice)],
        "history": [await voucher(db, record) for record in history],
    }


async def process(
    kind: Kind,
    invoice_id: int,
    action: Literal["preview", "post"],
    data: ReturnRequest,
    user: User,
    db: AsyncSession,
):
    posting = action == "post"
    invoice = await returns.load_invoice(db, kind, invoice_id, user.pharmacy_id, posting)
    payload = data.model_dump_json(
        exclude={key for key in ("supplier_method", "expected_cash") if getattr(data, key) is None}
    )
    digest = sha256(f"{kind}/{invoice_id}/{payload}".encode()).hexdigest()
    if posting:
        previous = await returns.prior_return(db, data.request_id)
        if previous:
            if previous.user_id == user.id and previous.fingerprint == digest:
                return await voucher(db, previous)
            raise DomainError(409, "This return reference was already used.")
    if kind == "purchases" and posting:
        await lock_directory(db, Supplier, user.pharmacy_id, invoice.supplier_id)
    selections = {r.line_id: r for r in data.lines}
    if len(selections) != len(data.lines):
        raise DomainError(422, "Select each invoice line once.")
    lines = await invoice_lines(db, kind, invoice, posting)
    amounts = calculate(kind, invoice, lines, selections, posting=posting)
    total, net = amounts.total, amounts.net
    method = invoice.payment_method if kind == "sales" else invoice.method
    if kind == "purchases":
        method = data.supplier_method or (
            "ACCOUNT" if invoice.paid is not None and invoice.paid < invoice.total else invoice.method
        )
    cash_refund = max(Decimal(0), total - invoice.balance_due) if method == "CREDIT" else None
    if not posting:
        return {"total": total, "net": net, "cash_refund": cash_refund}
    if data.expected_total != total:
        raise DomainError(409, "Review the refund total before confirming.")
    if method == "CREDIT" and data.expected_cash != cash_refund:
        raise DomainError(409, "Customer balance changed. Review the return again.")
    shift_id = None
    if kind == "sales" and method == "CASH":
        shift_id = await open_shift_id(db, user.pharmacy_id, user.id)
    record = InvoiceReturn(
        request_id=str(data.request_id),
        fingerprint=digest,
        user_id=user.id,
        pharmacy_id=user.pharmacy_id,
        sale_id=invoice_id if kind == "sales" else None,
        purchase_id=invoice_id if kind == "purchases" else None,
        shift_id=shift_id,
        method=method,
        total=total,
        net=net,
        cost_recovered=amounts.cost_recovered,
        manual_profit_reversal=amounts.manual_reversal,
        reason=data.reason.strip(),
    )
    async with post_transaction(db, "This return reference was already used."):
        db.add(record)
        await db.flush()
        for line in amounts.records:
            line.return_id = record.id
        if method == "CREDIT":
            invoice.balance_due -= total - cash_refund
            if cash_refund:
                await post_account_cash(db, invoice, user.id, -cash_refund, return_id=record.id)
        if kind == "purchases":
            db.add(
                SupplierEntry(
                    pharmacy_id=user.pharmacy_id,
                    supplier_id=invoice.supplier_id,
                    user_id=user.id,
                    purchase_id=invoice.id,
                    change=-total if method == "ACCOUNT" else Decimal(0),
                    kind="RETURN",
                    method=method,
                    reference=f"RET-{record.id:06d} · {invoice.reference}",
                    return_total=total,
                )
            )
        db.add_all(amounts.records)
    await db.refresh(record)
    return await voucher(db, record)
