from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class NewCustomer(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    name: str = Field(min_length=2, max_length=160)
    phone: str = Field(default="", max_length=40)
    opening_balance: Decimal = Field(default=Decimal(0), ge=0, max_digits=12, decimal_places=2)


class Payment(BaseModel):
    request_id: UUID
    amount: Decimal = Field(gt=0, max_digits=12, decimal_places=2)
