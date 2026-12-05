from datetime import date, timedelta
from decimal import Decimal

import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.core.errors import DomainError
from app.models import Base, Medicine, User
from app.repositories.medicine_repository import SQLAlchemyMedicineRepository
from app.schemas import MedicineCreate
from app.services.medicine_service import MedicineService


class MemoryMedicineRepository:
    def __init__(self) -> None:
        self.items: list[Medicine] = []

    async def add(self, medicine: Medicine) -> Medicine:
        medicine.id = len(self.items) + 1
        self.items.append(medicine)
        return medicine

    async def list_for_pharmacy(self, pharmacy_id: str, search: str | None = None) -> list[Medicine]:
        return self.items

    async def by_id(self, medicine_id: int, pharmacy_id: str) -> Medicine | None:
        return next((item for item in self.items if item.id == medicine_id), None)


def admin_user() -> User:
    return User(
        id=3,
        pharmacy_id="demo-pharmacy",
        email="admin@example.test",
        full_name="Demo Admin",
        password_hash="unused",
        role="ADMIN",
        is_active=True,
    )


def medicine_details(expiry: date) -> MedicineCreate:
    return MedicineCreate(
        barcode="123456789",
        name="Sample medicine",
        generic_name="Sample generic",
        dosage="10 mg",
        dosage_form="Tablet",
        package_unit="Box of 10",
        manufacturer="Example Labs",
        unit_price=Decimal("25.50"),
        stock_quantity=12,
        min_stock=3,
        expiry_date=expiry,
    )


@pytest.mark.asyncio
async def test_create_medicine_assigns_the_signed_in_pharmacy() -> None:
    repository = MemoryMedicineRepository()
    result = await MedicineService(repository).create(
        admin_user(),
        medicine_details(date.today() + timedelta(days=120)),
    )

    assert result.id == 1
    assert result.pharmacy_id == "demo-pharmacy"
    assert result.stock_quantity == 12
    assert result.unit_price == Decimal("25.50")


@pytest.mark.asyncio
async def test_create_medicine_rejects_expiry_today() -> None:
    repository = MemoryMedicineRepository()

    with pytest.raises(DomainError) as error:
        await MedicineService(repository).create(admin_user(), medicine_details(date.today()))

    assert error.value.status_code == 422
    assert repository.items == []


@pytest.mark.asyncio
async def test_duplicate_barcode_rolls_back_and_returns_conflict() -> None:
    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    sessions = async_sessionmaker(engine, expire_on_commit=False)

    async with sessions() as session:
        repository = SQLAlchemyMedicineRepository(session)
        details = medicine_details(date.today() + timedelta(days=90))
        first = Medicine(pharmacy_id="demo-pharmacy", **details.model_dump())
        second = Medicine(pharmacy_id="demo-pharmacy", **details.model_dump())
        await repository.add(first)

        with pytest.raises(DomainError) as error:
            await repository.add(second)
        count = await session.scalar(select(func.count(Medicine.id)))

    await engine.dispose()
    assert error.value.status_code == 409
    assert count == 1
