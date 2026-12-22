from datetime import date, datetime
from decimal import Decimal
from collections.abc import AsyncIterator
from dataclasses import dataclass
from typing import Protocol

from app.models import Medicine, Sale, Shift, User
from app.schemas import StaffWorkingTime


class UserRepository(Protocol):
    async def by_login(self, username: str) -> User | None: ...
    async def by_id(self, user_id: int) -> User | None: ...
    async def count(self) -> int: ...
    async def list_for_pharmacy(self, pharmacy_id: str) -> list[User]: ...
    async def add(self, user: User) -> User: ...
    async def save(self, user: User) -> User: ...
    async def active_admin_count(self, pharmacy_id: str) -> int: ...


class MedicineRepository(Protocol):
    async def list_for_pharmacy(self, pharmacy_id: str, search: str | None = None, limit: int = 500) -> list[Medicine]: ...
    async def by_id(self, medicine_id: int, pharmacy_id: str) -> Medicine | None: ...
    async def add(self, medicine: Medicine) -> Medicine: ...
    async def save(self, medicine: Medicine) -> Medicine: ...


class SaleRepository(Protocol):
    async def create_atomic(
        self,
        sale: Sale,
        quantities: list[tuple[int, int]],
        pharmacy_id: str,
        sold_on: date,
    ) -> Sale: ...
    async def recent_for_pharmacy(self, pharmacy_id: str, limit: int = 6) -> list[Sale]: ...
    async def totals_for_day(self, pharmacy_id: str, start: date, end: date) -> tuple[Decimal, int]: ...


class DashboardRepository(Protocol):
    async def top_medicines(self, pharmacy_id: str, day: date) -> list[tuple[int, str, float]]: ...
    async def inventory_counts(self, pharmacy_id: str, today: date, expiry_cutoff: date) -> tuple[int, int, int]: ...


class ShiftRepository(Protocol):
    async def worked_hours(self, pharmacy_id: str) -> list[StaffWorkingTime]: ...
    async def active_for_user(self, pharmacy_id: str, user_id: int) -> Shift | None: ...
    async def by_id(self, shift_id: int) -> Shift | None: ...
    async def add(self, shift: Shift) -> Shift: ...
    async def close_open(self, shift: Shift, ended_at: datetime, closing_cash: Decimal) -> Shift: ...
    async def detail_for_shift(self, shift_id: int, pharmacy_id: str) -> tuple[Shift, str, Decimal, int] | None: ...
    async def list_for_pharmacy(self, pharmacy_id: str, limit: int = 100) -> list[tuple[Shift, str, Decimal, int]]: ...


@dataclass(frozen=True, slots=True)
class SalesReportRow:
    sale_id: int
    created_at: datetime
    total: Decimal
    subtotal: Decimal
    discount: Decimal
    payment_method: str
    quantity: int | None
    unit_cost: Decimal | None
    sale_unit: str | None = None
    line_total: Decimal | None = None


@dataclass(frozen=True, slots=True)
class RefundReportRow:
    created_at: datetime
    method: str
    total: Decimal
    net: Decimal
    cost_recovered: Decimal | None
    manual_profit_reversal: Decimal | None = None


class ReportingRepository(Protocol):
    def iter_refunds(self, pharmacy_id: str, start_at: datetime, end_at: datetime) -> AsyncIterator[RefundReportRow]: ...

    def iter_sale_rows(
        self,
        pharmacy_id: str,
        start_at: datetime,
        end_at: datetime,
    ) -> AsyncIterator[SalesReportRow]: ...
