from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.dependencies import AdminUser, CurrentUser
from app.db import get_session
from app.repositories.shift_repository import SQLAlchemyShiftRepository
from app.schemas import ShiftEnd, ShiftRead, ShiftStart
from app.services.shift_service import ShiftService

router = APIRouter(prefix="/shifts", tags=["Staff shifts"])


@router.get("/current", response_model=ShiftRead | None)
async def current_shift(
    user: CurrentUser,
    session: Annotated[AsyncSession, Depends(get_session)],
) -> ShiftRead | None:
    return await ShiftService(SQLAlchemyShiftRepository(session)).current(user)


@router.get("", response_model=list[ShiftRead])
async def list_shifts(
    admin: AdminUser,
    session: Annotated[AsyncSession, Depends(get_session)],
) -> list[ShiftRead]:
    return await ShiftService(SQLAlchemyShiftRepository(session)).list_for_admin(admin)


@router.post("/start", response_model=ShiftRead, status_code=201)
async def start_shift(
    request: ShiftStart,
    user: CurrentUser,
    session: Annotated[AsyncSession, Depends(get_session)],
) -> ShiftRead:
    return await ShiftService(SQLAlchemyShiftRepository(session)).start(user, request.opening_cash)


@router.post("/{shift_id}/end", response_model=ShiftRead)
async def end_shift(
    shift_id: int,
    request: ShiftEnd,
    user: CurrentUser,
    session: Annotated[AsyncSession, Depends(get_session)],
) -> ShiftRead:
    return await ShiftService(SQLAlchemyShiftRepository(session)).end(user, shift_id, request.closing_cash)
