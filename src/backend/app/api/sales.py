from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.dependencies import SalesUser
from sqlalchemy import select, update
from hashlib import sha256
from app.operations_models import Customer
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
    fingerprint = None
    if request.checkout_key is not None:
        if request.customer_id is None:
            raise DomainError(422, "Select a customer for this account transaction.")
        # Serialize checkouts for one account before reading stock or allocating a new invoice.
        locked = await session.scalar(update(Customer).where(Customer.id == request.customer_id,
            Customer.pharmacy_id == user.pharmacy_id, Customer.active.is_(True)).values(name=Customer.name).returning(Customer.id))
        if locked is None:
            raise DomainError(404, "Customer was not found.")
        # Preserve pre-upgrade account retries, whose lines contained only ID and quantity.
        omitted = {}
        for index, item in enumerate(request.items):
            fields = {key for key in ("expected_price", "expected_unit_factor", "expected_pack_factor")
                      if getattr(item, key) is None}
            if item.sale_unit == "pack":
                fields.add("sale_unit")
            omitted[index] = fields
        fingerprint = sha256(request.model_dump_json(exclude={"items": omitted}).encode()).hexdigest()
        previous = await session.scalar(select(Sale).where(Sale.checkout_key == str(request.checkout_key)))
        if previous:
            if previous.pharmacy_id != user.pharmacy_id or previous.cashier_id != user.id or previous.checkout_hash != fingerprint:
                raise DomainError(409, "Checkout reference was already used.")
            return SaleRead.model_validate(previous)
    sale = await SaleService(
        SQLAlchemyMedicineRepository(session),
        SQLAlchemySaleRepository(session),
    ).checkout(user, request, checkout_hash=fingerprint)
    return SaleRead.model_validate(sale)
