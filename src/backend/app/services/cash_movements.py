from datetime import date

from sqlalchemy.ext.asyncio import AsyncSession

from app.commands.operations import CashMovement, Review
from app.core.errors import DomainError
from app.models import User
from app.operations_models import (
    HandoverReview,
    TreasuryEntry,
)
from app.repositories.treasury import shift_by_id
from app.services.transactions import save
from app.services.treasury import movement_report


async def cash(data: CashMovement, user: User, db: AsyncSession):
    entry = TreasuryEntry(
        pharmacy_id=user.pharmacy_id,
        user_id=user.id,
        request_id=str(data.request_id),
        reason=data.reason,
        amount=data.amount if data.direction == "IN" else -data.amount,
    )
    db.add(entry)
    await save(db, "This cash movement was already posted.")
    return {"posted": True, "id": entry.id, "at": entry.created_at, "actor": user.full_name}


async def review(shift_id: int, data: Review, user: User, db: AsyncSession):
    shift = await shift_by_id(db, shift_id)
    if not shift or shift.pharmacy_id != user.pharmacy_id or not shift.ended_at:
        raise DomainError(409, "Choose a closed shift in this pharmacy.")
    db.add(HandoverReview(shift_id=shift_id, reviewer_id=user.id, note=data.note))
    await save(db, "This handover was already reviewed.")
    return {"reviewed": True}


async def report(start: date, end: date, user: User, db: AsyncSession):
    if start > end or (end - start).days > 366:
        raise DomainError(422, "Choose a date range of up to one year.")
    return await movement_report(db, user.pharmacy_id, start, end)
