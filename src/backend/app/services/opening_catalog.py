"""Install the attributed Egyptian assortment, without creating stock movements."""
import gzip
import json
from pathlib import Path

from sqlalchemy.engine import Connection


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
    path = Path(__file__).resolve().parents[1] / "data" / "inventory.json.gz"
    with gzip.open(path, "rt", encoding="utf-8") as stream:
        products = json.load(stream)
    existing = connection.exec_driver_sql("SELECT barcode FROM medicines WHERE pharmacy_id = ?", (pharmacy,))
    gtins = {code.zfill(14) for (code,) in existing if code.isascii() and code.isdigit() and len(code) in (8, 12, 13, 14)}
    rows = [
        (pharmacy, code, " · ".join(filter(None, (name, arabic))), active if len(active) <= 180 else "", maker)
        for code, name, arabic, maker, active in products if code.zfill(14) not in gtins
    ]
    if rows:
        connection.exec_driver_sql(
            "INSERT INTO medicines (pharmacy_id, barcode, name, generic_name, manufacturer, "
            "dosage, dosage_form, package_unit, unit_price, unit_cost, stock_quantity, min_stock, expiry_date, is_active) "
            "VALUES (?, ?, ?, ?, ?, '', '', 'Pack', 0, NULL, 0, 0, NULL, 1) "
            "ON CONFLICT (pharmacy_id, barcode) DO NOTHING", rows
        )
