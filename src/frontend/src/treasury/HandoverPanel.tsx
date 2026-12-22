import { useState, type FormEvent } from "react";
import { Check } from "lucide-react";
import { request } from "../api";
import { bi } from "../preferences";
import { formatDateTime } from "../format";
import { type Handover } from "../treasuryReport";
import { currency as formatCurrency } from "../components/OperationsUI";

export function HandoverPanel({ rows, afterReview }: { rows: Handover[]; afterReview: () => void }) {
  const [id, setId] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const list = [...rows].sort((a, b) => b.id - a.id);
  const current = list.find((h) => h.id === id) ?? list.find((h) => !h.reviewer) ?? list[0];
  if (!current)
    return (
      <div className="station-panel ops-empty">
        {bi("No closed shifts in this period.", "لا توجد ورديات مغلقة في هذه الفترة.")}
      </div>
    );
  async function approve(e: FormEvent) {
    e.preventDefault();
    if (!note.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      await request("/operations/handovers/" + current.id, { method: "POST", body: JSON.stringify({ note: note.trim() }) });
      afterReview();
    } catch (e) {
      setError(String(e));
      setBusy(false);
    }
  }
  return (
    <div className="ops-handover">
      <div className="ops-shifts">
        {list.map((h) => (
          <button
            key={h.id}
            aria-pressed={current.id === h.id}
            disabled={busy}
            onClick={() => {
              setId(h.id);
              setNote("");
              setError("");
            }}
          >
            <b>
              {h.actor} · #{h.id}
            </b>
            <small>{formatDateTime(h.ended_at)}</small>
            <span className={"ops-tag" + (h.reviewer ? "" : " ops-warn")}>
              {h.reviewer ? bi("Reviewed", "تمت المراجعة") : bi("Pending review", "بانتظار المراجعة")}
            </span>
          </button>
        ))}
      </div>
      <div className="station-panel">
        <h2>
          {current.actor} · {bi("Shift", "وردية")} #{current.id}
        </h2>
        <div className="ops-metrics">
          <div>
            {bi("Expected", "المتوقع")}
            <strong>{formatCurrency(Number(current.expected))}</strong>
          </div>
          <div>
            {bi("Counted", "الفعلي")}
            <strong>{formatCurrency(Number(current.counted))}</strong>
          </div>
          <div>
            {bi("Variance", "الزيادة / العجز")}
            <strong className={Number(current.variance) < 0 ? "ops-negative" : "ops-positive"}>
              {formatCurrency(Number(current.variance))}
            </strong>
          </div>
        </div>
        <div className="ops-bar">
          {bi("Opening float", "عهدة الافتتاح")}
          <b>{formatCurrency(Number(current.opening))}</b>
        </div>
        <div className="ops-bar">
          {bi("Net cash activity", "صافي الحركات النقدية")}
          <b>{formatCurrency(Number(current.cash_sales))}</b>
        </div>
        {current.reviewer ? (
          <p className="station-notice">
            {bi("Reviewed by", "راجعه")} {current.reviewer} · {current.note}
          </p>
        ) : (
          <form className="ops-stack" onSubmit={approve}>
            <label>
              {bi("Review note", "ملاحظة المراجعة أو سبب الفرق")}
              <input required maxLength={100} value={note} onChange={(e) => setNote(e.target.value)} />
            </label>
            {error && (
              <p className="inline-error" role="alert">
                {error}
              </p>
            )}
            <button className="button button-primary" disabled={busy || !note.trim()}>
              <Check size={16} />
              {bi("Confirm review", "تأكيد المراجعة")}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
