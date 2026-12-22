from typing import Annotated

from fastapi import APIRouter, Depends

from app.api.dependencies import DB, SettingsAdmin, require_access
from app.commands.receipts import Layout
from app.models import User
from app.services import receipts

router = APIRouter(prefix="/receipt-layout", tags=["Printed receipts"])
ReceiptReader = Annotated[User, Depends(require_access("settings", "pos", "purchasing"))]


@router.get("", response_model=Layout)
async def read_layout(user: ReceiptReader, db: DB):
    return await receipts.read_layout(user, db)


@router.get("/label")
async def label_header(user: Annotated[User, Depends(require_access("inventory"))], db: DB) -> dict[str, str]:
    """Inventory-only users need the pharmacy name without access to other receipt settings."""
    return await receipts.label_header(user, db)


@router.put("", response_model=Layout)
async def save_layout(data: Layout, user: SettingsAdmin, db: DB):
    return await receipts.save_layout(data, user, db)
