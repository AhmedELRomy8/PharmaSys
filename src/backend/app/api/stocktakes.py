from typing import Annotated

from fastapi import APIRouter, Query

from app.api.dependencies import DB, StockEditor
from app.commands.stocktakes import Count
from app.services import stocktakes

router = APIRouter(prefix="/stocktakes", tags=["Stocktake"])


@router.post("", status_code=201)
async def post_count(data: Count, user: StockEditor, db: DB):
    # Acquire the product write lock before reading either counter or lot quantities.
    return await stocktakes.post_count(data, user, db)


@router.get("/lots/{medicine_id}")
async def count_lots(medicine_id: int, user: StockEditor, db: DB):
    return await stocktakes.count_lots(medicine_id, user, db)


@router.get("/warehouses")
async def warehouses(user: StockEditor, db: DB):
    return await stocktakes.warehouses(user, db)


@router.get("")
async def history(user: StockEditor, db: DB, before_id: Annotated[int | None, Query(gt=0)] = None):
    return await stocktakes.history(user, db, before_id)
