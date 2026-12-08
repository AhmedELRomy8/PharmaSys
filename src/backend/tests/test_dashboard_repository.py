from datetime import date, timedelta
from decimal import Decimal

import pytest
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.core.clock import pharmacy_day_bounds_utc
from app.models import Base, Medicine, Sale, SaleItem, User
from app.operations_models import InvoiceReturn, InvoiceReturnLine
from app.repositories.dashboard_repository import SQLAlchemyDashboardRepository


def medicine(barcode: str, name: str, stock: int, minimum: int, expiry: date, active: bool = True) -> Medicine:
    return Medicine(
        pharmacy_id="demo-pharmacy",
        barcode=barcode,
        name=name,
        generic_name="",
        dosage="10 mg",
        dosage_form="Tablet",
        package_unit="Box",
        manufacturer="Example Labs",
        unit_price=Decimal("10.00"),
        stock_quantity=stock,
        min_stock=minimum,
        expiry_date=expiry,
        is_active=active,
    )


@pytest.mark.asyncio
async def test_dashboard_counts_only_sellable_stock_and_expiry_alerts() -> None:
    today = date.today()
    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    sessions = async_sessionmaker(engine, expire_on_commit=False)

    async with sessions() as session:
        session.add_all(
            [
                medicine("10001", "Healthy", 12, 3, today + timedelta(days=200)),
                medicine("10002", "Low and expiring", 3, 5, today + timedelta(days=30)),
                medicine("10003", "Expired", 20, 1, today),
                medicine("10004", "Inactive", 50, 1, today + timedelta(days=20), active=False),
            ]
        )
        await session.commit()

        counts = await SQLAlchemyDashboardRepository(session).inventory_counts(
            "demo-pharmacy", today, today + timedelta(days=90)
        )

    await engine.dispose()
    assert counts == (15, 1, 1)

@pytest.mark.asyncio
async def test_daily_ranking_converts_selling_units_and_subtracts_partial_refunds() -> None:
    day = date(2026, 12, 8)
    start, end = pharmacy_day_bounds_utc(day, day)
    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    async with async_sessionmaker(engine, expire_on_commit=False)() as db:
        cashier = User(username="rank-test", full_name="Test", pharmacy_id="demo-pharmacy", password_hash="test", role="STAFF")
        items = [medicine(str(i), name, 5, 0, day + timedelta(days=90)) for i, name in enumerate(["Box A", "Box B"])]
        db.add_all([cashier, *items])
        await db.flush()

        def line(item, qty, unit_factor, pack_factor):
            return SaleItem(medicine_id=item.id, medicine_name=item.name, barcode=item.barcode,
                            quantity=qty, unit_factor=unit_factor, pack_factor=pack_factor, unit_price=1, line_total=qty)

        def invoice(ref, when, *lines):
            return Sale(pharmacy_id=cashier.pharmacy_id, invoice_number=ref, cashier_id=cashier.id, payment_method="CASH",
                        created_at=when, subtotal=10, total=10, tax=0, discount=0, amount_received=10, change_due=0, items=list(lines))

        strips = line(items[0], 4, 10, 30)
        sale = invoice("today", start, strips, line(items[0], 5, 1, 30), line(items[1], 1, 1, 1))
        db.add_all([sale, invoice("tomorrow", end, line(items[0], 100, 1, 1)),
                    invoice("yesterday", start - timedelta(seconds=1), line(items[1], 100, 1, 1))])
        await db.flush()
        for i in range(2):
            refund = InvoiceReturn(request_id=str(i), fingerprint=str(i), pharmacy_id=cashier.pharmacy_id, user_id=cashier.id,
                                   sale_id=sale.id, method="CASH", total=1, net=1, cost_recovered=0, reason="test")
            db.add(refund)
            await db.flush()
            db.add(InvoiceReturnLine(return_id=refund.id, sale_item_id=strips.id, quantity=1, counter_quantity=0, amount=1))
        await db.flush()
        repo = SQLAlchemyDashboardRepository(db)
        ranked = await repo.top_medicines(cashier.pharmacy_id, day)
        assert [row[1] for row in ranked] == ["Box B", "Box A"]
        assert [row[2] for row in ranked] == pytest.approx([1, 25 / 30])
        assert await repo.top_medicines("other-pharmacy", day) == []
    await engine.dispose()
