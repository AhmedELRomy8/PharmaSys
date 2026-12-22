from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.dependencies import SalesUser
from app.core.config import settings
from app.db import get_session
from app.schemas import CheckoutSettingsRead, SaleCreate, SaleRead

router = APIRouter(prefix="/sales", tags=["Point of sale"])


from app.services import checkout_service


@router.get("/settings", response_model=CheckoutSettingsRead)
async def checkout_settings(user: SalesUser) -> CheckoutSettingsRead:
    return CheckoutSettingsRead(tax_rate_percent=settings.tax_rate_percent)


@router.get("/{sale_id}/receipt")
async def original_receipt(
    sale_id: int, user: SalesUser, session: Annotated[AsyncSession, Depends(get_session)]
):
    return await checkout_service.original_receipt(sale_id, user, session)


@router.post("", response_model=SaleRead, status_code=201)
async def checkout(
    request: SaleCreate,
    user: SalesUser,
    session: Annotated[AsyncSession, Depends(get_session)],
) -> SaleRead:
    return await checkout_service.checkout(request, user, session)
