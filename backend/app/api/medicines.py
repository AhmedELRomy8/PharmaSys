from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.dependencies import AdminUser
from app.db import get_session
from app.repositories.medicine_repository import SQLAlchemyMedicineRepository
from app.schemas import MedicineCreate, MedicineRead
from app.services.medicine_service import MedicineService

router = APIRouter(prefix="/medicines", tags=["Medicine catalog"])


@router.post("", response_model=MedicineRead, status_code=201)
async def create_medicine(
    request: MedicineCreate,
    user: AdminUser,
    session: Annotated[AsyncSession, Depends(get_session)],
) -> MedicineRead:
    medicine = await MedicineService(SQLAlchemyMedicineRepository(session)).create(user, request)
    return MedicineRead.model_validate(medicine)
