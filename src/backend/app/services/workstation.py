import csv
import io
import os
import tempfile
from pathlib import Path

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.errors import DomainError
from app.db import engine
from app.models import User
from app.repositories import workstation as catalog
from app.repositories.sqlite_backup import write_snapshot


async def lookup(barcode: str, user: User, db: AsyncSession):
    code = barcode.strip()
    med = await catalog.medicine(db, user.pharmacy_id, code)
    if med:
        return dict(
            source="Inventory",
            medicine_id=med.id,
            active=med.is_active,
            name=med.name,
            manufacturer=med.manufacturer,
        )
    supplied = await catalog.supplied_pack(db, user.pharmacy_id, code)
    if supplied:
        return dict(source="Supplier catalog", name=supplied.name, manufacturer=supplied.manufacturer)
    pack = catalog.pack_index().get(code.zfill(14)) if code.isascii() and code.isdigit() else None
    if pack:
        return dict(
            source="eg-drugs · Mahmoud Mohamed (CC BY 4.0)",
            name=pack[0],
            arabic=pack[1],
            manufacturer=pack[2],
        )
    return {"source": None}


async def import_packs(user: User, db: AsyncSession, content: str):
    reader = csv.DictReader(io.StringIO(content.lstrip("\ufeff")))
    if not {"barcode", "name"}.issubset(reader.fieldnames or []):
        raise DomainError(422, "CSV must contain barcode and name columns.")
    rows = {}
    for n, row in enumerate(reader, 2):
        code, name, maker = [(row.get(key) or "").strip() for key in ("barcode", "name", "manufacturer")]
        if not 3 <= len(code) <= 80 or not 2 <= len(name) <= 180 or len(maker) > 120 or code in rows:
            raise DomainError(422, f"Invalid or repeated product at CSV row {n}.")
        rows[code] = dict(pharmacy_id=user.pharmacy_id, barcode=code, name=name, manufacturer=maker)
    if not rows:
        raise DomainError(422, "The file has no products.")
    await catalog.upsert_packs(db, rows)
    await db.commit()
    return {"count": len(rows)}


def snapshot(source):
    fd, filename = tempfile.mkstemp(suffix=".sqlite3")
    os.close(fd)
    try:
        try:
            write_snapshot(source, Path(filename), settings.default_pharmacy_id)
        except PermissionError as exc:
            raise DomainError(403, str(exc)) from exc
        return filename
    except BaseException:
        Path(filename).unlink(missing_ok=True)
        raise


def backup(user: User) -> str:
    if (
        not settings.allow_local_backup
        or user.pharmacy_id != settings.default_pharmacy_id
        or engine.dialect.name != "sqlite"
    ):
        raise DomainError(403, "Database backup is available on an enabled single-pharmacy installation.")
    return snapshot(Path(engine.url.database).resolve())
