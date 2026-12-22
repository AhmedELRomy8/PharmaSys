from datetime import datetime, timezone
from decimal import Decimal

from app.core.errors import DomainError
from app.models import Shift, User
from app.repositories.contracts import ShiftRepository
from app.schemas import ShiftRead, StaffWorkingTime


class ShiftService:
    def __init__(self, shifts: ShiftRepository) -> None:
        self.shifts = shifts

    async def current(self, user: User) -> ShiftRead | None:
        shift = await self.shifts.active_for_user(user.pharmacy_id, user.id)
        if shift is None:
            return None
        report = await self.shifts.detail_for_shift(shift.id, user.pharmacy_id)
        return self._read(report) if report is not None else None

    async def start(self, user: User, opening_cash: Decimal) -> ShiftRead:
        if await self.shifts.active_for_user(user.pharmacy_id, user.id) is not None:
            raise DomainError(409, "You already have an open shift.")
        shift = Shift(
            pharmacy_id=user.pharmacy_id,
            user_id=user.id,
            started_at=datetime.now(timezone.utc),
            opening_cash=opening_cash,
        )
        saved = await self.shifts.add(shift)
        report = await self.shifts.detail_for_shift(saved.id, user.pharmacy_id)
        if report is None:
            raise DomainError(500, "The shift was saved but its summary could not be loaded.")
        return self._read(report)

    async def end(self, user: User, shift_id: int, closing_cash: Decimal) -> ShiftRead:
        shift = await self.shifts.by_id(shift_id)
        if shift is None or shift.pharmacy_id != user.pharmacy_id or shift.user_id != user.id:
            raise DomainError(404, "Open shift was not found.")
        if shift.ended_at is not None:
            raise DomainError(409, "This shift has already ended.")
        saved = await self.shifts.close_open(shift, datetime.now(timezone.utc), closing_cash)
        report = await self.shifts.detail_for_shift(saved.id, user.pharmacy_id)
        if report is None:
            raise DomainError(500, "The shift was closed but its summary could not be loaded.")
        return self._read(report)

    async def worked_hours(self, admin: User) -> list[StaffWorkingTime]:
        return await self.shifts.worked_hours(admin.pharmacy_id)

    async def list_for_admin(self, admin: User) -> list[ShiftRead]:
        reports = await self.shifts.list_for_pharmacy(admin.pharmacy_id)
        return [self._read(report) for report in reports]

    @staticmethod
    def _read(report: tuple[Shift, str, object, int]) -> ShiftRead:
        shift, full_name, raw_cash_sales_total, invoice_count = report
        cash_sales_total = Decimal(str(raw_cash_sales_total or 0))
        expected_cash = Decimal(shift.opening_cash) + cash_sales_total
        variance = Decimal(shift.closing_cash) - expected_cash if shift.closing_cash is not None else None
        return ShiftRead(
            id=shift.id,
            user_id=shift.user_id,
            user_full_name=full_name,
            started_at=_as_utc(shift.started_at),
            ended_at=_as_utc(shift.ended_at) if shift.ended_at is not None else None,
            opening_cash=float(Decimal(shift.opening_cash)),
            closing_cash=float(Decimal(shift.closing_cash)) if shift.closing_cash is not None else None,
            cash_sales_total=float(cash_sales_total),
            invoice_count=invoice_count,
            expected_cash=float(expected_cash),
            variance=float(variance) if variance is not None else None,
        )


def _as_utc(value: datetime) -> datetime:
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)
