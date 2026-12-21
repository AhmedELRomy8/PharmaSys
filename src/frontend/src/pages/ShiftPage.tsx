import { t } from "../i18n";
import { bi, locale } from "../preferences";
import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { BadgeCheck, Clock3, Coins, LogIn, LogOut, RefreshCw, ReceiptText, Wallet } from "lucide-react";
import { currentShift, endShift, listShifts, staffWorkedHours, startShift } from "../api";
import { formatCurrency, formatDateTime } from "../format";
import type { ShiftRecord, StaffWorkingTime, User } from "../types";

interface ShiftPageProps {
  user: User;
}

export function ShiftPage({ user }: ShiftPageProps) {
  const [active, setActive] = useState<ShiftRecord | null>(null);
  const [records, setRecords] = useState<ShiftRecord[]>([]);
  const [workedHours, setWorkedHours] = useState<StaffWorkingTime[]>([]);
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
      const [current, history, hours] = await Promise.all([
        currentShift(),
        user.role === "ADMIN" ? listShifts() : Promise.resolve([]),
        user.role === "ADMIN" ? staffWorkedHours() : Promise.resolve([]),
      ]);
      setActive(current);
      setRecords(history);
      setWorkedHours(hours);
      setError("");
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : t("Could not load shift information."));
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
      setError(t("Enter a valid opening cash amount."));
      return;
    }
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await startShift(amount);
      setNotice(bi("Your shift is open. Cash sales will be included in the drawer summary.", "بدأت الوردية. المبيعات النقدية هتظهر في ملخص الدرج."));
      await refresh();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : t("Could not start this shift."));
    } finally {
      setSaving(false);
    }
  }

  async function handleEnd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!active) return;
    const amount = Number(countedCash);
    if (!Number.isFinite(amount) || amount < 0) {
      setError(t("Enter a valid counted cash amount."));
      return;
    }
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await endShift(active.id, amount);
      setCountedCash("");
      setNotice(bi("Your shift has ended. The cash difference is available in the shift log.", "تم إنهاء الوردية. تقدر تراجع فرق الدرج في سجل الورديات."));
      await refresh();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : t("Could not end this shift."));
    } finally {
      setSaving(false);
    }
  }

  const elapsed = active ? formatElapsed(active.started_at, now) : "";

  return (
    <div className="page-stack">
      <div className="page-heading shift-heading">
        <div>
          <p className="eyebrow">{t("ATTENDANCE & CASH DRAWER")}</p>
          <h1>{user.role === "ADMIN" ? t("Shift overview") : t("My shift")}</h1>
          <p className="page-subtitle">{t("Start work, track cash payments, and reconcile the drawer when you finish.")}</p>
        </div>
        <button type="button" className="button button-secondary" onClick={() => void refresh(true)} disabled={loading}>
          <RefreshCw size={15} /> {t("Refresh")} </button>
      </div>

      {notice && <p className="inline-success" role="status">{notice}</p>}
      {error && <p className="inline-error" role="alert">{error}</p>}

      <section className="panel shift-current-panel" aria-labelledby="current-shift-title">
        <div className="shift-panel-heading">
          <div>
            <p className="eyebrow">{t("YOUR COUNTER")}</p>
            <h2 id="current-shift-title">{t("Current shift")}</h2>
          </div>
          {active ? (
            <span className="status-badge status-good"><span className="badge-dot" /> {t("On duty")}</span>
          ) : (
            <span className="status-badge status-neutral"><span className="badge-dot" /> {t("Off duty")}</span>
          )}
        </div>

        {loading ? (
          <div className="table-loading" aria-live="polite">{t("Loading shift information…")}</div>
        ) : active ? (
          <>
            <div className="shift-live-summary">
              <article><span>{t("Started")}</span><strong>{formatDateTime(active.started_at)}</strong></article>
              <article><span>{t("Time on duty")}</span><strong>{elapsed}</strong></article>
              <article><span>{t("Opening cash")}</span><strong>{formatCurrency(active.opening_cash)}</strong></article>
            </div>
            <div className="shift-cash-summary">
              <article><span><Coins size={15} /> {t("Cash sales")}</span><strong>{formatCurrency(active.cash_sales_total)}</strong></article>
              <article><span><ReceiptText size={15} /> {t("Cash invoices")}</span><strong>{active.invoice_count}</strong></article>
              <article><span><Wallet size={15} /> {t("Expected in drawer")}</span><strong>{formatCurrency(active.expected_cash)}</strong></article>
            </div>
            <form className="shift-action-form" onSubmit={handleEnd}>
              <label>{t("Counted cash (EGP)")} <input required min="0" step="0.01" type="number" inputMode="decimal" value={countedCash} onChange={(event) => setCountedCash(event.target.value)} placeholder={t("Enter the physical drawer total")} />
              </label>
              <button className="button button-primary" type="submit" disabled={saving}>
                <LogOut size={16} /> {saving ? t("Closing…") : t("End shift and reconcile")}
              </button>
            </form>
            <p className="shift-help">{t("Expected cash is the opening float plus cash sale totals. Card payments are excluded.")}</p>
          </>
        ) : (
          <form className="shift-start-form" onSubmit={handleStart}>
            <div className="shift-start-copy">
              <span className="shift-icon"><Clock3 size={20} /></span>
              <div><strong>{t("Ready to start work?")}</strong><p>{t("Record the cash already in your drawer before checkout begins.")}</p></div>
            </div>
            <label>{t("Opening cash (EGP)")} <input min="0" step="0.01" type="number" inputMode="decimal" value={openingCash} onChange={(event) => setOpeningCash(event.target.value)} />
            </label>
            <button className="button button-primary" type="submit" disabled={saving}>
              <LogIn size={16} /> {saving ? t("Starting…") : t("Start shift")}
            </button>
          </form>
        )}
      </section>

      {user.role === "ADMIN" && (
        <>
          <section className="inventory-summary shift-summary-cards" aria-label={t("Shift summary")}>
            <ShiftMetric icon={<Clock3 size={17} />} label={t("Open shifts")} value={String(summary.open)} detail={t("Across this pharmacy")} />
            <ShiftMetric icon={<Coins size={17} />} label={t("Cash sales")} value={formatCurrency(summary.cashSales)} detail={t("Latest 100 shift records")} />
            <ShiftMetric icon={<BadgeCheck size={17} />} label={t("Cash difference")} value={formatCurrency(summary.variance)} detail={t("Net variance on closed shifts")} />
          </section>

          <section className="panel shift-history-panel" aria-labelledby="worked-hours-title">
            <div className="shift-panel-heading">
              <h2 id="worked-hours-title">{bi("Total hours by employee", "إجمالي ساعات العمل لكل موظف")}</h2>
              <span>{bi("All closed shifts", "كل الورديات المغلقة")}</span>
            </div>
            {workedHours.length ? <div className="table-wrap">
              <table className="data-table">
                <thead><tr>
                  <th scope="col">{t("Team member")}</th>
                  <th scope="col">{bi("Closed shifts", "الورديات المغلقة")}</th>
                  <th scope="col">{bi("Worked time", "مدة العمل")}</th>
                </tr></thead>
                <tbody>{workedHours.map(row => <tr key={row.user_id}>
                  <td><strong><bdi>{row.full_name}</bdi></strong><small className="shift-invoice-count"><bdi>{row.username}</bdi></small></td>
                  <td>{row.closed_shifts.toLocaleString(locale())}</td>
                  <td>{formatWorkedTime(row.total_seconds)}</td>
                </tr>)}</tbody>
              </table>
            </div> : <p className="empty-state compact-empty" role="status">{loading ? t("Loading shift history…")
              : error ? t("Could not load shift information.") : bi("No closed shifts yet.", "لا توجد ورديات مغلقة بعد.")}</p>}
          </section>

          <section className="panel shift-history-panel">
            <div className="shift-panel-heading">
              <div><h2>{t("Staff shift log")}</h2><p>{t("Review attendance, cash activity, and drawer differences for this pharmacy.")}</p></div>
              <span className="table-count">{records.length} {t("records")}</span>
            </div>
            {loading ? (
              <div className="table-loading" aria-live="polite">{t("Loading shift history…")}</div>
            ) : records.length ? (
              <div className="table-wrap">
                <table className="data-table shift-table">
                  <thead><tr><th>{t("Team member")}</th><th>{t("Started")}</th><th>{t("Ended")}</th><th>{t("Cash sales")}</th><th>{t("Expected")}</th><th>{t("Counted")}</th><th>{t("Difference")}</th></tr></thead>
                  <tbody>
                    {records.map((record) => (
                      <tr key={record.id}>
                        <td><strong>{record.user_full_name}</strong><small className="shift-invoice-count">{record.invoice_count} {t("cash invoice")}{record.invoice_count === 1 ? "" : t("s")}</small></td>
                        <td>{formatDateTime(record.started_at)}</td>
                        <td>{record.ended_at ? formatDateTime(record.ended_at) : <span className="status-badge status-good"><span className="badge-dot" /> {t("In progress")}</span>}</td>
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
              <div className="empty-state compact-empty"><span className="empty-state-icon"><Clock3 size={22} /></span><strong>{t("No shifts recorded yet")}</strong><span>{t("Team shift records will appear here after staff start work.")}</span></div>
            )}
            <div className="table-footer"><span>{t("Showing")} <strong>{records.length}</strong> {t("of the latest")} <strong>100</strong> {t("records")}</span><span>{t("Cash differences are counted cash minus expected drawer cash.")}</span></div>
          </section>
        </>
      )}
    </div>
  );
}

function ShiftMetric({ icon, label, value, detail }: { icon: ReactNode; label: string; value: string; detail: string }) {
  return <article className="inventory-summary-tile shift-metric"><span className="shift-metric-label">{icon}{label}</span><strong>{value}</strong><small>{detail}</small></article>;
}

function formatWorkedTime(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const hoursText = Math.floor(minutes / 60).toLocaleString(locale());
  const minutesText = (minutes % 60).toLocaleString(locale(), { minimumIntegerDigits: 2 });
  return bi(`${hoursText}h ${minutesText}m`, `${hoursText} س ${minutesText} د`);
}

function formatElapsed(startedAt: string, now: number): string {
  const elapsedMinutes = Math.max(0, Math.floor((now - Date.parse(startedAt)) / 60_000));
  const hours = Math.floor(elapsedMinutes / 60);
  const minutes = elapsedMinutes % 60;
  return `${hours}h ${String(minutes).padStart(2, "0")}m`;
}
