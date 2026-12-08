from datetime import datetime, timedelta, timezone
from decimal import Decimal

import pytest
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.core.errors import DomainError
from app.models import Base, Sale, Shift, User
from app.repositories.shift_repository import SQLAlchemyShiftRepository
from app.services.shift_service import ShiftService


class MemoryShifts:
    def __init__(self, shifts: list[Shift], sales: dict[int, tuple[Decimal, int]] | None = None) -> None:
        self.shifts = shifts
        self.sales = sales or {}

    async def active_for_user(self, pharmacy_id: str, user_id: int) -> Shift | None:
        return next(
            (
                shift
                for shift in self.shifts
                if shift.pharmacy_id == pharmacy_id and shift.user_id == user_id and shift.ended_at is None
            ),
            None,
        )

    async def by_id(self, shift_id: int) -> Shift | None:
        return next((shift for shift in self.shifts if shift.id == shift_id), None)

    async def add(self, shift: Shift) -> Shift:
        shift.id = max((item.id for item in self.shifts), default=0) + 1
        self.shifts.append(shift)
        return shift

    async def close_open(self, shift: Shift, ended_at: datetime, closing_cash: Decimal) -> Shift:
        if shift.ended_at is not None:
            raise DomainError(409, "This shift has already ended.")
        shift.ended_at = ended_at
        shift.closing_cash = closing_cash
        return shift

    async def detail_for_shift(self, shift_id: int, pharmacy_id: str):
        shift = await self.by_id(shift_id)
        if shift is None or shift.pharmacy_id != pharmacy_id:
            return None
        cash, count = self.sales.get(shift_id, (Decimal("0.00"), 0))
        return shift, f"Member {shift.user_id}", cash, count

    async def list_for_pharmacy(self, pharmacy_id: str, limit: int = 100):
        reports = []
        for shift in self.shifts:
            if shift.pharmacy_id == pharmacy_id:
                reports.append(await self.detail_for_shift(shift.id, pharmacy_id))
        return reports[:limit]


def sample_user(user_id: int = 1, *, role: str = "STAFF", pharmacy_id: str = "demo-pharmacy") -> User:
    return User(
        id=user_id,
        pharmacy_id=pharmacy_id,
        username=f"member{user_id}",
        full_name=f"Member {user_id}",
        password_hash="unused",
        role=role,
        is_active=True,
    )


def sample_shift(shift_id: int, *, user_id: int = 1, pharmacy_id: str = "demo-pharmacy") -> Shift:
    return Shift(
        id=shift_id,
        pharmacy_id=pharmacy_id,
        user_id=user_id,
        started_at=datetime.now(timezone.utc) - timedelta(hours=3),
        opening_cash=Decimal("200.00"),
    )


@pytest.mark.asyncio
async def test_staff_can_start_one_shift_with_opening_cash() -> None:
    user = sample_user()
    repository = MemoryShifts([])

    started = await ShiftService(repository).start(user, Decimal("250.00"))

    assert started.user_id == user.id
    assert started.opening_cash == Decimal("250.00")
    assert started.ended_at is None
    assert started.expected_cash == Decimal("250.00")


@pytest.mark.asyncio
async def test_second_open_shift_is_rejected() -> None:
    user = sample_user()
    active = sample_shift(1)

    with pytest.raises(DomainError) as error:
        await ShiftService(MemoryShifts([active])).start(user, Decimal("0.00"))

    assert error.value.status_code == 409


@pytest.mark.asyncio
async def test_ending_shift_reconciles_cash_against_opening_float_and_cash_sales() -> None:
    user = sample_user()
    active = sample_shift(1)
    repository = MemoryShifts([active], {1: (Decimal("75.50"), 3)})

    ended = await ShiftService(repository).end(user, active.id, Decimal("280.00"))

    assert ended.ended_at is not None
    assert ended.cash_sales_total == Decimal("75.50")
    assert ended.invoice_count == 3
    assert ended.expected_cash == Decimal("275.50")
    assert ended.variance == Decimal("4.50")


@pytest.mark.asyncio
async def test_staff_cannot_close_another_members_shift() -> None:
    active = sample_shift(1, user_id=1)

    with pytest.raises(DomainError) as error:
        await ShiftService(MemoryShifts([active])).end(sample_user(2), active.id, Decimal("0.00"))

    assert error.value.status_code == 404
    assert active.ended_at is None


@pytest.mark.asyncio
async def test_admin_shift_log_is_limited_to_their_pharmacy() -> None:
    admin = sample_user(role="ADMIN")
    in_pharmacy = sample_shift(1)
    outside = sample_shift(2, user_id=2, pharmacy_id="another-pharmacy")

    rows = await ShiftService(MemoryShifts([in_pharmacy, outside])).list_for_admin(admin)

    assert [row.id for row in rows] == [in_pharmacy.id]


@pytest.mark.asyncio
async def test_repository_counts_only_cash_sales_for_that_users_shift() -> None:
    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    sessions = async_sessionmaker(engine, expire_on_commit=False)

    async with sessions() as session:
        cashier = sample_user()
        other_cashier = sample_user(2)
        started_at = datetime.now(timezone.utc) - timedelta(hours=2)
        shift = Shift(
            pharmacy_id=cashier.pharmacy_id,
            user_id=cashier.id,
            started_at=started_at,
            opening_cash=Decimal("100.00"),
        )
        session.add_all([cashier, other_cashier, shift])
        await session.flush()
        session.add_all(
            [
                Sale(
                    pharmacy_id=cashier.pharmacy_id,
                    invoice_number="INV-CASH",
                    cashier_id=cashier.id,
                    payment_method="CASH",
                    subtotal=Decimal("50.00"),
                    tax=Decimal("0.00"),
                    discount=Decimal("0.00"),
                    total=Decimal("50.00"),
                    amount_received=Decimal("60.00"),
                    change_due=Decimal("10.00"),
                    created_at=datetime.now(timezone.utc),
                ),
                Sale(
                    pharmacy_id=cashier.pharmacy_id,
                    invoice_number="INV-CARD",
                    cashier_id=cashier.id,
                    payment_method="CARD",
                    subtotal=Decimal("80.00"),
                    tax=Decimal("0.00"),
                    discount=Decimal("0.00"),
                    total=Decimal("80.00"),
                    amount_received=Decimal("80.00"),
                    change_due=Decimal("0.00"),
                    created_at=datetime.now(timezone.utc),
                ),
                Sale(
                    pharmacy_id=other_cashier.pharmacy_id,
                    invoice_number="INV-OTHER",
                    cashier_id=other_cashier.id,
                    payment_method="CASH",
                    subtotal=Decimal("99.00"),
                    tax=Decimal("0.00"),
                    discount=Decimal("0.00"),
                    total=Decimal("99.00"),
                    amount_received=Decimal("99.00"),
                    change_due=Decimal("0.00"),
                    created_at=datetime.now(timezone.utc),
                ),
            ]
        )
        await session.commit()

        rows = await SQLAlchemyShiftRepository(session).list_for_pharmacy(cashier.pharmacy_id)

    await engine.dispose()
    assert len(rows) == 1
    assert Decimal(str(rows[0][2])) == Decimal("50.00")
    assert rows[0][3] == 1


@pytest.mark.asyncio
async def test_worked_hours_cover_all_closed_shifts_per_employee() -> None:
    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    async with async_sessionmaker(engine, expire_on_commit=False)() as session:
        first, second = sample_user(1), sample_user(2)
        first.full_name = second.full_name = "Shared name"
        other = sample_user(3, pharmacy_id="another-pharmacy")
        session.add_all([first, second, other])
        start = datetime(2026, 9, 1, 23, 45, tzinfo=timezone.utc)
        for i in range(105):
            night = start + timedelta(days=i)
            session.add(Shift(user_id=first.id, pharmacy_id=first.pharmacy_id,
                              started_at=night, ended_at=night + timedelta(minutes=45)))
        for person in (second, other):
            session.add(Shift(user_id=person.id, pharmacy_id=person.pharmacy_id,
                              started_at=start, ended_at=start + timedelta(hours=4)))
        session.add(Shift(user_id=first.id, pharmacy_id=first.pharmacy_id, started_at=start + timedelta(days=106)))
        await session.commit()
        repo = SQLAlchemyShiftRepository(session)
        rows = await repo.worked_hours(first.pharmacy_id)
        assert [(r.user_id, r.closed_shifts, r.total_seconds) for r in rows] == [(1, 105, 105 * 45 * 60), (2, 1, 14400)]
        assert await repo.worked_hours("empty-pharmacy") == []
    await engine.dispose()
