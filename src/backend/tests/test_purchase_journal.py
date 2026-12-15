from datetime import timedelta
from decimal import Decimal
from uuid import uuid4

import pytest
from app import db as database
from app.api.operations import (
    Line,
    Named,
    NewDirectory,
    Settlement,
    remove_directory,
    rename,
    restore_directory,
    settle,
    statement,
    Receipt,
    Transfer,
    directory,
    receive,
    stock,
    transfer,
)
from app.api.returns import ReturnRequest, Selection, detail, process
from app.core.clock import pharmacy_day_bounds_utc, pharmacy_today
from app.core.errors import DomainError
from app.db import _add_purchase_details
from app.models import Base, Medicine, Sale, Shift, User
from app.services.treasury import movement_report
from sqlalchemy import create_engine, text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine


def test_purchase_migration_keeps_existing_rows_and_is_repeatable():
    engine = create_engine("sqlite://")
    with engine.begin() as conn:
        for table in ("suppliers", "warehouses", "purchases", "purchase_lots"):
            conn.exec_driver_sql(f"CREATE TABLE {table} (id INTEGER PRIMARY KEY)")
            conn.exec_driver_sql(f"INSERT INTO {table} VALUES (9)")
        _add_purchase_details(conn)
        _add_purchase_details(conn)
        assert conn.exec_driver_sql("SELECT id, invoice_date FROM purchases").one() == (9, None)
        assert conn.exec_driver_sql("SELECT id, invoice_name, invoice_barcode FROM purchase_lots").one() == (9, None, None)
        for table in ("suppliers", "warehouses"):
            assert conn.exec_driver_sql(f"SELECT id, contact, address FROM {table}").one() == (9, None, None)
    engine.dispose()


@pytest.fixture
async def session():
    engine = create_async_engine("sqlite+aiosqlite://")
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    async with async_sessionmaker(engine, expire_on_commit=False)() as db:
        user = User(pharmacy_id="p", username="buyer", full_name="Buyer", password_hash="test")
        db.add(user)
        await db.flush()
        yield db, user
    await engine.dispose()


@pytest.mark.asyncio
async def test_legacy_paid_invoices_and_refunds_migrate_once(session):
    from app.operations_models import Purchase, InvoiceReturn

    db, user = session
    vendor = (await directory("suppliers", NewDirectory(name="First"), user, db))["id"]
    store = (await directory("warehouses", NewDirectory(name="Store"), user, db))["id"]
    invoice = Purchase(pharmacy_id="p", supplier_id=vendor, warehouse_id=store, user_id=user.id,
                       reference="Old purchase", method="CASH", total=80)
    db.add(invoice)
    await db.flush()
    db.add(InvoiceReturn(pharmacy_id="p", request_id=str(uuid4()), fingerprint="legacy",
                         purchase_id=invoice.id, user_id=user.id, method="CASH", total=10, net=10, reason=""))
    await db.flush()
    await (await db.connection()).run_sync(database._supplier_accounts)
    await rename("suppliers", vendor, Named(name="New"), user, db)
    await (await db.connection()).run_sync(database._supplier_accounts)
    result = await statement(vendor, user, db)
    assert result["balance"] == 0
    refund, bill = result["entries"]
    assert (refund["kind"], refund["return_total"], refund["balance"]) == ("RETURN", 10, 0)
    assert (bill["kind"], bill["paid"], bill["balance"]) == ("INVOICE", 80, 0)
    assert (await stock(user, db))["purchases"][0]["supplier_name"] == "First"
    assert (await movement_report(db, "p", pharmacy_today(), pharmacy_today()))["closing"] == -70
    assert (await stock(user, db))["suppliers"][0]["can_open_balance"]
    old_debt = NewDirectory(name="New", opening_balance="-12.50")
    await rename("suppliers", vendor, old_debt, user, db)
    assert not (await stock(user, db))["suppliers"][0]["can_open_balance"]
    with pytest.raises(DomainError):
        await rename("suppliers", vendor, old_debt, user, db)
    assert (await statement(vendor, user, db))["balance"] == Decimal("-12.50")
    assert (await movement_report(db, "p", pharmacy_today(), pharmacy_today()))["closing"] == -70


@pytest.mark.asyncio
async def test_upgrade_pre_opening_lots_database(monkeypatch):
    engine = create_async_engine("sqlite+aiosqlite://")
    monkeypatch.setattr(database, "engine", engine)
    async with engine.begin() as connection:
        await connection.execute(text("""CREATE TABLE purchase_lots (
            id INTEGER PRIMARY KEY, purchase_id INTEGER NOT NULL, medicine_id INTEGER,
            batch TEXT, expires DATE, quantity INTEGER, remaining INTEGER, cost NUMERIC
        )"""))
        await connection.execute(text("INSERT INTO purchase_lots VALUES (8,2,1,'A','2030-01-01',8,5,12.50)"))
    await database.create_schema()
    await database.create_schema()
    async with engine.connect() as connection:
        row = (await connection.execute(text(
            "SELECT id, remaining, cost, invoice_name, invoice_barcode FROM purchase_lots"
        ))).one()
        assert row == (8, 5, 12.5, None, None)
    await engine.dispose()


@pytest.mark.asyncio
@pytest.mark.parametrize("method,account", [("CASH", "safe"), ("CARD", "card")])
async def test_saved_invoice_original_values_and_partial_return(session, method, account):
    db, user = session
    today = pharmacy_today()
    expiry = today + timedelta(days=365)
    supplier = await directory("suppliers", Named(name="Supplier", contact="0100", address="Alex"), user, db)
    store = await directory("warehouses", Named(name="Store", contact="Ali", address="Floor 1"), user, db)
    med = Medicine(pharmacy_id="p", name="First name", barcode="01234", unit_price=7, stock_quantity=0)
    db.add(med)
    await db.flush()
    line = Line(medicine_id=med.id, batch="B", expires=expiry, quantity=10,
                cost=Decimal("4.25"), retail_price=8)
    receipt = Receipt(warehouse_id=store["id"], supplier_id=supplier["id"], method=method,
                      invoice_date=today-timedelta(days=1), reference="A1", lines=[line])
    with pytest.raises(DomainError):
        await receive(receipt.model_copy(update={"invoice_date": today+timedelta(days=1)}), user, db)
    bill = await receive(receipt, user, db)
    med.name, med.barcode = "New name", "999"
    await db.flush()
    records = await stock(user, db)
    assert records["suppliers"][0]["contact"] == "0100"
    assert records["warehouses"][0]["address"] == "Floor 1"
    assert records["purchases"][0]["invoice_date"] == receipt.invoice_date
    lot = records["lots"][0]
    assert (lot["purchase_id"], lot["invoice_name"], lot["invoice_barcode"]) == (bill["id"], "First name", "01234")
    assert not (await stock(User(pharmacy_id="other"), db))["purchases"]
    await transfer(lot["id"], Transfer(quantity=6, request_id=uuid4()), user, db)
    med.stock_quantity = 2  # Only two of the six transferred packs are still on the counter.
    await db.flush()
    info = (await detail("purchases", bill["id"], user, db))["lines"][0]
    assert (info["remaining"], info["warehouse"], info["counter"], info["counter_stock"]) == (10, 4, 2, 2)
    request = ReturnRequest(request_id=uuid4(), lines=[Selection(line_id=lot["id"], quantity=6, counter_quantity=2)])
    quote = await process("purchases", bill["id"], "preview", request, user, db)
    request.expected_total = quote["total"]
    voucher = await process("purchases", bill["id"], "post", request, user, db)
    assert voucher["lines"][0]["batch"] == "B"
    assert voucher["lines"][0]["name"] == "First name"
    assert voucher["total"] == Decimal("25.50")
    assert (await process("purchases", bill["id"], "post", request, user, db))["id"] == voucher["id"]
    remaining = (await detail("purchases", bill["id"], user, db))["lines"][0]
    assert (remaining["remaining"], remaining["counter"], remaining["warehouse"]) == (4, 0, 0)
    with pytest.raises(DomainError):
        await process("purchases", bill["id"], "preview", request, user, db)
    journal = await movement_report(db, "p", today, today)
    assert [r[account] for r in journal["rows"]] == [Decimal("-42.50"), Decimal("25.50")]
    assert journal["closing"] == (-17 if method == "CASH" else 0)


@pytest.mark.asyncio
async def test_drawer_running_balance_carries_across_cairo_midnight(session):
    db, user = session
    today = pharmacy_today()
    start, _ = pharmacy_day_bounds_utc(today, today)
    shift = Shift(pharmacy_id="p", user_id=user.id, opening_cash=100, closing_cash=130,
                  started_at=start-timedelta(hours=2), ended_at=start+timedelta(hours=1))
    db.add(shift)
    for number, minutes, method in [(1, -15, "CASH"), (2, -12, "CARD"), (3, 10, "CASH")]:
        db.add(Sale(pharmacy_id="p", cashier_id=user.id, invoice_number=str(number), payment_method=method,
                    subtotal=15, tax=0, discount=0, total=15, amount_received=15, change_due=0,
                    created_at=start+timedelta(minutes=minutes)))
    await db.commit()
    report = await movement_report(db, "p", today, today)
    assert report["drawer_opening"] == 115
    assert report["drawer_opening"] + sum(r["drawer"] for r in report["rows"]) == 0
    assert report["opening"] == -100
    assert report["closing"] == 30
    assert report["handovers"][0]["variance"] == 0


@pytest.mark.asyncio
async def test_supplier_installments_advances_statement_and_archive(session):
    db, user = session
    vendor = (await directory("suppliers", NewDirectory(name="A", opening_balance=10), user, db))["id"]
    store = (await directory("warehouses", NewDirectory(name="Store"), user, db))["id"]
    drug = Medicine(pharmacy_id="p", name="QA", barcode="m1", unit_price=50, stock_quantity=0)
    db.add(drug)
    await db.flush()
    line = Line(medicine_id=drug.id, batch="A", quantity=5, cost="20.25", expires=pharmacy_today()+timedelta(days=150))
    bill = Receipt(warehouse_id=store, supplier_id=vendor, method="CASH", reference="P1",
                   lines=[line], paid="40.25", expected_balance=10)
    assert (await receive(bill, user, db))["balance"] == 71
    for kind, key in (("suppliers", vendor), ("warehouses", store)):
        with pytest.raises(DomainError):
            await remove_directory(kind, key, user, db)
    with pytest.raises(DomainError):
        await statement(vendor, User(pharmacy_id="another"), db)
    with pytest.raises(DomainError):
        await receive(bill.model_copy(update={"reference":"stale"}), user, db)
    payment = Settlement(amount=21, direction="PAY", method="CASH", request_id=uuid4())
    for _ in range(2):
        assert (await settle(vendor, payment, user, db))["balance"] == 50
    with pytest.raises(DomainError):
        await settle(vendor, payment.model_copy(update={"amount":Decimal(22)}), user, db)
    with pytest.raises(DomainError):
        await settle(vendor, Settlement(amount=51, direction="PAY", method="CASH", request_id=uuid4()), user, db)
    stock_data = await stock(user, db)
    lot = stock_data["lots"][0]
    assert stock_data["suppliers"][0]["balance"] == 50
    ret = ReturnRequest(request_id=uuid4(), lines=[Selection(line_id=lot["id"], quantity=5)],
                        expected_total=Decimal("101.25"))
    for _ in range(2):
        assert (await process("purchases", lot["purchase_id"], "post", ret, user, db))["method"] == "ACCOUNT"
    assert (await statement(vendor, user, db))["balance"] == Decimal("-51.25")
    receipt = Settlement(amount="51.25", direction="COLLECT", method="CARD", request_id=uuid4())
    assert (await settle(vendor, receipt, user, db))["balance"] == 0
    stmt = await statement(vendor, user, db)
    assert [row["kind"] for row in stmt["entries"]] == ["COLLECT", "RETURN", "PAY", "INVOICE", "OPENING"]
    report = await movement_report(db, "p", pharmacy_today(), pharmacy_today())
    assert report["closing"] == Decimal("-61.25")
    assert sum(row["card"] for row in report["rows"]) == Decimal("51.25")
    tomorrow = pharmacy_today()+timedelta(days=1)
    assert (await movement_report(db, "p", tomorrow, tomorrow))["opening"] == Decimal("-61.25")
    for kind, key in (("suppliers",vendor), ("warehouses",store)):
        await rename(kind, key, Named(name="Updated"), user, db)
        assert (await remove_directory(kind, key, user, db))["archived"]
        snapshot = await stock(user, db)
        assert snapshot[kind] == [] and snapshot["archived"][kind][0]["name"]=="Updated"
        with pytest.raises(DomainError):
            await receive(Receipt(warehouse_id=store, supplier_id=vendor, method="CASH",
                                  reference="Retired", lines=[line]), user, db)
        await restore_directory(kind, key, user, db)
    old = (await stock(user, db))["purchases"][0]
    assert (old["supplier_name"],old["warehouse_name"],old["prior_balance"]) == ("A","Store",10)
    assert (await receive(Receipt(warehouse_id=store, supplier_id=vendor, method="CARD",
        reference="P2", lines=[line], paid="120.25"),user,db))["balance"] == -19
    assert (await receive(Receipt(warehouse_id=store, supplier_id=vendor, method="CASH",
        reference="P3", lines=[line], paid=0),user,db))["balance"] == Decimal("82.25")
    report = await movement_report(db, "p", pharmacy_today(), pharmacy_today())
    assert report["closing"] == Decimal("-61.25")
    assert sum(row["card"] for row in report["rows"]) == Decimal("-69.00")


@pytest.mark.asyncio
async def test_unused_directories_and_customer_accounts(session):
    from app.api.customers import (NewCustomer, edit_customer, find_customers, new_customer,
                                   remove_customer, restore_customer, receive_payment, Payment)
    db, user = session
    for kind in ("suppliers", "warehouses"):
        item = await directory(kind, NewDirectory(name="Unused"),user,db)
        assert not (await remove_directory(kind,item["id"],user,db))["archived"]
        assert (await stock(user,db))[kind] == []
    customer = await new_customer(NewCustomer(name="Customer"),user,db)
    key = customer["id"]
    await edit_customer(key, NewCustomer(name="After",phone="01"),user,db)
    assert (await find_customers(user,db))[0]["phone"]=="01"
    sale = Sale(pharmacy_id="p",cashier_id=user.id,customer_id=key,customer_name="After",invoice_number="A",
        payment_method="CREDIT",subtotal=10,tax=0,discount=0,total=10,amount_received=0,change_due=0,balance_due=10)
    db.add(sale)
    await db.commit()
    with pytest.raises(DomainError):
        await remove_customer(key,user,db)
    await receive_payment(key,sale.id,Payment(amount=10,request_id=uuid4()),user,db)
    assert (await remove_customer(key,user,db))["archived"]
    assert not await find_customers(user,db)
    assert (await find_customers(user,db,archived=True))[0]["id"] == key
    await restore_customer(key,user,db)
    assert (await find_customers(user,db))[0]["balance"]==0
    other=await new_customer(NewCustomer(name="Empty"),user,db)
    assert not (await remove_customer(other["id"],user,db))["archived"]
