"""Run against the bundled Windows API using a disposable database and account."""

from contextlib import closing, contextmanager
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
import json
import os
from pathlib import Path
import secrets
import sysconfig
import socket
import sqlite3
import subprocess
import sys
import tempfile
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen
from uuid import uuid4
from zoneinfo import ZoneInfo


DEFAULT_EXE = (
    Path(__file__).resolve().parents[3]
    / "release/win-unpacked/resources/backend/PharmaSysBackend.exe"
)


def request(base, route, payload=None, token=None, method=None):
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    data = json.dumps(payload).encode() if payload is not None else None
    with urlopen(Request(base + route, data=data, headers=headers, method=method), timeout=5) as response:
        return json.load(response)


@contextmanager
def running_api(executable, directory, secret):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    env = dict(
        os.environ,
        PHARMASYS_HOST="127.0.0.1",
        PHARMASYS_PORT=str(port),
        PHARMASYS_ALLOW_INITIAL_ADMIN_SETUP="true",
        PHARMASYS_ALLOW_LOCAL_BACKUP="true",
        PHARMASYS_SEED_DEMO_DATA="false",
        PHARMASYS_PRELOAD_INVENTORY="true",
        PHARMASYS_DATABASE_URL="sqlite+aiosqlite:///./smoke.db",
        PHARMASYS_SECRET_KEY=secret,
    )
    base = f"http://127.0.0.1:{port}/api"
    command = [str(executable)]
    if executable.suffix == ".py":
        # The Windows venv launcher spawns another process. Launch the interpreter
        # directly so this test owns the process holding the disposable database.
        env["PYTHONPATH"] = sysconfig.get_path("purelib")
        command = [sys._base_executable, str(executable)]
    with subprocess.Popen(
        command, cwd=directory, env=env, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0)
    ) as process:
        try:
            for _ in range(100):
                if process.poll() is not None:
                    raise RuntimeError("Bundled service exited during startup")
                try:
                    if request(base, "/health")["status"] == "ok":
                        break
                except URLError:
                    time.sleep(0.1)
            else:
                raise RuntimeError("API did not become ready")
            yield base
        finally:
            process.terminate()
            process.wait(timeout=10)


def expect_error(status, base, route, data, token, method=None):
    try:
        request(base, route, data, token, method)
    except HTTPError as exc:
        assert exc.code == status, (route, exc.code, exc.read())
    else:
        raise AssertionError(f"{route} unexpectedly succeeded")


def station_checks(base, token, cashier, shift, item, day, directory):
    code = "6221000003295"
    pack = request(base, f"/workstation/packs?barcode={code}", token=token)
    assert pack["name"] and pack["source"] == "Inventory"
    catalog = request(base, "/medicines/inventory?offset=27600", token=token)
    assert catalog["summary"]["total"] == 27618 and len(catalog["items"]) == 18
    product = request(base, "/medicines?limit=8&search=" + code, token=token)[0]
    assert product["id"] == pack["medicine_id"] and product["stock_quantity"] == 0
    assert product["expiry_date"] is None and product["unit_price"] == 0
    expect_error(409, base, "/sales", {"items": [{"medicine_id": product["id"], "quantity": 1}],
                 "payment_method": "CASH", "amount_received": 100}, cashier)
    assert request(base, "/workstation/packs?barcode=TEST-UNLISTED", token=token)["source"] is None
    headers = {"Authorization": "Bearer " + token, "Content-Type": "text/plain;charset=utf-8"}
    with urlopen(
        Request(
            base + "/workstation/packs/import",
            data=b"barcode,name,manufacturer\nTEST-01,Example,Test lab",
            headers=headers,
        )
    ) as response:
        assert json.load(response)["count"] == 1
    assert (
        request(base, "/workstation/packs?barcode=TEST-01", token=token)["source"]
        == "Supplier catalog"
    )
    expect_error(403, base, "/workstation/backup", None, cashier)
    expect_error(403, base, "/operations/stock", None, cashier)
    warehouse = request(base, "/operations/directories/warehouses", {"name": "Reserve"}, token)
    supplier = request(base, "/operations/directories/suppliers", {"name": "QA Supplier"}, token)
    line = dict(
        medicine_id=item["id"], batch="LOT A", expires=item["expiry_date"], quantity=4, cost=2, retail_price=7
    )
    bill = dict(
        warehouse_id=warehouse["id"],
        supplier_id=supplier["id"],
        lines=[line],
        reference="INV-1",
        method="CASH",
    )
    assert Decimal(str(request(base, "/operations/purchases", bill, token)["total"])) == 8
    expect_error(409, base, "/operations/purchases", dict(bill, lines=[dict(line, retail_price=12)]), token)
    expect_error(
        422,
        base,
        "/operations/purchases",
        dict(bill, reference="VOID", lines=[line, dict(line, medicine_id=-1)]),
        token,
    )
    lots = request(base, "/operations/stock", token=token)["lots"]
    assert len(lots) == 1 and lots[0]["remaining"] == 4
    assert Decimal(str(lots[0]["retail_price"])) == 7
    assert request(base, "/medicines?search=" + item["barcode"], token=token)[0]["unit_price"] == 7
    route = f"/operations/lots/{lots[0]['id']}/transfer"
    expect_error(409, base, route, dict(quantity=5, request_id=str(uuid4())), token)
    move = dict(quantity=2, request_id=str(uuid4()))
    request(base, route, move, token)
    expect_error(409, base, route, move, token)
    assert request(base, "/operations/stock", token=token)["lots"][0]["remaining"] == 2
    receipt = dict(
        direction="IN", amount=100, reason="Initial safe funding", request_id=str(uuid4())
    )
    request(base, "/operations/cash", receipt, token)
    expect_error(409, base, "/operations/cash", receipt, token)
    request(
        base,
        "/operations/cash",
        dict(receipt, direction="OUT", amount=3, request_id=str(uuid4())),
        token,
    )
    request(base, f"/operations/handovers/{shift['id']}", {"note": "Count confirmed"}, token)
    request(
        base,
        "/sales",
        {
            "payment_method": "CARD",
            "amount_received": 5,
            "items": [{"medicine_id": item["id"], "quantity": 1}],
        },
        cashier,
    )
    ledger = request(base, f"/operations/movements?start={day}&end={day}", token=token)
    assert Decimal(str(ledger["closing"])) == 93, ledger
    assert Decimal(str(ledger["handovers"][0]["variance"])) == -1
    assert ledger["handovers"][0]["note"] == "Count confirmed"
    assert sum(Decimal(str(r["drawer"])) for r in ledger["rows"]) == 0
    assert sum(Decimal(str(r["card"])) for r in ledger["rows"]) == 7
    snapshot = Path(directory) / "restore.sqlite3"
    with urlopen(Request(base + "/workstation/backup", headers=headers)) as response:
        snapshot.write_bytes(response.read())
    from contextlib import closing

    with closing(sqlite3.connect(snapshot)) as restored:
        assert restored.execute("PRAGMA integrity_check").fetchone() == ("ok",)
        assert restored.execute("SELECT count(*) FROM sales").fetchone() == (2,)
        assert restored.execute("SELECT remaining FROM purchase_lots").fetchone() == (2,)


def return_checks(base, admin, cashier, day):
    expires = (date.today() + timedelta(days=420)).isoformat()
    def medicine(name, price):
        return request(base, "/medicines", dict(name=name, stock_quantity=10, min_stock=0, unit_price=price,
                       unit_cost=2, expiry_date=expires), admin)
    first, second = medicine("Return item one", 3.33), medicine("Return item two", 5.55)
    shift = request(base, "/shifts/start", {"opening_cash": 20}, admin)
    sale = request(base, "/sales", dict(payment_method="CASH", amount_received=100, discount=1.11,
                   items=[dict(medicine_id=i["id"], quantity=q) for i,q in [(first,3),(second,2)]]), admin)
    url = "/returns/sales/" + str(sale["id"])
    detail = request(base, url, token=admin)
    assert detail["lines"][0]["expires"] == expires
    expect_error(403, base, url, None, cashier)
    full = [{"line_id": l["id"], "quantity": l["quantity"], "counter_quantity": l["quantity"]} for l in detail["lines"]]
    def post(route, lines):
        data = dict(request_id=str(uuid4()), lines=lines, reason="QA return")
        quote = request(base, route+"/preview",data,admin)
        data["expected_total"] = quote["total"]
        result = request(base, route+"/post",data,admin)
        assert request(base, route+"/post",data,admin) == result
        return Decimal(str(result["total"]))
    before = request(base, "/reports/sales?start_date="+day+"&end_date="+day,token=admin)
    part = post(url,[dict(full[0],quantity=1,counter_quantity=1)])
    expect_error(409, base, url+"/preview", dict(request_id=str(uuid4()), lines=full), admin)
    full[0].update(quantity=2,counter_quantity=1)
    balance = post(url,full)
    assert part + balance == Decimal(str(sale["total"]))
    assert len(request(base,url,token=admin)["history"]) == 2
    assert request(base,"/medicines?search="+first["barcode"],token=admin)[0]["stock_quantity"] == 9
    after = request(base, "/reports/sales?start_date="+day+"&end_date="+day,token=admin)
    assert Decimal(str(before["total_revenue"]))-Decimal(str(after["total_revenue"])) == part+balance
    assert after["invoice_count"] == before["invoice_count"]
    closed=request(base, f"/shifts/{shift['id']}/end", {"closing_cash": 20}, admin)
    assert closed["expected_cash"]==20 and closed["variance"]==0
    stock=request(base, "/operations/stock",token=admin)
    bill=request(base,"/operations/purchases",dict(supplier_id=stock["suppliers"][0]["id"],warehouse_id=stock["warehouses"][0]["id"],
        reference="QA-RETURN",method="CARD",lines=[dict(medicine_id=second["id"],batch="QAR",expires=expires,cost=2,quantity=6,retail_price=5.55)]),admin)
    assert request(base,"/returns/purchases?q=QA-RETURN",token=admin)[0]["id"]==bill["id"]
    route="/returns/purchases/"+str(bill["id"])
    lot=request(base,route,token=admin)["lines"][0]
    request(base,f"/operations/lots/{lot['id']}/transfer",dict(quantity=2,request_id=str(uuid4())),admin)
    line={"line_id":lot["id"],"quantity":6,"counter_quantity":0}
    expect_error(409,base,route+"/preview",dict(request_id=str(uuid4()),lines=[line]),admin)
    assert post(route,[dict(line,quantity=2)])==4
    assert post(route,[dict(line,quantity=4,counter_quantity=2)])==8
    assert request(base,route,token=admin)["lines"][0]["remaining"] == 0
    ledger=request(base, "/operations/movements?start="+day+"&end="+day,token=admin)
    assert sum(Decimal(str(r["drawer"])) for r in ledger["rows"] if r["kind"]=="Customer return")==-part-balance
    assert sum(Decimal(str(r["card"])) for r in ledger["rows"] if r["kind"]=="Supplier return")==12
    def report_lines(section):
        return request(base, f"/reports/lines/{section}?start={day}&end={day}", token=admin)
    sold = [r for r in report_lines("sold") if r["reference"] == sale["invoice_number"]]
    assert sum(r["quantity"] for r in sold) == 5 and len(sold) == 2
    purchased = [r for r in report_lines("received") if r["reference"] == "QA-RETURN"]
    assert len(purchased) == 1 and Decimal(str(purchased[0]["amount"])) == 12
    refunds = [r for r in report_lines("supplier_returns") if r["reference"] == "QA-RETURN"]
    assert sum(r["quantity"] for r in refunds) == 6 and len({r["return_id"] for r in refunds}) == 2
    customer_refunds = [r for r in report_lines("customer_returns") if r["reference"] == sale["invoice_number"]]
    assert sum(Decimal(str(r["amount"])) for r in customer_refunds) == part + balance
    stock_rows = report_lines("stock")
    assert all(r["quantity"] > 0 for r in stock_rows)
    assert any(r.get("warehouse") == "Reserve" for r in stock_rows)
    assert sum(r["quantity"] for r in stock_rows if r["barcode"] == first["barcode"]) == 9
    expect_error(403, base, f"/reports/lines/received?start={day}&end={day}", None, cashier)
    template=request(base,"/receipt-layout",token=cashier)
    template.update(name="Test Store",footer="Printed footer",labels={"total":"Final total"},font_size=12)
    request(base,"/receipt-layout",template,admin,method="PUT")
    assert request(base,"/receipt-layout",token=cashier)==template
    assert request(base,"/receipt-layout/label",token=cashier)=={"name":"Test Store"}
    expect_error(403,base,"/receipt-layout",template,cashier,"PUT")


def team_access_checks(base, admin, cashier):
    manager = request(base, "/auth/me", token=admin)
    member = request(base, "/auth/me", token=cashier)
    role_defaults = member["permissions"]
    assert set(role_defaults) == {"inventory", "shifts", "pos", "settings"}
    member_url = f"/staff/{member['id']}"
    own_url = f"/staff/{manager['id']}"

    def change(permissions):
        return request(base, member_url, {"permissions": permissions}, admin, method="PATCH")

    expect_error(409, base, own_url, {"permissions": []}, admin, "PATCH")
    expect_error(422, base, member_url, {"permissions": ["inventory_manage"]}, admin, "PATCH")
    change(["staff", "reports", "purchasing", "treasury", "dashboard"])
    assert request(base, "/staff", token=cashier)
    assert request(base, "/operations/stock", token=cashier)["lots"]
    assert "recent_sales" in request(base, "/dashboard/summary", token=cashier)
    assert "invoice_count" in request(base, "/reports/sales?start_date=2024-01-01&end_date=2024-01-02", token=cashier)
    assert "rows" in request(base, "/operations/movements?start=2024-01-01&end=2024-01-02", token=cashier)
    expect_error(403, base, member_url, {"role": "ADMIN"}, cashier, "PATCH")
    expect_error(403, base, "/workstation/backup", None, cashier)
    change(["inventory", "inventory_manage"])
    assert request(base, "/receipt-layout/label", token=cashier).keys() == {"name"}
    expect_error(403, base, "/receipt-layout", None, cashier)
    assert request(base, "/stocktakes", token=cashier)
    assert request(base, "/stocktakes/warehouses", token=cashier)
    expect_error(403, base, "/operations/stock", None, cashier)
    assert change([])["permissions"] == []
    # A session issued before the edits uses the current stored permissions.
    for route in ["/staff", "/stocktakes", "/shifts/current", "/sales/settings", "/medicines",
                  "/medicines/inventory", "/dashboard/summary", "/operations/stock",
                  "/reports/sales?start_date=2024-01-01&end_date=2024-01-02",
                  "/operations/movements?start=2024-01-01&end=2024-01-02"]:
        expect_error(403, base, route, None, cashier)
    assert change(None)["permissions"] == role_defaults
    assert request(base, "/medicines/inventory?limit=1", token=cashier)["count"] > 0


def stocktake_checks(base, admin, cashier):
    item = request(base, "/medicines?search=6221000003295", token=admin)[0]
    warehouse = request(base, "/stocktakes/warehouses", token=admin)[0]
    expiration = (date.today() + timedelta(days=500)).isoformat()
    count = dict(request_id=str(uuid4()), medicine_id=item["id"], counted=12, expected=0,
                 expires=expiration, retail_price="20.00", unit_cost="9.00", note="Opening count")
    expect_error(403, base, "/stocktakes", count, cashier)
    expect_error(422, base, "/stocktakes", dict(count, expires=None), admin)
    posted = request(base, "/stocktakes", count, admin)
    assert posted["difference"] == 12 and request(base, "/stocktakes", count, admin) == posted
    expect_error(409, base, "/stocktakes", dict(count, request_id=str(uuid4())), admin)
    recount = dict(count, expected=12, counted=10, request_id=str(uuid4()))
    assert request(base, "/stocktakes", recount, admin)["difference"] == -2
    opening = dict(count, warehouse_id=warehouse["id"], batch="OPEN-123", counted=8, unit_cost=None,
                   request_id=str(uuid4()))
    request(base, "/stocktakes", opening, admin)
    expect_error(409, base, "/stocktakes", dict(opening, request_id=str(uuid4())), admin)
    lot = request(base, "/operations/stock?medicine_id=" + str(item["id"]), token=admin)["lots"][0]
    assert lot["reference"] is None and lot["remaining"] == 8 and lot["cost"] is None
    labels = request(base, f"/medicines/{item['id']}/label-lots", token=cashier)
    assert labels == [{"id": lot["id"], "batch": "OPEN-123", "expires": expiration, "warehouse": warehouse["name"]}]
    correct = dict(count, request_id=str(uuid4()), warehouse_id=warehouse["id"], lot_id=lot["id"],
                   expected=8, counted=7)
    request(base, "/stocktakes", correct, admin)
    request(base, f"/operations/lots/{lot['id']}/transfer", dict(quantity=2, request_id=str(uuid4())), admin)
    record = request(base, "/medicines?search=6221000003295", token=admin)[0]
    assert record["stock_quantity"] == 12 and record["expiry_date"] == expiration and record["unit_cost"] is None
    history = request(base, "/stocktakes", token=admin)
    assert len(history) == 4 and history[0]["warehouse"] == warehouse["name"]
    assert history[-1]["operator"] and history[-1]["note"] == "Opening count"
    assert len(request(base, "/stocktakes?before_id=" + str(history[1]["id"]), token=admin)) == 2
    return len(history)


def selling_unit_checks(base, admin):
    expires = (date.today() + timedelta(days=450)).isoformat()
    catalog = dict(name="QA split pack", dosage="20 mg", dosage_form="Tablet", package_unit="Box",
                   generic_name="QA split ingredient", stock_quantity=2, min_stock=0,
                   expiry_date=expires, unit_price=90, unit_cost=30)
    item = request(base, "/medicines", catalog, admin)
    original = request(base, "/medicines", dict(catalog, name="QA empty pack", stock_quantity=0), admin)
    url = f"/medicines/{item['id']}"
    request(base, url, dict(strips_per_pack=3, pieces_per_strip=10), admin, "PATCH")
    expect_error(422, base, "/medicines", dict(catalog, dosage_form="Drop", pieces_per_strip=5), admin)
    def balance():
        current = request(base, "/medicines?search=" + item["barcode"], token=admin)[0]
        return current["stock_quantity"], current["loose_units"]
    def line(kind, qty):
        return dict(medicine_id=item["id"], sale_unit=kind, quantity=qty)
    def basket(*lines):
        return dict(items=list(lines), payment_method="CARD", amount_received=0)
    shift = request(base, "/shifts/start", {"opening_cash": 0}, admin)
    expect_error(409, base, "/sales", basket(dict(line("strip", 1), expected_price=35)), admin)
    sale = request(base, "/sales", basket(line("pack", 1), line("strip", 1), line("piece", 2)), admin)
    assert sale["total"] == 126 and balance() == (0, 18)
    assert {r["unit_label"]: (r["unit_price"], r["quantity"]) for r in sale["items"]} == {
        "Box": (90, 1), "Strip": (30, 1), "Tablet": (3, 2)}
    alternatives = request(base, f"/medicines/{original['id']}/pos-alternatives", token=admin)
    assert [(m["id"], m["loose_units"]) for m in alternatives["items"]] == [(item["id"],18)]
    expect_error(409, base, "/sales", basket(line("strip", 1), line("piece", 9)), admin)
    expect_error(409, base, url, dict(strips_per_pack=2), admin, "PATCH")
    assert balance() == (0, 18)
    returns = f"/returns/sales/{sale['id']}"
    units = {r["unit_label"]: r for r in request(base, returns, token=admin)["lines"]}
    def restock(quantities):
        data = dict(request_id=str(uuid4()), lines=[dict(line_id=units[k]["id"], quantity=q, counter_quantity=q)
                                                    for k,q in quantities.items()])
        quote = request(base, returns + "/preview", data, admin)
        data["expected_total"] = quote["total"]
        voucher = request(base, returns + "/post", data, admin)
        assert request(base, returns + "/post", data, admin) == voucher
        return voucher["total"]
    assert restock(dict(Strip=1, Tablet=1)) == 33 and balance() == (0, 29)
    assert restock(dict(Box=1, Tablet=1)) == 93 and balance() == (2, 0)
    count = dict(request_id=str(uuid4()), medicine_id=item["id"], expected=2, counted=1,
                 expected_loose=0, counted_loose=7)
    request(base, "/stocktakes", count, admin)
    assert balance() == (1, 7)
    expect_error(409, base, "/stocktakes", dict(count, request_id=str(uuid4()), expected=1), admin)
    request(base, f"/shifts/{shift['id']}/end", dict(closing_cash=0), admin)


def supplier_account_checks(base, token, item, day):
    def api(route, body=None, method=None):
        return request(base, route, body, token, method)

    directories = "/operations/directories"
    vendor = api(directories + "/suppliers", {"name": "New vendor"})["id"]
    warehouse = api(directories + "/warehouses", {"name": "Receiving"})["id"]
    vendor_url = f"{directories}/suppliers/{vendor}"
    store_url = f"{directories}/warehouses/{warehouse}"
    account = f"/operations/suppliers/{vendor}"
    api(vendor_url, {"name": "External supplier", "opening_balance": "-20.50"}, "PUT")
    movements = f"/operations/movements?start={day}&end={day}"
    before = Decimal(str(api(movements)["closing"]))
    expiry = (date.today() + timedelta(days=240)).isoformat()
    line = dict(medicine_id=item["id"], batch="ACC", expires=expiry, quantity=5, cost=20)
    body = dict(supplier_id=vendor, warehouse_id=warehouse, reference="QA-DEBT", method="CASH",
                paid="30.00", expected_balance="-20.50", lines=[line])
    bill = api("/operations/purchases", body)
    assert Decimal(str(bill["balance"])) == Decimal("49.50")
    for url in (vendor_url, store_url):
        expect_error(409, base, url, None, token, "DELETE")
    payment = dict(direction="PAY", amount="9.50", method="CASH", request_id=str(uuid4()))
    for _ in range(2):
        assert Decimal(str(api(account + "/settlements", payment)["balance"])) == 40
    route = f"/returns/purchases/{bill['id']}"
    info = api(route)
    refund = dict(supplier_method="ACCOUNT", request_id=str(uuid4()),
                  lines=[dict(line_id=info["lines"][0]["id"], quantity=5)])
    refund["expected_total"] = api(route + "/preview", refund)["total"]
    assert api(route + "/post", refund)["method"] == "ACCOUNT"
    assert Decimal(str(api(account + "/statement")["balance"])) == -60
    collect = dict(direction="COLLECT", amount=60, method="CASH", request_id=str(uuid4()))
    assert Decimal(str(api(account + "/settlements", collect)["balance"])) == 0
    assert Decimal(str(api(movements)["closing"])) == before + Decimal("20.50")
    assert [r["kind"] for r in api(account + "/statement")["entries"]] == [
        "COLLECT", "RETURN", "PAY", "INVOICE", "OPENING"
    ]
    api(vendor_url, {"name": "Renamed supplier"}, "PUT")
    for url in (vendor_url, store_url):
        assert api(url, method="DELETE")["archived"]
        api(url + "/restore", method="POST")
    rows = api(f"/reports/lines/received?start={day}&end={day}")
    assert next(r for r in rows if r["reference"] == "QA-DEBT")["party"] == "External supplier"
    customer = api("/customers", {"name": "New customer"})
    customer_url = f"/customers/{customer['id']}"
    api(customer_url, {"name": "Renamed customer"}, "PUT")
    assert not api(customer_url, method="DELETE")["archived"]


def delivery_checks(base, admin):
    item = request(base, "/medicines", dict(name="QA delivery", unit_price=60, stock_quantity=1,
        min_stock=0, dosage_form="Tablet", strips_per_pack=3, pieces_per_strip=10,
        expiry_date=(date.today()+timedelta(days=100)).isoformat()), admin)
    data = dict(payment_method="CASH", amount_received=50, checkout_key=str(uuid4()),
                delivery_fee=12, delivery_address="Test address", customer_phone="01000000000",
                items=[dict(medicine_id=item["id"], quantity=1, sale_unit="strip"),
                       dict(medicine_id=item["id"], quantity=3, sale_unit="piece")])
    sale = request(base, "/sales", data, admin)
    assert sale["total"] == 38 and sale["change_due"] == 12
    assert request(base, "/sales", data, admin)["id"] == sale["id"]
    printed = request(base, f"/sales/{sale['id']}/receipt", token=admin)["sale"]
    assert printed["delivery_fee"] == 12 and printed["delivery_address"] == "Test address"
    inventory = request(base, "/medicines?search=" + item["barcode"], token=admin)[0]
    assert (inventory["stock_quantity"], inventory["loose_units"]) == (0, 17)
    overview = request(base, "/dashboard/summary", token=admin)
    assert all("delivery_address" not in entry for entry in overview["recent_sales"])


def main(executable):
    with tempfile.TemporaryDirectory(prefix="PharmaSys smoke ") as directory:
        secret = secrets.token_urlsafe(40)
        credentials = {"username": "qa", "password": secrets.token_urlsafe(24)}
        admin = dict(credentials, full_name="Packaging QA")
        with running_api(executable, directory, secret) as base:
            assert request(base, "/setup/status")["required"]
            token = request(base, "/setup/admin", admin)["access_token"]
            assert request(base, "/auth/me", token=token)["role"] == "ADMIN"
            try:
                request(base, "/setup/admin", admin)
            except HTTPError as exc:
                assert exc.code == 409
            else:
                raise AssertionError("Duplicate first admin accepted")
            item = request(
                base,
                "/medicines",
                {
                    "name": "Demo item",
                    "stock_quantity": 3,
                    "min_stock": 1,
                    "unit_price": 5,
                    "unit_cost": 2,
                    "expiry_date": (date.today() + timedelta(days=400)).isoformat(),
                },
                token,
            )
            assert item["barcode"].startswith("PS")
            staff = {"username": "cashier", "password": "01234567"}
            request(base, "/staff", dict(staff, full_name="Test Cashier"), token)
            cashier = request(base, "/auth/login", staff)["access_token"]
            shift = request(base, "/shifts/start", {"opening_cash": 20}, cashier)
            sale = request(
                base,
                "/sales",
                {
                    "payment_method": "CASH",
                    "amount_received": 10,
                    "items": [{"medicine_id": item["id"], "quantity": 1}],
                },
                cashier,
            )
            assert sale["total"] == 5 and sale["change_due"] == 5
            closed = request(base, f"/shifts/{shift['id']}/end", {"closing_cash": 24}, cashier)
            assert closed["variance"] == -1 and closed["invoice_count"] == 1
            # The API persists its sale timestamps as UTC, including with naive SQLite datetimes.
            sold = datetime.fromisoformat(sale["created_at"]).replace(tzinfo=timezone.utc)
            day = sold.astimezone(ZoneInfo("Africa/Cairo")).date().isoformat()
            report = request(base, f"/reports/sales?start_date={day}&end_date={day}", token=token)
            assert report["total_revenue"] == 5 and report["gross_profit"] == 3
            station_checks(base, token, cashier, shift, item, day, directory)
            with closing(sqlite3.connect(Path(directory) / "smoke.db")) as audit:
                totals = "SELECT (SELECT count(*) FROM purchases), (SELECT count(*) FROM treasury_entries), (SELECT count(*) FROM sales)"
                before = audit.execute(totals).fetchone()
                assert stocktake_checks(base, token, cashier) == 4
                team_access_checks(base, token, cashier)
                assert before == audit.execute(totals).fetchone()
            return_checks(base, token, cashier, day)
            selling_unit_checks(base, token)
            supplier_account_checks(base, token, item, day)
            delivery_checks(base, token)
        # Restore the verified backup as the live database of this disposable installation.
        recovery = Path(directory) / "Recovered pharmacy"
        recovery.mkdir()
        (Path(directory) / "restore.sqlite3").rename(recovery / "smoke.db")
        with running_api(executable, recovery, secret) as base:
            assert not request(base, "/setup/status")["required"]
            token = request(base, "/auth/login", credentials)["access_token"]
            catalog = request(base, "/medicines?search=" + item["barcode"], token=token)
            assert len(catalog) == 1 and catalog[0]["stock_quantity"] == 3
            inventory = request(base, "/medicines/inventory?limit=1", token=token)
            assert inventory["count"] == 27618 and inventory["summary"]["units"] == 3
    print(
        "Packaged API passed username login, checkout, delivery, barcode lots, receiving, transfers, stocktake, supplier accounts, settlements, returns, treasury, permissions and backup restore."
    )


if __name__ == "__main__":
    main(Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else DEFAULT_EXE)
