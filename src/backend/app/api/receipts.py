from typing import Annotated, Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.api.dependencies import SettingsAdmin, require_access
from app.api.dependencies import DB
from app.models import User
from app.operations_models import ReceiptLayout

router = APIRouter(prefix="/receipt-layout", tags=["Printed receipts"])
ReceiptReader = Annotated[User, Depends(require_access("settings", "pos", "purchasing"))]
Section = Literal["heading", "details", "items", "totals", "footer"]
Label = Literal["sale", "customer_return", "supplier_return", "invoice", "reference", "date", "operator", "customer",
                "phone", "payment", "cash", "card", "item", "quantity", "price", "amount", "subtotal", "discount",
                "tax", "total", "received", "change", "reason", "restocked", "quarantined", "counter", "warehouse"]


class Layout(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(default="PharmaSys", max_length=100)
    address: str = Field(default="", max_length=300)
    phone: str = Field(default="", max_length=100)
    registration: str = Field(default="", max_length=150)
    header: str = Field(default="", max_length=1000)
    footer: str | None = Field(default=None, max_length=1500)
    font_size: int = Field(default=11, ge=8, le=15)
    alignment: Literal["start", "center", "end"] = "center"
    order: list[Section] = Field(default_factory=lambda: ["heading", "details", "items", "totals", "footer"])
    hidden: list[Literal["address","phone","registration","header","footer","operator","customer","barcode","discount","tax","received","change"]] = Field(default_factory=list)
    labels: dict[Label, Annotated[str, Field(min_length=1, max_length=64)]] = Field(default_factory=dict)

    @field_validator("order")
    @classmethod
    def all_sections(cls, value):
        if len(value) != 5 or len(set(value)) != 5:
            raise ValueError("Include each receipt section once.")
        return value


@router.get("", response_model=Layout)
async def read_layout(user: ReceiptReader, db: DB):
    layout = await db.get(ReceiptLayout, user.pharmacy_id)
    return layout.config if layout else Layout()


@router.get("/label")
async def label_header(user: Annotated[User, Depends(require_access("inventory"))], db: DB) -> dict[str, str]:
    """Inventory-only users need the pharmacy name without access to other receipt settings."""
    layout = await db.get(ReceiptLayout, user.pharmacy_id)
    return {"name": layout.config.get("name", "") if layout else Layout().name}


@router.put("", response_model=Layout)
async def save_layout(data: Layout, user: SettingsAdmin, db: DB):
    from sqlalchemy.dialects.sqlite import insert as sqlite_insert
    from sqlalchemy.dialects.postgresql import insert as postgres_insert

    insert = sqlite_insert if db.bind.dialect.name == "sqlite" else postgres_insert
    statement = insert(ReceiptLayout).values(pharmacy_id=user.pharmacy_id, config=data.model_dump())
    await db.execute(statement.on_conflict_do_update(index_elements=["pharmacy_id"], set_={"config": statement.excluded.config}))
    await db.commit()
    return data
