import { useEffect, useRef, useState } from "react";
import { request } from "../api";
import { bi } from "../preferences";
import { formatCurrency, formatDateTime } from "../format";
import { printDocument } from "../printing";

type Row = {
  at: string;
  kind: string;
  reference: string;
  actor: string;
  safe: number;
  drawer: number;
  card: number;
};
type Handover = {
  id: number;
  actor: string;
  expected: number;
  counted: number;
  variance: number;
  note: string | null;
  reviewer: string | null;
};
type Report = {
  opening: number;
  closing: number;
  rows: Row[];
  handovers: Handover[];
};
const arabic: Record<string, string> = {
  Sale: "بيع",
  "Account payment": "تحصيل حساب عميل",
  "Account refund": "رد نقدي لعميل آجل",
  "Customer return": "مرتجع بيع",
  "Supplier return": "مرتجع مورد",
  Purchase: "شراء",
  "Cash in": "قبض",
  "Cash out": "صرف",
  "Drawer float": "عهدة افتتاح",
  "Drawer handover": "تسليم درج",
  "Drawer variance": "فرق الجرد",
};
const today = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
export function TreasuryPage() {
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(today);
  const [report, setReport] = useState<Report | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [kind, setKind] = useState("");
  const printable = useRef<HTMLDivElement>(null);
  const serial = useRef(0);
  const cashRequest = useRef(crypto.randomUUID());
  async function refresh() {
    const id = ++serial.current;
    setError("");
    setReport(null);
    try {
      const r = await request<Report>(
        "/operations/movements?" + new URLSearchParams({ start, end }),
      );
      if (id === serial.current) setReport(r);
    } catch (e) {
      if (id === serial.current) setError(String(e));
    }
  }
  useEffect(() => {
    void refresh();
    return () => {
      serial.current++;
    };
  }, [start, end]);
  async function post(path: string, data: object, done: () => void) {
    setBusy(true);
    setError("");
    try {
      await request(path, { method: "POST", body: JSON.stringify(data) });
      done();
      await refresh();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  const kinds = Object.keys(arabic);
  const rows = report?.rows.filter((r) => !kind || r.kind === kind) ?? [];
  function label(key: string) {
    return bi(key, arabic[key] || key);
  }
  return (
    <section className="station-page">
      <h1>{bi("Treasury and handovers", "الخزينة وتسليم الدرج")}</h1>
      <form
        className="station-panel"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const d = Object.fromEntries(new FormData(form));
          void post(
            "/operations/cash",
            { ...d, request_id: cashRequest.current },
            () => {
              cashRequest.current = crypto.randomUUID();
              form.reset();
            },
          );
        }}
      >
        <h2>
          {bi("Record central safe movement", "تسجيل حركة بالخزينة الرئيسية")}
        </h2>
        <div className="station-fields">
          <label>
            {bi("Direction", "نوع الحركة")}
            <select name="direction">
              <option value="IN">{bi("Cash in", "قبض")}</option>
              <option value="OUT">{bi("Cash out", "صرف")}</option>
            </select>
          </label>
          <label>
            {bi("Amount (EGP)", "المبلغ بالجنيه")}
            <input type="number" name="amount" required min=".01" step=".01" />
          </label>
          <label>
            {bi("Reason / reference", "البيان / المرجع")}
            <input name="reason" required maxLength={100} />
          </label>
        </div>
        <button className="button button-primary" disabled={busy}>
          {bi("Post movement", "تسجيل الحركة")}
        </button>
      </form>
      <section className="station-panel">
        <div className="station-fields">
          <label>
            {bi("From", "من")}
            <input
              required
              type="date"
              value={start}
              onChange={(e) => setStart(e.target.value)}
            />
          </label>
          <label>
            {bi("Through", "إلى")}
            <input
              required
              type="date"
              value={end}
              onChange={(e) => setEnd(e.target.value)}
            />
          </label>
          <label>
            {bi("Movement type", "نوع الحركة")}
            <select value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="">{bi("All", "الكل")}</option>
              {kinds.map((k) => (
                <option value={k} key={k}>
                  {label(k)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <button
          disabled={!report}
          className="button button-secondary"
          onClick={() =>
            printDocument("report", printable.current).catch((e) =>
              setError(String(e)),
            )
          }
        >
          {bi("Print report", "طباعة التقرير")}
        </button>
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        {report && (
          <div ref={printable}>
            <h2>{bi("Money movement report", "تقرير حركة الأموال")}</h2>
            <p>
              {start} — {end} ·{" "}
              {kind ? label(kind) : bi("All movements", "كل الحركات")}
            </p>
            <p>
              {bi("Safe opening balance", "رصيد الخزينة أول المدة")}{" "}
              <b>{formatCurrency(report.opening)}</b> ·{" "}
              {bi(
                "Closing balance (all movements)",
                "رصيد آخر المدة لجميع الحركات",
              )}{" "}
              <b>{formatCurrency(report.closing)}</b>
            </p>
            <div className="station-scroll">
              <table>
                <thead>
                  <tr>
                    {[
                      bi("Time", "الوقت"),
                      bi("Movement", "الحركة"),
                      bi("Reference", "المرجع"),
                      bi("User", "المستخدم"),
                      bi("Safe", "الخزينة"),
                      bi("Drawer", "الدرج"),
                      bi("Bank / card", "البنك / البطاقة"),
                    ].map((s) => (
                      <th key={s}>{s}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={i}>
                      <td>{formatDateTime(r.at)}</td>
                      <td>{label(r.kind)}</td>
                      <td>{r.reference}</td>
                      <td>{r.actor}</td>
                      {[r.safe, r.drawer, r.card].map((v, n) => (
                        <td key={n}>
                          {Number(v) ? formatCurrency(Number(v)) : "—"}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {rows.length === 0 && (
              <p>
                {bi(
                  "No movements in this selection.",
                  "لا توجد حركات في الفترة المختارة.",
                )}
              </p>
            )}
            <h2>{bi("Daily drawer handovers", "تسليمات الأدراج اليومية")}</h2>
            {report.handovers.length === 0 && (
              <p>
                {bi(
                  "No closed shifts in this period.",
                  "لا توجد ورديات مغلقة في هذه الفترة.",
                )}
              </p>
            )}
            {report.handovers.map((h) => (
              <div className="station-handover" key={h.id}>
                <strong>
                  #{h.id} · {h.actor}
                </strong>
                <p>
                  {bi("Expected", "المتوقع")} {formatCurrency(h.expected)} ·{" "}
                  {bi("Counted", "الفعلي")} {formatCurrency(h.counted)} ·{" "}
                  {bi("Variance", "الزيادة / العجز")}{" "}
                  {formatCurrency(h.variance)}
                </p>
                {h.reviewer ? (
                  <p>
                    {bi("Reviewed by", "راجعه")} {h.reviewer} · {h.note}
                  </p>
                ) : (
                  <>
                    <span>{bi("Awaiting review", "في انتظار المراجعة")}</span>
                    <form
                      className="station-inline no-paper"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void post(
                          "/operations/handovers/" + h.id,
                          { note: new FormData(e.currentTarget).get("note") },
                          () => {},
                        );
                      }}
                    >
                      <input
                        aria-label={bi("Review note", "ملاحظة المراجعة")}
                        placeholder={bi(
                          "Handover or discrepancy note",
                          "ملاحظة الاستلام أو سبب الفرق",
                        )}
                        name="note"
                        maxLength={100}
                        required
                      />
                      <button
                        disabled={busy}
                        className="button button-secondary"
                      >
                        {bi("Confirm review", "تأكيد المراجعة")}
                      </button>
                    </form>
                  </>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </section>
  );
}
