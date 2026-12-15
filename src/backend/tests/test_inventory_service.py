from datetime import date, timedelta
from decimal import Decimal

import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app import operations_models  # noqa: F401 - register tables referenced by Sale
from app.core.clock import pharmacy_today
from app.core.errors import DomainError
from app.models import Base, Medicine, Sale, SaleItem, User
from app.repositories.medicine_repository import SQLAlchemyMedicineRepository
from app.schemas import MedicineCreate, MedicineUpdate
from app.services.medicine_service import MedicineService


class MemoryMedicineRepository:
    def __init__(self) -> None:
        self.items: list[Medicine] = []

    async def add(self, medicine: Medicine) -> Medicine:
        medicine.id = len(self.items) + 1
        self.items.append(medicine)
        return medicine

    async def list_for_pharmacy(self, pharmacy_id: str, search: str | None = None) -> list[Medicine]:
        return [item for item in self.items if item.pharmacy_id == pharmacy_id and item.is_active]

    async def by_id(self, medicine_id: int, pharmacy_id: str) -> Medicine | None:
        return next(
            (item for item in self.items if item.id == medicine_id and item.pharmacy_id == pharmacy_id and item.is_active),
            None,
        )

    async def save(self, medicine: Medicine) -> Medicine:
        return medicine


def admin_user() -> User:
    return User(
        id=3,
        pharmacy_id="demo-pharmacy",
        username="admin",
        full_name="Demo Admin",
        password_hash="unused",
        role="ADMIN",
        is_active=True,
    )


def medicine_details(expiry: date, unit_cost: Decimal | None = None) -> MedicineCreate:
    return MedicineCreate(
        barcode="123456789",
        name="Sample medicine",
        generic_name="Sample generic",
        dosage="10 mg",
        dosage_form="Tablet",
        package_unit="Box of 10",
        manufacturer="Example Labs",
        unit_price=Decimal("25.50"),
        unit_cost=unit_cost,
        stock_quantity=12,
        min_stock=3,
        expiry_date=expiry,
    )


def sample_medicine() -> Medicine:
    return Medicine(
        id=1,
        pharmacy_id="demo-pharmacy",
        is_active=True,
        **medicine_details(date.today() + timedelta(days=120)).model_dump(),
    )


@pytest.mark.asyncio
async def test_inventory_table_counts_filtering_and_global_sort():
    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    today = pharmacy_today()

    def product(code, name, quantity, price, days, **values):
        return Medicine(
            pharmacy_id=values.pop("pharmacy_id", "local"), barcode=code, name=name,
            manufacturer="Lab_A", generic_name="Sample", unit_price=price,
            expiry_date=today + timedelta(days=days) if days is not None else None,
            stock_quantity=quantity, min_stock=2, **values,
        )

    async with async_sessionmaker(engine)() as session:
        session.add_all([
            product("101", "A · جيم", 0, 0, None),
            product("102", "B · باء", 2, 90, 90),
            product("103", "C · ألف", 2, 20, 91, loose_units=1, pieces_per_strip=10),
            product("104", "D", 0, 5, 10, loose_units=1, pieces_per_strip=10),
            product("105", "E", 0, 10, 20),
            product("106", "F", 1, 15, 0),
            product("107", "G", 1, 20, 10, pharmacy_id="other"),
            product("108", "H", 1, 20, 10, is_active=False),
        ])
        await session.commit()
        repository = SQLAlchemyMedicineRepository(session)

        async def page(view="all", field="all", search="", sort="default", offset=0, limit=100):
            summary, counts, items = await repository.inventory_page(
                "local", search, view, offset, limit, field, sort
            )
            assert summary["total"] == 6 and summary["today"] == today
            return counts, [m.barcode for m in items]

        counts, codes = await page()
        assert (counts["all"], counts["low"], counts["out"], counts["expiring"]) == (6, 2, 2, 2)
        assert codes[-2:] == ["101", "105"]
        assert (await page("low"))[1] == ["102", "104"]
        assert (await page("expiring", sort="expiry"))[1] == ["104", "102"]
        assert (await page("out", "barcode", "105"))[1] == ["105"]
        assert (await page(field="name", search="باء"))[1] == ["102"]
        assert (await page(field="ingredient", search="sample"))[0] == counts
        assert (await page(field="company", search="_A"))[0] == counts
        assert (await page(field="company", search="%"))[0]["all"] == 0
        assert (await page(field="barcode", search="101"))[0]["low"] == 0
        assert (await page(search=" · ", sort="name_ar"))[1] == ["103", "102", "101"]
        assert (await page(sort="name"))[1][0] == "101"
        assert (await page(sort="stock", offset=2, limit=1))[1] == ["104"]
        assert (await page(sort="price", offset=4, limit=2))[1] == ["102", "101"]
        assert (await page(sort="expiry"))[1][-1] == "101"
        assert "inactive" not in counts
        with pytest.raises(DomainError) as denied:
            await page("inactive")
        assert denied.value.status_code == 403
        _, counts, stopped = await repository.inventory_page(
            "local", "", "inactive", 0, 10, include_inactive=True
        )
        assert counts["inactive"] == 1 and [m.barcode for m in stopped] == ["108"]
    await engine.dispose()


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
async def test_create_medicine_keeps_optional_unit_cost() -> None:
    repository = MemoryMedicineRepository()
    result = await MedicineService(repository).create(
        admin_user(),
        medicine_details(date.today() + timedelta(days=120), Decimal("17.25")),
    )

    assert result.unit_cost == Decimal("17.25")


@pytest.mark.asyncio
async def test_create_medicine_assigns_internal_barcode_when_blank() -> None:
    repository = MemoryMedicineRepository()
    details = MedicineCreate.model_validate(
        {
            **medicine_details(date.today() + timedelta(days=120)).model_dump(),
            "barcode": None,
        }
    )

    result = await MedicineService(repository).create(admin_user(), details)

    assert result.barcode.startswith("PS")
    assert len(result.barcode) == 18
    assert result.barcode.isascii()


@pytest.mark.asyncio
async def test_create_medicine_trims_manual_barcode() -> None:
    repository = MemoryMedicineRepository()
    details = medicine_details(date.today() + timedelta(days=120)).model_copy(update={"barcode": "  123456789  "})

    result = await MedicineService(repository).create(admin_user(), details)

    assert result.barcode == "123456789"


@pytest.mark.asyncio
async def test_create_medicine_rejects_expiry_today() -> None:
    repository = MemoryMedicineRepository()

    with pytest.raises(DomainError) as error:
        await MedicineService(repository).create(admin_user(), medicine_details(date.today()))

    assert error.value.status_code == 422
    assert repository.items == []


@pytest.mark.asyncio
async def test_update_medicine_changes_price_dosage_and_stock_threshold() -> None:
    medicine = sample_medicine()
    repository = MemoryMedicineRepository()
    repository.items.append(medicine)

    updated = await MedicineService(repository).update(
        admin_user(),
        medicine.id,
        MedicineUpdate(unit_price=Decimal("31.25"), dosage="20 mg", min_stock=9),
    )

    assert updated.unit_price == Decimal("31.25")
    assert updated.dosage == "20 mg"
    assert updated.min_stock == 9


@pytest.mark.asyncio
async def test_update_can_clear_an_unknown_or_outdated_unit_cost() -> None:
    medicine = sample_medicine()
    medicine.unit_cost = Decimal("17.25")
    repository = MemoryMedicineRepository()
    repository.items.append(medicine)

    updated = await MedicineService(repository).update(
        admin_user(),
        medicine.id,
        MedicineUpdate(unit_cost=None),
    )

    assert updated.unit_cost is None


@pytest.mark.asyncio
async def test_update_rejects_an_expiry_date_that_is_not_in_the_future() -> None:
    medicine = sample_medicine()
    repository = MemoryMedicineRepository()
    repository.items.append(medicine)

    with pytest.raises(DomainError) as error:
        await MedicineService(repository).update(admin_user(), medicine.id, MedicineUpdate(expiry_date=date.today()))

    assert error.value.status_code == 422
    assert medicine.expiry_date > date.today()


@pytest.mark.asyncio
async def test_update_and_discontinue_are_scoped_to_the_signed_in_pharmacy() -> None:
    medicine = sample_medicine()
    medicine.pharmacy_id = "another-pharmacy"
    repository = MemoryMedicineRepository()
    repository.items.append(medicine)

    with pytest.raises(DomainError) as error:
        await MedicineService(repository).update(admin_user(), medicine.id, MedicineUpdate(name="Changed name"))

    assert error.value.status_code == 404


@pytest.mark.asyncio
async def test_discontinue_soft_deletes_medicine_from_the_active_catalog() -> None:
    medicine = sample_medicine()
    repository = MemoryMedicineRepository()
    repository.items.append(medicine)

    discontinued = await MedicineService(repository).deactivate(admin_user(), medicine.id)
    active_items = await repository.list_for_pharmacy("demo-pharmacy")

    assert discontinued.is_active is False
    assert active_items == []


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


@pytest.mark.asyncio
async def test_discontinue_preserves_existing_invoice_items() -> None:
    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    sessions = async_sessionmaker(engine, expire_on_commit=False)

    async with sessions() as session:
        user = admin_user()
        medicine = sample_medicine()
        session.add_all([user, medicine])
        await session.flush()
        sale = Sale(
            pharmacy_id=user.pharmacy_id,
            invoice_number="INV-HISTORY-00001",
            cashier_id=user.id,
            payment_method="CASH",
            subtotal=Decimal("25.50"),
            tax=Decimal("0.00"),
            discount=Decimal("0.00"),
            total=Decimal("25.50"),
            amount_received=Decimal("30.00"),
            change_due=Decimal("4.50"),
            items=[
                SaleItem(
                    medicine_id=medicine.id,
                    medicine_name=medicine.name,
                    barcode=medicine.barcode,
                    unit_price=medicine.unit_price,
                    quantity=1,
                    line_total=medicine.unit_price,
                )
            ],
        )
        session.add(sale)
        await session.commit()

        await MedicineService(SQLAlchemyMedicineRepository(session)).deactivate(user, medicine.id)
        active_items = await SQLAlchemyMedicineRepository(session).list_for_pharmacy(user.pharmacy_id)
        historical_items = await session.scalar(select(func.count(SaleItem.id)))

    await engine.dispose()
    assert active_items == []
    assert historical_items == 1
