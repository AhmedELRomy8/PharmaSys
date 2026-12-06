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

export function ReportsPage() {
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
        if (current) setError(loadError instanceof Error ? loadError.message : "Could not load the sales report.");
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => { current = false; };
  }, [range, reloadKey]);

  function applyRange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (draft.start > draft.end) {
      setError("The start date must be on or before the end date.");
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
      setDownloadError(downloadFailure instanceof Error ? downloadFailure.message : "Could not download this report.");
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
          <p className="eyebrow">FINANCE &amp; PERFORMANCE</p>
          <h1>Sales reports</h1>
          <p className="page-subtitle">Review collected revenue, payment mix, and gross profit for your pharmacy.</p>
        </div>
        <button className="button button-secondary" type="button" onClick={() => setReloadKey((key) => key + 1)} disabled={loading}>
          <RefreshCw size={15} className={loading ? "reports-spin" : ""} /> Refresh
        </button>
      </section>

      <section className="reports-filter panel" aria-label="Report date range">
        <div className="reports-filter-copy">
          <span className="reports-filter-icon"><CalendarDays size={17} /></span>
          <div><strong>Report period</strong><small>Dates are grouped in Africa/Cairo time.</small></div>
        </div>
        <form className="reports-filter-form" onSubmit={applyRange}>
          <label>From<input type="date" value={draft.start} max={draft.end} onChange={(event) => setDraft({ ...draft, start: event.target.value })} required /></label>
          <span className="reports-date-separator" aria-hidden="true">to</span>
          <label>To<input type="date" value={draft.end} min={draft.start} max={cairoToday()} onChange={(event) => setDraft({ ...draft, end: event.target.value })} required /></label>
          <button className="button button-primary" type="submit" disabled={loading}>Apply dates</button>
        </form>
        <div className="reports-presets" aria-label="Quick date ranges">
          <button type="button" onClick={() => choosePreset(7)}>7 days</button>
          <button type="button" onClick={() => choosePreset(30)}>30 days</button>
          <button type="button" onClick={() => choosePreset(90)}>90 days</button>
        </div>
      </section>

      {error && <div className="form-alert form-alert-error" role="alert">{error}</div>}
      {downloadError && <div className="form-alert form-alert-error" role="alert">{downloadError}</div>}

      {loading && !report ? (
        <section className="panel reports-loading" aria-live="polite"><span className="loading-pulse" /> Loading sales report…</section>
      ) : report ? (
        <>
          <section className="reports-summary" aria-label="Sales report summary">
            <article className="reports-stat reports-stat-revenue">
              <div className="reports-stat-top"><span className="reports-stat-icon"><Wallet size={17} /></span><span className="reports-stat-tag">Collected</span></div>
              <p>Total revenue</p><strong>{formatCurrency(report.total_revenue)}</strong><small>{report.invoice_count} invoices · {rangeLabel}</small>
            </article>
            <article className="reports-stat">
              <div className="reports-stat-top"><span className="reports-stat-icon reports-icon-blue"><FileSpreadsheet size={17} /></span><span className="reports-stat-tag">Average</span></div>
              <p>Average invoice</p><strong>{formatCurrency(report.average_invoice)}</strong><small>Per completed sale</small>
            </article>
            <article className="reports-stat reports-stat-profit">
              <div className="reports-stat-top"><span className="reports-stat-icon reports-icon-green"><ChartColumnIncreasing size={17} /></span><span className="reports-stat-tag">Gross</span></div>
              <p>Gross profit</p><strong>{report.invoice_count === 0 ? "No sales" : report.gross_profit === null ? "Not available" : formatCurrency(report.gross_profit)}</strong>
              <small>{report.invoice_count ? `${report.costed_invoice_count} of ${report.invoice_count} invoices costed` : "Available when sales are recorded"}</small>
            </article>
            <article className="reports-stat">
              <div className="reports-stat-top"><span className="reports-stat-icon reports-icon-violet"><ShieldCheck size={17} /></span><span className="reports-stat-tag">Coverage</span></div>
              <p>Cost coverage</p><strong>{report.profit_coverage_percent.toFixed(1)}%</strong><small>{report.invoice_count ? `${report.uncosted_invoice_count} invoices need cost data` : "No sales in this period"}</small>
            </article>
          </section>

          <section className="reports-content-grid">
            <article className="panel reports-trend-panel">
              <div className="panel-heading reports-panel-heading">
                <div><h2>Daily revenue</h2><p>{rangeLabel} · Cairo local dates</p></div>
                <button className="button button-secondary reports-download" type="button" onClick={() => void downloadCsv()} disabled={downloading || loading}>
                  <Download size={15} /> {downloading ? "Preparing…" : "Export CSV"}
                </button>
              </div>
              {report.daily.length ? (
                <div className="reports-chart" role="img" aria-label={`Daily revenue from ${range.start} through ${range.end}`}>
                  {report.daily.map((day) => {
                    const height = maxDailyRevenue ? Math.max(4, (day.total_revenue / maxDailyRevenue) * 100) : 4;
                    return (
                      <div className="reports-chart-column" key={day.report_date} title={`${formatDate(day.report_date)}: ${formatCurrency(day.total_revenue)}`}>
                        <div className="reports-chart-track"><span className="reports-chart-bar" style={{ height: `${height}%` }} /></div>
                        <small>{new Intl.DateTimeFormat("en", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${day.report_date}T12:00:00Z`))}</small>
                      </div>
                    );
                  })}
                </div>
              ) : <div className="reports-empty">No days in this report range.</div>}
              <div className="reports-payment-mix">
                <div><span className="reports-payment-dot reports-cash-dot" /><span>Cash</span><strong>{formatCurrency(report.cash_revenue)}</strong></div>
                <div><span className="reports-payment-dot reports-card-dot" /><span>Card</span><strong>{formatCurrency(report.card_revenue)}</strong></div>
                <p>Revenue is based on the paid invoice total.</p>
              </div>
            </article>

            <article className="panel reports-weekly-panel">
              <div className="panel-heading"><div><h2>Weekly summary</h2><p>Weeks follow Monday–Sunday</p></div></div>
              {report.weekly.length ? <div className="table-wrap reports-weekly-wrap">
                <table className="data-table reports-weekly-table">
                  <thead><tr><th>Period</th><th>Invoices</th><th>Revenue</th><th>Gross profit</th></tr></thead>
                  <tbody>{report.weekly.map((week: WeeklySalesReport) => (
                    <tr key={week.start_date}>
                      <td><strong>{formatDate(week.start_date)} – {formatDate(week.end_date)}</strong>{week.is_partial && <small>Partial week</small>}</td>
                      <td>{week.invoice_count}</td>
                      <td className="total-cell">{formatCurrency(week.total_revenue)}</td>
                      <td>{week.invoice_count === 0 ? <span className="table-muted">No sales</span> : week.gross_profit === null ? <span className="table-muted">Incomplete costs</span> : formatCurrency(week.gross_profit)}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div> : <div className="reports-empty">No weekly totals available.</div>}
            </article>
          </section>

          <section className="panel reports-detail-panel">
            <div className="panel-heading"><div><h2>Daily breakdown</h2><p>Collected revenue and cost coverage for each day</p></div><span className="reports-row-count">{report.daily.length} days</span></div>
            <div className="table-wrap reports-detail-wrap">
              <table className="data-table reports-detail-table">
                <thead><tr><th>Date</th><th>Invoices</th><th>Cash</th><th>Card</th><th>Total revenue</th><th>Gross profit</th><th>Costed</th></tr></thead>
                <tbody>{report.daily.map((day) => (
                  <tr key={day.report_date}>
                    <td>{formatDate(day.report_date)}</td><td>{day.invoice_count}</td><td>{formatCurrency(day.cash_revenue)}</td><td>{formatCurrency(day.card_revenue)}</td>
                    <td className="total-cell">{formatCurrency(day.total_revenue)}</td>
                    <td>{day.invoice_count === 0 ? <span className="table-muted">No sales</span> : day.gross_profit === null ? <span className="table-muted">No cost data</span> : formatCurrency(day.gross_profit)}</td>
                    <td><span className={day.profit_coverage_percent === 100 ? "reports-coverage reports-coverage-complete" : "reports-coverage"}>{day.costed_invoice_count}/{day.invoice_count}</span></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
            <div className="reports-footnote"><ShieldCheck size={15} /><span>Gross profit uses each sale’s saved unit-cost snapshot. Invoices with missing item costs are excluded from profit, never treated as zero.</span></div>
          </section>
        </>
      ) : !error ? <section className="panel reports-empty">No report data is available for this range.</section> : null}
    </div>
  );
}
