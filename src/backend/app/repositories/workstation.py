import gzip
import json
from functools import lru_cache
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.dialects.sqlite import insert

from app.models import Medicine
from app.operations_models import SupplierPack


@lru_cache(maxsize=1)
def pack_index():
    with gzip.open(Path(__file__).parents[1] / "data" / "packs.json.gz", "rt", encoding="utf8") as stream:
        return json.load(stream)


async def medicine(db, pharmacy, code):
    return await db.scalar(select(Medicine).where(Medicine.pharmacy_id == pharmacy, Medicine.barcode == code))


async def supplied_pack(db, pharmacy, code):
    return await db.get(SupplierPack, (pharmacy, code))


async def upsert_packs(db, rows):
    stmt = insert(SupplierPack)
    await db.execute(
        stmt.on_conflict_do_update(
            index_elements=["pharmacy_id", "barcode"],
            set_={"name": stmt.excluded.name, "manufacturer": stmt.excluded.manufacturer},
        ),
        list(rows.values()),
    )
