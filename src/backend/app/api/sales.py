from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.dependencies import SalesUser
from sqlalchemy import select
from app.models import Sale, User
from app.core.errors import DomainError
from app.db import get_session
from app.repositories.medicine_repository import SQLAlchemyMedicineRepository
from app.repositories.sale_repository import SQLAlchemySaleRepository
from app.core.config import settings
from app.schemas import CheckoutSettingsRead, SaleCreate, SaleRead
from app.services.sale_service import SaleService

router = APIRouter(prefix="/sales", tags=["Point of sale"])


@router.get("/settings", response_model=CheckoutSettingsRead)
async def checkout_settings(user: SalesUser) -> CheckoutSettingsRead:
    return CheckoutSettingsRead(tax_rate_percent=settings.tax_rate_percent)


@router.get("/{sale_id}/receipt")
async def original_receipt(sale_id: int, user: SalesUser, session: Annotated[AsyncSession, Depends(get_session)]):
    row = (await session.execute(select(Sale, User.full_name).join(User, User.id == Sale.cashier_id)
                                .where(Sale.id == sale_id, Sale.pharmacy_id == user.pharmacy_id))).one_or_none()
    if row is None:
        raise DomainError(404, "Invoice was not found.")
    return {"sale": SaleRead.model_validate(row[0]), "operator": row[1]}


@router.post("", response_model=SaleRead, status_code=201)
async def checkout(
    request: SaleCreate,
    user: SalesUser,
    session: Annotated[AsyncSession, Depends(get_session)],
) -> SaleRead:
    sale = await SaleService(
        SQLAlchemyMedicineRepository(session),
        SQLAlchemySaleRepository(session),
    ).checkout(user, request)
    return SaleRead.model_validate(sale)
