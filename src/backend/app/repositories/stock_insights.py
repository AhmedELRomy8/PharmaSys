import sqlite3
from contextlib import closing
from pathlib import Path

from sqlalchemy import select

from app.models import Medicine, Sale, SaleItem
from app.operations_models import InvoiceReturn, InvoiceReturnLine

REFERENCE = Path(__file__).resolve().parents[1] / "data/ingredient-reference.sqlite"


def search_reference(q: str, key: str, offset: int):
    terms, params = [], []
    if key:
        terms.append("composition = ?")
        params.append(key)
    if q.strip():
        terms.append(
            "(instr(lower(name),lower(?)) OR instr(arabic,?) OR instr(lower(ingredient),lower(?)) OR instr(lower(company),lower(?)))"
        )
        params.extend([q.strip()] * 4)
    where = " WHERE " + " AND ".join(terms) if terms else ""
    with closing(sqlite3.connect(REFERENCE.as_uri() + "?mode=ro&immutable=1", uri=True)) as db:
        db.row_factory = sqlite3.Row
        rows = db.execute(
            "SELECT id,name,arabic,ingredient,company,route FROM products"
            + where
            + " ORDER BY id LIMIT 30 OFFSET ?",
            [*params, offset],
        ).fetchall()
    return [dict(row) for row in rows]


async def matching(db, pharmacy, key, today, offset):
    available = ((Medicine.stock_quantity > 0) | (Medicine.loose_units > 0)) & (Medicine.expiry_date > today)
    stmt = select(
        Medicine.id,
        Medicine.name,
        Medicine.manufacturer,
        Medicine.dosage,
        Medicine.dosage_form,
        Medicine.stock_quantity,
        Medicine.loose_units,
        Medicine.pieces_per_strip,
        Medicine.expiry_date,
        available.label("available"),
    ).where(Medicine.is_active.is_(True), Medicine.pharmacy_id == pharmacy, Medicine.composition == key)
    return (
        (
            await db.execute(
                stmt.order_by(available.desc().nulls_last(), Medicine.name, Medicine.id)
                .limit(30)
                .offset(offset)
            )
        )
        .mappings()
        .all()
    )


async def withdrawals(db, pharmacy, medicine_id, lo, hi):
    # Keep history and available stock in equivalent packs across all selling units.
    pack_share = SaleItem.unit_factor * 1.0 / SaleItem.pack_factor
    sales = (
        select(SaleItem.medicine_id, Sale.created_at, SaleItem.quantity * pack_share)
        .join(Sale)
        .where(
            SaleItem.medicine_id.is_not(None),
            Sale.pharmacy_id == pharmacy,
            Sale.created_at >= lo,
            Sale.created_at < hi,
        )
    )
    restocks = (
        select(
            SaleItem.medicine_id, InvoiceReturn.created_at, -InvoiceReturnLine.counter_quantity * pack_share
        )
        .select_from(InvoiceReturnLine)
        .join(SaleItem, SaleItem.id == InvoiceReturnLine.sale_item_id)
        .join(InvoiceReturn, InvoiceReturn.id == InvoiceReturnLine.return_id)
        .where(
            InvoiceReturn.pharmacy_id == pharmacy,
            InvoiceReturn.created_at >= lo,
            InvoiceReturn.created_at < hi,
            InvoiceReturnLine.counter_quantity > 0,
        )
    )
    if medicine_id:
        sales = sales.where(SaleItem.medicine_id == medicine_id)
        restocks = restocks.where(SaleItem.medicine_id == medicine_id)
    return await db.stream(sales.union_all(restocks))


async def stock_levels(db, pharmacy, medicine_id, ids):
    scope = select(
        Medicine.id,
        Medicine.name,
        Medicine.stock_quantity
        + Medicine.loose_units * 1.0 / (Medicine.pieces_per_strip * Medicine.strips_per_pack),
    ).where(Medicine.pharmacy_id == pharmacy, Medicine.is_active.is_(True))
    if medicine_id:
        scope = scope.where(Medicine.id == medicine_id)
    # Only IDs with withdrawals need to be ranked; chunk to respect SQLite parameter limits.
    for index in range(0, len(ids), 500):
        for mid, name, stock in await db.execute(scope.where(Medicine.id.in_(ids[index : index + 500]))):
            yield mid, name, stock
