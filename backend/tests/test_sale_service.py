from datetime import date, datetime, timedelta, timezone
from decimal import Decimal

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.core.errors import DomainError
from app.models import Base, Medicine, Sale, SaleItem, User
from app.repositories.sale_repository import SQLAlchemySaleRepository
from app.schemas import SaleCreate, SaleLineCreate
from app.services.sale_service import SaleService


class FakeMedicines:
    def __init__(self, medicines: list[Medicine]) -> None:
        self.items = {medicine.id: medicine for medicine in medicines}

    async def by_id(self, medicine_id: int, pharmacy_id: str) -> Medicine | None:
        medicine = self.items.get(medicine_id)
        if medicine and medicine.pharmacy_id == pharmacy_id and medicine.is_active:
            return medicine
        return None

    async def list_for_pharmacy(self, pharmacy_id: str, search: str | None = None) -> list[Medicine]:
        return list(self.items.values())


class FakeSales:
    def __init__(self) -> None:
        self.created: Sale | None = None
        self.quantities: list[tuple[int, int]] = []

    async def create_atomic(
        self,
        sale: Sale,
        quantities: list[tuple[int, int]],
        pharmacy_id: str,
        sold_on: date,
    ) -> Sale:
        self.created = sale
        self.quantities = quantities
        sale.id = 42
        sale.invoice_number = "INV-" + str(sold_on.year) + "-00042"
        return sale

    async def recent_for_pharmacy(self, pharmacy_id: str, limit: int = 6) -> list[Sale]:
        return []

    async def totals_for_day(self, pharmacy_id: str, start: date, end: date) -> tuple[Decimal, int]:
        return Decimal("0.00"), 0


def sample_user(role: str = "STAFF") -> User:
    return User(
        id=7,
        pharmacy_id="demo-pharmacy",
        email="cashier@pharmasys.app",
        full_name="Omar Khaled",
        password_hash="unused-in-this-test",
        role=role,
        is_active=True,
    )


def sample_medicine(
    *,
    stock: int = 8,
    expiry_date: date | None = None,
) -> Medicine:
    return Medicine(
        id=11,
        pharmacy_id="demo-pharmacy",
        barcode="6229988776655",
        name="Cataflam",
        generic_name="Diclofenac potassium",
        dosage="50 mg",
        dosage_form="Tablet",
        package_unit="Box of 20",
        manufacturer="Novartis",
        unit_price=Decimal("42.00"),
        stock_quantity=stock,
        min_stock=2,
        expiry_date=expiry_date or date.today() + timedelta(days=365),
        is_active=True,
    )


def sale_request(
    quantity: int,
    *,
    payment_method: str = "CASH",
    amount_received: str = "100.00",
    discount: str = "0.00",
) -> SaleCreate:
    return SaleCreate(
        items=[SaleLineCreate(medicine_id=11, quantity=quantity)],
        payment_method=payment_method,
        amount_received=Decimal(amount_received),
        discount=Decimal(discount),
    )


@pytest.mark.asyncio
async def test_checkout_totals_cash_change_and_stock_quantities() -> None:
    medicine = sample_medicine()
    sales = FakeSales()
    service = SaleService(FakeMedicines([medicine]), sales)

    result = await service.checkout(
        sample_user(),
        sale_request(2),
    )

    assert result.total == Decimal("84.00")
    assert result.change_due == Decimal("16.00")
    assert result.items[0].line_total == Decimal("84.00")
    assert sales.quantities == [(11, 2)]


@pytest.mark.asyncio
async def test_checkout_keeps_unit_cost_snapshot_for_margin_reports() -> None:
    medicine = sample_medicine()
    medicine.unit_cost = Decimal("27.50")
    sales = FakeSales()
    service = SaleService(FakeMedicines([medicine]), sales)

    result = await service.checkout(sample_user(), sale_request(2))

    assert result.items[0].unit_cost == Decimal("27.50")
    assert result.items[0].unit_price == Decimal("42.00")


@pytest.mark.asyncio
async def test_staff_cannot_apply_admin_discount() -> None:
    service = SaleService(FakeMedicines([sample_medicine()]), FakeSales())

    with pytest.raises(DomainError) as error:
        await service.checkout(
            sample_user("STAFF"),
            sale_request(1, amount_received="50.00", discount="5.00"),
        )

    assert error.value.status_code == 403


@pytest.mark.asyncio
async def test_expired_medicine_is_blocked_before_payment() -> None:
    expired = sample_medicine(expiry_date=date.today())
    service = SaleService(FakeMedicines([expired]), FakeSales())

    with pytest.raises(DomainError) as error:
        await service.checkout(
            sample_user(),
            sale_request(1, amount_received="50.00"),
        )

    assert error.value.status_code == 409
    assert "expired" in error.value.detail.lower()


@pytest.mark.asyncio
async def test_cash_shortfall_is_rejected() -> None:
    service = SaleService(FakeMedicines([sample_medicine()]), FakeSales())

    with pytest.raises(DomainError) as error:
        await service.checkout(
            sample_user(),
            sale_request(1, amount_received="41.99"),
        )

    assert error.value.status_code == 422


@pytest.mark.asyncio
async def test_repository_decrements_stock_and_persists_invoice_atomically() -> None:
    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    sessions = async_sessionmaker(engine, expire_on_commit=False)

    async with sessions() as session:
        user = sample_user()
        medicine = sample_medicine(stock=8)
        session.add_all([user, medicine])
        await session.commit()
        medicine_id = medicine.id

        item = SaleItem(
            medicine_id=medicine_id,
            medicine_name=medicine.name,
            barcode=medicine.barcode,
            unit_price=medicine.unit_price,
            quantity=2,
            line_total=Decimal("84.00"),
        )
        sale = Sale(
            pharmacy_id=user.pharmacy_id,
            invoice_number="TEMP",
            cashier_id=user.id,
            payment_method="CASH",
            subtotal=Decimal("84.00"),
            tax=Decimal("0.00"),
            discount=Decimal("0.00"),
            total=Decimal("84.00"),
            amount_received=Decimal("100.00"),
            change_due=Decimal("16.00"),
            created_at=datetime.now(timezone.utc),
            items=[item],
        )

        saved = await SQLAlchemySaleRepository(session).create_atomic(
            sale,
            [(medicine_id, 2)],
            user.pharmacy_id,
            date.today(),
        )
        stock = await session.scalar(select(Medicine.stock_quantity).where(Medicine.id == medicine_id))

    await engine.dispose()
    assert saved.invoice_number.startswith("INV-")
    assert stock == 6


@pytest.mark.asyncio
async def test_repository_rolls_back_if_stock_changed() -> None:
    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    sessions = async_sessionmaker(engine, expire_on_commit=False)

    async with sessions() as session:
        user = sample_user()
        medicine = sample_medicine(stock=1)
        session.add_all([user, medicine])
        await session.commit()
        medicine_id = medicine.id
        item = SaleItem(
            medicine_id=medicine_id,
            medicine_name=medicine.name,
            barcode=medicine.barcode,
            unit_price=medicine.unit_price,
            quantity=2,
            line_total=Decimal("84.00"),
        )
        sale = Sale(
            pharmacy_id=user.pharmacy_id,
            invoice_number="TEMP",
            cashier_id=user.id,
            payment_method="CASH",
            subtotal=Decimal("84.00"),
            tax=Decimal("0.00"),
            discount=Decimal("0.00"),
            total=Decimal("84.00"),
            amount_received=Decimal("100.00"),
            change_due=Decimal("16.00"),
            created_at=datetime.now(timezone.utc),
            items=[item],
        )

        with pytest.raises(DomainError) as error:
            await SQLAlchemySaleRepository(session).create_atomic(
                sale,
                [(medicine_id, 2)],
                user.pharmacy_id,
                date.today(),
            )
        stock = await session.scalar(select(Medicine.stock_quantity).where(Medicine.id == medicine_id))
        sales_count = await session.scalar(select(Sale.id))

    await engine.dispose()
    assert error.value.status_code == 409
    assert stock == 1
    assert sales_count is None
