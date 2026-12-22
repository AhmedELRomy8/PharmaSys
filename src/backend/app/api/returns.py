from datetime import date
from decimal import Decimal
from hashlib import sha256
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError

from app.api.dependencies import CurrentUser
from app.api.dependencies import DB
from app.repositories.directory_repository import lock_directory
from app.core.clock import pharmacy_today
from app.core.errors import DomainError
from app.models import Medicine, Sale, SaleItem, Shift, User
from app.operations_models import (
    AccountCash,
    CounterTransfer,
    InvoiceReturn,
    InvoiceReturnLine,
    Purchase,
    PurchaseLot,
    Supplier,
    SupplierEntry,
)
from app.repositories.account_cash import post_account_cash
from app.services.package_units import available_pieces, pack_size, sale_unit
from app.services.sale_service import allocation, money

router = APIRouter(prefix="/returns", tags=["Invoice returns"])
Kind = Literal["sales", "purchases"]


async def return_operator(kind: Kind, user: CurrentUser):
    required = ("pos", "sale_returns") if kind == "sales" else ("purchasing", "purchase_returns")
    if not all(key in user.permissions for key in required):
        raise DomainError(403, "You do not have permission for this action.")
    return user


Operator = Annotated[User, Depends(return_operator)]


class Selection(BaseModel):
    line_id: int
    quantity: int = Field(gt=0, le=1000000000)
    counter_quantity: int = Field(default=0, ge=0)
    expires: date | None = None


class ReturnRequest(BaseModel):
    request_id: UUID
    lines: list[Selection] = Field(min_length=1, max_length=1000)
    reason: str = Field(max_length=200, default="")
    expected_total: Decimal | None = Field(default=None, ge=0)
    supplier_method: Literal["CASH", "CARD", "ACCOUNT"] | None = None
    expected_cash: Decimal | None = Field(default=None, ge=0)


def source(kind):
    if kind == "sales":
        return Sale, Sale.invoice_number, InvoiceReturn.sale_id, InvoiceReturnLine.sale_item_id
    return Purchase, Purchase.reference, InvoiceReturn.purchase_id, InvoiceReturnLine.lot_id


@router.get("/{kind}")
async def search(kind: Kind, user: Operator, db: DB, q: Annotated[str, Query(max_length=120)] = "",
                 before: Annotated[int | None, Query(gt=0)] = None):
    model, reference, _, _ = source(kind)
    party = Sale.customer_name if kind == "sales" else func.coalesce(Purchase.supplier_name, Supplier.name)
    query = select(model.id, reference.label("reference"), model.created_at, model.total, party.label("party"))
    if kind == "purchases":
        query = query.join(Supplier, Supplier.id == Purchase.supplier_id)
    query = query.where(model.pharmacy_id == user.pharmacy_id)
    if q.strip():
        match = reference.contains(q.strip(), autoescape=True) | party.contains(q.strip(), autoescape=True)
        if kind == "purchases":
            match = match | Supplier.name.contains(q.strip(), autoescape=True)
        query = query.where(match)
    if before:
        query = query.where(model.id < before)
    return (await db.execute(query.order_by(model.id.desc()).limit(30))).mappings().all()


async def invoice_lines(db, kind, invoice, lock=False):
    _, _, parent, line_ref = source(kind)
    previously = {k: (q, n) for k, q, n in await db.execute(
        select(line_ref, func.sum(InvoiceReturnLine.quantity), func.sum(InvoiceReturnLine.counter_quantity))
        .join(InvoiceReturn).where(parent == invoice.id).group_by(line_ref)
    )}
    if kind == "sales":
        query = select(SaleItem).where(SaleItem.sale_id == invoice.id).order_by(SaleItem.id)
        items = (await db.scalars(query.with_for_update() if lock else query)).all()
        ids = {item.medicine_id for item in items if item.medicine_id is not None}
        meds = select(Medicine).where(Medicine.id.in_(ids), Medicine.pharmacy_id == invoice.pharmacy_id).order_by(Medicine.id)
        by_id = {m.id: m for m in await db.scalars(meds.with_for_update() if lock else meds)} if ids else {}
        rows = [(item, by_id.get(item.medicine_id)) for item in items]
    else:
        query = select(PurchaseLot, Medicine).join(Medicine).where(PurchaseLot.purchase_id == invoice.id).order_by(PurchaseLot.id)
        rows = (await db.execute(query.with_for_update() if lock else query)).all()
    moved = {}
    if kind == "purchases":
        moved = dict((await db.execute(select(CounterTransfer.lot_id, func.sum(CounterTransfer.quantity))
                     .join(PurchaseLot).where(PurchaseLot.purchase_id == invoice.id).group_by(CounterTransfer.lot_id))).all())
    lines = []
    for item, med in rows:
        returned, from_counter = previously.get(item.id, (0, 0))
        remaining = item.quantity - returned
        eligible_counter = 0
        if kind == "purchases" and med.expiry_date == item.expires:
            eligible_counter = min(med.stock_quantity, max(0, moved.get(item.id, 0) - from_counter))
        lines.append((item, med, {"id": item.id, "name": item.medicine_name if kind == "sales" else item.invoice_name or med.name,
            "medicine_id": item.medicine_id, "counter_stock": med.stock_quantity if kind == "purchases" else 0,
            "unit_label": item.unit_label if kind == "sales" else med.package_unit,
            "unit_price": item.unit_price if kind == "sales" else item.cost, "quantity": item.quantity,
            "returned": returned, "remaining": remaining, "counter": eligible_counter,
            "warehouse": item.remaining if kind == "purchases" else 0,
            "batch": item.batch if kind == "purchases" else None,
            "expires": item.sold_expiry if kind == "sales" else item.expires}))
    return lines


async def load_invoice(db, kind, invoice_id, pharmacy, lock=False):
    model, _, _, _ = source(kind)
    filters = (model.id == invoice_id, model.pharmacy_id == pharmacy)
    if lock:
        # A write first serializes receipts for the same invoice on SQLite as well as PostgreSQL.
        await db.execute(update(model).where(*filters).values(id=model.id))
    invoice = await db.scalar(select(model).where(*filters))
    if invoice is None:
        raise DomainError(404, "Invoice was not found.")
    return invoice


async def voucher(db, record):
    rows = await db.execute(select(InvoiceReturnLine, func.coalesce(SaleItem.medicine_name, PurchaseLot.invoice_name, Medicine.name), func.coalesce(SaleItem.unit_label, Medicine.package_unit), PurchaseLot.batch, SaleItem.sale_unit)
        .outerjoin(SaleItem, SaleItem.id == InvoiceReturnLine.sale_item_id)
        .outerjoin(PurchaseLot, PurchaseLot.id == InvoiceReturnLine.lot_id)
        .outerjoin(Medicine, Medicine.id == PurchaseLot.medicine_id)
        .where(InvoiceReturnLine.return_id == record.id).order_by(InvoiceReturnLine.id))
    cash = None
    if record.method == "CREDIT":
        cash = -(await db.scalar(select(AccountCash.amount).where(AccountCash.return_id == record.id)) or Decimal(0))
    return {"id": record.id, "number": f"RET-{record.id:06d}", "total": record.total, "net": record.net, "method": record.method, "cash_refund": cash,
                "created_at": record.created_at, "reason": record.reason, "operator": await db.scalar(select(User.full_name).where(User.id == record.user_id)),
                "lines": [{"name": name, "batch": batch, "unit_label": label, "quantity": line.quantity,
                            "counter_quantity": line.counter_quantity, "amount": line.amount, "non_stock": unit == "cash"}
                       for line, name, label, batch, unit in rows]}


@router.get("/{kind}/{invoice_id}")
async def detail(kind: Kind, invoice_id: int, user: Operator, db: DB):
    invoice = await load_invoice(db, kind, invoice_id, user.pharmacy_id)
    _, _, parent, _ = source(kind)
    history = await db.scalars(select(InvoiceReturn).where(parent == invoice_id).order_by(InvoiceReturn.id.desc()))
    return {"reference": invoice.invoice_number if kind == "sales" else invoice.reference,
        "method": invoice.payment_method if kind == "sales" else invoice.method, "total": invoice.total,
        "delivery_fee": invoice.delivery_fee if kind == "sales" else 0,
        "lines": [line for _, _, line in await invoice_lines(db, kind, invoice)],
        "history": [await voucher(db, record) for record in history]}


@router.post("/{kind}/{invoice_id}/{action}")
async def process(kind: Kind, invoice_id: int, action: Literal["preview", "post"], data: ReturnRequest, user: Operator, db: DB):
    posting = action == "post"
    invoice = await load_invoice(db, kind, invoice_id, user.pharmacy_id, posting)
    payload = data.model_dump_json(exclude={key for key in ("supplier_method", "expected_cash") if getattr(data, key) is None})
    digest = sha256(f"{kind}/{invoice_id}/{payload}".encode()).hexdigest()
    if posting:
        previous = await db.scalar(select(InvoiceReturn).where(InvoiceReturn.request_id == str(data.request_id)))
        if previous:
            if previous.user_id == user.id and previous.fingerprint == digest:
                return await voucher(db, previous)
            raise DomainError(409, "This return reference was already used.")
    if kind == "purchases" and posting:
        await lock_directory(db, Supplier, user.pharmacy_id, invoice.supplier_id)
    selections = {r.line_id: r for r in data.lines}
    if len(selections) != len(data.lines):
        raise DomainError(422, "Select each invoice line once.")
    total = net = offset = recovered = Decimal(0)
    cost_known = True
    records = []
    planned_counter: dict[int, int] = {}
    lines = await invoice_lines(db, kind, invoice, posting)
    # When the invoice lacked a stock cost, only its manual lines contributed to profit.
    manual_only = (kind == "sales" and any(item.sale_unit == "cash" for item, _, _ in lines)
                   and any(item.unit_cost is None for item, _, _ in lines))
    manual_credit = Decimal(0)
    for item, med, line in lines:
        r = selections.pop(item.id, None)
        unit = line["unit_price"]
        start = offset + unit * line["returned"]
        offset += unit * item.quantity
        if not r:
            continue
        if r.quantity > line["remaining"] or r.counter_quantity > r.quantity:
            raise DomainError(409, "Quantity exceeds the unreturned invoice quantity.")
        amt = credit = unit * r.quantity
        expiry = line["expires"]
        if kind == "sales":
            if med is None and (r.counter_quantity or r.expires):
                raise DomainError(422, "This line can only be refunded without restocking.")
            end = start + unit * r.quantity
            # A product return does not reverse a separately paid delivery service.
            amt = allocation(invoice.total - invoice.delivery_fee, invoice.subtotal, start, end)
            credit = allocation(invoice.subtotal - invoice.discount, invoice.subtotal, start, end)
            if item.sale_unit == "cash":
                manual_credit += credit
            if r.counter_quantity:
                expiry = expiry or r.expires
                if not med.is_active or not expiry or expiry <= pharmacy_today() or (available_pieces(med) and med.expiry_date != expiry):
                    raise DomainError(409, "Check the pack expiry and counter batch, or quarantine the return.")
                size = pack_size(med)
                returned_pieces, remainder = divmod(r.counter_quantity * item.unit_factor * size, item.pack_factor)
                if item.sale_unit != "pack":
                    factor, current_label = sale_unit(med, item.sale_unit)
                    if (size, factor, current_label) != (item.pack_factor, item.unit_factor, item.unit_label):
                        raise DomainError(409, "Pack configuration changed. Review the return before restocking.")
                if remainder:
                    raise DomainError(409, "Returned quantity cannot be represented in the current pack.")
                if item.unit_cost is None:
                    cost_known = False
                else:
                    recovered += item.unit_cost * r.counter_quantity
                if posting:
                    old = available_pieces(med)
                    med.unit_cost = (money(((med.unit_cost or 0)*old + item.unit_cost*r.counter_quantity*size) / (old+returned_pieces))
                                     if item.unit_cost is not None and (not old or med.unit_cost is not None) else None)
                    med.stock_quantity, med.loose_units = divmod(old + returned_pieces, size)
                    med.expiry_date = expiry
        else:
            reserve = r.quantity - r.counter_quantity
            available = planned_counter.get(med.id, med.stock_quantity)
            if reserve > item.remaining or r.counter_quantity > min(line["counter"], available):
                raise DomainError(409, "Insufficient stock in the original warehouse lot or matching counter batch.")
            # Also account for several lots sharing the same counter product during preview.
            planned_counter[med.id] = available - r.counter_quantity
            if posting:
                med.stock_quantity -= r.counter_quantity
                item.remaining -= reserve
        total += amt
        net += credit
        records.append(InvoiceReturnLine(sale_item_id=item.id if kind == "sales" else None,
            lot_id=item.id if kind == "purchases" else None, quantity=r.quantity, counter_quantity=r.counter_quantity,
            amount=amt, expires=expiry))
    if selections:
        raise DomainError(422, "Choose only lines from this invoice.")
    method = invoice.payment_method if kind == "sales" else invoice.method
    if kind == "purchases":
        method = data.supplier_method or ("ACCOUNT" if invoice.paid is not None and invoice.paid < invoice.total else invoice.method)
    cash_refund = max(Decimal(0), total - invoice.balance_due) if method == "CREDIT" else None
    if not posting:
        return {"total": total, "net": net, "cash_refund": cash_refund}
    if data.expected_total != total:
        raise DomainError(409, "Review the refund total before confirming.")
    if method == "CREDIT" and data.expected_cash != cash_refund:
        raise DomainError(409, "Customer balance changed. Review the return again.")
    shift_id = None
    if kind == "sales" and method == "CASH":
        shift_id = await db.scalar(select(Shift.id).where(Shift.user_id == user.id, Shift.pharmacy_id == user.pharmacy_id,
                                   Shift.ended_at.is_(None)).with_for_update())
    record = InvoiceReturn(request_id=str(data.request_id), fingerprint=digest, user_id=user.id, pharmacy_id=user.pharmacy_id,
        sale_id=invoice_id if kind == "sales" else None, purchase_id=invoice_id if kind == "purchases" else None,
        shift_id=shift_id, method=method, total=total, net=net, cost_recovered=recovered if cost_known else None,
        manual_profit_reversal=manual_credit if manual_only else None, reason=data.reason.strip())
    db.add(record)
    try:
        await db.flush()
    except IntegrityError as exc:
        await db.rollback()
        raise DomainError(409, "This return reference was already used.") from exc
    for line in records:
        line.return_id = record.id
    if method == "CREDIT":
        invoice.balance_due -= total - cash_refund
        if cash_refund:
            await post_account_cash(db, invoice, user.id, -cash_refund, return_id=record.id)
    if kind == "purchases":
        db.add(SupplierEntry(pharmacy_id=user.pharmacy_id, supplier_id=invoice.supplier_id, user_id=user.id,
                             purchase_id=invoice.id, change=-total if method == "ACCOUNT" else Decimal(0),
                             kind="RETURN", method=method, reference=f"RET-{record.id:06d} · {invoice.reference}",
                             return_total=total))
    db.add_all(records)
    await db.commit()
    await db.refresh(record)
    return await voucher(db, record)
