from datetime import date
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

Kind = Literal["sales", "purchases"]


class Selection(BaseModel):
    line_id: int
    quantity: int = Field(gt=0, le=1000000000)
    counter_quantity: int = Field(default=0, ge=0)
    expires: date | None = None


class ReturnRequest(BaseModel):
    request_id: UUID
    lines: list[Selection] = Field(min_length=1, max_length=1000)
    reason: str = Field(max_length=200, default="")
    expected_total: Decimal | None = Field(default=None, ge=0)
    supplier_method: Literal["CASH", "CARD", "ACCOUNT"] | None = None
    expected_cash: Decimal | None = Field(default=None, ge=0)
