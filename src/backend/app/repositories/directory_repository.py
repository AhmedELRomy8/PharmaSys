from decimal import Decimal

from sqlalchemy import func, select, update

from app.core.errors import DomainError
from app.models import User
from app.operations_models import (
    Purchase,
    PurchaseLot,
    StocktakeEntry,
    Supplier,
    SupplierEntry,
)


async def lock_directory(db, model, pharmacy, key, *, active=True):
    row = await db.scalar(
        update(model)
        .where(model.id == key, model.pharmacy_id == pharmacy, model.active.is_(active))
        .values(name=model.name)
        .returning(model)
        .execution_options(populate_existing=True)
    )
    if row is None:
        raise DomainError(404, "Warehouse or supplier was not found.")
    return row


async def supplier_balance(db, pharmacy, key):
    return (
        await db.scalar(
            select(func.sum(SupplierEntry.change)).where(
                SupplierEntry.pharmacy_id == pharmacy, SupplierEntry.supplier_id == key
            )
        )
    ) or Decimal("0.00")


async def has_balance_history(db, pharmacy, key):
    return await db.scalar(
        select(SupplierEntry.id)
        .where(
            SupplierEntry.supplier_id == key, SupplierEntry.pharmacy_id == pharmacy, SupplierEntry.change != 0
        )
        .limit(1)
    )


async def supplier_in_use(db, key):
    return await db.scalar(
        select(Purchase.id).where(Purchase.supplier_id == key).limit(1)
    ) or await db.scalar(select(SupplierEntry.id).where(SupplierEntry.supplier_id == key).limit(1))


async def warehouse_usage(db, key):
    lots = (
        select(PurchaseLot.id)
        .outerjoin(Purchase)
        .where(func.coalesce(Purchase.warehouse_id, PurchaseLot.opening_warehouse_id) == key)
    )
    if await db.scalar(lots.where(PurchaseLot.remaining > 0).limit(1)):
        return True, True
    linked = (
        await db.scalar(lots.limit(1))
        or await db.scalar(select(Purchase.id).where(Purchase.warehouse_id == key).limit(1))
        or await db.scalar(select(StocktakeEntry.id).where(StocktakeEntry.warehouse_id == key).limit(1))
    )
    return False, bool(linked)


async def supplier_entries(db, pharmacy, key):
    if not await db.scalar(select(Supplier.id).where(Supplier.id == key, Supplier.pharmacy_id == pharmacy)):
        raise DomainError(404, "Warehouse or supplier was not found.")
    query = (
        select(
            SupplierEntry.id,
            SupplierEntry.created_at,
            SupplierEntry.kind,
            SupplierEntry.reference,
            SupplierEntry.method,
            SupplierEntry.change,
            SupplierEntry.return_total,
            User.full_name.label("actor"),
            Purchase.total,
            Purchase.paid,
            SupplierEntry.purchase_id,
        )
        .join(User, User.id == SupplierEntry.user_id)
        .outerjoin(Purchase, Purchase.id == SupplierEntry.purchase_id)
        .where(SupplierEntry.pharmacy_id == pharmacy, SupplierEntry.supplier_id == key)
        .order_by(SupplierEntry.id)
    )
    return (await db.execute(query)).mappings()


async def settlement(db, uid):
    return await db.scalar(select(SupplierEntry).where(SupplierEntry.request_id == uid))
