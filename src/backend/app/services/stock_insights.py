from collections import defaultdict
from datetime import timedelta, timezone

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import PHARMACY_TIME_ZONE, pharmacy_day_bounds_utc, pharmacy_today
from app.core.composition import composition_key
from app.core.errors import DomainError
from app.models import User
from app.repositories import stock_insights as queries
from app.services.demand import forecast


def search_reference(q: str, ingredient: str, offset: int):
    key = composition_key(ingredient) if ingredient else ""
    if ingredient and not key:
        return []
    return queries.search_reference(q.strip(), key, offset)


async def matching(user: User, db: AsyncSession, ingredient: str, offset: int):
    key = composition_key(ingredient)
    if not key:
        return []
    return await queries.matching(db, user.pharmacy_id, key, pharmacy_today(), offset)


async def stock_forecast(user: User, db: AsyncSession, medicine_id: int | None):
    today = pharmacy_today()
    first = today - timedelta(days=56)
    lo, hi = pharmacy_day_bounds_utc(first, today - timedelta(days=1))

    history = defaultdict(dict)
    stream = await queries.withdrawals(db, user.pharmacy_id, medicine_id, lo, hi)
    async for mid, stamp, qty in stream:
        local = (
            (stamp if stamp.tzinfo else stamp.replace(tzinfo=timezone.utc))
            .astimezone(PHARMACY_TIME_ZONE)
            .date()
        )
        history[mid][local] = history[mid].get(local, 0) + float(qty)

    if not medicine_id and not history:
        return []
    results = []

    ids = [medicine_id] if medicine_id else list(history)
    async for mid, name, stock in queries.stock_levels(db, user.pharmacy_id, medicine_id, ids):
        stock = float(stock)
        series = history[mid]
        days = (today - min(series)).days if series else 0
        values = [series.get(today - timedelta(days=i), 0) for i in range(days, 0, -1)]
        results.append(dict(id=mid, name=name, stock=stock, **forecast(values, stock, today)))
    if medicine_id and not results:
        raise DomainError(404, "Product was not found.")
    results.sort(key=lambda row: (row["days_left"] if row["days_left"] is not None else 1000, row["name"]))
    return results[:50]
