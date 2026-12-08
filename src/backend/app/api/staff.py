from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import update
from app.models import User
from app.core.errors import DomainError

from app.api.dependencies import TeamAdmin, TeamUser
from app.db import get_session
from app.repositories.user_repository import SQLAlchemyUserRepository
from app.schemas import StaffCreate, StaffRead, StaffUpdate
from app.services.staff_service import StaffService

router = APIRouter(prefix="/staff", tags=["Staff management"])


async def lock_manager(admin: User, session: AsyncSession) -> None:
    # A manager may lose access while another account change is committing.
    await session.execute(update(User).where(User.id == admin.id).values(id=User.id))
    await session.refresh(admin)
    if not admin.is_active or admin.role != "ADMIN" or "staff" not in admin.permissions:
        raise DomainError(403, "You do not have permission for this action.")


@router.get("", response_model=list[StaffRead])
async def list_staff(
    admin: TeamUser,
    session: Annotated[AsyncSession, Depends(get_session)],
) -> list[StaffRead]:
    users = await StaffService(SQLAlchemyUserRepository(session)).list(admin)
    return [StaffRead.model_validate(user) for user in users]


@router.post("", response_model=StaffRead, status_code=201)
async def create_staff(
    request: StaffCreate,
    admin: TeamAdmin,
    session: Annotated[AsyncSession, Depends(get_session)],
) -> StaffRead:
    await lock_manager(admin, session)
    user = await StaffService(SQLAlchemyUserRepository(session)).create(admin, request)
    return StaffRead.model_validate(user)


@router.patch("/{user_id}", response_model=StaffRead)
async def update_staff(
    user_id: int,
    request: StaffUpdate,
    admin: TeamAdmin,
    session: Annotated[AsyncSession, Depends(get_session)],
) -> StaffRead:
    await lock_manager(admin, session)
    user = await StaffService(SQLAlchemyUserRepository(session)).update(admin, user_id, request)
    return StaffRead.model_validate(user)
