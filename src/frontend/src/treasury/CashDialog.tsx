import { useEffect, useRef, useState, type FormEvent } from "react";
import { Check } from "lucide-react";
import { request } from "../api";
import { bi } from "../preferences";
import { type Movement } from "../treasuryReport";
import { Modal, cents, today } from "../components/OperationsUI";
import { cash, accountName, loadMovements, reportPath } from "./accounts";

export function CashDialog({
  direction,
  close,
  saved,
}: {
  direction: "IN" | "OUT";
  close: () => void;
  saved: (row: Movement) => void;
}) {
  const [balance, setBalance] = useState<number | null>(null);
  const [money, setMoney] = useState("");
  const [reason, setReason] = useState("");
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const requestId = useRef(crypto.randomUUID());
  const incoming = direction === "IN";
  const value = cents(money) * (incoming ? 1 : -1);
  const label = incoming ? bi("Cash in", "قبض") : bi("Cash out", "صرف");
  useEffect(() => {
    const controller = new AbortController();
    const day = today();
    loadMovements(reportPath(day, day), controller.signal)
      .then((r) => {
        if (!controller.signal.aborted) setBalance(cents(r.closing));
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(String(e));
      });
    return () => controller.abort();
  }, [retry]);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || balance === null || !reason.trim() || !value) return;
    setError("");
    if (!review) {
      setReview(true);
      return;
    }
    setBusy(true);
    try {
      const data = await request<{ at: string; actor: string }>("/operations/cash", {
        method: "POST",
        body: JSON.stringify({ direction, amount: money, reason: reason.trim(), request_id: requestId.current }),
      });
      saved({
        at: data.at,
        actor: data.actor,
        kind: incoming ? "Cash in" : "Cash out",
        reference: reason.trim(),
        safe: value / 100,
        drawer: 0,
        card: 0,
      });
    } catch (e) {
      setError(String(e));
      setBusy(false);
    }
  }
  return (
    <Modal title={label + " · " + accountName("safe")} close={close} busy={busy}>
      <form className="ops-stack" onSubmit={submit}>
        <div className="ops-bar">
          <span>{bi("Current safe balance", "رصيد الخزينة الحالي")}</span>
          <b>{balance === null ? "…" : cash(balance)}</b>
        </div>
        {review ? (
          <>
            <div className="ops-bar">
              <b>{label}</b>
              <strong className={incoming ? "ops-positive" : "ops-negative"}>{cash(Math.abs(value))}</strong>
            </div>
            <p>{reason}</p>
          </>
        ) : (
          <>
            <label>
              {bi("Amount (EGP)", "المبلغ بالجنيه")}
              <input
                type="number"
                data-initial
                min=".01"
                max="9999999999.99"
                step=".01"
                required
                value={money}
                onChange={(e) => setMoney(e.target.value)}
              />
            </label>
            <label>
              {bi("Description or reference", "البيان أو المرجع")}
              <input required maxLength={100} value={reason} onChange={(e) => setReason(e.target.value)} />
            </label>
          </>
        )}
        {balance !== null && (
          <div className="ops-bar ops-projected">
            <span>{bi("Expected balance", "الرصيد المتوقع بعد الحركة")}</span>
            <strong>{cash(balance + value)}</strong>
          </div>
        )}
        {error && (
          <p role="alert" className="inline-error">
            {error}
            {balance === null && (
              <button
                type="button"
                onClick={() => {
                  setError("");
                  setRetry((n) => n + 1);
                }}
              >
                {bi("Retry", "إعادة المحاولة")}
              </button>
            )}
          </p>
        )}
        <div className="ops-actions">
          <button
            type="button"
            className="button button-secondary"
            disabled={busy}
            onClick={() => (review ? setReview(false) : close())}
          >
            {review ? bi("Edit", "تعديل") : bi("Cancel", "إلغاء")}
          </button>
          <button className="button button-primary" disabled={busy || !reason.trim() || balance === null || !value}>
            <Check size={16} />
            {review ? bi("Confirm", "تأكيد") + " " + label : bi("Review", "مراجعة الحركة")}
          </button>
        </div>
      </form>
    </Modal>
  );
}
