from sqlalchemy import select

from app.models import Shift
from app.operations_models import AccountCash


async def open_shift_id(db, pharmacy, user_id):
    return await db.scalar(
        select(Shift.id)
        .where(Shift.pharmacy_id == pharmacy, Shift.user_id == user_id, Shift.ended_at.is_(None))
        .with_for_update()
    )


async def post_account_cash(db, sale, user_id, amount, *, return_id=None, request_id=None):
    shift_id = await open_shift_id(db, sale.pharmacy_id, user_id)
    db.add(
        AccountCash(
            pharmacy_id=sale.pharmacy_id,
            sale_id=sale.id,
            user_id=user_id,
            shift_id=shift_id,
            amount=amount,
            return_id=return_id,
            request_id=request_id,
        )
    )
