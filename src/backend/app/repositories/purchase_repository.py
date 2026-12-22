from sqlalchemy import select, update

from app.models import Medicine
from app.operations_models import (
    PurchaseLot,
)


async def lock_products(db, pharmacy, ids):
    return {
        med.id: med
        for med in await db.scalars(
            select(Medicine)
            .where(Medicine.id.in_(ids), Medicine.pharmacy_id == pharmacy, Medicine.is_active.is_(True))
            .order_by(Medicine.id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
    }


async def lot_by_id(db, pharmacy, lot_id):
    return await db.scalar(
        select(PurchaseLot)
        .join(Medicine, Medicine.id == PurchaseLot.medicine_id)
        .where(PurchaseLot.id == lot_id, Medicine.pharmacy_id == pharmacy)
    )


async def deduct_lot(db, lot_id, quantity) -> bool:
    result = await db.execute(
        update(PurchaseLot)
        .where(PurchaseLot.id == lot_id, PurchaseLot.remaining >= quantity)
        .values(remaining=PurchaseLot.remaining - quantity)
    )
    return result.rowcount == 1


async def lock_counter(db, medicine_id):
    return await db.get(Medicine, medicine_id, with_for_update=True)
