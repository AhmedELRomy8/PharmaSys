from datetime import date
from typing import Annotated
from uuid import UUID

from pydantic import BaseModel, Field

from app.commands.operations import Amount, Name

Quantity = Annotated[int, Field(ge=0, le=1000000000)]


class Count(BaseModel):
    request_id: UUID
    medicine_id: int
    expected: Quantity
    expected_loose: Quantity | None = None
    counted_loose: Quantity | None = None
    counted: Quantity
    warehouse_id: int | None = None
    lot_id: int | None = None
    batch: Name | None = None
    expires: date | None = None
    retail_price: Amount | None = None
    unit_cost: Amount | None = None
    note: str = Field(default="", max_length=200)
