import { locale } from "../preferences";
import { ReportPrintOptions } from "../components/ReportPrintOptions";
import { t } from "../i18n";
import { useEffect, useState, type FormEvent } from "react";
import { CalendarDays, ChartColumnIncreasing, Download, FileSpreadsheet, RefreshCw, ShieldCheck, Wallet } from "lucide-react";
import { downloadSalesReportCsv, salesReport } from "../api";
import { formatCurrency, formatDate } from "../format";
import type { SalesReport, WeeklySalesReport } from "../types";

interface DateRange {
  start: string;
  end: string;
}

function cairoToday(): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${value.year}-${value.month}-${value.day}`;
}

function shiftedDate(date: string, days: number): string {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function useInitialRange(): DateRange {
  const today = cairoToday();
  return { start: shiftedDate(today, -6), end: today };
}

export function ReportsPage({ permissions }: { permissions: string[] }) {
  const initialRange = useInitialRange();
  const [draft, setDraft] = useState<DateRange>(initialRange);
  const [range, setRange] = useState<DateRange>(initialRange);
  const [report, setReport] = useState<SalesReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");
  const [downloadError, setDownloadError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError("");
    setReport(null);
    salesReport(range.start, range.end)
      .then((result) => {
        if (current) setReport(result);
      })
      .catch((loadError: unknown) => {
        if (current) setError(loadError instanceof Error ? loadError.message : t("Could not load the sales report."));
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => { current = false; };
  }, [range, reloadKey]);

  function applyRange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (draft.start > draft.end) {
      setError(t("The start date must be on or before the end date."));
      return;
    }
    setRange({ ...draft });
  }

  function choosePreset(days: number) {
    const end = cairoToday();
    const next = { start: shiftedDate(end, -(days - 1)), end };
    setDraft(next);
    setRange(next);
  }

  async function downloadCsv() {
    setDownloading(true);
    setDownloadError("");
    try {
      await downloadSalesReportCsv(range.start, range.end);
    } catch (downloadFailure) {
      setDownloadError(downloadFailure instanceof Error ? downloadFailure.message : t("Could not download this report."));
    } finally {
      setDownloading(false);
    }
  }

  const rangeLabel = `${formatDate(range.start)} – ${formatDate(range.end)}`;
  const maxDailyRevenue = Math.max(0, ...((report?.daily ?? []).map((day) => day.total_revenue)));

  return (
    <div className="page-stack reports-page">
      <section className="page-heading dashboard-heading reports-heading">
        <div>
          <p className="eyebrow">{t("FINANCE")} &amp; {t("PERFORMANCE")}</p>
          <h1>{t("Sales reports")}</h1>
          <p className="page-subtitle">{t("Review collected revenue, payment mix, and gross profit for your pharmacy.")}</p>
        </div>
        <button className="button button-secondary" type="button" onClick={() => setReloadKey((key) => key + 1)} disabled={loading}>
          <RefreshCw size={15} className={loading ? "reports-spin" : ""} /> {t("Refresh")} </button>
      </section>

      <section className="reports-filter panel" aria-label={t("Report date range")}>
        <div className="reports-filter-copy">
          <span className="reports-filter-icon"><CalendarDays size={17} /></span>
          <div><strong>{t("Report period")}</strong><small>{t("Dates are grouped in Africa/Cairo time.")}</small></div>
        </div>
        <form className="reports-filter-form" onSubmit={applyRange}>
          <label>{t("From")}<input type="date" value={draft.start} max={draft.end} onChange={(event) => setDraft({ ...draft, start: event.target.value })} required /></label>
          <span className="reports-date-separator" aria-hidden="true">{t("to")}</span>
          <label>{t("To")}<input type="date" value={draft.end} min={draft.start} max={cairoToday()} onChange={(event) => setDraft({ ...draft, end: event.target.value })} required /></label>
          <button className="button button-primary" type="submit" disabled={loading}>{t("Apply dates")}</button>
        </form>
        <div className="reports-presets" aria-label={t("Quick date ranges")}>
          <button type="button" onClick={() => choosePreset(7)}>{t("7 days")}</button>
          <button type="button" onClick={() => choosePreset(30)}>{t("30 days")}</button>
          <button type="button" onClick={() => choosePreset(90)}>{t("90 days")}</button>
        </div>
      </section>

      {error && <div className="form-alert form-alert-error" role="alert">{error}</div>}
      {downloadError && <div className="form-alert form-alert-error" role="alert">{downloadError}</div>}

      {loading && !report ? (
        <section className="panel reports-loading" aria-live="polite"><span className="loading-pulse" /> {t("Loading sales report…")}</section>
      ) : report ? (
        <>
          <ReportPrintOptions report={report} permissions={permissions} />
          <section className="reports-summary" aria-label={t("Sales report summary")}>
            <article className="reports-stat reports-stat-revenue">
              <div className="reports-stat-top"><span className="reports-stat-icon"><Wallet size={17} /></span><span className="reports-stat-tag">{t("Collected")}</span></div>
              <p>{t("Total revenue")}</p><strong>{formatCurrency(report.total_revenue)}</strong><small>{report.invoice_count} {t("invoices ·")} {rangeLabel}</small>
            </article>
            <article className="reports-stat">
              <div className="reports-stat-top"><span className="reports-stat-icon reports-icon-blue"><FileSpreadsheet size={17} /></span><span className="reports-stat-tag">{t("Average")}</span></div>
              <p>{t("Average invoice")}</p><strong>{formatCurrency(report.average_invoice)}</strong><small>{t("Per completed sale")}</small>
            </article>
            <article className="reports-stat reports-stat-profit">
              <div className="reports-stat-top"><span className="reports-stat-icon reports-icon-green"><ChartColumnIncreasing size={17} /></span><span className="reports-stat-tag">{t("Gross")}</span></div>
              <p>{t("Gross profit")}</p><strong>{report.invoice_count === 0 ? t("No sales") : report.gross_profit === null ? t("Not available") : formatCurrency(report.gross_profit)}</strong>
              <small>{report.invoice_count ? `${report.costed_invoice_count} ${t("of")} ${report.invoice_count} ${t("invoices costed")}` : t("Available when sales are recorded")}</small>
            </article>
            <article className="reports-stat">
              <div className="reports-stat-top"><span className="reports-stat-icon reports-icon-violet"><ShieldCheck size={17} /></span><span className="reports-stat-tag">{t("Coverage")}</span></div>
              <p>{t("Cost coverage")}</p><strong>{report.profit_coverage_percent.toFixed(1)}%</strong><small>{report.invoice_count ? `${report.uncosted_invoice_count} ${t("invoices need cost data")}` : t("No sales in this period")}</small>
            </article>
          </section>

          <section className="reports-content-grid">
            <article className="panel reports-trend-panel">
              <div className="panel-heading reports-panel-heading">
                <div><h2>{t("Daily revenue")}</h2><p>{rangeLabel} {t("· Cairo local dates")}</p></div>
                <button className="button button-secondary reports-download" type="button" onClick={() => void downloadCsv()} disabled={downloading || loading}>
                  <Download size={15} /> {downloading ? t("Preparing…") : t("Export CSV")}
                </button>
              </div>
              {report.daily.length ? (
                <div className="reports-chart" role="img" aria-label={`Daily revenue from ${range.start} through ${range.end}`}>
                  {report.daily.map((day) => {
                    const height = maxDailyRevenue ? Math.max(4, (day.total_revenue / maxDailyRevenue) * 100) : 4;
                    return (
                      <div className="reports-chart-column" key={day.report_date} title={`${formatDate(day.report_date)}: ${formatCurrency(day.total_revenue)}`}>
                        <div className="reports-chart-track"><span className="reports-chart-bar" style={{ height: `${height}%` }} /></div>
                        <small>{new Intl.DateTimeFormat(locale(), { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${day.report_date}T12:00:00Z`))}</small>
                      </div>
                    );
                  })}
                </div>
              ) : <div className="reports-empty">{t("No days in this report range.")}</div>}
              <div className="reports-payment-mix">
                <div><span className="reports-payment-dot reports-cash-dot" /><span>{t("Cash")}</span><strong>{formatCurrency(report.cash_revenue)}</strong></div>
                <div><span className="reports-payment-dot reports-card-dot" /><span>{t("Card")}</span><strong>{formatCurrency(report.card_revenue)}</strong></div>
                <div><span>{t("On account")}</span><strong>{formatCurrency(report.total_revenue - report.cash_revenue - report.card_revenue)}</strong></div>
                <p>{t("Revenue is based on the paid invoice total.")}</p>
              </div>
            </article>

            <article className="panel reports-weekly-panel">
              <div className="panel-heading"><div><h2>{t("Weekly summary")}</h2><p>{t("Weeks follow Monday–Sunday")}</p></div></div>
              {report.weekly.length ? <div className="table-wrap reports-weekly-wrap">
                <table className="data-table reports-weekly-table">
                  <thead><tr><th>{t("Period")}</th><th>{t("Invoices")}</th><th>{t("Revenue")}</th><th>{t("Gross profit")}</th></tr></thead>
                  <tbody>{report.weekly.map((week: WeeklySalesReport) => (
                    <tr key={week.start_date}>
                      <td><strong>{formatDate(week.start_date)} – {formatDate(week.end_date)}</strong>{week.is_partial && <small>{t("Partial week")}</small>}</td>
                      <td>{week.invoice_count}</td>
                      <td className="total-cell">{formatCurrency(week.total_revenue)}</td>
                      <td>{week.invoice_count === 0 ? <span className="table-muted">{t("No sales")}</span> : week.gross_profit === null ? <span className="table-muted">{t("Incomplete costs")}</span> : formatCurrency(week.gross_profit)}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div> : <div className="reports-empty">{t("No weekly totals available.")}</div>}
            </article>
          </section>

          <section className="panel reports-detail-panel">
            <div className="panel-heading"><div><h2>{t("Daily breakdown")}</h2><p>{t("Collected revenue and cost coverage for each day")}</p></div><span className="reports-row-count">{report.daily.length} {t("days")}</span></div>
            <div className="table-wrap reports-detail-wrap">
              <table className="data-table reports-detail-table">
                <thead><tr><th>{t("Date")}</th><th>{t("Invoices")}</th><th>{t("Cash")}</th><th>{t("Card")}</th><th>{t("On account")}</th><th>{t("Total revenue")}</th><th>{t("Gross profit")}</th><th>{t("Costed")}</th></tr></thead>
                <tbody>{report.daily.map((day) => (
                  <tr key={day.report_date}>
                    <td>{formatDate(day.report_date)}</td><td>{day.invoice_count}</td><td>{formatCurrency(day.cash_revenue)}</td><td>{formatCurrency(day.card_revenue)}</td><td>{formatCurrency(day.total_revenue-day.cash_revenue-day.card_revenue)}</td>
                    <td className="total-cell">{formatCurrency(day.total_revenue)}</td>
                    <td>{day.invoice_count === 0 ? <span className="table-muted">{t("No sales")}</span> : day.gross_profit === null ? <span className="table-muted">{t("No cost data")}</span> : formatCurrency(day.gross_profit)}</td>
                    <td><span className={day.profit_coverage_percent === 100 ? "reports-coverage reports-coverage-complete" : "reports-coverage"}>{day.costed_invoice_count}/{day.invoice_count}</span></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
            <div className="reports-footnote"><ShieldCheck size={15} /><span>{t("Gross profit uses each sale’s saved unit-cost snapshot. Invoices with missing item costs are excluded from profit, never treated as zero.")}</span></div>
          </section>
        </>
      ) : !error ? <section className="panel reports-empty">{t("No report data is available for this range.")}</section> : null}
    </div>
  );
}
