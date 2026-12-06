from datetime import date, datetime, timezone
from decimal import Decimal

import pytest
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.core.clock import PHARMACY_TIME_ZONE, pharmacy_day_bounds_utc
from app.models import Base, Sale, User
from app.repositories.sale_repository import SQLAlchemySaleRepository


def sale(invoice_number: str, created_at: datetime) -> Sale:
    return Sale(
        pharmacy_id="demo-pharmacy",
        invoice_number=invoice_number,
        cashier_id=1,
        payment_method="CASH",
        subtotal=Decimal("10.00"),
        tax=Decimal("0.00"),
        discount=Decimal("0.00"),
        total=Decimal("10.00"),
        amount_received=Decimal("10.00"),
        change_due=Decimal("0.00"),
        created_at=created_at,
    )


def test_pharmacy_day_bounds_follow_cairo_dst() -> None:
    winter_start, winter_end = pharmacy_day_bounds_utc(date(2026, 1, 15), date(2026, 1, 15))
    summer_start, summer_end = pharmacy_day_bounds_utc(date(2026, 7, 15), date(2026, 7, 15))

    assert winter_start == datetime(2026, 1, 14, 22, tzinfo=timezone.utc)
    assert winter_end == datetime(2026, 1, 15, 22, tzinfo=timezone.utc)
    assert summer_start == datetime(2026, 7, 14, 21, tzinfo=timezone.utc)
    assert summer_end == datetime(2026, 7, 15, 21, tzinfo=timezone.utc)


@pytest.mark.asyncio
async def test_daily_sales_totals_use_the_cairo_local_day() -> None:
    report_day = date(2026, 1, 15)
    previous_day_late = datetime(2026, 1, 14, 23, 30, tzinfo=PHARMACY_TIME_ZONE).astimezone(timezone.utc)
    report_day_early = datetime(2026, 1, 15, 0, 30, tzinfo=PHARMACY_TIME_ZONE).astimezone(timezone.utc)
    report_day_late = datetime(2026, 1, 15, 23, 30, tzinfo=PHARMACY_TIME_ZONE).astimezone(timezone.utc)
    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)

    sessions = async_sessionmaker(engine, expire_on_commit=False)
    async with sessions() as session:
        session.add(
            User(
                id=1,
                pharmacy_id="demo-pharmacy",
                email="cashier@example.test",
                full_name="Demo Cashier",
                password_hash="unused",
                role="STAFF",
                is_active=True,
            )
        )
        session.add_all(
            [
                sale("INV-LOCAL-PREVIOUS", previous_day_late),
                sale("INV-LOCAL-EARLY", report_day_early),
                sale("INV-LOCAL-LATE", report_day_late),
            ]
        )
        await session.commit()

        total, count = await SQLAlchemySaleRepository(session).totals_for_day(
            "demo-pharmacy",
            report_day,
            report_day,
        )

    await engine.dispose()
    assert total == Decimal("20.00")
    assert count == 2
