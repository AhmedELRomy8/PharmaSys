import { bi, locale } from "../preferences";
import { t } from "../i18n";
import { ArrowDownRight, ArrowRight, ArrowUpRight, Clock3, PackageCheck, Pill, ReceiptText, RefreshCw, TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { dashboardSummary, inventoryPage } from "../api";
import { formatCompactCurrency, formatTime } from "../format";
import type { DashboardSummary, Medicine } from "../types";

interface DashboardPageProps {
  canOpenInventory: boolean;
  onOpenInventory: () => void;
}

export function DashboardPage({ onOpenInventory, canOpenInventory }: DashboardPageProps) {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [medicines, setMedicines] = useState<Medicine[]>([]);
  const [catalogLoaded, setCatalogLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);

  const refresh = useCallback(async (showLoading = true) => {
    if (showLoading) setLoading(true);
    setError("");
    const [dashboardResult, catalogResult] = await Promise.allSettled([dashboardSummary(), canOpenInventory ? inventoryPage("", "attention", 0, 5) : Promise.resolve({items: []})]);
    const failures: string[] = [];
    if (dashboardResult.status === "fulfilled") {
      setSummary(dashboardResult.value);
      setUpdatedAt(new Date());
    } else {
      failures.push(dashboardResult.reason instanceof Error ? dashboardResult.reason.message : t("Sales metrics could not be loaded."));
    }
    if (catalogResult.status === "fulfilled") {
      setMedicines(catalogResult.value.items);
      setCatalogLoaded(true);
    } else {
      failures.push(catalogResult.reason instanceof Error ? catalogResult.reason.message : t("Inventory alerts could not be loaded."));
    }
    setError(failures.join(" "));
    setLoading(false);
  }, [canOpenInventory]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => {if(!document.hidden) void refresh(false);}, 60_000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const today = cairoToday();
  const needsAttention = useMemo(() => medicines
    .filter((medicine) => isLowStock(medicine, today) || isExpiringSoon(medicine.expiry_date, today))
    .sort((left, right) => {
      const leftLow = isLowStock(left, today);
      const rightLow = isLowStock(right, today);
      if (leftLow !== rightLow) return leftLow ? -1 : 1;
      if (leftLow) return left.stock_quantity - right.stock_quantity;
      return daysUntil(left.expiry_date, today) - daysUntil(right.expiry_date, today);
    })
    .slice(0, 5), [medicines, today]);

  return (
    <div className="page-stack">
      <div className="page-heading dashboard-heading">
        <div>
          <p className="eyebrow">{new Intl.DateTimeFormat(locale(), { weekday: "long", day: "2-digit", month: "long", year: "numeric", timeZone: "Africa/Cairo" }).format(new Date()).toUpperCase()}</p>
          <h1>{cairoGreeting()}</h1>
          <p className="page-subtitle">{t("Here’s the pulse of your pharmacy today.")}</p>
        </div>
        <div className="dashboard-heading-actions">
          <span className="dashboard-updated" aria-live="polite">{updatedAt ? `${t("Updated")} ${formatTime(updatedAt.toISOString())}` : loading ? t("Updating dashboard…") : t("Update unavailable")}</span>
          <button className="button button-secondary" type="button" onClick={() => void refresh()} disabled={loading}>
            <RefreshCw size={15} className={loading ? "dashboard-refreshing" : ""} /> {t("Refresh")} </button>
          {canOpenInventory && <button className="button button-secondary" type="button" onClick={onOpenInventory}>
            <Pill size={16} /> {t("Open inventory")} </button>}
        </div>
      </div>

      {error && <p className="inline-error" role="alert">{summary ? `Some dashboard data may be out of date. ${error}` : error}</p>}

      <section className="metric-grid" aria-label={t("Today's pharmacy metrics")} aria-busy={loading}>
        <MetricCard
          label={t("Sales today")}
          value={summary ? formatCompactCurrency(summary.sales_today) : loading ? "—" : t("Unavailable")}
          detail={summary ? summary.orders_today + t(" completed orders") : loading ? t("Loading today's total…") : t("Sales data could not be loaded")}
          icon={ReceiptText}
          tint="primary"
          trend={summary ? summary.sales_today > 0 ? t("Live total") : t("No sales yet") : loading ? t("Updating") : t("Unavailable")}
        />
        <MetricCard
          label={t("Orders today")}
          value={summary ? String(summary.orders_today) : "—"}
          detail={summary ? t("Completed at the counter") : loading ? t("Loading…") : t("Unavailable")}
          icon={PackageCheck}
          tint="blue"
          trend={t("Today")}
        />
        <MetricCard
          label={t("Units in stock")}
          value={summary ? new Intl.NumberFormat(locale()).format(summary.items_in_stock) : "—"}
          detail={summary ? t("Across active medicines") : loading ? t("Loading inventory…") : t("Unavailable")}
          icon={Pill}
          tint="green"
          trend={t("Live inventory")}
        />
        <MetricCard
          label={t("Needs attention")}
          value={summary ? String(summary.low_stock_count + summary.expiring_soon_count) : "—"}
          detail={summary ? summary.low_stock_count + t(" low stock · ") + summary.expiring_soon_count + t(" expiring") : loading ? t("Loading alerts…") : t("Unavailable")}
          icon={TriangleAlert}
          tint="amber"
          trend={t("Review")}
        />
      </section>

      <div className="dashboard-grid">
        <section className="panel recent-panel">
          <div className="panel-heading">
            <div>
              <h2>{t("Recent sales")}</h2>
              <p>{t("Latest completed invoices")}</p>
            </div>
            <span className="recent-live-label">{t("Live")}</span>
          </div>
          {!summary && loading ? (
            <div className="empty-state compact-empty" aria-live="polite"><span className="empty-state-icon"><Clock3 size={22} /></span><strong>{t("Loading recent sales")}</strong><span>{t("Fetching the latest completed invoices.")}</span></div>
          ) : !summary ? (
            <div className="empty-state compact-empty"><span className="empty-state-icon"><TriangleAlert size={22} /></span><strong>{t("Sales data unavailable")}</strong><span>{t("Refresh the dashboard after checking the API connection.")}</span></div>
          ) : summary.recent_sales.length ? (
            <div className="table-wrap">
              <table className="data-table recent-sales-table">
                <thead>
                  <tr><th>{t("Invoice")}</th><th>{t("Customer")}</th><th>{t("Time")}</th><th>{t("Payment")}</th><th className="align-right">{t("Total")}</th></tr>
                </thead>
                <tbody>
                  {summary.recent_sales.map((sale) => (
                    <tr key={sale.id}>
                      <td><strong>{sale.invoice_number}</strong><small>{sale.items.length} {t("item")}{sale.items.length === 1 ? "" : t("s")}</small></td>
                      <td>{sale.customer_name || t("Walk-in customer")}</td>
                      <td><span className="table-muted"><Clock3 size={13} /> {formatTime(sale.created_at)}</span></td>
                      <td><span className="payment-pill">{sale.payment_method === "CREDIT" ? t("On account") : sale.payment_method === "CASH" ? t("Cash") : t("Card")}</span></td>
                      <td className="align-right total-cell">{formatCompactCurrency(sale.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="empty-state compact-empty">
              <span className="empty-state-icon"><ReceiptText size={22} /></span>
              <strong>{t("No completed sales yet")}</strong>
              <span>{t("Invoices will appear here after checkout.")}</span>
            </div>
          )}
        </section>

        {canOpenInventory && <section className="panel attention-panel">
          <div className="panel-heading">
            <div>
              <h2>{t("Needs attention")}</h2>
              <p>{t("Stock and expiry follow-up")}</p>
            </div>
            <button type="button" className="icon-button subtle-icon" aria-label={t("Review inventory")} onClick={onOpenInventory}>
              <ArrowRight size={17} />
            </button>
          </div>
          {!catalogLoaded && loading ? (
            <div className="empty-state compact-empty" aria-live="polite"><span className="empty-state-icon"><Clock3 size={22} /></span><strong>{t("Checking inventory")}</strong><span>{t("Reviewing stock and upcoming expiry dates.")}</span></div>
          ) : !catalogLoaded ? (
            <div className="empty-state compact-empty"><span className="empty-state-icon"><TriangleAlert size={22} /></span><strong>{t("Inventory alerts unavailable")}</strong><span>{t("Refresh the dashboard to try again.")}</span></div>
          ) : needsAttention.length ? (
            <div className="attention-list">
              {needsAttention.map((medicine) => {
                const low = isLowStock(medicine, today);
                const expiring = isExpiringSoon(medicine.expiry_date, today);
                const alertLabel = low && expiring ? t("Low · Expiring") : low ? t("Low stock") : t("Expiring");
                const detail = low && expiring
                  ? medicine.stock_quantity + t(" left · expires in ") + daysUntil(medicine.expiry_date, today) + t(" days")
                  : low
                    ? medicine.stock_quantity + t(" left · threshold ") + medicine.min_stock
                    : t("Expires in ") + daysUntil(medicine.expiry_date, today) + t(" days · ") + medicine.expiry_date;
                return (
                  <button key={medicine.id} className="attention-row" onClick={onOpenInventory}>
                    <span className={"attention-icon " + (low ? "attention-low" : "attention-expiry")}>
                      {low ? <ArrowDownRight size={16} /> : <Clock3 size={16} />}
                    </span>
                    <span className="attention-copy">
                      <strong>{medicine.name}</strong>
                      <small>{detail}</small>
                    </span>
                    <span className={"status-badge " + (expiring ? "status-warning" : "attention-low")}>
                      {alertLabel}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="empty-state compact-empty">
              <span className="empty-state-icon success-empty"><PackageCheck size={22} /></span>
              <strong>{t("Everything looks steady")}</strong>
              <span>{t("There are no stock or expiry alerts.")}</span>
            </div>
          )}
          <div className="attention-footnote">
            <ArrowUpRight size={15} />{t("Alerts are calculated from the current catalog.")} </div>
        </section>}

        {summary && <section className="panel" aria-labelledby="top-medicines-heading">
          <div className="panel-heading">
            <div>
              <h2 id="top-medicines-heading">{bi("Top medicines today", "الأصناف الأكثر مبيعًا اليوم")}</h2>
              <p>{bi("Today's sales in equivalent packs, after returns", "صافي مبيعات اليوم محسوبًا بالعبوات الكاملة بعد المرتجعات")}</p>
            </div>
          </div>
          {summary.top_medicines.length ? <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th scope="col">{bi("Medicine", "الصنف")}</th><th scope="col" className="align-right">{bi("Packs sold", "العبوات المباعة")}</th></tr></thead>
              <tbody>{summary.top_medicines.map(item => <tr key={item.medicine_id}>
                <td><bdi>{item.name}</bdi></td>
                <td className="align-right"><bdi>{item.packs_sold.toLocaleString(locale(), {maximumFractionDigits: 6})}</bdi></td>
              </tr>)}</tbody>
            </table>
          </div> : <p className="empty-state compact-empty">{bi("No net sales today.", "لا يوجد صافي مبيعات اليوم.")}</p>}
        </section>}
      </div>
    </div>
  );
}

function MetricCard({
  label,
  value,
  detail,
  icon: Icon,
  tint,
  trend,
}: {
  label: string;
  value: string;
  detail: string;
  icon: typeof ReceiptText;
  tint: string;
  trend: string;
}) {
  return (
    <article className="metric-card">
      <div className="metric-top">
        <span className={"metric-icon metric-icon-" + tint}><Icon size={18} /></span>
        <span className={"metric-trend" + (tint === "amber" ? " metric-trend-warn" : "")}>{trend}</span>
      </div>
      <p>{label}</p>
      <strong className="metric-value">{value}</strong>
      <span className="metric-detail">{detail}</span>
    </article>
  );
}

function cairoToday(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${value.year}-${value.month}-${value.day}`;
}

function cairoGreeting(): string {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", hour: "2-digit", hourCycle: "h23" }).format(new Date()));
  return hour < 12 ? t("Good morning") : hour < 17 ? t("Good afternoon") : t("Good evening");
}

function daysUntil(expiryDate: string | null, today = cairoToday()): number {
  const expiry = Date.parse(`${expiryDate}T00:00:00Z`);
  const current = Date.parse(`${today}T00:00:00Z`);
  return Math.round((expiry - current) / 86_400_000);
}

function isExpiringSoon(dateText: string | null, today: string): boolean {
  const daysAway = daysUntil(dateText, today);
  return daysAway > 0 && daysAway <= 90;
}

function isLowStock(medicine: Medicine, today: string): boolean {
  return !!medicine.expiry_date && !isExpired(medicine.expiry_date, today) && medicine.stock_quantity <= medicine.min_stock;
}

function isExpired(dateText: string | null, today: string): boolean {
  return !!dateText && dateText <= today;
}
