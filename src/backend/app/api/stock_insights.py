from typing import Annotated

from fastapi import APIRouter, Query

from app.api.dependencies import DB, InventoryUser
from app.services import stock_insights

router = APIRouter(prefix="/stock-insights", tags=["Inventory insights"])

Offset = Annotated[int, Query(ge=0)]


@router.get("/reference")
def search_reference(
    user: InventoryUser,
    q: Annotated[str, Query(max_length=180)] = "",
    ingredient: Annotated[str, Query(max_length=1000)] = "",
    offset: Offset = 0,
):
    return stock_insights.search_reference(q, ingredient, offset)


@router.get("/matching")
async def matching(
    user: InventoryUser,
    db: DB,
    ingredient: Annotated[str, Query(min_length=1, max_length=1000)],
    offset: Offset = 0,
):
    return await stock_insights.matching(user, db, ingredient, offset)


@router.get("/forecast")
async def stock_forecast(user: InventoryUser, db: DB, medicine_id: Annotated[int | None, Query(gt=0)] = None):
    return await stock_insights.stock_forecast(user, db, medicine_id)
