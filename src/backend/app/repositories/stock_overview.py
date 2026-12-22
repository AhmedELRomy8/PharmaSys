from sqlalchemy import case, func, select

from app.models import Medicine, User
from app.operations_models import (
    Purchase,
    PurchaseLot,
    Supplier,
    SupplierEntry,
    Warehouse,
)


async def supplier_balances(db, pharmacy):
    return {
        key: (balance, changed)
        for key, balance, changed in await db.execute(
            select(
                SupplierEntry.supplier_id,
                func.sum(SupplierEntry.change),
                func.count().filter(SupplierEntry.change != 0),
            )
            .where(SupplierEntry.pharmacy_id == pharmacy)
            .group_by(SupplierEntry.supplier_id)
        )
    }


async def names(db, pharmacy, model):
    result = await db.execute(
        select(model.id, model.name, model.contact, model.address, model.active)
        .where(model.pharmacy_id == pharmacy)
        .order_by(model.name)
    )
    return [dict(row) for row in result.mappings()]


async def lots(db, pharmacy, medicine_id):
    query = (
        select(
            PurchaseLot.id,
            PurchaseLot.purchase_id,
            PurchaseLot.medicine_id,
            PurchaseLot.invoice_name,
            PurchaseLot.invoice_barcode,
            Warehouse.id.label("warehouse_id"),
            Medicine.name,
            Medicine.barcode,
            Warehouse.name.label("warehouse"),
            Supplier.name.label("supplier"),
            Purchase.reference,
            PurchaseLot.batch,
            PurchaseLot.expires,
            PurchaseLot.cost,
            PurchaseLot.retail_price,
            PurchaseLot.pharmacy_price,
            PurchaseLot.discount_percent,
            PurchaseLot.vat_percent,
            PurchaseLot.vat_amount,
            PurchaseLot.quantity,
            PurchaseLot.remaining,
        )
        .select_from(PurchaseLot)
        .outerjoin(Purchase)
        .join(Medicine, Medicine.id == PurchaseLot.medicine_id)
        .join(
            Warehouse, Warehouse.id == func.coalesce(Purchase.warehouse_id, PurchaseLot.opening_warehouse_id)
        )
        .outerjoin(Supplier, Supplier.id == Purchase.supplier_id)
        .where(Warehouse.pharmacy_id == pharmacy, Medicine.pharmacy_id == pharmacy)
        .order_by(PurchaseLot.id.desc())
    )
    if medicine_id is not None:
        query = query.where(PurchaseLot.medicine_id == medicine_id)
    lots = await db.execute(query)
    return lots.mappings().all()


async def invoices(db, pharmacy):
    bills = await db.execute(
        select(
            Purchase.id,
            Purchase.reference,
            Purchase.supplier_id,
            Purchase.warehouse_id,
            Purchase.method,
            Purchase.invoice_date,
            Purchase.created_at,
            Purchase.total,
            Purchase.paid,
            Purchase.prior_balance,
            Purchase.supplier_name,
            Purchase.supplier_contact,
            Purchase.warehouse_name,
            User.full_name.label("operator"),
        )
        .join(User, User.id == Purchase.user_id)
        .where(Purchase.pharmacy_id == pharmacy)
        .order_by(Purchase.id.desc())
    )
    return bills.mappings().all()


async def shortfalls(db, pharmacy, today):
    warehouse_packs = (
        select(PurchaseLot.medicine_id, func.sum(PurchaseLot.remaining).label("packs"))
        .select_from(PurchaseLot)
        .outerjoin(Purchase)
        .join(
            Warehouse, Warehouse.id == func.coalesce(Purchase.warehouse_id, PurchaseLot.opening_warehouse_id)
        )
        .where(Warehouse.pharmacy_id == pharmacy, PurchaseLot.expires > today, PurchaseLot.remaining > 0)
        .group_by(PurchaseLot.medicine_id)
        .subquery()
    )
    # Minimum levels and supplier orders use whole packs. A partial pack cannot fill a missing pack.
    counter = case((Medicine.expiry_date > today, Medicine.stock_quantity), else_=0)
    available = counter + func.coalesce(warehouse_packs.c.packs, 0)
    shortfall = Medicine.min_stock - available
    query = (
        select(
            Medicine.id,
            Medicine.name,
            Medicine.barcode,
            Medicine.min_stock,
            Medicine.unit_price,
            Medicine.unit_cost,
            Medicine.dosage_form,
            Medicine.strips_per_pack,
            Medicine.pieces_per_strip,
            Medicine.loose_units,
            available.label("available"),
            shortfall.label("suggested"),
        )
        .outerjoin(warehouse_packs, warehouse_packs.c.medicine_id == Medicine.id)
        .where(
            Medicine.pharmacy_id == pharmacy,
            Medicine.is_active.is_(True),
            Medicine.min_stock > 0,
            shortfall > 0,
        )
        .order_by(shortfall.desc(), Medicine.name, Medicine.id)
    )
    return (await db.execute(query)).mappings().all()
