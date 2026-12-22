from sqlalchemy import func, select, update

from app.core.errors import DomainError
from app.models import Medicine, User
from app.operations_models import Purchase, PurchaseLot, StocktakeEntry, Warehouse


async def lock_product(db, pharmacy, medicine_id):
    # Acquire the product write lock before reading either counter or lot quantities.
    locked = await db.execute(
        update(Medicine)
        .where(
            Medicine.id == medicine_id,
            Medicine.pharmacy_id == pharmacy,
            Medicine.is_active.is_(True),
        )
        .values(id=Medicine.id)
    )
    if locked.rowcount != 1:
        raise DomainError(404, "Product was not found.")


async def previous_count(db, request_id):
    return await db.scalar(select(StocktakeEntry).where(StocktakeEntry.request_id == str(request_id)))


async def product(db, medicine_id):
    return await db.get(Medicine, medicine_id)


async def warehouse(db, warehouse_id):
    return await db.scalar(
        select(Warehouse).where(Warehouse.id == warehouse_id, Warehouse.active.is_(True)).with_for_update()
    )


def _lots(medicine_id, warehouse_id):
    return (
        select(PurchaseLot)
        .outerjoin(Purchase)
        .where(
            PurchaseLot.medicine_id == medicine_id,
            func.coalesce(Purchase.warehouse_id, PurchaseLot.opening_warehouse_id) == warehouse_id,
        )
    )


async def lock_lot(db, medicine_id, warehouse_id, lot_id):
    lots = _lots(medicine_id, warehouse_id)
    return await db.scalar(lots.where(PurchaseLot.id == lot_id).with_for_update(of=PurchaseLot))


async def matching_batch(db, medicine_id, warehouse_id, batch, expires):
    lots = _lots(medicine_id, warehouse_id)
    return await db.scalar(lots.where(PurchaseLot.batch == batch, PurchaseLot.expires == expires).limit(1))


async def count_lots(db, pharmacy, medicine_id):
    query = (
        select(
            PurchaseLot.id,
            Warehouse.id.label("warehouse_id"),
            PurchaseLot.batch,
            PurchaseLot.expires,
            PurchaseLot.remaining,
            Purchase.reference,
        )
        .select_from(PurchaseLot)
        .outerjoin(Purchase)
        .join(
            Warehouse, Warehouse.id == func.coalesce(Purchase.warehouse_id, PurchaseLot.opening_warehouse_id)
        )
        .where(
            Warehouse.pharmacy_id == pharmacy,
            Warehouse.active.is_(True),
            PurchaseLot.medicine_id == medicine_id,
        )
        .order_by(PurchaseLot.expires, PurchaseLot.id)
    )
    return (await db.execute(query)).mappings().all()


async def warehouses(db, pharmacy):
    query = (
        select(Warehouse.id, Warehouse.name)
        .where(Warehouse.pharmacy_id == pharmacy, Warehouse.active.is_(True))
        .order_by(Warehouse.name)
    )
    return (await db.execute(query)).mappings().all()


async def history(db, pharmacy, before_id):
    query = (
        select(
            StocktakeEntry.id,
            Medicine.name,
            Warehouse.name.label("warehouse"),
            PurchaseLot.batch,
            StocktakeEntry.expires,
            StocktakeEntry.before,
            StocktakeEntry.counted,
            StocktakeEntry.loose_before,
            StocktakeEntry.loose_counted,
            StocktakeEntry.loose_label,
            StocktakeEntry.note,
            StocktakeEntry.created_at,
            User.full_name.label("operator"),
        )
        .select_from(StocktakeEntry)
        .join(Medicine)
        .join(User)
        .outerjoin(Warehouse)
        .outerjoin(PurchaseLot, PurchaseLot.id == StocktakeEntry.lot_id)
        .where(StocktakeEntry.pharmacy_id == pharmacy)
    )
    if before_id is not None:
        query = query.where(StocktakeEntry.id < before_id)
    return (await db.execute(query.order_by(StocktakeEntry.id.desc()).limit(30))).mappings().all()
