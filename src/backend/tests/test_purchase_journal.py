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
from app.api.sales import checkout
from app.schemas import SaleCreate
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
async def test_purchase_pack_is_shared_by_lots_and_used_for_sales(session):
    db, user = session
    user.role = "ADMIN"
    vendor = await directory("suppliers", Named(name="Supplier"), user, db)
    store = await directory("warehouses", Named(name="Store"), user, db)
    product = Medicine(pharmacy_id="p", name="Tablets", barcode="TAB", dosage_form="", unit_price=0, stock_quantity=0)
    db.add(product)
    await db.commit()
    original = dict(dosage_form="", strips_per_pack=1, pieces_per_strip=1)
    split = dict(dosage_form="Tablet", strips_per_pack=2, pieces_per_strip=10)
    item = dict(medicine_id=product.id, batch="B1", quantity=3, cost=60, retail_price=100,
                expires=pharmacy_today()+timedelta(days=300), pack=dict(expected=original, updated=split))
    receipt = Receipt(supplier_id=vendor["id"], warehouse_id=store["id"], reference="PACK1", method="CASH",
                      lines=[item, dict(item, batch="B2")])
    result = await receive(receipt, user, db)
    assert result["total"] == 360
    assert (product.dosage_form, product.strips_per_pack, product.pieces_per_strip) == ("Tablet", 2, 10)
    assert (product.stock_quantity, product.unit_price) == (0, 100)
    lots = (await stock(user, db))["lots"]
    assert [lot["remaining"] for lot in lots] == [3, 3]
    await transfer(lots[0]["id"], Transfer(request_id=uuid4(), quantity=1), user, db)
    sale = await checkout(SaleCreate(payment_method="CASH", amount_received=55, items=[
        dict(medicine_id=product.id, sale_unit=kind, quantity=1) for kind in ("strip", "piece")
    ]), user, db)
    assert [i.unit_price for i in sale.items] == [50, 5]
    assert (product.stock_quantity, product.loose_units) == (0, 9)
    receipt.reference = "PACK2"
    with pytest.raises(DomainError, match="Pack details changed"):
        await receive(receipt, user, db)
    for line in receipt.lines:
        line.pack.expected = line.pack.updated.model_copy()
        line.pack.updated.strips_per_pack = 3
    with pytest.raises(DomainError, match="loose units"):
        await receive(receipt, user, db)
    for line in receipt.lines:
        line.pack = None
    await receive(receipt, user, db)
    assert (product.strips_per_pack, product.pieces_per_strip, product.loose_units) == (2, 10, 9)


@pytest.mark.asyncio
async def test_purchase_rejects_conflicting_or_unauthorized_pack_changes(session):
    db, user = session
    vendor = await directory("suppliers", Named(name="Supplier"), user, db)
    store = await directory("warehouses", Named(name="Store"), user, db)
    product = Medicine(pharmacy_id="p", name="Capsules", barcode="CAP", dosage_form="Capsule", unit_price=10, stock_quantity=0)
    db.add(product)
    await db.commit()
    saved = dict(dosage_form="Capsule", strips_per_pack=1, pieces_per_strip=1)
    proposed = dict(saved, strips_per_pack=2, pieces_per_strip=10)
    item = dict(medicine_id=product.id, batch="A", expires=pharmacy_today()+timedelta(days=180),
                cost=40, retail_price=60, quantity=2, pack=dict(expected=saved, updated=proposed))
    data = Receipt(supplier_id=vendor["id"], warehouse_id=store["id"], reference="PACK", method="CASH",
                   lines=[item, dict(item, batch="B", pack=dict(expected=saved, updated=dict(proposed, strips_per_pack=3)))])
    user.permission_overrides = ["purchasing"]
    with pytest.raises(DomainError, match="permission"):
        await receive(data, user, db)
    user.permission_overrides = ["purchasing", "inventory_manage"]
    with pytest.raises(DomainError, match="one pack"):
        await receive(data, user, db)
    data.lines.pop()
    data.lines[0].pack.updated.dosage_form = "Tablet"
    with pytest.raises(DomainError):
        await receive(data, user, db)
    assert (product.unit_price, product.strips_per_pack, product.pieces_per_strip) == (10, 1, 1)
    assert not (await stock(user, db))["purchases"]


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


@pytest.mark.asyncio
async def test_purchase_month_pharmacy_price_vat_and_return(session):
    db, user = session
    vendor = (await directory("suppliers", NewDirectory(name="Supplier"), user, db))["id"]
    store = (await directory("warehouses", NewDirectory(name="Store"), user, db))["id"]
    drug = Medicine(pharmacy_id="p", name="QA", barcode="m1", unit_price=50, stock_quantity=0)
    db.add(drug)
    await db.flush()
    fields = dict(medicine_id=drug.id, quantity=2, cost=80, retail_price=100, discount_percent=20, expires="2032-02")
    line = Line(**fields, vat_percent=14, price_basis="discount")
    assert line.expires.isoformat() == "2032-02-29"
    assert Line(**fields).purchase_cost() == 80
    assert Line(**fields, vat_amount="3.50").purchase_cost() == Decimal("83.50")
    with pytest.raises(DomainError):
        Line(**fields, vat_percent=14, vat_amount=5).purchase_cost()
    with pytest.raises(DomainError):
        line.model_copy(update={"cost": Decimal(81)}).purchase_cost()
    data = Receipt(warehouse_id=store, supplier_id=vendor, method="CASH", reference="P1", paid=0, lines=[line])
    bill = await receive(data, user, db)
    assert bill["balance"] == bill["total"] == Decimal("182.40")
    lot = (await stock(user, db))["lots"][0]
    assert (lot["batch"], lot["pharmacy_price"], lot["cost"], lot["discount_percent"], lot["vat_percent"]) == (
        "", 80, Decimal("91.20"), 20, 14)
    request = ReturnRequest(request_id=uuid4(), lines=[Selection(line_id=lot["id"], quantity=1)],
                            expected_total=Decimal("91.20"))
    await process("purchases", bill["id"], "post", request, user, db)
    assert (await statement(vendor, user, db))["balance"] == Decimal("91.20")


@pytest.mark.asyncio
async def test_opening_debt_partial_sale_and_collections(session):
    from app.api.customers import (NewCustomer, Payment, collect_opening, find_customers, new_customer,
                                   open_invoices, receive_payment, remove_customer)
    from sqlalchemy import select

    db, user = session
    customer = await new_customer(NewCustomer(name="QA", phone="01000", opening_balance=50), user, db)
    key = customer["id"]
    assert (await find_customers(user, db, q="010"))[0]["balance"] == 50
    assert await db.scalar(select(Sale.id)) is None
    date = pharmacy_today()
    assert (await movement_report(db, "p", date, date))["closing"] == 0
    with pytest.raises(DomainError):
        await remove_customer(key, user, db)
    sale = await checkout(SaleCreate(payment_method="CREDIT", customer_id=key, amount_received=30,
                                    items=[dict(sale_unit="cash", cash_price=100, quantity=1)]), user, db)
    assert (await open_invoices(key, user, db))["balance"] == 120
    pay = Payment(request_id=uuid4(), amount=15)
    for _ in range(2):
        assert (await collect_opening(key, pay, user, db))["balance_due"] == 35
    with pytest.raises(DomainError):
        await collect_opening(key, Payment(request_id=uuid4(), amount=36), user, db)
    await receive_payment(key, sale.id, Payment(request_id=uuid4(), amount=20), user, db)
    summary = await open_invoices(key, user, db)
    assert (summary["opening_balance"], summary["opening_due"], summary["balance"]) == (50, 35, 85)
    assert summary["invoices"][0]["balance_due"] == 50
    assert (await movement_report(db, "p", date, date))["closing"] == 65
    tomorrow = date + timedelta(days=1)
    assert (await movement_report(db, "p", tomorrow, tomorrow))["opening"] == 65


@pytest.mark.asyncio
async def test_customer_lookup_number_has_priority_without_reusing_deleted_numbers(session):
    from app.api.customers import NewCustomer, find_customers, new_customer, remove_customer

    db, user = session
    for i in range(31):
        await new_customer(NewCustomer(name=f"Buyer {i}", phone="0100032"), user, db)
    target = await new_customer(NewCustomer(name="Exact number"), user, db)
    assert target["id"] == 32
    page = await find_customers(user, db, "32")
    assert page[0]["name"] == "Exact number"
    rest = await find_customers(user, db, "32", after=page[-1]["id"])
    assert len(page + rest) == len({c["id"] for c in page + rest}) == 32
    assert [c["id"] for c in await find_customers(user, db, "#0032")] == [32]
    assert not await find_customers(User(pharmacy_id="other"), db, "32")
    sale = await checkout(SaleCreate(payment_method="CREDIT", customer_id=32, amount_received=25,
                                    items=[dict(sale_unit="cash", cash_price=100, quantity=1)]), user, db)
    assert sale.customer_id == 32 and sale.customer_name == "Exact number"
    assert (await find_customers(user, db, "#32"))[0]["balance"] == 75
    unused = await new_customer(NewCustomer(name="Unused"), user, db)
    await remove_customer(unused["id"], user, db)
    new = await new_customer(NewCustomer(name="New"), user, db)
    assert new["id"] > unused["id"]


def test_customer_number_upgrade_keeps_ids_balances_and_foreign_keys():
    engine = create_engine("sqlite://")
    with engine.begin() as conn:
        conn.exec_driver_sql("""CREATE TABLE customers (
            id INTEGER PRIMARY KEY, active BOOLEAN NOT NULL, pharmacy_id VARCHAR NOT NULL,
            name VARCHAR NOT NULL, phone VARCHAR, opening_balance NUMERIC, opening_due NUMERIC)""")
        conn.exec_driver_sql("INSERT INTO customers VALUES (8,1,'p','Old','0123',50,35)")
        conn.exec_driver_sql("CREATE TABLE receipts (customer_id INTEGER REFERENCES customers(id))")
        conn.exec_driver_sql("INSERT INTO receipts VALUES (8)")
        database._reserve_customer_numbers(conn)
        database._reserve_customer_numbers(conn)
        assert conn.exec_driver_sql("SELECT id,phone,opening_due FROM customers").one() == (8, "0123", 35)
        assert not conn.exec_driver_sql("PRAGMA foreign_key_check").all()
        for expected in (9,10):
            result = conn.exec_driver_sql("INSERT INTO customers (pharmacy_id,name,phone) VALUES ('p','new','')")
            assert result.lastrowid == expected
            conn.exec_driver_sql("DELETE FROM customers WHERE name='new'")
    engine.dispose()
