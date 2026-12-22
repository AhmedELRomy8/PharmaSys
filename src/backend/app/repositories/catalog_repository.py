from sqlalchemy import func, select, update

from app.models import Medicine
from app.operations_models import Purchase, PurchaseLot, Warehouse


async def label_lots(session, pharmacy, medicine_id):
    query = (
        select(PurchaseLot.id, PurchaseLot.batch, PurchaseLot.expires, Warehouse.name.label("warehouse"))
        .select_from(PurchaseLot)
        .outerjoin(Purchase)
        .join(
            Warehouse, Warehouse.id == func.coalesce(Purchase.warehouse_id, PurchaseLot.opening_warehouse_id)
        )
        .where(
            Warehouse.pharmacy_id == pharmacy,
            PurchaseLot.medicine_id == medicine_id,
            PurchaseLot.remaining > 0,
        )
        .order_by(PurchaseLot.expires, Warehouse.name, PurchaseLot.id)
    )
    return (await session.execute(query)).mappings().all()


async def lock_for_update(session, pharmacy, medicine_id):
    await session.execute(
        update(Medicine)
        .where(Medicine.id == medicine_id, Medicine.pharmacy_id == pharmacy)
        .values(id=Medicine.id)
    )


async def reactivate(session, pharmacy, medicine_id):
    return await session.scalar(
        update(Medicine)
        .where(
            Medicine.id == medicine_id,
            Medicine.pharmacy_id == pharmacy,
            Medicine.is_active.is_(False),
        )
        .values(is_active=True)
        .returning(Medicine)
    )
