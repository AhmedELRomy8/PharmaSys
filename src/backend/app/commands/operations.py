from calendar import monthrange
from datetime import date
from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, Field, StringConstraints, field_validator

from app.core.clock import pharmacy_today
from app.core.errors import DomainError
from app.services.sale_service import money

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
Amount = Annotated[Decimal, Field(gt=0, max_digits=12, decimal_places=2)]
Units = Annotated[int, Field(gt=0, le=1000000)]


class Named(BaseModel):
    name: Name
    contact: str = Field(default="", max_length=100)
    address: str = Field(default="", max_length=200)


class NewDirectory(Named):
    opening_balance: Decimal = Field(default=Decimal(0), max_digits=14, decimal_places=2)


class Settlement(BaseModel):
    direction: Literal["PAY", "COLLECT"]
    method: Literal["CASH", "CARD"]
    amount: Decimal = Field(gt=0, max_digits=14, decimal_places=2)
    note: str = Field(default="", max_length=160)
    request_id: UUID


class PackSpec(BaseModel):
    dosage_form: str = Field(max_length=40)
    strips_per_pack: int = Field(ge=1, le=1000)
    pieces_per_strip: int = Field(ge=1, le=1000)


class PackChange(BaseModel):
    expected: PackSpec
    updated: PackSpec


class Line(BaseModel):
    medicine_id: int
    batch: str = Field(default="", max_length=100)
    expires: date
    quantity: Units
    cost: Amount
    retail_price: Amount | None = None
    discount_percent: Decimal | None = Field(default=None, ge=0, lt=100, decimal_places=2)
    vat_percent: Decimal = Field(default=Decimal(0), ge=0, le=100, decimal_places=2)
    vat_amount: Decimal | None = Field(default=None, ge=0, max_digits=12, decimal_places=2)
    price_basis: Literal["cost", "discount"] = "cost"
    pack: PackChange | None = None

    @field_validator("expires", mode="before")
    @classmethod
    def month_end(cls, value):
        # Older clients submit an exact date. New invoices supply just YYYY-MM.
        if isinstance(value, str) and len(value) == 7 and value[4] == "-":
            first = date.fromisoformat(value + "-01")
            return first.replace(day=monthrange(first.year, first.month)[1])
        return value

    def purchase_cost(self) -> Decimal:
        # Validate the direction the operator used. A rounded percentage may not
        # reconstruct the original price on expensive packs.
        if self.discount_percent is not None:
            retail = self.retail_price
            if not retail or self.cost > retail:
                raise DomainError(422, "Check the retail price and pharmacy price.")
            if self.price_basis == "discount":
                valid = money(retail * (100 - self.discount_percent) / 100) == self.cost
            else:
                valid = money((retail - self.cost) * 100 / retail) == self.discount_percent
            if not valid:
                raise DomainError(422, "The pharmacy price and discount do not match.")
        if self.vat_percent and self.vat_amount is not None:
            raise DomainError(422, "Enter VAT as an amount or a percentage.")
        gross = self.cost + (
            self.vat_amount if self.vat_amount is not None else money(self.cost * self.vat_percent / 100)
        )
        if gross >= Decimal(10000000000):
            raise DomainError(422, "Invoice total is too large.")
        return gross


class Receipt(BaseModel):
    warehouse_id: int
    supplier_id: int
    reference: Name
    invoice_date: date = Field(default_factory=pharmacy_today)
    method: Literal["CASH", "CARD"]
    paid: Decimal | None = Field(default=None, ge=0, max_digits=14, decimal_places=2)
    expected_balance: Decimal | None = Field(default=None, max_digits=18, decimal_places=2)
    lines: list[Line] = Field(min_length=1, max_length=100)


class Transfer(BaseModel):
    quantity: Units
    request_id: UUID


class CashMovement(BaseModel):
    direction: Literal["IN", "OUT"]
    amount: Amount
    reason: Name
    request_id: UUID


class Review(BaseModel):
    note: Name


DirectoryKind = Literal["warehouses", "suppliers"]
