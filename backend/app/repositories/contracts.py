from datetime import date
from decimal import Decimal
from typing import Protocol

from app.models import Medicine, Sale, User


class UserRepository(Protocol):
    async def by_email(self, email: str) -> User | None: ...
    async def by_id(self, user_id: int) -> User | None: ...


class MedicineRepository(Protocol):
    async def list_for_pharmacy(self, pharmacy_id: str, search: str | None = None) -> list[Medicine]: ...
    async def by_id(self, medicine_id: int, pharmacy_id: str) -> Medicine | None: ...
    async def add(self, medicine: Medicine) -> Medicine: ...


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
    async def inventory_counts(self, pharmacy_id: str, today: date, expiry_cutoff: date) -> tuple[int, int, int]: ...
