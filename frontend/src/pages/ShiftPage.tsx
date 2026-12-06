import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { BadgeCheck, Clock3, Coins, LogIn, LogOut, RefreshCw, ReceiptText, Wallet } from "lucide-react";
import { currentShift, endShift, listShifts, startShift } from "../api";
import { formatCurrency, formatDateTime } from "../format";
import type { ShiftRecord, User } from "../types";

interface ShiftPageProps {
  user: User;
}

export function ShiftPage({ user }: ShiftPageProps) {
  const [active, setActive] = useState<ShiftRecord | null>(null);
  const [records, setRecords] = useState<ShiftRecord[]>([]);
  const [openingCash, setOpeningCash] = useState("0.00");
  const [countedCash, setCountedCash] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [now, setNow] = useState(Date.now());

  const refresh = useCallback(async (showLoading = false) => {
    if (showLoading) setLoading(true);
    try {
      const [current, history] = await Promise.all([
        currentShift(),
        user.role === "ADMIN" ? listShifts() : Promise.resolve([]),
      ]);
      setActive(current);
      setRecords(history);
      setError("");
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load shift information.");
    } finally {
      setLoading(false);
    }
  }, [user.role]);

  useEffect(() => {
    void refresh(true);
    const refreshTimer = window.setInterval(() => void refresh(), 30_000);
    const clockTimer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => {
      window.clearInterval(refreshTimer);
      window.clearInterval(clockTimer);
    };
  }, [refresh]);

  const summary = useMemo(() => ({
    open: records.filter((record) => record.ended_at === null).length,
    cashSales: records.reduce((total, record) => total + record.cash_sales_total, 0),
    variance: records.reduce((total, record) => total + (record.variance ?? 0), 0),
  }), [records]);

  async function handleStart(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const amount = Number(openingCash);
    if (!Number.isFinite(amount) || amount < 0) {
      setError("Enter a valid opening cash amount.");
      return;
    }
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await startShift(amount);
      setNotice("Your shift is open. Cash sales will be included in the drawer summary.");
      await refresh();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not start this shift.");
    } finally {
      setSaving(false);
    }
  }

  async function handleEnd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!active) return;
    const amount = Number(countedCash);
    if (!Number.isFinite(amount) || amount < 0) {
      setError("Enter a valid counted cash amount.");
      return;
    }
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await endShift(active.id, amount);
      setCountedCash("");
      setNotice("Your shift has ended. The cash difference is available in the shift log.");
      await refresh();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not end this shift.");
    } finally {
      setSaving(false);
    }
  }

  const elapsed = active ? formatElapsed(active.started_at, now) : "";

  return (
    <div className="page-stack">
      <div className="page-heading shift-heading">
        <div>
          <p className="eyebrow">ATTENDANCE & CASH DRAWER</p>
          <h1>{user.role === "ADMIN" ? "Shift overview" : "My shift"}</h1>
          <p className="page-subtitle">Start work, track cash payments, and reconcile the drawer when you finish.</p>
        </div>
        <button type="button" className="button button-secondary" onClick={() => void refresh(true)} disabled={loading}>
          <RefreshCw size={15} /> Refresh
        </button>
      </div>

      {notice && <p className="inline-success" role="status">{notice}</p>}
      {error && <p className="inline-error" role="alert">{error}</p>}

      <section className="panel shift-current-panel" aria-labelledby="current-shift-title">
        <div className="shift-panel-heading">
          <div>
            <p className="eyebrow">YOUR COUNTER</p>
            <h2 id="current-shift-title">Current shift</h2>
          </div>
          {active ? (
            <span className="status-badge status-good"><span className="badge-dot" /> On duty</span>
          ) : (
            <span className="status-badge status-neutral"><span className="badge-dot" /> Off duty</span>
          )}
        </div>

        {loading ? (
          <div className="table-loading" aria-live="polite">Loading shift information…</div>
        ) : active ? (
          <>
            <div className="shift-live-summary">
              <article><span>Started</span><strong>{formatDateTime(active.started_at)}</strong></article>
              <article><span>Time on duty</span><strong>{elapsed}</strong></article>
              <article><span>Opening cash</span><strong>{formatCurrency(active.opening_cash)}</strong></article>
            </div>
            <div className="shift-cash-summary">
              <article><span><Coins size={15} /> Cash sales</span><strong>{formatCurrency(active.cash_sales_total)}</strong></article>
              <article><span><ReceiptText size={15} /> Cash invoices</span><strong>{active.invoice_count}</strong></article>
              <article><span><Wallet size={15} /> Expected in drawer</span><strong>{formatCurrency(active.expected_cash)}</strong></article>
            </div>
            <form className="shift-action-form" onSubmit={handleEnd}>
              <label>Counted cash (EGP)
                <input required min="0" step="0.01" type="number" inputMode="decimal" value={countedCash} onChange={(event) => setCountedCash(event.target.value)} placeholder="Enter the physical drawer total" />
              </label>
              <button className="button button-primary" type="submit" disabled={saving}>
                <LogOut size={16} /> {saving ? "Closing…" : "End shift and reconcile"}
              </button>
            </form>
            <p className="shift-help">Expected cash is the opening float plus cash sale totals. Card payments are excluded.</p>
          </>
        ) : (
          <form className="shift-start-form" onSubmit={handleStart}>
            <div className="shift-start-copy">
              <span className="shift-icon"><Clock3 size={20} /></span>
              <div><strong>Ready to start work?</strong><p>Record the cash already in your drawer before checkout begins.</p></div>
            </div>
            <label>Opening cash (EGP)
              <input min="0" step="0.01" type="number" inputMode="decimal" value={openingCash} onChange={(event) => setOpeningCash(event.target.value)} />
            </label>
            <button className="button button-primary" type="submit" disabled={saving}>
              <LogIn size={16} /> {saving ? "Starting…" : "Start shift"}
            </button>
          </form>
        )}
      </section>

      {user.role === "ADMIN" && (
        <>
          <section className="inventory-summary shift-summary-cards" aria-label="Shift summary">
            <ShiftMetric icon={<Clock3 size={17} />} label="Open shifts" value={String(summary.open)} detail="Across this pharmacy" />
            <ShiftMetric icon={<Coins size={17} />} label="Cash sales" value={formatCurrency(summary.cashSales)} detail="Latest 100 shift records" />
            <ShiftMetric icon={<BadgeCheck size={17} />} label="Cash difference" value={formatCurrency(summary.variance)} detail="Net variance on closed shifts" />
          </section>

          <section className="panel shift-history-panel">
            <div className="shift-panel-heading">
              <div><h2>Staff shift log</h2><p>Review attendance, cash activity, and drawer differences for this pharmacy.</p></div>
              <span className="table-count">{records.length} records</span>
            </div>
            {loading ? (
              <div className="table-loading" aria-live="polite">Loading shift history…</div>
            ) : records.length ? (
              <div className="table-wrap">
                <table className="data-table shift-table">
                  <thead><tr><th>Team member</th><th>Started</th><th>Ended</th><th>Cash sales</th><th>Expected</th><th>Counted</th><th>Difference</th></tr></thead>
                  <tbody>
                    {records.map((record) => (
                      <tr key={record.id}>
                        <td><strong>{record.user_full_name}</strong><small className="shift-invoice-count">{record.invoice_count} cash invoice{record.invoice_count === 1 ? "" : "s"}</small></td>
                        <td>{formatDateTime(record.started_at)}</td>
                        <td>{record.ended_at ? formatDateTime(record.ended_at) : <span className="status-badge status-good"><span className="badge-dot" /> In progress</span>}</td>
                        <td>{formatCurrency(record.cash_sales_total)}</td>
                        <td>{formatCurrency(record.expected_cash)}</td>
                        <td>{record.closing_cash === null ? "—" : formatCurrency(record.closing_cash)}</td>
                        <td className={record.variance === null ? "" : record.variance < 0 ? "shift-variance-negative" : record.variance > 0 ? "shift-variance-positive" : "shift-variance-balanced"}>
                          {record.variance === null ? "—" : formatCurrency(record.variance)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="empty-state compact-empty"><span className="empty-state-icon"><Clock3 size={22} /></span><strong>No shifts recorded yet</strong><span>Team shift records will appear here after staff start work.</span></div>
            )}
            <div className="table-footer"><span>Showing <strong>{records.length}</strong> of the latest <strong>100</strong> records</span><span>Cash differences are counted cash minus expected drawer cash.</span></div>
          </section>
        </>
      )}
    </div>
  );
}

function ShiftMetric({ icon, label, value, detail }: { icon: ReactNode; label: string; value: string; detail: string }) {
  return <article className="inventory-summary-tile shift-metric"><span className="shift-metric-label">{icon}{label}</span><strong>{value}</strong><small>{detail}</small></article>;
}

function formatElapsed(startedAt: string, now: number): string {
  const elapsedMinutes = Math.max(0, Math.floor((now - Date.parse(startedAt)) / 60_000));
  const hours = Math.floor(elapsedMinutes / 60);
  const minutes = elapsedMinutes % 60;
  return `${hours}h ${String(minutes).padStart(2, "0")}m`;
}
