import { ArrowDownRight, ArrowRight, ArrowUpRight, Clock3, PackageCheck, Pill, ReceiptText, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { dashboardSummary, listMedicines } from "../api";
import { formatCompactCurrency, formatTime } from "../format";
import type { DashboardSummary, Medicine } from "../types";

interface DashboardPageProps {
  onOpenInventory: () => void;
}

export function DashboardPage({ onOpenInventory }: DashboardPageProps) {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [medicines, setMedicines] = useState<Medicine[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    Promise.all([dashboardSummary(), listMedicines()])
      .then(([dashboard, catalog]) => {
        setSummary(dashboard);
        setMedicines(catalog);
      })
      .catch((loadError: unknown) => {
        setError(loadError instanceof Error ? loadError.message : "Could not load dashboard.");
      });
  }, []);

  const needsAttention = medicines
    .filter((medicine) => isLowStock(medicine) || isExpiringSoon(medicine.expiry_date))
    .slice(0, 5);

  return (
    <div className="page-stack">
      <div className="page-heading dashboard-heading">
        <div>
          <p className="eyebrow">{new Intl.DateTimeFormat("en-EG", { weekday: "long", day: "2-digit", month: "long", year: "numeric" }).format(new Date()).toUpperCase()}</p>
          <h1>Good morning</h1>
          <p className="page-subtitle">Here’s the pulse of your pharmacy today.</p>
        </div>
        <button className="button button-secondary" onClick={onOpenInventory}>
          <Pill size={16} /> Open inventory
        </button>
      </div>

      {error && <p className="inline-error" role="alert">{error}</p>}

      <section className="metric-grid" aria-label="Today's pharmacy metrics">
        <MetricCard
          label="Sales today"
          value={formatCompactCurrency(summary?.sales_today ?? 0)}
          detail={summary ? summary.orders_today + " completed orders" : "Loading…"}
          icon={ReceiptText}
          tint="teal"
          trend={summary && summary.sales_today > 0 ? "Live total" : "No sales yet"}
        />
        <MetricCard
          label="Orders today"
          value={String(summary?.orders_today ?? "—")}
          detail="Completed at the counter"
          icon={PackageCheck}
          tint="blue"
          trend="Today"
        />
        <MetricCard
          label="Units in stock"
          value={new Intl.NumberFormat("en-EG").format(summary?.items_in_stock ?? 0)}
          detail="Across active medicines"
          icon={Pill}
          tint="violet"
          trend="Live inventory"
        />
        <MetricCard
          label="Needs attention"
          value={String((summary?.low_stock_count ?? 0) + (summary?.expiring_soon_count ?? 0))}
          detail={(summary?.low_stock_count ?? 0) + " low stock · " + (summary?.expiring_soon_count ?? 0) + " expiring"}
          icon={TriangleAlert}
          tint="amber"
          trend="Review"
        />
      </section>

      <div className="dashboard-grid">
        <section className="panel recent-panel">
          <div className="panel-heading">
            <div>
              <h2>Recent sales</h2>
              <p>Latest completed invoices</p>
            </div>
            <span className="recent-live-label">Live</span>
          </div>
          {summary?.recent_sales.length ? (
            <div className="table-wrap">
              <table className="data-table recent-sales-table">
                <thead>
                  <tr><th>Invoice</th><th>Customer</th><th>Time</th><th>Payment</th><th className="align-right">Total</th></tr>
                </thead>
                <tbody>
                  {summary.recent_sales.map((sale) => (
                    <tr key={sale.id}>
                      <td><strong>{sale.invoice_number}</strong><small>{sale.items.length} item{sale.items.length === 1 ? "" : "s"}</small></td>
                      <td>{sale.customer_name || "Walk-in customer"}</td>
                      <td><span className="table-muted"><Clock3 size={13} /> {formatTime(sale.created_at)}</span></td>
                      <td><span className="payment-pill">{sale.payment_method === "CASH" ? "Cash" : "Card"}</span></td>
                      <td className="align-right total-cell">{formatCompactCurrency(sale.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="empty-state compact-empty">
              <span className="empty-state-icon"><ReceiptText size={22} /></span>
              <strong>No completed sales yet</strong>
              <span>Invoices will appear here after checkout.</span>
            </div>
          )}
        </section>

        <section className="panel attention-panel">
          <div className="panel-heading">
            <div>
              <h2>Needs attention</h2>
              <p>Stock and expiry follow-up</p>
            </div>
            <button type="button" className="icon-button subtle-icon" aria-label="Review inventory" onClick={onOpenInventory}>
              <ArrowRight size={17} />
            </button>
          </div>
          {needsAttention.length ? (
            <div className="attention-list">
              {needsAttention.map((medicine) => {
                const low = isLowStock(medicine);
                return (
                  <button key={medicine.id} className="attention-row" onClick={onOpenInventory}>
                    <span className={"attention-icon " + (low ? "attention-low" : "attention-expiry")}>
                      {low ? <ArrowDownRight size={16} /> : <Clock3 size={16} />}
                    </span>
                    <span className="attention-copy">
                      <strong>{medicine.name}</strong>
                      <small>{low ? medicine.stock_quantity + " left · threshold " + medicine.min_stock : "Expires " + medicine.expiry_date}</small>
                    </span>
                    <span className={"status-badge " + (low ? "status-warning" : "status-neutral")}>
                      {low ? "Low stock" : "Expiring"}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="empty-state compact-empty">
              <span className="empty-state-icon success-empty"><PackageCheck size={22} /></span>
              <strong>Everything looks steady</strong>
              <span>There are no stock or expiry alerts.</span>
            </div>
          )}
          <div className="attention-footnote">
            <ArrowUpRight size={15} />
            Alerts are calculated from the current catalog.
          </div>
        </section>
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

function isExpiringSoon(dateText: string): boolean {
  const expiry = new Date(dateText + "T00:00:00");
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const daysAway = (expiry.getTime() - now.getTime()) / 86_400_000;
  return daysAway > 0 && daysAway <= 90;
}

function isLowStock(medicine: Medicine): boolean {
  return !isExpired(medicine.expiry_date) && medicine.stock_quantity <= medicine.min_stock;
}

function isExpired(dateText: string): boolean {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return new Date(dateText + "T00:00:00") <= today;
}
