from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.dependencies import AdminUser
from app.db import get_session
from app.repositories.user_repository import SQLAlchemyUserRepository
from app.schemas import StaffCreate, StaffRead, StaffUpdate
from app.services.staff_service import StaffService

router = APIRouter(prefix="/staff", tags=["Staff management"])


@router.get("", response_model=list[StaffRead])
async def list_staff(
    admin: AdminUser,
    session: Annotated[AsyncSession, Depends(get_session)],
) -> list[StaffRead]:
    users = await StaffService(SQLAlchemyUserRepository(session)).list(admin)
    return [StaffRead.model_validate(user) for user in users]


@router.post("", response_model=StaffRead, status_code=201)
async def create_staff(
    request: StaffCreate,
    admin: AdminUser,
    session: Annotated[AsyncSession, Depends(get_session)],
) -> StaffRead:
    user = await StaffService(SQLAlchemyUserRepository(session)).create(admin, request)
    return StaffRead.model_validate(user)


@router.patch("/{user_id}", response_model=StaffRead)
async def update_staff(
    user_id: int,
    request: StaffUpdate,
    admin: AdminUser,
    session: Annotated[AsyncSession, Depends(get_session)],
) -> StaffRead:
    user = await StaffService(SQLAlchemyUserRepository(session)).update(admin, user_id, request)
    return StaffRead.model_validate(user)
