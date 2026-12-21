from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from pydantic import AliasChoices, AfterValidator, BaseModel, ConfigDict, Field, field_validator


from app.core.access import Permission


def normalize_username(value: str) -> str:
    name = value.strip().lower()
    if not 1 <= len(name) <= 80 or not all(c.isalnum() or c in "._-" for c in name):
        raise ValueError("Use letters, numbers, dots, underscores or hyphens for the username.")
    return name


def validate_password(value: str) -> str:
    if len(value.encode("utf-8")) > 72:
        raise ValueError("The password must fit in 72 UTF-8 bytes.")
    return value


Username = Annotated[str, AfterValidator(normalize_username)]
NewPassword = Annotated[str, Field(min_length=8, max_length=72), AfterValidator(validate_password)]


class UserRead(BaseModel):
    permissions: list[Permission]
    id: int
    username: str
    full_name: str
    role: Literal["ADMIN", "STAFF"]

    model_config = ConfigDict(from_attributes=True)


class StaffRead(UserRead):
    default_permissions: list[Permission]
    is_active: bool


class StaffCreate(BaseModel):
    username: Username
    full_name: str = Field(min_length=2, max_length=160)
    password: NewPassword
    role: Literal["ADMIN", "STAFF"] = "STAFF"

    @field_validator("full_name")
    @classmethod
    def normalize_name(cls, value: str) -> str:
        normalized = " ".join(value.split())
        if len(normalized) < 2:
            raise ValueError("Enter the staff member's full name.")
        return normalized


class StaffUpdate(BaseModel):
    permissions: list[Permission] | None = None
    username: Username | None = None
    full_name: str | None = Field(default=None, min_length=2, max_length=160)
    password: NewPassword | None = None
    role: Literal["ADMIN", "STAFF"] | None = None
    is_active: bool | None = None

    @field_validator("full_name")
    @classmethod
    def normalize_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return StaffCreate.normalize_name(value)


class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=255, validation_alias=AliasChoices("username", "email"))
    password: str = Field(min_length=1, max_length=128)


class LoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserRead


class SetupStatus(BaseModel):
    required: bool


class AdminSetupRequest(BaseModel):
    username: Username
    full_name: str = Field(min_length=2, max_length=160)
    password: NewPassword


class MedicineCreate(BaseModel):
    strips_per_pack: int = Field(default=1, ge=1, le=1000)
    pieces_per_strip: int = Field(default=1, ge=1, le=1000)
    loose_units: int = Field(default=0, ge=0, lt=1000000)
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
    strips_per_pack: int | None = Field(default=None, ge=1, le=1000)
    pieces_per_strip: int | None = Field(default=None, ge=1, le=1000)
    loose_units: int | None = Field(default=None, ge=0, lt=1000000)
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
    expiry_date: date | None
    barcode: str
    is_active: bool = True
    unit_price: float
    unit_cost: float | None

    model_config = ConfigDict(from_attributes=True)


class POSAlternativesPage(BaseModel):
    items: list[MedicineRead]
    has_more: bool
    composition_known: bool


class SaleLineCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    sale_unit: Literal["pack", "strip", "piece"] = "pack"
    expected_price: Decimal | None = Field(default=None, ge=0)
    expected_pack_factor: int | None = Field(default=None, gt=0)
    expected_unit_factor: int | None = Field(default=None, gt=0)
    medicine_id: int
    quantity: int = Field(gt=0, le=999)


class CashMoneyLine(BaseModel):
    model_config = ConfigDict(extra="forbid")

    sale_unit: Literal["cash"]
    cash_price: Decimal = Field(gt=0, max_digits=12, decimal_places=2)
    quantity: int = Field(gt=0, le=999)


class SaleCreate(BaseModel):
    checkout_key: UUID | None = None
    items: list[SaleLineCreate | CashMoneyLine] = Field(min_length=1)
    payment_method: Literal["CASH", "CARD", "CREDIT"]
    customer_id: int | None = Field(default=None, gt=0)
    amount_received: Decimal = Field(ge=0, max_digits=12, decimal_places=2)
    discount: Decimal = Field(default=Decimal("0.00"), ge=0, max_digits=12, decimal_places=2)
    customer_name: str | None = Field(default=None, max_length=160)
    customer_phone: str | None = Field(default=None, max_length=40)
    delivery_address: str | None = Field(default=None, min_length=1, max_length=300)
    delivery_fee: Decimal = Field(default=Decimal("0.00"), ge=0, max_digits=12, decimal_places=2)


class SaleItemRead(BaseModel):
    unit_label: str = ""
    medicine_id: int | None
    medicine_name: str
    barcode: str
    unit_price: float
    quantity: int
    line_total: float

    model_config = ConfigDict(from_attributes=True)


class SaleRead(BaseModel):
    id: int
    customer_id: int | None = None
    invoice_number: str
    customer_name: str | None
    customer_phone: str | None
    delivery_address: str | None = None
    delivery_fee: float = 0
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


class RankedMedicine(BaseModel):
    medicine_id: int
    name: str
    packs_sold: float


class DashboardSummary(BaseModel):
    top_medicines: list[RankedMedicine]
    sales_today: float
    orders_today: int
    items_in_stock: int
    low_stock_count: int
    expiring_soon_count: int
    recent_sales: list[SaleRead]


class CheckoutSettingsRead(BaseModel):
    tax_rate_percent: float


class StaffWorkingTime(BaseModel):
    user_id: int
    full_name: str
    username: str
    closed_shifts: int
    total_seconds: int


class ShiftStart(BaseModel):
    opening_cash: Decimal = Field(default=Decimal("0.00"), ge=0, max_digits=12, decimal_places=2)


class ShiftEnd(BaseModel):
    closing_cash: Decimal = Field(ge=0, max_digits=12, decimal_places=2)


class ShiftRead(BaseModel):
    id: int
    user_id: int
    user_full_name: str
    started_at: datetime
    ended_at: datetime | None
    opening_cash: float
    closing_cash: float | None
    cash_sales_total: float
    invoice_count: int
    expected_cash: float
    variance: float | None


class DailySalesReport(BaseModel):
    report_date: date
    total_revenue: float
    invoice_count: int
    cash_revenue: float
    card_revenue: float
    gross_profit: float | None
    costed_invoice_count: int
    uncosted_invoice_count: int
    profit_coverage_percent: float


class WeeklySalesReport(BaseModel):
    start_date: date
    end_date: date
    is_partial: bool
    total_revenue: float
    invoice_count: int
    cash_revenue: float
    card_revenue: float
    gross_profit: float | None
    costed_invoice_count: int
    uncosted_invoice_count: int
    profit_coverage_percent: float


class SalesReportRead(BaseModel):
    start_date: date
    end_date: date
    timezone_name: str
    total_revenue: float
    invoice_count: int
    average_invoice: float
    cash_revenue: float
    card_revenue: float
    gross_profit: float | None
    costed_invoice_count: int
    uncosted_invoice_count: int
    profit_coverage_percent: float
    daily: list[DailySalesReport]
    weekly: list[WeeklySalesReport]
