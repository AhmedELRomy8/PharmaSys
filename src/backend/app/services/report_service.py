import csv
import io
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from zoneinfo import ZoneInfo

from app.core.errors import DomainError
from app.models import User
from app.repositories.contracts import ReportingRepository, SalesReportRow
from app.schemas import DailySalesReport, SalesReportRead, WeeklySalesReport
from app.services.sale_service import allocation

CENT = Decimal("0.01")
ZERO = Decimal("0.00")
REPORT_TIMEZONE = ZoneInfo("Africa/Cairo")
MAX_REPORT_DAYS = 366


@dataclass
class _Totals:
    total_revenue: Decimal = ZERO
    invoice_count: int = 0
    cash_revenue: Decimal = ZERO
    card_revenue: Decimal = ZERO
    has_partial_profit: bool = False
    gross_profit: Decimal = ZERO
    costed_invoice_count: int = 0
    uncosted_invoice_count: int = 0

    def add(self, other: "_Totals") -> None:
        self.has_partial_profit |= other.has_partial_profit
        self.total_revenue += other.total_revenue
        self.invoice_count += other.invoice_count
        self.cash_revenue += other.cash_revenue
        self.card_revenue += other.card_revenue
        self.gross_profit += other.gross_profit
        self.costed_invoice_count += other.costed_invoice_count
        self.uncosted_invoice_count += other.uncosted_invoice_count

    @property
    def reported_profit(self) -> float | None:
        return float(self.gross_profit) if self.costed_invoice_count or self.has_partial_profit else None


@dataclass
class _SaleAccumulator:
    sale_id: int
    report_date: date
    total: Decimal
    subtotal: Decimal
    discount: Decimal
    payment_method: str
    cost_of_goods: Decimal = ZERO
    has_items: bool = False
    has_complete_cost: bool = True
    offset: Decimal = ZERO
    manual_profit: Decimal | None = None

    def add(self, row: SalesReportRow) -> None:
        if row.quantity is None:
            self.has_complete_cost = False
            return
        self.has_items = True
        end = self.offset + (row.line_total or ZERO)
        if row.sale_unit == "cash":
            self.manual_profit = (self.manual_profit or ZERO) + allocation(
                self.subtotal - self.discount, self.subtotal, self.offset, end
            )
        self.offset = end
        if row.unit_cost is None:
            self.has_complete_cost = False
            return
        self.cost_of_goods += row.unit_cost * row.quantity


class SalesReportService:
    def __init__(self, reports: ReportingRepository) -> None:
        self.reports = reports

    async def generate(self, admin: User, start_date: date, end_date: date) -> SalesReportRead:
        if "reports" not in admin.permissions:
            raise DomainError(403, "You do not have permission for sales reports.")
        if start_date > end_date:
            raise DomainError(422, "Start date must be on or before end date.")
        if (end_date - start_date).days + 1 > MAX_REPORT_DAYS:
            raise DomainError(422, f"Date range cannot exceed {MAX_REPORT_DAYS} days.")
        if end_date > datetime.now(REPORT_TIMEZONE).date():
            raise DomainError(422, "End date cannot be in the future.")

        start_at = datetime.combine(start_date, time.min, tzinfo=REPORT_TIMEZONE).astimezone(timezone.utc)
        end_at = datetime.combine(end_date + timedelta(days=1), time.min, tzinfo=REPORT_TIMEZONE).astimezone(timezone.utc)
        daily_totals = {
            start_date + timedelta(days=offset): _Totals()
            for offset in range((end_date - start_date).days + 1)
        }
        current_sale: _SaleAccumulator | None = None

        def finish_sale(sale: _SaleAccumulator | None) -> None:
            if sale is None:
                return
            totals_for_day = daily_totals[sale.report_date]
            totals_for_day.total_revenue += sale.total
            totals_for_day.invoice_count += 1
            if sale.payment_method == "CASH":
                totals_for_day.cash_revenue += sale.total
            elif sale.payment_method == "CARD":
                totals_for_day.card_revenue += sale.total
            if sale.has_items and sale.has_complete_cost:
                totals_for_day.gross_profit += sale.subtotal - sale.discount - sale.cost_of_goods
                totals_for_day.costed_invoice_count += 1
            else:
                totals_for_day.uncosted_invoice_count += 1
                if sale.manual_profit is not None:
                    totals_for_day.gross_profit += sale.manual_profit
                    totals_for_day.has_partial_profit = True

        async for row in self.reports.iter_sale_rows(admin.pharmacy_id, start_at, end_at):
            if current_sale is None or row.sale_id != current_sale.sale_id:
                finish_sale(current_sale)
                created_at = _as_utc(row.created_at)
                current_sale = _SaleAccumulator(
                    sale_id=row.sale_id,
                    report_date=created_at.astimezone(REPORT_TIMEZONE).date(),
                    total=Decimal(row.total),
                    subtotal=Decimal(row.subtotal),
                    discount=Decimal(row.discount),
                    payment_method=row.payment_method,
                )
            current_sale.add(row)
        finish_sale(current_sale)

        async for refund in self.reports.iter_refunds(admin.pharmacy_id, start_at, end_at):
            day = daily_totals[_as_utc(refund.created_at).astimezone(REPORT_TIMEZONE).date()]
            day.total_revenue -= refund.total
            if refund.method == "CASH":
                day.cash_revenue -= refund.total
            elif refund.method == "CARD":
                day.card_revenue -= refund.total
            if refund.manual_profit_reversal is not None:
                day.gross_profit -= refund.manual_profit_reversal
                day.has_partial_profit = True
            elif refund.cost_recovered is not None:
                day.gross_profit -= refund.net - refund.cost_recovered
                day.has_partial_profit = True

        totals = _Totals()
        for day_totals in daily_totals.values():
            totals.add(day_totals)

        weekly_totals: dict[date, _Totals] = {}
        weekly_ranges: dict[date, tuple[date, date, bool]] = {}
        for report_day, day_totals in daily_totals.items():
            monday = report_day - timedelta(days=report_day.weekday())
            clipped_start = max(monday, start_date)
            clipped_end = min(monday + timedelta(days=6), end_date)
            weekly_totals.setdefault(monday, _Totals()).add(day_totals)
            weekly_ranges[monday] = (
                clipped_start,
                clipped_end,
                clipped_start != monday or clipped_end != monday + timedelta(days=6),
            )

        daily = [_daily_read(report_date, day_totals) for report_date, day_totals in daily_totals.items()]
        weekly = [
            _weekly_read(
                weekly_ranges[monday][0],
                weekly_ranges[monday][1],
                weekly_ranges[monday][2],
                weekly_totals[monday],
            )
            for monday in sorted(weekly_totals)
        ]
        return SalesReportRead(
            start_date=start_date,
            end_date=end_date,
            timezone_name=REPORT_TIMEZONE.key,
            total_revenue=float(totals.total_revenue),
            invoice_count=totals.invoice_count,
            average_invoice=float(_money(totals.total_revenue / totals.invoice_count)) if totals.invoice_count else 0.0,
            cash_revenue=float(totals.cash_revenue),
            card_revenue=float(totals.card_revenue),
            gross_profit=totals.reported_profit,
            costed_invoice_count=totals.costed_invoice_count,
            uncosted_invoice_count=totals.uncosted_invoice_count,
            profit_coverage_percent=_coverage_percent(totals),
            daily=daily,
            weekly=weekly,
        )


def sales_report_csv(report: SalesReportRead) -> str:
    output = io.StringIO(newline="")
    writer = csv.writer(output)
    writer.writerow(
        [
            "period_type",
            "period_start",
            "period_end",
            "partial_period",
            "total_revenue_egp",
            "invoice_count",
            "cash_revenue_egp",
            "card_revenue_egp",
            "gross_profit_egp",
            "costed_invoice_count",
            "uncosted_invoice_count",
            "profit_coverage_percent",
            "on_account_net_egp",
        ]
    )
    writer.writerow(
        [
            "summary",
            report.start_date.isoformat(),
            report.end_date.isoformat(),
            "",
            _csv_money(report.total_revenue),
            report.invoice_count,
            _csv_money(report.cash_revenue),
            _csv_money(report.card_revenue),
            _csv_optional_money(report.gross_profit),
            report.costed_invoice_count,
            report.uncosted_invoice_count,
            f"{report.profit_coverage_percent:.2f}",
            _csv_money(report.total_revenue - report.cash_revenue - report.card_revenue),
        ]
    )
    for period in report.daily:
        writer.writerow(
            [
                "daily",
                period.report_date.isoformat(),
                period.report_date.isoformat(),
                "false",
                _csv_money(period.total_revenue),
                period.invoice_count,
                _csv_money(period.cash_revenue),
                _csv_money(period.card_revenue),
                _csv_optional_money(period.gross_profit),
                period.costed_invoice_count,
                period.uncosted_invoice_count,
                f"{period.profit_coverage_percent:.2f}",
                _csv_money(period.total_revenue - period.cash_revenue - period.card_revenue),
            ]
        )
    for period in report.weekly:
        writer.writerow(
            [
                "weekly",
                period.start_date.isoformat(),
                period.end_date.isoformat(),
                str(period.is_partial).lower(),
                _csv_money(period.total_revenue),
                period.invoice_count,
                _csv_money(period.cash_revenue),
                _csv_money(period.card_revenue),
                _csv_optional_money(period.gross_profit),
                period.costed_invoice_count,
                period.uncosted_invoice_count,
                f"{period.profit_coverage_percent:.2f}",
                _csv_money(period.total_revenue - period.cash_revenue - period.card_revenue),
            ]
        )
    return output.getvalue()


def _daily_read(report_date: date, totals: _Totals) -> DailySalesReport:
    return DailySalesReport(
        report_date=report_date,
        total_revenue=float(totals.total_revenue),
        invoice_count=totals.invoice_count,
        cash_revenue=float(totals.cash_revenue),
        card_revenue=float(totals.card_revenue),
        gross_profit=totals.reported_profit,
        costed_invoice_count=totals.costed_invoice_count,
        uncosted_invoice_count=totals.uncosted_invoice_count,
        profit_coverage_percent=_coverage_percent(totals),
    )


def _weekly_read(
    start_date: date,
    end_date: date,
    is_partial: bool,
    totals: _Totals,
) -> WeeklySalesReport:
    return WeeklySalesReport(
        start_date=start_date,
        end_date=end_date,
        is_partial=is_partial,
        total_revenue=float(totals.total_revenue),
        invoice_count=totals.invoice_count,
        cash_revenue=float(totals.cash_revenue),
        card_revenue=float(totals.card_revenue),
        gross_profit=totals.reported_profit,
        costed_invoice_count=totals.costed_invoice_count,
        uncosted_invoice_count=totals.uncosted_invoice_count,
        profit_coverage_percent=_coverage_percent(totals),
    )


def _coverage_percent(totals: _Totals) -> float:
    if not totals.invoice_count:
        return 0.0
    return round(100 * totals.costed_invoice_count / totals.invoice_count, 2)


def _money(value: Decimal) -> Decimal:
    return value.quantize(CENT, rounding=ROUND_HALF_UP)


def _as_utc(value: datetime) -> datetime:
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)


def _csv_money(value: float) -> str:
    return f"{value:.2f}"


def _csv_optional_money(value: float | None) -> str:
    return "" if value is None else _csv_money(value)
