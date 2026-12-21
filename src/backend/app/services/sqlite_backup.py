from contextlib import closing
from pathlib import Path
import sqlite3


def write_snapshot(source: Path, destination: Path, pharmacy: str) -> None:
    """Write a consistent snapshot to a caller-owned temporary file."""
    with (
        closing(sqlite3.connect(source.resolve().as_uri() + "?mode=ro", uri=True)) as live,
        closing(sqlite3.connect(destination)) as copy,
    ):
        live.backup(copy, pages=128, sleep=0.05)
        if copy.execute("PRAGMA quick_check").fetchone() != ("ok",):
            raise ValueError("SQLite backup integrity check failed.")
        for table in ("users", "medicines", "sales", "shifts", "warehouses", "suppliers",
                      "purchases", "treasury_entries", "supplier_packs", "customers", "account_cash", "customer_opening_payments", "supplier_entries"):
            if table in {"customers", "account_cash", "customer_opening_payments", "supplier_entries"} and not copy.execute(
                "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (table,)
            ).fetchone():
                continue
            if copy.execute(f"SELECT 1 FROM {table} WHERE pharmacy_id != ? LIMIT 1", (pharmacy,)).fetchone():
                raise PermissionError("This database contains multiple pharmacies.")
