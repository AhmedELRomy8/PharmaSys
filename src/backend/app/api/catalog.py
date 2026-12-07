from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.dependencies import CurrentUser
from app.db import get_session
from app.repositories.medicine_repository import SQLAlchemyMedicineRepository
from app.schemas import MedicineRead
from app.services.catalog_service import CatalogService

router = APIRouter(prefix="/medicines", tags=["Medicine catalog"])


@router.get("/inventory")
async def inventory_page(
    user: CurrentUser, session: Annotated[AsyncSession, Depends(get_session)],
    search: Annotated[str, Query(max_length=120)] = "",
    view: Literal["all", "low", "expiring", "attention"] = "all",
    offset: Annotated[int, Query(ge=0)] = 0, limit: Annotated[int, Query(ge=1, le=100)] = 50,
):
    summary, count, medicines = await SQLAlchemyMedicineRepository(session).inventory_page(
        user.pharmacy_id, search.strip(), view, offset, limit
    )
    return {"summary": dict(summary), "count": count, "items": [MedicineRead.model_validate(m) for m in medicines]}


@router.get("", response_model=list[MedicineRead])
async def search_medicines(
    user: CurrentUser,
    session: Annotated[AsyncSession, Depends(get_session)],
    search: Annotated[str | None, Query(max_length=120)] = None,
    limit: Annotated[int, Query(ge=1, le=500)] = 500,
) -> list[MedicineRead]:
    medicines = await CatalogService(SQLAlchemyMedicineRepository(session)).search(user, search, limit)
    return [MedicineRead.model_validate(medicine) for medicine in medicines]
