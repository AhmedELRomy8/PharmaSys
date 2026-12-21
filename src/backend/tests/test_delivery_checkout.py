from datetime import timedelta
from decimal import Decimal
from uuid import uuid4

import pytest
from pydantic import ValidationError
from sqlalchemy import create_engine, func, select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.api.returns import ReturnRequest, Selection, detail, process
from app.api.sales import checkout, original_receipt
from app.core.clock import pharmacy_today
from app.core.config import settings
from app.core.errors import DomainError
from app.db import _add_delivery_fields, _allow_non_stock_sales
from app.models import Base, Medicine, Sale, SaleItem, User
from app.operations_models import Customer
from app.repositories.report_repository import SQLAlchemyReportingRepository
from app.schemas import SaleCreate, SaleLineCreate
from app.services.report_service import SalesReportService
from app.services.treasury import movement_report


def test_existing_sales_keep_their_totals_during_upgrade():
    engine = create_engine("sqlite+pysqlite:///:memory:")
    with engine.begin() as connection:
        connection.exec_driver_sql("CREATE TABLE sales (id INTEGER PRIMARY KEY, total NUMERIC)")
        connection.exec_driver_sql("INSERT INTO sales VALUES (7, 125.5)")
        _add_delivery_fields(connection)
        _add_delivery_fields(connection)
        assert connection.exec_driver_sql(
            "SELECT id, total, delivery_address, delivery_fee FROM sales"
        ).one() == (7, 125.5, None, 0)


def test_manual_price_upgrade_preserves_receipts_and_return_references():
    from sqlalchemy.schema import CreateTable

    with create_engine("sqlite+pysqlite:///:memory:").begin() as db:
        ddl = str(CreateTable(SaleItem.__table__).compile(db))
        db.exec_driver_sql(ddl.replace("medicine_id INTEGER,", "medicine_id INTEGER NOT NULL,"))
        db.exec_driver_sql("""INSERT INTO sale_items
            (id,sale_id,medicine_id,medicine_name,barcode,quantity,unit_price,unit_cost,line_total)
            VALUES (30, 4, 7, 'Product', 'ABC', 2, 25, 18, 50)""")
        db.exec_driver_sql("CREATE TABLE invoice_return_lines (sale_item_id INTEGER REFERENCES sale_items(id))")
        db.exec_driver_sql("INSERT INTO invoice_return_lines VALUES (30)")
        _allow_non_stock_sales(db)
        _allow_non_stock_sales(db)
        assert db.exec_driver_sql("""SELECT sale_id, medicine_id, unit_cost, line_total FROM sale_items
            JOIN invoice_return_lines ON sale_item_id = sale_items.id""").one() == (4, 7, 18, 50)
        assert db.exec_driver_sql("PRAGMA foreign_key_check(invoice_return_lines)").all() == []
        assert db.exec_driver_sql("PRAGMA index_list(sale_items)").all()
        assert not next(c[3] for c in db.exec_driver_sql("PRAGMA table_info(sale_items)") if c[1] == "medicine_id")


@pytest.fixture
async def counter():
    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    try:
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        async with async_sessionmaker(engine, expire_on_commit=False)() as db:
            user = User(username="operator", full_name="Operator", password_hash="unused", role="ADMIN", pharmacy_id="shop")
            customer = Customer(name="Test customer", phone="01000000000", pharmacy_id="shop")
            product = Medicine(name="Test tablets", barcode="TEST", pharmacy_id="shop", unit_price=Decimal("60.00"),
                               stock_quantity=2, strips_per_pack=3, pieces_per_strip=10, min_stock=0,
                               expiry_date=pharmacy_today()+timedelta(days=120))
            db.add_all([user, customer, product])
            await db.commit()
            yield db, user, customer, product
    finally:
        await engine.dispose()


def delivery(product, **changes):
    data = dict(
        checkout_key=uuid4(),
        payment_method="CASH",
        amount_received=50,
        items=[SaleLineCreate(medicine_id=product.id, sale_unit="strip", quantity=1),
               SaleLineCreate(medicine_id=product.id, sale_unit="piece", quantity=3)],
        delivery_address="  Sample street  ", delivery_fee=12, customer_phone="01111111111",
    )
    return SaleCreate(**(data | changes))


@pytest.mark.asyncio
async def test_manual_prices_profit_receipt_and_refund_without_stock(counter):
    db, user, _, product = counter
    manual = dict(sale_unit="cash", cash_price="12.50", quantity=2)
    data = SaleCreate(checkout_key=uuid4(), payment_method="CASH", amount_received=40, discount=5,
                      items=[manual, dict(manual, cash_price=15, quantity=1)])
    sale = await checkout(data, user, db)
    assert (sale.total, sale.change_due) == (35, 5)
    assert (await checkout(data, user, db)).id == sale.id
    receipt = (await original_receipt(sale.id, user, db))["sale"]
    assert [(i.medicine_id, i.medicine_name, i.line_total) for i in receipt.items] == [
        (None, "كاش مني", 25), (None, "كاش مني", 15)]
    today = pharmacy_today()
    reports = SalesReportService(SQLAlchemyReportingRepository(db))
    report = await reports.generate(user, today, today)
    assert (report.gross_profit, report.uncosted_invoice_count) == (35, 0)
    line = (await detail("sales", sale.id, user, db))["lines"][0]
    refund = ReturnRequest(request_id=uuid4(), expected_total="21.88",
                           lines=[Selection(line_id=line["id"], quantity=2, counter_quantity=1)])
    with pytest.raises(DomainError):
        await process("sales", sale.id, "preview", refund, user, db)
    refund.lines[0].counter_quantity = 0
    voucher = await process("sales", sale.id, "post", refund, user, db)
    assert voucher["lines"][0]["non_stock"] is True
    assert (await reports.generate(user, today, today)).gross_profit == 13.12
    assert (await movement_report(db, "shop", today, today))["closing"] == Decimal("13.12")
    assert await db.scalar(select(func.count(Medicine.id))) == 1
    assert (product.stock_quantity, product.loose_units) == (2, 0)


@pytest.mark.asyncio
async def test_cash_profit_in_partially_costed_invoice_and_split_refunds(counter):
    db, user, _, product = counter
    data = SaleCreate(payment_method="CASH", amount_received=100, discount=5, items=[
        dict(medicine_id=product.id, sale_unit="strip", quantity=1),
        dict(sale_unit="cash", cash_price=10, quantity=2),
        dict(sale_unit="cash", cash_price=5, quantity=1),
    ])
    sale = await checkout(data, user, db)
    assert sale.total == 40
    reports = SalesReportService(SQLAlchemyReportingRepository(db))
    today = pharmacy_today()
    report = await reports.generate(user, today, today)
    assert (report.uncosted_invoice_count, report.gross_profit) == (1, 22.22)
    assert report.daily[0].gross_profit == report.weekly[0].gross_profit == 22.22
    lines = (await detail("sales", sale.id, user, db))["lines"]
    refund = ReturnRequest(request_id=uuid4(), expected_total="26.67", lines=[
        Selection(line_id=lines[0]["id"], quantity=1, counter_quantity=1),
        Selection(line_id=lines[1]["id"], quantity=1),
    ])
    await process("sales", sale.id, "post", refund, user, db)
    assert (await reports.generate(user, today, today)).gross_profit == 13.33
    rest = ReturnRequest(request_id=uuid4(), expected_total="13.33", lines=[
        Selection(line_id=lines[1]["id"], quantity=1), Selection(line_id=lines[2]["id"], quantity=1),
    ])
    await process("sales", sale.id, "post", rest, user, db)
    assert (await reports.generate(user, today, today)).gross_profit == 0
    assert (product.stock_quantity, product.loose_units) == (2, 0)


@pytest.mark.asyncio
async def test_manual_prices_do_not_override_medicine_prices(counter):
    db, user, _, product = counter
    manual = dict(sale_unit="cash", cash_price=10, quantity=1)
    for change in (dict(cash_price=-1), dict(cash_price=0), dict(cash_price="0.005"),
                   dict(medicine_id=product.id), dict(unit_cost=5), dict(quantity=0)):
        with pytest.raises(ValidationError):
            delivery(product, items=[manual | change])
    data = delivery(product, items=[manual, dict(medicine_id=product.id, quantity=1, sale_unit="strip")])
    sale = await checkout(data, user, db)
    assert sale.subtotal == 30 and (product.stock_quantity, product.loose_units) == (1, 20)
    data.items[0].cash_price = Decimal(12)
    with pytest.raises(DomainError):
        await checkout(data, user, db)


@pytest.mark.asyncio
async def test_cash_delivery_replay_change_treasury_and_item_refund(counter, monkeypatch):
    db, user, _, product = counter
    monkeypatch.setattr(settings, "tax_rate_percent", 10)
    data = delivery(product, discount=1)
    sale = await checkout(data, user, db)
    assert (sale.subtotal, sale.discount, sale.tax, sale.delivery_fee) == (26, 1, 2.5, 12)
    assert (sale.total, sale.change_due, sale.delivery_address) == (39.5, 10.5, "Sample street")
    assert (await checkout(data, user, db)).id == sale.id
    assert await db.scalar(select(func.count(Sale.id))) == 1
    assert (product.stock_quantity, product.loose_units) == (1, 17)
    with pytest.raises(DomainError):
        await checkout(data.model_copy(update={"delivery_address": "Other street"}), user, db)
    today = pharmacy_today()
    assert (await movement_report(db, "shop", today, today))["closing"] == Decimal("39.50")
    lines = (await db.scalars(select(SaleItem).where(SaleItem.sale_id == sale.id))).all()
    refund = ReturnRequest(request_id=uuid4(), expected_total=Decimal("27.50"), lines=[
        Selection(line_id=line.id, quantity=line.quantity, counter_quantity=line.quantity) for line in lines
    ])
    assert (await process("sales", sale.id, "post", refund, user, db))["total"] == Decimal("27.50")
    assert (product.stock_quantity, product.loose_units) == (2, 0)
    assert (await movement_report(db, "shop", today, today))["closing"] == 12


@pytest.mark.asyncio
async def test_delivery_phone_is_specific_to_the_printed_card_sale(counter):
    db, user, customer, product = counter
    data = delivery(product, customer_id=customer.id, payment_method="CARD", amount_received=0)
    sale = await checkout(data, user, db)
    receipt = (await original_receipt(sale.id, user, db))["sale"]
    assert receipt.customer_name == customer.name and receipt.customer_phone == "01111111111"
    assert customer.phone == "01000000000"
    assert receipt.amount_received == receipt.total == 38 and receipt.change_due == 0
    assert receipt.delivery_address == "Sample street" and receipt.delivery_fee == 12


@pytest.mark.asyncio
async def test_delivery_requires_payment_address_and_phone_before_stock_changes(counter):
    db, user, customer, product = counter
    for change in (dict(delivery_address=None), dict(delivery_address="  "), dict(customer_phone="  "),
                   dict(customer_phone="abc"), dict(amount_received=37),
                   dict(payment_method="CREDIT", customer_id=customer.id, amount_received=0)):
        with pytest.raises(DomainError):
            await checkout(delivery(product, **change), user, db)
    for fee in (-1, "0.001"):
        with pytest.raises(ValidationError):
            delivery(product, delivery_fee=fee)
    assert await db.scalar(select(func.count(Sale.id))) == 0
    assert (product.stock_quantity, product.loose_units) == (2, 0)


@pytest.mark.asyncio
async def test_in_store_walk_in_retry_cannot_issue_duplicate_invoice(counter):
    db, user, _, product = counter
    data = delivery(product, delivery_address=None, delivery_fee=0, customer_phone=None)
    sale = await checkout(data, user, db)
    assert (await checkout(data, user, db)).id == sale.id
    assert sale.delivery_address is None and sale.delivery_fee == 0 and sale.total == 26
    assert (product.stock_quantity, product.loose_units) == (1, 17)
