from sqlalchemy import func, select

from app.models import Medicine, Sale, SaleItem
from app.operations_models import (
    InvoiceReturn,
    InvoiceReturnLine,
    Purchase,
    PurchaseLot,
    Supplier,
    Warehouse,
)


async def physical_stock(session, pharmacy):
    # Current physical stock only. Unstocked reference-catalog entries do not appear.
    stock = (
        select(
            Medicine.name,
            Medicine.barcode,
            Medicine.stock_quantity.label("quantity"),
            Medicine.expiry_date.label("expires"),
            Medicine.loose_units,
            Medicine.dosage_form,
            Medicine.pieces_per_strip,
        )
        .where(Medicine.pharmacy_id == pharmacy, (Medicine.stock_quantity > 0) | (Medicine.loose_units > 0))
        .order_by(Medicine.name, Medicine.id)
    )
    counter = (await session.execute(stock)).mappings().all()
    lots = (
        select(
            Medicine.name,
            Medicine.barcode,
            PurchaseLot.remaining.label("quantity"),
            PurchaseLot.expires,
            Warehouse.name.label("warehouse"),
            PurchaseLot.batch,
        )
        .select_from(PurchaseLot)
        .outerjoin(Purchase)
        .join(Medicine, Medicine.id == PurchaseLot.medicine_id)
        .join(
            Warehouse, Warehouse.id == func.coalesce(Purchase.warehouse_id, PurchaseLot.opening_warehouse_id)
        )
        .where(Medicine.pharmacy_id == pharmacy, Warehouse.pharmacy_id == pharmacy, PurchaseLot.remaining > 0)
        .order_by(Warehouse.name, Medicine.name, PurchaseLot.expires, PurchaseLot.id)
    )
    return [*counter, *(await session.execute(lots)).mappings().all()]


async def invoice_activity(session, pharmacy, section, lo, hi):
    if section == "sold":
        source = Sale
        query = (
            select(
                Sale.created_at,
                Sale.invoice_number.label("reference"),
                SaleItem.medicine_name.label("name"),
                SaleItem.quantity,
                SaleItem.unit_label,
                SaleItem.unit_price.label("price"),
                SaleItem.line_total.label("amount"),
            )
            .select_from(Sale)
            .join(SaleItem)
            .order_by(Sale.created_at, Sale.id, SaleItem.id)
        )
    elif section == "received":
        source = Purchase
        query = (
            select(
                Purchase.created_at,
                Purchase.reference,
                func.coalesce(Purchase.supplier_name, Supplier.name).label("party"),
                func.coalesce(PurchaseLot.invoice_name, Medicine.name).label("name"),
                PurchaseLot.quantity,
                PurchaseLot.cost.label("price"),
                (PurchaseLot.cost * PurchaseLot.quantity).label("amount"),
            )
            .select_from(Purchase)
            .join(PurchaseLot)
            .join(Supplier, Supplier.id == Purchase.supplier_id)
            .join(Medicine, Medicine.id == PurchaseLot.medicine_id)
            .order_by(Purchase.created_at, Purchase.id, PurchaseLot.id)
        )
    else:
        source = InvoiceReturn
        sales = section == "customer_returns"
        ref, name = (
            (Sale.invoice_number, SaleItem.medicine_name)
            if sales
            else (Purchase.reference, func.coalesce(PurchaseLot.invoice_name, Medicine.name))
        )
        query = (
            select(
                InvoiceReturn.id.label("return_id"),
                InvoiceReturn.created_at,
                ref.label("reference"),
                name.label("name"),
                (SaleItem.unit_label if sales else Medicine.package_unit).label("unit_label"),
                InvoiceReturnLine.quantity,
                InvoiceReturnLine.amount,
            )
            .select_from(InvoiceReturn)
            .join(InvoiceReturnLine)
        )
        if sales:
            query = query.join(Sale, Sale.id == InvoiceReturn.sale_id).join(
                SaleItem, SaleItem.id == InvoiceReturnLine.sale_item_id
            )
        else:
            query = (
                query.join(Purchase, Purchase.id == InvoiceReturn.purchase_id)
                .join(PurchaseLot, PurchaseLot.id == InvoiceReturnLine.lot_id)
                .join(Medicine, Medicine.id == PurchaseLot.medicine_id)
            )
        query = query.order_by(InvoiceReturn.created_at, InvoiceReturn.id, InvoiceReturnLine.id)
    rows = await session.execute(
        query.where(source.pharmacy_id == pharmacy, source.created_at >= lo, source.created_at < hi)
    )
    return rows.mappings().all()
