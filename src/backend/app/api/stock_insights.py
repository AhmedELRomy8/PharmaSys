from collections import defaultdict
from contextlib import closing
from datetime import timedelta, timezone
from pathlib import Path
import sqlite3
from typing import Annotated

from fastapi import APIRouter, Query
from sqlalchemy import select

from app.api.dependencies import InventoryUser
from app.api.dependencies import DB
from app.core.clock import PHARMACY_TIME_ZONE, pharmacy_day_bounds_utc, pharmacy_today
from app.core.errors import DomainError
from app.models import Medicine, Sale, SaleItem
from app.operations_models import InvoiceReturn, InvoiceReturnLine
from app.services.composition import composition_key
from app.services.demand import forecast

router = APIRouter(prefix="/stock-insights", tags=["Inventory insights"])
REFERENCE = Path(__file__).resolve().parents[1] / "data/ingredient-reference.sqlite"
Offset = Annotated[int, Query(ge=0)]


@router.get("/reference")
def search_reference(user: InventoryUser, q: Annotated[str, Query(max_length=180)] = "",
                     ingredient: Annotated[str, Query(max_length=1000)] = "", offset: Offset = 0):
    terms, params = [], []
    if ingredient:
        key = composition_key(ingredient)
        if not key:
            return []
        terms.append("composition = ?")
        params.append(key)
    if q.strip():
        terms.append("(instr(lower(name),lower(?)) OR instr(arabic,?) OR instr(lower(ingredient),lower(?)) OR instr(lower(company),lower(?)))")
        params.extend([q.strip()] * 4)
    where = " WHERE " + " AND ".join(terms) if terms else ""
    with closing(sqlite3.connect(REFERENCE.as_uri() + "?mode=ro&immutable=1", uri=True)) as db:
        db.row_factory = sqlite3.Row
        rows = db.execute("SELECT id,name,arabic,ingredient,company,route FROM products" + where +
                          " ORDER BY id LIMIT 30 OFFSET ?", [*params, offset]).fetchall()
    return [dict(row) for row in rows]


@router.get("/matching")
async def matching(user: InventoryUser, db: DB, ingredient: Annotated[str, Query(min_length=1, max_length=1000)],
                   offset: Offset = 0):
    key = composition_key(ingredient)
    if not key:
        return []
    available = ((Medicine.stock_quantity > 0) | (Medicine.loose_units > 0)) & (Medicine.expiry_date > pharmacy_today())
    stmt = select(Medicine.id, Medicine.name, Medicine.manufacturer, Medicine.dosage, Medicine.dosage_form,
                  Medicine.stock_quantity, Medicine.loose_units, Medicine.pieces_per_strip, Medicine.expiry_date, available.label("available")).where(
        Medicine.is_active.is_(True), Medicine.pharmacy_id == user.pharmacy_id, Medicine.composition == key)
    return (await db.execute(stmt.order_by(available.desc().nulls_last(), Medicine.name, Medicine.id).limit(30).offset(offset))).mappings().all()


@router.get("/forecast")
async def stock_forecast(user: InventoryUser, db: DB, medicine_id: Annotated[int | None, Query(gt=0)] = None):
    today = pharmacy_today()
    first = today - timedelta(days=56)
    lo, hi = pharmacy_day_bounds_utc(first, today - timedelta(days=1))
    # Keep history and available stock in equivalent packs across all selling units.
    pack_share = SaleItem.unit_factor * 1.0 / SaleItem.pack_factor
    sales = select(SaleItem.medicine_id, Sale.created_at, SaleItem.quantity * pack_share).join(Sale).where(
        SaleItem.medicine_id.is_not(None), Sale.pharmacy_id == user.pharmacy_id, Sale.created_at >= lo, Sale.created_at < hi)
    restocks = select(SaleItem.medicine_id, InvoiceReturn.created_at, -InvoiceReturnLine.counter_quantity * pack_share).select_from(
        InvoiceReturnLine).join(SaleItem, SaleItem.id == InvoiceReturnLine.sale_item_id).join(
        InvoiceReturn, InvoiceReturn.id == InvoiceReturnLine.return_id).where(InvoiceReturn.pharmacy_id == user.pharmacy_id,
        InvoiceReturn.created_at >= lo, InvoiceReturn.created_at < hi, InvoiceReturnLine.counter_quantity > 0)
    if medicine_id:
        sales = sales.where(SaleItem.medicine_id == medicine_id)
        restocks = restocks.where(SaleItem.medicine_id == medicine_id)
    history = defaultdict(dict)
    stream = await db.stream(sales.union_all(restocks))
    async for mid, stamp, qty in stream:
        local = (stamp if stamp.tzinfo else stamp.replace(tzinfo=timezone.utc)).astimezone(PHARMACY_TIME_ZONE).date()
        history[mid][local] = history[mid].get(local, 0) + float(qty)
    scope = select(Medicine.id, Medicine.name, Medicine.stock_quantity + Medicine.loose_units * 1.0 / (Medicine.pieces_per_strip * Medicine.strips_per_pack)).where(
        Medicine.pharmacy_id == user.pharmacy_id, Medicine.is_active.is_(True))
    if medicine_id:
        scope = scope.where(Medicine.id == medicine_id)
    if not medicine_id and not history:
        return []
    results = []
    # Only IDs with withdrawals need to be ranked; chunk to respect SQLite parameter limits.
    ids = [medicine_id] if medicine_id else list(history)
    for index in range(0, len(ids), 500):
        for mid, name, stock in await db.execute(scope.where(Medicine.id.in_(ids[index:index+500]))):
            stock = float(stock)
            series = history[mid]
            days = (today - min(series)).days if series else 0
            values = [series.get(today - timedelta(days=i), 0) for i in range(days, 0, -1)]
            results.append(dict(id=mid, name=name, stock=stock, **forecast(values, stock, today)))
    if medicine_id and not results:
        raise DomainError(404, "Product was not found.")
    results.sort(key=lambda row: (row["days_left"] if row["days_left"] is not None else 1000, row["name"]))
    return results[:50]
