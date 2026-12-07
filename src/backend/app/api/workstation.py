import csv
import gzip
import io
import json
import os
from functools import lru_cache
from pathlib import Path
import sqlite3
import tempfile
from typing import Annotated

from fastapi import APIRouter, Body, Depends
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.dialects.sqlite import insert
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.background import BackgroundTask
from starlette.concurrency import run_in_threadpool

from app.api.dependencies import AdminUser
from app.core.config import settings
from app.core.errors import DomainError
from app.db import engine, get_session
from app.models import Medicine
from app.operations_models import SupplierPack

router = APIRouter(prefix="/workstation", tags=["Workstation"])
DB = Annotated[AsyncSession, Depends(get_session)]


@lru_cache(maxsize=1)
def pack_index():
    with gzip.open(
        Path(__file__).parents[1] / "data" / "packs.json.gz", "rt", encoding="utf8"
    ) as stream:
        return json.load(stream)


@router.get("/packs")
async def lookup(barcode: str, user: AdminUser, db: DB):
    code = barcode.strip()
    med = await db.scalar(
        select(Medicine).where(Medicine.pharmacy_id == user.pharmacy_id, Medicine.barcode == code)
    )
    if med:
        return dict(
            source="Inventory",
            medicine_id=med.id,
            active=med.is_active,
            name=med.name,
            manufacturer=med.manufacturer,
        )
    supplied = await db.get(SupplierPack, (user.pharmacy_id, code))
    if supplied:
        return dict(
            source="Supplier catalog", name=supplied.name, manufacturer=supplied.manufacturer
        )
    pack = pack_index().get(code.zfill(14)) if code.isascii() and code.isdigit() else None
    if pack:
        return dict(
            source="eg-drugs · Mahmoud Mohamed (CC BY 4.0)",
            name=pack[0],
            arabic=pack[1],
            manufacturer=pack[2],
        )
    return {"source": None}


@router.post("/packs/import")
async def import_packs(
    user: AdminUser,
    db: DB,
    content: Annotated[str, Body(media_type="text/plain", max_length=2000000)],
):
    reader = csv.DictReader(io.StringIO(content.lstrip("\ufeff")))
    if not {"barcode", "name"}.issubset(reader.fieldnames or []):
        raise DomainError(422, "CSV must contain barcode and name columns.")
    rows = {}
    for n, row in enumerate(reader, 2):
        code, name, maker = [
            (row.get(key) or "").strip() for key in ("barcode", "name", "manufacturer")
        ]
        if (
            not 3 <= len(code) <= 80
            or not 2 <= len(name) <= 180
            or len(maker) > 120
            or code in rows
        ):
            raise DomainError(422, f"Invalid or repeated product at CSV row {n}.")
        rows[code] = dict(pharmacy_id=user.pharmacy_id, barcode=code, name=name, manufacturer=maker)
    if not rows:
        raise DomainError(422, "The file has no products.")
    stmt = insert(SupplierPack)
    await db.execute(
        stmt.on_conflict_do_update(
            index_elements=["pharmacy_id", "barcode"],
            set_={"name": stmt.excluded.name, "manufacturer": stmt.excluded.manufacturer},
        ),
        list(rows.values()),
    )
    await db.commit()
    return {"count": len(rows)}


def snapshot(source):
    fd, filename = tempfile.mkstemp(suffix=".sqlite3")
    os.close(fd)
    try:
        from contextlib import closing

        with (
            closing(sqlite3.connect(source.as_uri() + "?mode=ro", uri=True)) as src,
            closing(sqlite3.connect(filename)) as dst,
        ):
            src.backup(dst)
            if dst.execute("PRAGMA quick_check").fetchone() != ("ok",):
                raise RuntimeError("Backup verification failed.")
            # Whole database downloads are only appropriate for a single pharmacy.
            for table in (
                "users",
                "medicines",
                "sales",
                "shifts",
                "warehouses",
                "suppliers",
                "purchases",
                "treasury_entries",
                "supplier_packs",
            ):
                if dst.execute(
                    f"SELECT 1 FROM {table} WHERE pharmacy_id != ? LIMIT 1",
                    (settings.default_pharmacy_id,),
                ).fetchone():
                    raise DomainError(403, "This database contains multiple pharmacies.")
        return filename
    except BaseException:
        Path(filename).unlink(missing_ok=True)
        raise


@router.get("/backup")
async def backup(user: AdminUser):
    if (
        not settings.allow_local_backup
        or user.pharmacy_id != settings.default_pharmacy_id
        or engine.dialect.name != "sqlite"
    ):
        raise DomainError(
            403, "Database backup is available on an enabled single-pharmacy installation."
        )
    filename = await run_in_threadpool(snapshot, Path(engine.url.database).resolve())
    return FileResponse(
        filename,
        filename="PharmaSys-backup.sqlite3",
        media_type="application/octet-stream",
        headers={"Cache-Control": "no-store"},
        background=BackgroundTask(Path(filename).unlink),
    )
