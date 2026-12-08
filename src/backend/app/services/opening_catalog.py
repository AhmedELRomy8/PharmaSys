"""Install the attributed Egyptian assortment, without creating stock movements."""
import gzip
import json
import sqlite3
from contextlib import closing
from pathlib import Path

from sqlalchemy.engine import Connection
from app.services.composition import composition_key


def install_opening_catalog(connection: Connection, pharmacy: str) -> None:
    connection.exec_driver_sql(
        "CREATE TABLE IF NOT EXISTS inventory_catalog_imports "
        "(pharmacy_id TEXT NOT NULL, revision TEXT NOT NULL, PRIMARY KEY (pharmacy_id, revision))"
    )
    marker = connection.exec_driver_sql(
        "INSERT INTO inventory_catalog_imports VALUES (?, ?) ON CONFLICT DO NOTHING",
        (pharmacy, "eg-drugs-64660b2"),
    )
    if not marker.rowcount:
        return
    data = Path(__file__).resolve().parents[1] / "data"
    shipped = data / "egyptian-products.sqlite3"
    if shipped.is_file():
        with closing(sqlite3.connect(shipped.as_uri() + "?mode=ro&immutable=1", uri=True)) as catalog:
            products = catalog.execute("SELECT barcode, name, arabic, maker, ingredient FROM products").fetchall()
    else:
        with gzip.open(data / "inventory.json.gz", "rt", encoding="utf-8") as stream:
            products = json.load(stream)
    existing = connection.exec_driver_sql("SELECT barcode FROM medicines WHERE pharmacy_id = ?", (pharmacy,))
    gtins = {code.zfill(14) for (code,) in existing if code.isascii() and code.isdigit() and len(code) in (8, 12, 13, 14)}
    rows = [
        (pharmacy, code, " · ".join(filter(None, (name, arabic))), active if len(active) <= 180 else "", maker, composition_key(active) if len(active) <= 180 else "")
        for code, name, arabic, maker, active in products if code.zfill(14) not in gtins
    ]
    if rows:
        connection.exec_driver_sql(
            "INSERT INTO medicines (pharmacy_id, barcode, name, generic_name, manufacturer, composition, "
            "dosage, dosage_form, package_unit, unit_price, unit_cost, stock_quantity, min_stock, expiry_date, is_active) "
            "VALUES (?, ?, ?, ?, ?, ?, '', '', 'Pack', 0, NULL, 0, 0, NULL, 1) "
            "ON CONFLICT (pharmacy_id, barcode) DO NOTHING", rows
        )
