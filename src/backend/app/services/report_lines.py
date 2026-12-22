from datetime import date

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import pharmacy_day_bounds_utc, pharmacy_today
from app.core.errors import DomainError
from app.models import User
from app.repositories import report_lines as lines
from app.services.report_service import (
    MAX_REPORT_DAYS,
)


async def report_lines(section: str, start: date, end: date, user: User, session: AsyncSession):
    required = {
        "stock": ("inventory",),
        "sold": (),
        "received": ("purchasing",),
        "customer_returns": ("pos", "sale_returns"),
        "supplier_returns": ("purchasing", "purchase_returns"),
    }
    if not all(key in user.permissions for key in required[section]):
        raise DomainError(403, "You do not have permission for this action.")
    if start > end or end > pharmacy_today() or (end - start).days >= MAX_REPORT_DAYS:
        raise DomainError(422, "Choose a valid report period.")
    pharmacy = user.pharmacy_id
    if section == "stock":
        return await lines.physical_stock(session, pharmacy)
    lo, hi = pharmacy_day_bounds_utc(start, end)
    return await lines.invoice_activity(session, pharmacy, section, lo, hi)
