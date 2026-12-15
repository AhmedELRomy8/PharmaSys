from typing import Annotated

from fastapi import APIRouter, Depends, Response
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession
from app.models import Medicine

from app.api.dependencies import StockEditor
from app.core.errors import DomainError
from app.db import get_session
from app.repositories.medicine_repository import SQLAlchemyMedicineRepository
from app.schemas import MedicineCreate, MedicineRead, MedicineUpdate
from app.services.medicine_service import MedicineService

router = APIRouter(prefix="/medicines", tags=["Medicine catalog"])


@router.post("", response_model=MedicineRead, status_code=201)
async def create_medicine(
    request: MedicineCreate,
    user: StockEditor,
    session: Annotated[AsyncSession, Depends(get_session)],
) -> MedicineRead:
    medicine = await MedicineService(SQLAlchemyMedicineRepository(session)).create(user, request)
    return MedicineRead.model_validate(medicine)


@router.patch("/{medicine_id}", response_model=MedicineRead)
async def update_medicine(
    medicine_id: int,
    request: MedicineUpdate,
    user: StockEditor,
    session: Annotated[AsyncSession, Depends(get_session)],
) -> MedicineRead:
    await session.execute(update(Medicine).where(Medicine.id == medicine_id, Medicine.pharmacy_id == user.pharmacy_id).values(id=Medicine.id))
    medicine = await MedicineService(SQLAlchemyMedicineRepository(session)).update(user, medicine_id, request)
    return MedicineRead.model_validate(medicine)


@router.delete("/{medicine_id}", status_code=204)
async def discontinue_medicine(
    medicine_id: int,
    user: StockEditor,
    session: Annotated[AsyncSession, Depends(get_session)],
) -> Response:
    await MedicineService(SQLAlchemyMedicineRepository(session)).deactivate(user, medicine_id)
    return Response(status_code=204)


@router.post("/{medicine_id}/reactivate", response_model=MedicineRead)
async def reactivate_medicine(
    medicine_id: int,
    user: StockEditor,
    session: Annotated[AsyncSession, Depends(get_session)],
) -> MedicineRead:
    item = await session.scalar(
        update(Medicine).where(
            Medicine.id == medicine_id, Medicine.pharmacy_id == user.pharmacy_id,
            Medicine.is_active.is_(False),
        ).values(is_active=True).returning(Medicine)
    )
    if item is None:
        raise DomainError(404, "Medicine was not found in this pharmacy.")
    result = MedicineRead.model_validate(item)
    await session.commit()
    return result
