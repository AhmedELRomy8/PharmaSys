import asyncio
import secrets
from datetime import date, timedelta
from decimal import Decimal
from uuid import uuid4

import httpx
import pytest
import pytest_asyncio
from app import db as database
from app.core.config import settings
from app.main import app
from app.models import Medicine, Sale, User
from app.operations_models import InvoiceReturn, Purchase, PurchaseLot, SupplierEntry
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

pytestmark = pytest.mark.asyncio


@pytest_asyncio.fixture
async def client(tmp_path, monkeypatch):
    """Use separate connections for independent requests, including racing writers."""
    engine = create_async_engine(f"sqlite+aiosqlite:///{(tmp_path / 'station.db').as_posix()}")
    monkeypatch.setattr(database, "engine", engine)
    monkeypatch.setattr(database, "SessionFactory", async_sessionmaker(engine, expire_on_commit=False))
    monkeypatch.setattr(settings, "allow_initial_admin_setup", True)
    monkeypatch.setattr(settings, "tax_rate_percent", 0)
    monkeypatch.setattr(settings, "secret_key", secrets.token_hex(32))
    transport = httpx.ASGITransport(app=app)
    try:
        await database.create_schema()
        async with httpx.AsyncClient(transport=transport, base_url="http://practice") as http:
            result = await http.post(
                "/api/setup/admin",
                json={
                    "username": "practice",
                    "full_name": "Test cashier",
                    "password": secrets.token_hex(16),
                },
            )
            assert result.status_code == 201
            http.headers["Authorization"] = "Bearer " + result.json()["access_token"]
            yield http
    finally:
        await engine.dispose()


async def product(client, price=42, stock=64):
    result = await client.post(
        "/api/medicines",
        json={
            "barcode": "TRAIN-001",
            "name": "Practice product",
            "unit_price": price,
            "stock_quantity": stock,
            "min_stock": 0,
            "expiry_date": (date.today() + timedelta(days=365)).isoformat(),
        },
    )
    assert result.status_code == 201, result.text
    return result.json()["id"]


def cash(item, paid, quantity=1):
    return {
        "items": [{"medicine_id": item, "quantity": quantity}],
        "amount_received": paid,
        "payment_method": "CASH",
        "checkout_key": str(uuid4()),
    }


async def state(item):
    """Independent observation of the stored counter quantity and invoice count."""
    async with database.SessionFactory() as db:
        stock = await db.scalar(select(Medicine.stock_quantity).where(Medicine.id == item))
        count = await db.scalar(select(func.count(Sale.id)))
        return stock, count


async def test_us10_invoice_and_stock(client):
    item = await product(client, price=42, stock=64)
    response = await client.post("/api/sales", json=cash(item, 50))
    assert response.status_code == 201, response.text
    bill = response.json()
    assert bill["total"] == 42
    assert bill["change_due"] == 8
    assert await state(item) == (63, 1)
    receipt = await client.get(f"/api/sales/{bill['id']}/receipt")
    assert receipt.status_code == 200
    assert receipt.json()["sale"]["change_due"] == 8


async def test_us08_discount_before_tax(client, monkeypatch):
    item = await product(client, price=200)
    monkeypatch.setattr(settings, "tax_rate_percent", 10)
    response = await client.post("/api/sales", json={**cash(item, 200), "discount": 20})
    assert response.status_code == 201, response.text
    bill = response.json()
    assert (bill["subtotal"], bill["tax"], bill["total"]) == (200, 18, 198)


async def test_us30_collect_once(client):
    item = await product(client, price=100)
    customer = await client.post("/api/customers", json={"name": "Example customer", "opening_balance": 0})
    assert customer.status_code == 201
    cid = customer.json()["id"]
    body = {**cash(item, 30), "payment_method": "CREDIT", "customer_id": cid}
    response = await client.post("/api/sales", json=body)
    assert response.status_code == 201, response.text
    sid = response.json()["id"]
    async with database.SessionFactory() as db:
        assert (await db.get(Sale, sid)).balance_due == Decimal("70.00")
    payment = {"amount": 20, "request_id": str(uuid4())}
    for attempt in range(2):
        result = await client.post(f"/api/customers/{cid}/invoices/{sid}/payments", json=payment)
        assert result.status_code == 200, result.text
        assert Decimal(str(result.json()["balance_due"])) == Decimal("50")
    async with database.SessionFactory() as db:
        assert (await db.get(Sale, sid)).balance_due == Decimal("50.00")


@pytest.mark.parametrize(
    "paid,status,change",
    [
        ("41.99", 422, None),
        ("42.00", 201, 0),
        ("42.01", 201, 0.01),
    ],
)
async def test_cash_boundary(client, paid, status, change):
    item = await product(client)
    result = await client.post("/api/sales", json=cash(item, paid))
    assert result.status_code == status, result.text
    if status == 201:
        assert result.json()["change_due"] == change
        assert await state(item) == (63, 1)
    else:
        assert await state(item) == (64, 0)


@pytest.mark.parametrize("quantity,status", [(0, 422), (1, 201), (2, 409)])
async def test_last_pack(client, quantity, status):
    item = await product(client, stock=1)
    result = await client.post("/api/sales", json=cash(item, 100, quantity))
    assert result.status_code == status, result.text
    expected = (0, 1) if status == 201 else (1, 0)
    assert await state(item) == expected


async def test_checkout_retry_and_conflict(client):
    item = await product(client, stock=1)
    order = cash(item, 50)
    first = await client.post("/api/sales", json=order)
    again = await client.post("/api/sales", json=order)
    assert first.status_code == again.status_code == 201
    assert first.json()["id"] == again.json()["id"]
    changed = await client.post("/api/sales", json={**order, "amount_received": 60})
    assert changed.status_code == 409
    assert await state(item) == (0, 1)


@pytest.mark.parametrize("retry", [False, True])
async def test_racing_checkouts_cannot_double_sell(client, retry):
    item = await product(client, stock=1)
    order = cash(item, 50)
    results = await asyncio.gather(
        client.post("/api/sales", json=order),
        client.post("/api/sales", json=order if retry else cash(item, 50)),
    )
    assert sorted(result.status_code for result in results) == [201, 201 if retry else 409]
    if retry:
        assert results[0].json() == results[1].json()
    assert await state(item) == (0, 1)


async def test_cross_pharmacy_lookup_and_missing_credentials(client):
    item = await product(client)
    response = await client.post("/api/sales", json=cash(item, 50))
    sid = response.json()["id"]
    async with database.SessionFactory() as db:
        sale = await db.get(Sale, sid)
        sale.pharmacy_id = "second-station"
        await db.commit()
    assert (await client.get(f"/api/sales/{sid}/receipt")).status_code == 404
    del client.headers["Authorization"]
    assert (await client.get("/api/customers")).status_code == 401
    assert (await client.post("/api/sales", json=cash(item, 50))).status_code == 401
    assert await state(item) == (63, 1)


async def test_failed_second_line_keeps_first_line(client):
    item = await product(client)
    body = cash(item, 100)
    body["items"].append({"medicine_id": item + 1, "quantity": 1})
    response = await client.post("/api/sales", json=body)
    assert response.status_code == 404
    assert await state(item) == (64, 0)


async def test_permission_revocation_applies_on_next_request(client):
    # Keep the same signed token throughout the test.
    assert (await client.get("/api/operations/stock")).status_code == 200
    async with database.SessionFactory() as db:
        user = (await db.scalars(select(User))).one()
        user.permission_overrides = ["pos"]
        await db.commit()
    assert (await client.get("/api/customers")).status_code == 200
    for endpoint in ("operations/stock", "returns/sales", "returns/purchases", "shifts/worked-hours"):
        response = await client.get("/api/" + endpoint)
        assert (response.status_code, response.json()) == (
            403,
            {"detail": "You do not have permission for this action."},
        )


async def test_confirmation_rechecks_and_rolls_back_restock(client):
    item = await product(client)
    bill = (await client.post("/api/sales", json=cash(item, 50))).json()
    route = f"/api/returns/sales/{bill['id']}"
    line = (await client.get(route)).json()["lines"][0]
    body = {
        "request_id": str(uuid4()),
        "lines": [{"line_id": line["id"], "quantity": 1, "counter_quantity": 1}],
    }
    preview = await client.post(route + "/preview", json=body)
    assert preview.status_code == 200
    assert await state(item) == (63, 1)
    rejected = await client.post(route + "/post", json={**body, "expected_total": 41})
    assert rejected.status_code == 409
    assert await state(item) == (63, 1)
    async with database.SessionFactory() as db:
        assert await db.scalar(select(func.count(InvoiceReturn.id))) == 0
    body["expected_total"] = preview.json()["total"]
    posted = await client.post(route + "/post", json=body)
    replay = await client.post(route + "/post", json=body)
    assert posted.status_code == replay.status_code == 200
    assert posted.json()["id"] == replay.json()["id"]
    assert await state(item) == (64, 1)


async def test_duplicate_supplier_reference_keeps_stock_ledger_and_price(client):
    item = await product(client)

    async def create(kind):
        response = await client.post("/api/operations/directories/" + kind, json={"name": "Test " + kind})
        assert response.status_code == 201
        return response.json()["id"]

    supplier = await create("suppliers")
    warehouse = await create("warehouses")
    line = {
        "medicine_id": item,
        "expires": (date.today() + timedelta(days=366)).isoformat()[:7],
        "quantity": 3,
        "cost": "35.00",
        "retail_price": "50.00",
        "vat_amount": "0.25",
    }
    invoice = {
        "supplier_id": supplier,
        "warehouse_id": warehouse,
        "reference": "fixture-1",
        "method": "CASH",
        "paid": "5.75",
        "lines": [line],
    }
    result = await client.post("/api/operations/purchases", json=invoice)
    assert result.status_code == 201
    assert Decimal(str(result.json()["balance"])) == Decimal("100.00")
    line["retail_price"] = "90.00"
    duplicate = await client.post("/api/operations/purchases", json=invoice)
    assert duplicate.status_code == 409
    async with database.SessionFactory() as db:
        for model in (Purchase, PurchaseLot, SupplierEntry):
            assert await db.scalar(select(func.count(model.id))) == 1
        assert (await db.get(Medicine, item)).unit_price == Decimal("50.00")
        assert await db.scalar(select(SupplierEntry.change)) == Decimal("100.00")
