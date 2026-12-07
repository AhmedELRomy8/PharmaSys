import csv
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal
from io import StringIO

import pytest
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.core.errors import DomainError
from app.models import Base, Medicine, Sale, SaleItem, User
from app.repositories.report_repository import SQLAlchemyReportingRepository
from app.services.report_service import REPORT_TIMEZONE, SalesReportService, sales_report_csv


class EmptyReportingRepository:
    async def iter_refunds(self, pharmacy_id, start_at, end_at):
        for row in []:
            yield row

    async def iter_sale_rows(self, pharmacy_id, start_at, end_at):
        if False:
            yield None


def user(role: str = "ADMIN") -> User:
    return User(
        id=1,
        pharmacy_id="demo-pharmacy",
        username="admin",
        full_name="Demo Admin",
        password_hash="unused",
        role=role,
        is_active=True,
    )


def sale(
    *,
    invoice_number: str,
    created_at: datetime,
    pharmacy_id: str,
    cashier_id: int,
    payment_method: str,
    subtotal: str,
    tax: str,
    discount: str,
    total: str,
    unit_cost: str | None,
    quantity: int = 1,
) -> Sale:
    subtotal_value = Decimal(subtotal)
    total_value = Decimal(total)
    return Sale(
        pharmacy_id=pharmacy_id,
        invoice_number=invoice_number,
        cashier_id=cashier_id,
        payment_method=payment_method,
        subtotal=subtotal_value,
        tax=Decimal(tax),
        discount=Decimal(discount),
        total=total_value,
        amount_received=total_value,
        change_due=Decimal("0.00"),
        created_at=created_at,
        items=[
            SaleItem(
                medicine_id=1,
                medicine_name="Sample medicine",
                barcode="123456789",
                unit_price=subtotal_value / quantity,
                quantity=quantity,
                line_total=subtotal_value,
                unit_cost=Decimal(unit_cost) if unit_cost is not None else None,
            )
        ],
    )


@pytest.mark.asyncio
@pytest.mark.parametrize(("today", "weekly_totals"), [
    (date(2025, 1, 7), [180.0]),  # Monday and Tuesday
    (date(2025, 1, 6), [100.0, 80.0]),  # Sunday and Monday
])
async def test_report_aggregates_local_days_cost_coverage_and_pharmacy_scope(today, weekly_totals) -> None:
    yesterday = today - timedelta(days=1)
    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)

    sessions = async_sessionmaker(engine, expire_on_commit=False)
    async with sessions() as session:
        admin = user()
        cashier = User(
            id=2,
            pharmacy_id="other-pharmacy",
            username="other",
            full_name="Other User",
            password_hash="unused",
            role="STAFF",
            is_active=True,
        )
        medicine = Medicine(
            id=1,
            pharmacy_id=admin.pharmacy_id,
            barcode="123456789",
            name="Sample medicine",
            unit_price=Decimal("100.00"),
            unit_cost=Decimal("30.00"),
            stock_quantity=10,
            min_stock=1,
            expiry_date=today + timedelta(days=30),
        )
        local_yesterday_late = datetime.combine(yesterday, time(23, 30), tzinfo=REPORT_TIMEZONE)
        local_today_early = datetime.combine(today, time(0, 30), tzinfo=REPORT_TIMEZONE)
        local_today_noon = datetime.combine(today, time(12, 0), tzinfo=REPORT_TIMEZONE)
        sales = [
            sale(
                invoice_number="INV-REPORT-1",
                created_at=local_yesterday_late.astimezone(timezone.utc),
                pharmacy_id=admin.pharmacy_id,
                cashier_id=admin.id,
                payment_method="CASH",
                subtotal="100.00",
                tax="0.00",
                discount="0.00",
                total="100.00",
                unit_cost="30.00",
                quantity=2,
            ),
            sale(
                invoice_number="INV-REPORT-2",
                created_at=local_today_early.astimezone(timezone.utc),
                pharmacy_id=admin.pharmacy_id,
                cashier_id=admin.id,
                payment_method="CARD",
                subtotal="50.00",
                tax="10.00",
                discount="5.00",
                total="55.00",
                unit_cost=None,
            ),
            sale(
                invoice_number="INV-REPORT-3",
                created_at=local_today_noon.astimezone(timezone.utc),
                pharmacy_id=admin.pharmacy_id,
                cashier_id=admin.id,
                payment_method="CASH",
                subtotal="25.00",
                tax="0.00",
                discount="0.00",
                total="25.00",
                unit_cost="10.00",
            ),
            sale(
                invoice_number="INV-OTHER-PHARMACY",
                created_at=local_today_noon.astimezone(timezone.utc),
                pharmacy_id="other-pharmacy",
                cashier_id=cashier.id,
                payment_method="CASH",
                subtotal="999.00",
                tax="0.00",
                discount="0.00",
                total="999.00",
                unit_cost="1.00",
            ),
        ]
        session.add_all([admin, cashier, medicine, *sales])
        await session.commit()

        report = await SalesReportService(SQLAlchemyReportingRepository(session)).generate(
            admin,
            yesterday,
            today,
        )

    await engine.dispose()
    assert report.timezone_name == "Africa/Cairo"
    assert report.total_revenue == 180.0
    assert report.invoice_count == 3
    assert report.average_invoice == 60.0
    assert report.cash_revenue == 125.0
    assert report.card_revenue == 55.0
    assert report.gross_profit == 55.0
    assert report.costed_invoice_count == 2
    assert report.uncosted_invoice_count == 1
    assert report.profit_coverage_percent == 66.67
    assert report.daily[0].report_date == yesterday
    assert report.daily[0].total_revenue == 100.0
    assert report.daily[1].report_date == today
    assert report.daily[1].total_revenue == 80.0
    assert report.daily[1].uncosted_invoice_count == 1
    assert [week.total_revenue for week in report.weekly] == weekly_totals
    assert all(week.is_partial for week in report.weekly)

    rows = list(csv.DictReader(StringIO(sales_report_csv(report))))
    assert [row["period_type"] for row in rows] == ["summary", "daily", "daily"] + ["weekly"] * len(weekly_totals)
    assert rows[0]["gross_profit_egp"] == "55.00"
    assert rows[0]["uncosted_invoice_count"] == "1"


@pytest.mark.asyncio
async def test_report_rejects_staff_future_dates_and_oversized_ranges() -> None:
    service = SalesReportService(EmptyReportingRepository())
    today = datetime.now(REPORT_TIMEZONE).date()

    with pytest.raises(DomainError) as staff_error:
        await service.generate(user("STAFF"), today, today)
    assert staff_error.value.status_code == 403

    with pytest.raises(DomainError) as future_error:
        await service.generate(user(), today, today + timedelta(days=1))
    assert future_error.value.status_code == 422

    with pytest.raises(DomainError) as range_error:
        await service.generate(user(), today - timedelta(days=366), today)
    assert range_error.value.status_code == 422

    with pytest.raises(DomainError) as reversed_error:
        await service.generate(user(), today, today - timedelta(days=1))
    assert reversed_error.value.status_code == 422


@pytest.mark.asyncio
async def test_empty_report_has_zero_revenue_and_unknown_profit() -> None:
    today = datetime.now(REPORT_TIMEZONE).date()
    report = await SalesReportService(EmptyReportingRepository()).generate(user(), today, today)

    assert report.total_revenue == 0
    assert report.invoice_count == 0
    assert report.gross_profit is None
    assert report.profit_coverage_percent == 0
    assert len(report.daily) == 1
    assert report.daily[0].report_date == today
    assert report.daily[0].gross_profit is None
