from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.dependencies import CatalogUser, InventoryUser, require_access
from app.db import get_session
from app.models import User
from app.repositories.medicine_repository import SQLAlchemyMedicineRepository
from app.schemas import MedicineRead, POSAlternativesPage
from app.services import catalog_queries
from app.services.catalog_service import CatalogService

AlternativeReader = Annotated[User, Depends(require_access("inventory", "pos"))]
router = APIRouter(prefix="/medicines", tags=["Medicine catalog"])


@router.get("/inventory")
async def inventory_page(
    user: InventoryUser,
    session: Annotated[AsyncSession, Depends(get_session)],
    search: Annotated[str, Query(max_length=120)] = "",
    view: Literal["all", "low", "out", "expiring", "attention", "inactive"] = "all",
    field: Literal["all", "name", "barcode", "ingredient", "company"] = "all",
    sort: Literal["default", "stock", "expiry", "name", "name_ar", "price"] = "default",
    offset: Annotated[int, Query(ge=0)] = 0,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
):
    return await catalog_queries.inventory_page(user, session, search, view, field, sort, offset, limit)


@router.get("", response_model=list[MedicineRead])
async def search_medicines(
    user: CatalogUser,
    session: Annotated[AsyncSession, Depends(get_session)],
    search: Annotated[str | None, Query(max_length=120)] = None,
    limit: Annotated[int, Query(ge=1, le=500)] = 500,
) -> list[MedicineRead]:
    medicines = await CatalogService(SQLAlchemyMedicineRepository(session)).search(user, search, limit)
    return [MedicineRead.model_validate(medicine) for medicine in medicines]


@router.get("/{medicine_id}/pos-alternatives", response_model=POSAlternativesPage)
async def pos_alternatives(
    medicine_id: int,
    user: AlternativeReader,
    session: Annotated[AsyncSession, Depends(get_session)],
    offset: Annotated[int, Query(ge=0)] = 0,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
) -> POSAlternativesPage:
    return await catalog_queries.pos_alternatives(medicine_id, user, session, offset, limit)


@router.get("/{medicine_id}/label-lots")
async def label_lots(
    medicine_id: int, user: InventoryUser, session: Annotated[AsyncSession, Depends(get_session)]
):
    return await catalog_queries.label_lots(medicine_id, user, session)
