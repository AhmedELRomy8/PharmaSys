from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.dependencies import CurrentUser
from app.db import get_session
from app.repositories.medicine_repository import SQLAlchemyMedicineRepository
from app.schemas import MedicineRead
from app.services.catalog_service import CatalogService

router = APIRouter(prefix="/medicines", tags=["Medicine catalog"])


@router.get("", response_model=list[MedicineRead])
async def search_medicines(
    user: CurrentUser,
    session: Annotated[AsyncSession, Depends(get_session)],
    search: Annotated[str | None, Query(max_length=120)] = None,
    limit: Annotated[int, Query(ge=1, le=500)] = 500,
) -> list[MedicineRead]:
    medicines = await CatalogService(SQLAlchemyMedicineRepository(session)).search(user, search, limit)
    return [MedicineRead.model_validate(medicine) for medicine in medicines]
