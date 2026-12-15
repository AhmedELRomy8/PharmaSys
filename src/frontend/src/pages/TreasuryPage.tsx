import { englishDigits } from "../digits";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowDownLeft, ArrowUpRight, Check, HandCoins, History, Printer, RefreshCw, Wallet } from "lucide-react";
import { request } from "../api";
import { bi } from "../preferences";
import { formatDate, formatDateTime, formatTime } from "../format";
import { printMovement } from "../reportPrinting";
import {
  accountLedger,
  movementLabel,
  movementLabels,
  type Account,
  type Handover,
  type Movement,
  type TreasuryReport,
} from "../treasuryReport";
import { Modal, PaperPreview, Pager, amount, currency as formatCurrency, cents, today } from "../components/OperationsUI";

const accountName = (key: Account) =>
  key === "safe"
    ? bi("Central safe", "الخزينة الرئيسية")
    : key === "drawer"
      ? bi("Cash drawers", "أدراج البيع")
      : bi("Bank / card", "البنك والبطاقة");
const cash = (minor: number) => formatCurrency(minor / 100);
const reportPath = (start: string, end: string) => "/operations/movements?" + new URLSearchParams({ start, end });
const pageSize = 60;

function CashDialog({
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
    request<TreasuryReport>(reportPath(day, day), { signal: controller.signal })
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

function HandoverPanel({ rows, afterReview }: { rows: Handover[]; afterReview: () => void }) {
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

export function TreasuryPage() {
  const [start, setStart] = useState(() => today());
  const [end, setEnd] = useState(() => today());
  const [handover, setHandover] = useState(false);
  const [account, setAccount] = useState<Account>("safe");
  const [kind, setKind] = useState("");
  const [direction, setDirection] = useState("");
  const [data, setData] = useState<{ path: string; report: TreasuryReport } | null>(null);
  const [error, setError] = useState("");
  const [slip, setSlip] = useState<Movement | null>(null);
  const [entry, setEntry] = useState<"IN" | "OUT" | null>(null);
  const [preview, setPreview] = useState(false);
  const [page, setPage] = useState(0);
  const [generation, setGeneration] = useState(0);
  const path = reportPath(start, end);
  const report = data?.path === path ? data.report : null;
  function refresh() {
    setGeneration((v) => v + 1);
  }
  useEffect(() => {
    setError("");
    setData(null);
    setPage(0);
    if (!start || !end || start > end) {
      setError(bi("Choose a valid date range.", "اختر فترة زمنية صحيحة."));
      return;
    }
    const c = new AbortController();
    request<TreasuryReport>(path, { signal: c.signal })
      .then((r) => {
        if (!c.signal.aborted) setData({ path, report: r });
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(String(e));
      });
    return () => c.abort();
  }, [path, generation, start, end]);
  function saved(row: Movement) {
    const day = today();
    setStart(day);
    setEnd(day);
    setAccount("safe");
    setDirection("");
    setKind("");
    setEntry(null);
    setSlip(row);
    refresh();
  }
  const ledger = report ? accountLedger(report, account) : null;
  const bank = account === "card";
  const rows =
    ledger?.rows.filter(
      ({ row, value }) => (!kind || row.kind === kind) && (!direction || (direction === "in" ? value > 0 : value < 0)),
    ) ?? [];
  const net = rows.reduce((sum, r) => sum + r.value, 0);
  const title = handover ? bi("Drawer handovers", "تسليمات الأدراج") : bi("Cash journal", "يومية الخزينة");
  const period = start && end ? (start === end ? formatDate(start) : formatDate(start) + " – " + formatDate(end)) : "";
  const incoming = bi("In", "وارد"),
    outgoing = bi("Out", "صادر");
  const directionName =
    direction === "in" ? incoming : direction === "out" ? outgoing : bi("Both directions", "الوارد والصادر");
  const metrics = ledger && (
    <div className="ops-metrics">
      <div className="ops-balance">
        <span>
          <Wallet size={18} />
          {bank
            ? bi("Net bank movement", "صافي حركة البنك")
            : end === today()
              ? bi("Current balance", "الرصيد الحالي")
              : bi("Closing balance", "رصيد آخر المدة")}
        </span>
        <strong>{cash(ledger.balance)}</strong>
      </div>
      <div>
        <span className="ops-positive">
          <ArrowDownLeft size={18} />
          {bi("Total in", "الوارد")}
        </span>
        <strong>{cash(ledger.incoming)}</strong>
      </div>
      <div>
        <span className="ops-negative">
          <ArrowUpRight size={18} />
          {bi("Total out", "الصادر")}
        </span>
        <strong>{cash(ledger.outgoing)}</strong>
      </div>
      <div>
        <span>
          <History size={18} />
          {bank ? bi("Transactions", "عدد الحركات") : bi("Opening balance", "رصيد أول المدة")}
        </span>
        <strong>{bank ? ledger.rows.length : cash(ledger.opening)}</strong>
      </div>
    </div>
  );
  function journal(paper = false) {
    return (
      <table className="ops-ledger">
        <thead>
          <tr>
            {[
              bi("Time", "الوقت"),
              bi("Movement", "نوع الحركة"),
              bi("Description / reference", "البيان / المرجع"),
              bi("User", "بواسطة"),
              incoming,
              outgoing,
              ...(bank ? [] : [bi("Balance after", "الرصيد بعدها")]),
            ].map((label) => (
              <th key={label}>{label}</th>
            ))}
            {!paper && <th />}
          </tr>
        </thead>
        <tbody>
          {(paper ? rows : rows.slice(page * pageSize, (page + 1) * pageSize)).map(({ row, value, balance }, i) => (
            <tr key={i}>
              <td>{start === end ? formatTime(row.at) : formatDateTime(row.at)}</td>
              <td>
                <b>{movementLabel(row.kind)}</b>
              </td>
              <td>{englishDigits(row.reference)}</td>
              <td>{row.actor}</td>
              <td className={value > 0 ? "ops-positive" : ""}>
                <bdi>{value > 0 ? amount(value / 100) : "—"}</bdi>
              </td>
              <td className={value < 0 ? "ops-negative" : ""}>
                <bdi>{value < 0 ? amount(-value / 100) : "—"}</bdi>
              </td>
              {!bank && (
                <td>
                  <bdi>{amount(balance / 100)}</bdi>
                </td>
              )}
              {!paper && (
                <td>
                  <button
                    className="ops-icon"
                    aria-label={bi("Print movement ", "طباعة الحركة ") + row.reference}
                    onClick={() => void printMovement(row).catch((e) => setError(String(e)))}
                  >
                    <Printer size={16} />
                  </button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    );
  }
  const footer = (
    <div className="ops-paper-info">
      <span>
        {bi("Movements", "عدد الحركات")} {rows.length} · {bi("EGP", "بالجنيه المصري")}
      </span>
      <b>
        {bi("Net displayed", "صافي المعروض")} {cash(net)}
      </b>
    </div>
  );
  return (
    <section className="station-page ops-page">
      <nav className="purchase-tabs" aria-label={bi("Treasury", "الخزينة")}>
        <button aria-pressed={!handover} onClick={() => setHandover(false)}>
          <Wallet size={17} />
          {bi("Money movements", "حركة الأموال")}
        </button>
        <button aria-pressed={handover} onClick={() => setHandover(true)}>
          <HandCoins size={17} />
          {bi("Drawer handovers", "تسليمات الأدراج")}
        </button>
        <button className="ops-refresh" aria-label={bi("Refresh", "تحديث البيانات")} onClick={refresh}>
          <RefreshCw size={16} />
        </button>
      </nav>
      <div className="ops-bar">
        <div className="ops-inline">
          <h1>{title}</h1>
          {!handover && <span className="ops-tag">{accountName(account)}</span>}
        </div>
        <div className="ops-actions">
          {!handover && (
            <>
              <button className="button button-primary" onClick={() => setEntry("IN")}>
                <ArrowDownLeft size={17} />
                {bi("Cash in", "قبض")}
              </button>
              <button className="button button-secondary" onClick={() => setEntry("OUT")}>
                <ArrowUpRight size={17} />
                {bi("Cash out", "صرف")}
              </button>
            </>
          )}
          <button
            className="button button-secondary"
            disabled={handover ? !report?.handovers.length : !rows.length}
            onClick={() => setPreview(true)}
          >
            <Printer size={17} />
            {bi("Print statement", "طباعة الكشف")}
          </button>
        </div>
      </div>
      {error && (
        <p role="alert" className="inline-error">
          {error}
        </p>
      )}
      {slip && !handover && account === "safe" && start === today() && end === today() && (
        <div className="ops-bar station-notice" role="status">
          {bi("Recorded", "تم تسجيل الحركة")} · {movementLabel(slip.kind)} · {formatCurrency(Math.abs(slip.safe))}
          <button
            className="button button-secondary"
            onClick={() => void printMovement(slip).catch((e) => setError(String(e)))}
          >
            <Printer size={16} />
            {bi("Print slip", "طباعة السند")}
          </button>
        </div>
      )}
      {!handover && metrics}
      <div className="station-panel ops-sheet">
        <div className="ops-bar ops-pad">
          {!handover && <h2>{bi("Journal entries", "سجل الحركات")}</h2>}
          <div className="ops-filters">
            {!handover && (
              <select
                aria-label={bi("Account", "الحساب")}
                value={account}
                onChange={(e) => {
                  setAccount(e.target.value as Account);
                  setPage(0);
                  setKind("");
                  setDirection("");
                }}
              >
                {(["safe", "drawer", "card"] as const).map((k) => (
                  <option key={k} value={k}>
                    {accountName(k)}
                  </option>
                ))}
              </select>
            )}
            <label>
              {bi("From", "من")}
              <input type="date" value={start} max={end || today()} onChange={(e) => setStart(e.target.value)} />
            </label>
            <label>
              {bi("To", "إلى")}
              <input type="date" value={end} min={start} max={today()} onChange={(e) => setEnd(e.target.value)} />
            </label>
            <button
              className="button button-secondary"
              onClick={() => {
                setStart(today());
                setEnd(today());
                refresh();
              }}
            >
              {bi("Today", "اليوم")}
            </button>
            {!handover && (
              <>
                <select
                  aria-label={bi("Movement", "نوع الحركة")}
                  value={kind}
                  onChange={(e) => {
                    setKind(e.target.value);
                    setPage(0);
                  }}
                >
                  <option value="">{bi("All movements", "كل الحركات")}</option>
                  {Object.keys(movementLabels).map((k) => (
                    <option key={k} value={k}>
                      {movementLabel(k)}
                    </option>
                  ))}
                </select>
                <select
                  aria-label={bi("Direction", "اتجاه الحركة")}
                  value={direction}
                  onChange={(e) => {
                    setDirection(e.target.value);
                    setPage(0);
                  }}
                >
                  <option value="">{bi("Both directions", "الوارد والصادر")}</option>
                  <option value="in">{incoming}</option>
                  <option value="out">{outgoing}</option>
                </select>
              </>
            )}
          </div>
        </div>
        {!report && !error && (
          <p role="status" className="ops-empty">
            {bi("Loading…", "جارٍ التحميل…")}
          </p>
        )}
        {report && !handover && (
          <>
            <div className="station-scroll">{journal()}</div>
            {!rows.length && (
              <p className="ops-empty">{bi("No matching movements", "لا توجد حركات مطابقة في الفترة المحددة")}</p>
            )}
            <Pager page={page} total={rows.length} size={pageSize} setPage={setPage} />
            <div className="ops-pad">{footer}</div>
          </>
        )}
      </div>
      {handover && report && <HandoverPanel rows={report.handovers} afterReview={refresh} />}
      {entry && <CashDialog direction={entry} close={() => setEntry(null)} saved={saved} />}
      {preview && report && (
        <PaperPreview title={bi("Print preview", "معاينة الطباعة")} close={() => setPreview(false)}>
          <div className="ops-paper-head">
            <h1>{title}</h1>
            <span>{period}</span>
          </div>
          {handover ? (
            <table>
              <thead>
                <tr>
                  {[
                    bi("Shift", "الوردية"),
                    bi("User", "المستخدم"),
                    bi("Expected", "المتوقع"),
                    bi("Counted", "الفعلي"),
                    bi("Variance", "الفرق"),
                    bi("Review", "المراجعة"),
                  ].map((t) => (
                    <th key={t}>{t}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {report.handovers.map((h) => (
                  <tr key={h.id}>
                    <td>
                      #{h.id}
                      <small>{formatDateTime(h.ended_at)}</small>
                    </td>
                    <td>{h.actor}</td>
                    <td>{amount(h.expected)}</td>
                    <td>{amount(h.counted)}</td>
                    <td>{amount(h.variance)}</td>
                    <td>{h.reviewer ? h.reviewer + " · " + h.note : bi("Pending", "بانتظار المراجعة")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <>
              <p>
                {accountName(account)} · {kind ? movementLabel(kind) : bi("All movements", "كل الحركات")} · {directionName}
              </p>
              {ledger && !bank && (
                <p>
                  {bi("Opening", "أول المدة")} {cash(ledger.opening)} ·{" "}
                  {bi("Closing (all movements)", "آخر المدة لكل الحركات")} {cash(ledger.balance)}
                </p>
              )}
              {journal(true)}
              {footer}
            </>
          )}
        </PaperPreview>
      )}
    </section>
  );
}
