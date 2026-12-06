from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class UserRead(BaseModel):
    id: int
    email: str
    full_name: str
    role: Literal["ADMIN", "STAFF"]

    model_config = ConfigDict(from_attributes=True)


class LoginRequest(BaseModel):
    email: str = Field(min_length=3, max_length=255)
    password: str = Field(min_length=1, max_length=128)


class LoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserRead


class SetupStatus(BaseModel):
    required: bool


class AdminSetupRequest(BaseModel):
    email: str = Field(min_length=3, max_length=255)
    full_name: str = Field(min_length=2, max_length=160)
    password: str = Field(min_length=12, max_length=128)


class MedicineCreate(BaseModel):
    barcode: str | None = Field(default=None, min_length=3, max_length=80)
    name: str = Field(min_length=2, max_length=180)
    generic_name: str = Field(default="", max_length=180)
    dosage: str = Field(default="", max_length=80)
    dosage_form: str = Field(default="Tablet", max_length=40)
    package_unit: str = Field(default="Box", max_length=60)
    manufacturer: str = Field(default="", max_length=120)
    unit_price: Decimal = Field(gt=0, max_digits=12, decimal_places=2)
    unit_cost: Decimal | None = Field(default=None, gt=0, max_digits=12, decimal_places=2)
    stock_quantity: int = Field(ge=0)
    min_stock: int = Field(ge=0)
    expiry_date: date


class MedicineUpdate(BaseModel):
    barcode: str | None = Field(default=None, min_length=3, max_length=80)
    name: str | None = Field(default=None, min_length=2, max_length=180)
    generic_name: str | None = Field(default=None, max_length=180)
    dosage: str | None = Field(default=None, max_length=80)
    dosage_form: str | None = Field(default=None, max_length=40)
    package_unit: str | None = Field(default=None, max_length=60)
    manufacturer: str | None = Field(default=None, max_length=120)
    unit_price: Decimal | None = Field(default=None, gt=0, max_digits=12, decimal_places=2)
    unit_cost: Decimal | None = Field(default=None, gt=0, max_digits=12, decimal_places=2)
    stock_quantity: int | None = Field(default=None, ge=0)
    min_stock: int | None = Field(default=None, ge=0)
    expiry_date: date | None = None


class MedicineRead(MedicineCreate):
    id: int
    barcode: str
    is_active: bool = True
    unit_price: float
    unit_cost: float | None

    model_config = ConfigDict(from_attributes=True)


class SaleLineCreate(BaseModel):
    medicine_id: int
    quantity: int = Field(gt=0, le=999)


class SaleCreate(BaseModel):
    items: list[SaleLineCreate] = Field(min_length=1)
    payment_method: Literal["CASH", "CARD"]
    amount_received: Decimal = Field(ge=0, max_digits=12, decimal_places=2)
    discount: Decimal = Field(default=Decimal("0.00"), ge=0, max_digits=12, decimal_places=2)
    customer_name: str | None = Field(default=None, max_length=160)
    customer_phone: str | None = Field(default=None, max_length=40)


class SaleItemRead(BaseModel):
    medicine_id: int
    medicine_name: str
    barcode: str
    unit_price: float
    quantity: int
    line_total: float

    model_config = ConfigDict(from_attributes=True)


class SaleRead(BaseModel):
    id: int
    invoice_number: str
    customer_name: str | None
    customer_phone: str | None
    payment_method: str
    subtotal: float
    tax: float
    discount: float
    total: float
    amount_received: float
    change_due: float
    created_at: datetime
    items: list[SaleItemRead]

    model_config = ConfigDict(from_attributes=True)


class DashboardSummary(BaseModel):
    sales_today: float
    orders_today: int
    items_in_stock: int
    low_stock_count: int
    expiring_soon_count: int
    recent_sales: list[SaleRead]


class CheckoutSettingsRead(BaseModel):
    tax_rate_percent: float
