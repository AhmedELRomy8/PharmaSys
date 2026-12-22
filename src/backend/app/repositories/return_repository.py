from sqlalchemy import func, select, update

from app.core.errors import DomainError
from app.models import Medicine, Sale, SaleItem, User
from app.operations_models import (
    AccountCash,
    CounterTransfer,
    InvoiceReturn,
    InvoiceReturnLine,
    Purchase,
    PurchaseLot,
    Supplier,
)


def source(kind):
    if kind == "sales":
        return Sale, Sale.invoice_number, InvoiceReturn.sale_id, InvoiceReturnLine.sale_item_id
    return Purchase, Purchase.reference, InvoiceReturn.purchase_id, InvoiceReturnLine.lot_id


async def search(db, pharmacy, kind, q, before):
    model, reference, _, _ = source(kind)
    party = Sale.customer_name if kind == "sales" else func.coalesce(Purchase.supplier_name, Supplier.name)
    query = select(
        model.id, reference.label("reference"), model.created_at, model.total, party.label("party")
    )
    if kind == "purchases":
        query = query.join(Supplier, Supplier.id == Purchase.supplier_id)
    query = query.where(model.pharmacy_id == pharmacy)
    if q:
        match = reference.contains(q, autoescape=True) | party.contains(q, autoescape=True)
        if kind == "purchases":
            match = match | Supplier.name.contains(q, autoescape=True)
        query = query.where(match)
    if before:
        query = query.where(model.id < before)
    return (await db.execute(query.order_by(model.id.desc()).limit(30))).mappings().all()


async def invoice_lines(db, kind, invoice, lock=False):
    _, _, parent, line_ref = source(kind)
    previously = {
        k: (q, n)
        for k, q, n in await db.execute(
            select(
                line_ref, func.sum(InvoiceReturnLine.quantity), func.sum(InvoiceReturnLine.counter_quantity)
            )
            .join(InvoiceReturn)
            .where(parent == invoice.id)
            .group_by(line_ref)
        )
    }
    if kind == "sales":
        query = select(SaleItem).where(SaleItem.sale_id == invoice.id).order_by(SaleItem.id)
        items = (await db.scalars(query.with_for_update() if lock else query)).all()
        ids = {item.medicine_id for item in items if item.medicine_id is not None}
        meds = (
            select(Medicine)
            .where(Medicine.id.in_(ids), Medicine.pharmacy_id == invoice.pharmacy_id)
            .order_by(Medicine.id)
        )
        by_id = {m.id: m for m in await db.scalars(meds.with_for_update() if lock else meds)} if ids else {}
        rows = [(item, by_id.get(item.medicine_id)) for item in items]
    else:
        query = (
            select(PurchaseLot, Medicine)
            .join(Medicine)
            .where(PurchaseLot.purchase_id == invoice.id)
            .order_by(PurchaseLot.id)
        )
        rows = (await db.execute(query.with_for_update() if lock else query)).all()
    moved = {}
    if kind == "purchases":
        moved = dict(
            (
                await db.execute(
                    select(CounterTransfer.lot_id, func.sum(CounterTransfer.quantity))
                    .join(PurchaseLot)
                    .where(PurchaseLot.purchase_id == invoice.id)
                    .group_by(CounterTransfer.lot_id)
                )
            ).all()
        )
    return rows, previously, moved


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


async def voucher_rows(db, record):
    return await db.execute(
        select(
            InvoiceReturnLine,
            func.coalesce(SaleItem.medicine_name, PurchaseLot.invoice_name, Medicine.name),
            func.coalesce(SaleItem.unit_label, Medicine.package_unit),
            PurchaseLot.batch,
            SaleItem.sale_unit,
        )
        .outerjoin(SaleItem, SaleItem.id == InvoiceReturnLine.sale_item_id)
        .outerjoin(PurchaseLot, PurchaseLot.id == InvoiceReturnLine.lot_id)
        .outerjoin(Medicine, Medicine.id == PurchaseLot.medicine_id)
        .where(InvoiceReturnLine.return_id == record.id)
        .order_by(InvoiceReturnLine.id)
    )


async def refund_amount(db, record):
    return await db.scalar(select(AccountCash.amount).where(AccountCash.return_id == record.id))


async def operator(db, record):
    return await db.scalar(select(User.full_name).where(User.id == record.user_id))


async def history(db, kind, invoice_id):
    _, _, parent, _ = source(kind)
    return await db.scalars(
        select(InvoiceReturn).where(parent == invoice_id).order_by(InvoiceReturn.id.desc())
    )


async def prior_return(db, request_id):
    return await db.scalar(select(InvoiceReturn).where(InvoiceReturn.request_id == str(request_id)))
