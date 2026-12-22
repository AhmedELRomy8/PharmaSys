"""Optional Playwright comparison. All browser requests stay inside this process."""

import argparse
import asyncio
import datetime
import hashlib
import json
import mimetypes
import os
import secrets
import sys
from pathlib import Path
from urllib.parse import urlparse

parser = argparse.ArgumentParser(
    description="Capture a built PharmaSys web client against an isolated synthetic ASGI station."
)
parser.add_argument("output", type=Path)
parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[2])
parser.add_argument("--dist", type=Path)
args = parser.parse_args()
root = args.root.resolve()
output = args.output.resolve()
output.mkdir(exist_ok=True, parents=True)
dist = args.dist.resolve() if args.dist else root / "src/frontend/dist"
if not (dist / "index.html").is_file():
    parser.error("Build the frontend before running this check.")
sys.path.insert(0, str(root / "src/backend"))
os.environ.update(
    PHARMASYS_DATABASE_URL="sqlite+aiosqlite:///:memory:",
    PHARMASYS_PRELOAD_INVENTORY="false",
    PHARMASYS_SEED_DEMO_DATA="false",
    PHARMASYS_SECRET_KEY=secrets.token_hex(32),
    PHARMASYS_ALLOW_INITIAL_ADMIN_SETUP="true",
)
import httpx  # noqa: E402
from app.main import app, create_schema, engine  # noqa: E402
from playwright.async_api import async_playwright  # noqa: E402


async def main():
    await create_schema()
    collected = []
    async with (
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://127.0.0.1:8000") as http,
        async_playwright() as play,
    ):
        r = await http.post(
            "/api/setup/admin",
            json={"username": "station", "full_name": "Station Tester", "password": secrets.token_hex(16)},
        )
        assert r.status_code == 201
        token = r.json()["access_token"]
        auth = {"Authorization": "Bearer " + token}
        for i in range(3):
            r = await http.post(
                "/api/medicines",
                headers=auth,
                json=dict(
                    name="Sample " + chr(65 + i),
                    barcode="123456789" + str(i),
                    unit_price=100,
                    unit_cost=75,
                    stock_quantity=10,
                    min_stock=2,
                    expiry_date="2035-05-31",
                    strips_per_pack=2,
                    pieces_per_strip=10,
                ),
            )
            assert r.status_code == 201, r.text
        r = await http.post(
            "/api/customers",
            headers=auth,
            json=dict(name="Example Customer", phone="01000000000", opening_balance=30),
        )
        assert r.status_code == 201
        lock = asyncio.Lock()

        async def handler(route):
            request = route.request
            u = urlparse(request.url)
            if u.hostname != "127.0.0.1":
                return await route.abort()
            if u.path.startswith("/api/"):
                h = {
                    "Access-Control-Allow-Origin": "*",
                    "Access-Control-Allow-Headers": "*",
                    "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, PUT",
                }
                if request.method == "OPTIONS":
                    return await route.fulfill(status=200, headers=h)
                async with lock:
                    r = await http.request(
                        request.method,
                        u.path + "?" + u.query,
                        headers={
                            k: v for k, v in request.headers.items() if k in ("authorization", "content-type")
                        },
                        content=request.post_data_buffer,
                    )
                if r.status_code >= 400:
                    errors.append((r.status_code, u.path))
                data = r.json()

                def norm(d):
                    if isinstance(d, list):
                        return list(map(norm, d))
                    if isinstance(d, dict):
                        return {
                            k: norm(v)
                            for k, v in d.items()
                            if k
                            not in (
                                "created_at",
                                "updated_at",
                                "invoice_number",
                                "checkout_key",
                                "request_id",
                                "access_token",
                                "token",
                                "checkout_hash",
                            )
                        }
                    return d

                collected.append([request.method, u.path, r.status_code, norm(data)])
                await route.fulfill(
                    status=r.status_code, body=r.content, headers={**h, "Content-Type": "application/json"}
                )
            else:
                p = dist / (u.path.strip("/") or "index.html")
                if not p.is_file() or not p.resolve().is_relative_to(dist.resolve()):
                    return await route.abort()
                await route.fulfill(
                    body=p.read_bytes(),
                    content_type={".js": "text/javascript", ".css": "text/css", ".html": "text/html"}.get(
                        p.suffix, mimetypes.guess_type(p.name)[0] or "application/octet-stream"
                    ),
                )

        errors = []
        browser = await play.chromium.launch(args=["--disable-gpu", "--force-color-profile=srgb"])
        for lang, theme, width in [("en", "dark", 1440), ("ar", "light", 1920)]:
            page = await browser.new_page(
                viewport={"width": width, "height": 900}, timezone_id="Africa/Cairo"
            )
            page.on("pageerror", lambda e: errors.append(e.name))
            await page.clock.set_fixed_time(
                datetime.datetime(2026, 12, 15, 10, 0, tzinfo=datetime.timezone.utc)
            )
            page.set_default_timeout(4200)
            await page.route("**/*", handler)
            await page.add_init_script(
                "sessionStorage.setItem('pharmasys.access-token',"
                + json.dumps(token)
                + ");localStorage.setItem('pharmasys.station.v1',"
                + json.dumps(json.dumps(dict(language=lang, theme=theme)))
                + ");"
            )
            await page.goto("http://127.0.0.1:5173/")

            async def snap(n):
                await page.mouse.move(0, 0)
                await page.wait_for_timeout(700)
                await page.evaluate("document.fonts.ready")
                path = output / (lang + "-" + n + ".png")
                layout = await page.evaluate("""() => Array.from(document.querySelectorAll('body *')).map(el=>{
      const {x,y,width,height}=el.getBoundingClientRect()
      return [el.tagName, x,y,width,height,el instanceof HTMLInputElement?el.value:null,
        el.children.length?null:el.textContent]
    })""")
                path.with_suffix(".json").write_text(json.dumps(layout))
                data = await page.screenshot(path=str(path), animations="disabled", caret="hide")
                print(lang, n, hashlib.sha256(data).hexdigest()[:12], flush=True)

            q = page.locator("#pos-search-input")
            await q.wait_for()
            await snap("empty")
            if lang == "en":
                for index, n in [
                    (0, "dashboard"),
                    (2, "customers"),
                    (3, "inventory"),
                    (4, "staff"),
                    (5, "shifts"),
                    (6, "reports"),
                    (7, "purchasing"),
                    (8, "treasury"),
                    (9, "settings"),
                    (1, "pos"),
                ]:
                    await page.locator(".nav-item").nth(index).click()
                    await page.locator(".workspace-" + n).wait_for()
                    if n != "pos":
                        await snap(n)
                await page.locator(".pos-tabs button").nth(1).click()
                await snap("sales-returns")
                await page.locator(".pos-tabs button").first.click()
                await q.wait_for()
            await q.fill("Sample")
            sel = page.locator('.sale-result[aria-selected="true"]')
            await sel.wait_for()
            assert "Sample A" in await sel.inner_text()
            await q.press("ArrowDown")
            assert "Sample B" in await sel.inner_text()
            await snap("search")
            await q.press("Enter")
            await page.locator(".pos-items select").first.wait_for()
            for key in ["F6", "F5", "F4"]:
                await page.keyboard.press(key)
                await page.wait_for_timeout(80)
                assert (
                    await page.locator(".pos-items select").first.input_value()
                    == {"F6": "piece", "F5": "strip", "F4": "pack"}[key]
                )
            await snap("cart")
            await page.keyboard.press("F12")
            await snap("new-line")
            await page.keyboard.press("F1")
            await page.wait_for_timeout(80)
            assert await page.evaluate("document.activeElement.id") == "pos-search-input"
            await q.fill("1234567892")
            await q.press("Enter")
            await page.wait_for_timeout(450)
            assert await page.locator(".pos-items select").count() == 2
            await page.locator(".pos-customer-select").click()
            await page.get_by_text("Example Customer", exact=False).first.click()
            await page.locator('.pos-page[data-registered="true"]').wait_for()
            await page.locator(".pos-received input").fill("25")
            await snap("credit")
            await page.keyboard.press("F10")
            await page.wait_for_timeout(500)
            assert any(x[0:3] == ["POST", "/api/sales", 201] for x in collected)
            assert await page.locator(".pos-items select").count() == 0
            await page.close()
        await browser.close()
        assert not errors, errors
        assert len([x for x in collected if x[0:3] == ["POST", "/api/sales", 201]]) == 2
        (output / ("network.json")).write_text(
            json.dumps(sorted(collected, key=lambda v: json.dumps(v, sort_keys=True)), sort_keys=True)
        )
    await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
