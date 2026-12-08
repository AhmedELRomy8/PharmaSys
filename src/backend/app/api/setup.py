from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.core.security import create_access_token
from app.repositories.user_repository import SQLAlchemyUserRepository
from app.schemas import AdminSetupRequest, LoginResponse, SetupStatus, UserRead
from app.services.setup_service import SetupService

router = APIRouter(prefix="/setup", tags=["Initial setup"])


@router.get("/status", response_model=SetupStatus)
async def setup_status(session: Annotated[AsyncSession, Depends(get_session)]) -> SetupStatus:
    required = await SetupService(SQLAlchemyUserRepository(session)).required()
    return SetupStatus(required=required)


@router.post("/admin", response_model=LoginResponse, status_code=201)
async def create_initial_admin(
    request: AdminSetupRequest,
    session: Annotated[AsyncSession, Depends(get_session)],
) -> LoginResponse:
    user = await SetupService(SQLAlchemyUserRepository(session)).create_initial_admin(
        request.username,
        request.full_name,
        request.password,
    )
    return LoginResponse(access_token=create_access_token(user.id), user=UserRead.model_validate(user))
