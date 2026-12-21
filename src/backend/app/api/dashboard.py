from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.dependencies import DashboardUser
from app.db import get_session
from app.repositories.dashboard_repository import SQLAlchemyDashboardRepository
from app.repositories.sale_repository import SQLAlchemySaleRepository
from app.schemas import DashboardSummary
from app.services.dashboard_service import DashboardService

router = APIRouter(prefix="/dashboard", tags=["Dashboard"])


@router.get("/summary", response_model=DashboardSummary,
            response_model_exclude={"recent_sales": {"__all__": {"delivery_address"}}})
async def dashboard_summary(
    user: DashboardUser,
    session: Annotated[AsyncSession, Depends(get_session)],
) -> DashboardSummary:
    return await DashboardService(
        SQLAlchemyDashboardRepository(session),
        SQLAlchemySaleRepository(session),
    ).summary(user)
