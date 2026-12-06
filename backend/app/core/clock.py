from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

PHARMACY_TIME_ZONE = ZoneInfo("Africa/Cairo")


def pharmacy_today() -> date:
    return datetime.now(PHARMACY_TIME_ZONE).date()


def pharmacy_day_bounds_utc(start: date, end: date) -> tuple[datetime, datetime]:
    start_local = datetime.combine(start, time.min, tzinfo=PHARMACY_TIME_ZONE)
    end_local = datetime.combine(end + timedelta(days=1), time.min, tzinfo=PHARMACY_TIME_ZONE)
    return start_local.astimezone(timezone.utc), end_local.astimezone(timezone.utc)
