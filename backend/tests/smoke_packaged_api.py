"""Run against the bundled Windows API using a disposable database and account."""

from contextlib import contextmanager
from datetime import date, datetime, timedelta, timezone
import json
import os
from pathlib import Path
import secrets
import socket
import subprocess
import sys
import tempfile
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo


DEFAULT_EXE = Path(__file__).resolve().parents[2] / "frontend/release/win-unpacked/resources/backend/PharmaSysBackend.exe"


def request(base, route, payload=None, token=None):
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    data = json.dumps(payload).encode() if payload is not None else None
    with urlopen(Request(base + route, data=data, headers=headers), timeout=5) as response:
        return json.load(response)


@contextmanager
def running_api(executable, directory, secret):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    env = dict(os.environ, PHARMASYS_HOST="127.0.0.1", PHARMASYS_PORT=str(port),
               PHARMASYS_ALLOW_INITIAL_ADMIN_SETUP="true", PHARMASYS_SEED_DEMO_DATA="false",
               PHARMASYS_DATABASE_URL="sqlite+aiosqlite:///./smoke.db", PHARMASYS_SECRET_KEY=secret)
    base = f"http://127.0.0.1:{port}/api"
    with subprocess.Popen([str(executable)], cwd=directory, env=env, creationflags=subprocess.CREATE_NO_WINDOW) as process:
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


def main(executable):
    with tempfile.TemporaryDirectory(prefix="PharmaSys smoke ") as directory:
        secret = secrets.token_urlsafe(40)
        credentials = {"email": "qa@example.test", "password": secrets.token_urlsafe(24)}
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
            item = request(base, "/medicines", {
                "name": "Demo item", "stock_quantity": 3, "min_stock": 1, "unit_price": 5, "unit_cost": 2,
                "expiry_date": (date.today() + timedelta(days=400)).isoformat(),
            }, token)
            assert item["barcode"].startswith("PS")
            staff = {"email": "cashier@example.test", "password": secrets.token_urlsafe(24)}
            request(base, "/staff", dict(staff, full_name="Test Cashier", role="STAFF"), token)
            cashier = request(base, "/auth/login", staff)["access_token"]
            shift = request(base, "/shifts/start", {"opening_cash": 20}, cashier)
            sale = request(base, "/sales", {"payment_method": "CASH", "amount_received": 10,
                           "items": [{"medicine_id": item["id"], "quantity": 1}]}, cashier)
            assert sale["total"] == 5 and sale["change_due"] == 5
            closed = request(base, f"/shifts/{shift['id']}/end", {"closing_cash": 25}, cashier)
            assert closed["variance"] == 0 and closed["invoice_count"] == 1
            # The API persists its sale timestamps as UTC, including with naive SQLite datetimes.
            sold = datetime.fromisoformat(sale["created_at"]).replace(tzinfo=timezone.utc)
            day = sold.astimezone(ZoneInfo("Africa/Cairo")).date().isoformat()
            report = request(base, f"/reports/sales?start_date={day}&end_date={day}", token=token)
            assert report["total_revenue"] == 5 and report["gross_profit"] == 3
        with running_api(executable, directory, secret) as base:
            assert not request(base, "/setup/status")["required"]
            token = request(base, "/auth/login", credentials)["access_token"]
            catalog = request(base, "/medicines", token=token)
            assert len(catalog) == 1 and catalog[0]["stock_quantity"] == 2
    print("Packaged API passed setup, staff login, checkout, drawer, reporting, and restart checks.")


if __name__ == "__main__":
    main(Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else DEFAULT_EXE)
