import csv
import io

from app.schemas import SalesReportRead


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


def _csv_money(value: float) -> str:
    return f"{value:.2f}"


def _csv_optional_money(value: float | None) -> str:
    return "" if value is None else _csv_money(value)
