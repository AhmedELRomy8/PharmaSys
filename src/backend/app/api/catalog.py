from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.dependencies import CatalogUser, InventoryUser, require_access
from app.models import User

from app.operations_models import Purchase, PurchaseLot, Warehouse
from app.db import get_session
from app.repositories.medicine_repository import SQLAlchemyMedicineRepository
from app.schemas import MedicineRead, POSAlternativesPage
from app.services.catalog_service import CatalogService

AlternativeReader = Annotated[User, Depends(require_access("inventory", "pos"))]
router = APIRouter(prefix="/medicines", tags=["Medicine catalog"])


@router.get("/inventory")
async def inventory_page(
    user: InventoryUser, session: Annotated[AsyncSession, Depends(get_session)],
    search: Annotated[str, Query(max_length=120)] = "",
    view: Literal["all", "low", "out", "expiring", "attention", "inactive"] = "all",
    field: Literal["all", "name", "barcode", "ingredient", "company"] = "all",
    sort: Literal["default", "stock", "expiry", "name", "name_ar", "price"] = "default",
    offset: Annotated[int, Query(ge=0)] = 0, limit: Annotated[int, Query(ge=1, le=100)] = 50,
):
    summary, counts, medicines = await SQLAlchemyMedicineRepository(session).inventory_page(
        user.pharmacy_id, search.strip(), view, offset, limit, field, sort,
        include_inactive="inventory_manage" in user.permissions,
    )
    return {"summary": summary, "counts": counts, "count": counts[view],
            "items": [MedicineRead.model_validate(m) for m in medicines]}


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
    matches = await SQLAlchemyMedicineRepository(session).pos_alternatives(user.pharmacy_id, medicine_id, offset, limit + 1)
    rows = matches or []
    return POSAlternativesPage(
        items=[MedicineRead.model_validate(row) for row in rows[:limit]],
        has_more=len(rows) > limit,
        composition_known=matches is not None,
    )


@router.get("/{medicine_id}/label-lots")
async def label_lots(medicine_id: int, user: InventoryUser, session: Annotated[AsyncSession, Depends(get_session)]):
    query = select(PurchaseLot.id, PurchaseLot.batch, PurchaseLot.expires, Warehouse.name.label("warehouse")).select_from(
        PurchaseLot
    ).outerjoin(Purchase).join(Warehouse, Warehouse.id == func.coalesce(Purchase.warehouse_id, PurchaseLot.opening_warehouse_id)).where(
        Warehouse.pharmacy_id == user.pharmacy_id, PurchaseLot.medicine_id == medicine_id, PurchaseLot.remaining > 0,
    ).order_by(PurchaseLot.expires, Warehouse.name, PurchaseLot.id)
    return (await session.execute(query)).mappings().all()
