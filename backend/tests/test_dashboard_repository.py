from datetime import date, timedelta
from decimal import Decimal

import pytest
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.models import Base, Medicine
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
