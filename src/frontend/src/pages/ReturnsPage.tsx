import { englishDigits } from "../digits";
import { displayExpiry } from "../purchasePricing";
import { useEffect, useState, type FormEvent } from "react";
import { request } from "../api";
import { formatCurrency, formatDateTime } from "../format";
import { unitLabel } from "../packageUnits";
import { bi } from "../preferences";
import type { Sale } from "../types";
import { SaleReceipt, PrintableReturn } from "../components/ThermalReceipt";
import { Modal, cents, currency } from "../components/OperationsUI";
import { invoiceDate, payment, type Stock } from "../purchasing";
import { ArrowRight, Check, ListChecks, Printer, RefreshCw } from "lucide-react";

type ReturnProps = (
  | { kind: "sales"; onBusyChange: (busy:boolean)=>void; onBack?: never; stock?: never; initialId?: never; onSaved?: never }
  | { kind: "purchases"; onBusyChange?: never; onBack: () => void; stock: Stock; initialId: string; onSaved: () => void }
);
type Summary = { id: number; reference: string; party: string | null; created_at: string; total: number };
type Line = {
  unit_label?: string;
  id: number;
  name: string;
  unit_price: number;
  quantity: number;
  returned: number;
  remaining: number;
  medicine_id: number | null;
  counter_stock: number;
  counter: number;
  warehouse: number;
  batch: string | null;
  expires: string | null;
};
export type Voucher = {
  cash_refund?: number | null;
  id: number;
  number: string;
  total: number;
  net: number;
  reason: string;
  method: string;
  operator: string;
  created_at: string;
  lines: {
    batch?: string | null;
    unit_label?: string;
    name: string;
    quantity: number;
    counter_quantity: number;
    non_stock?: boolean;
    amount: number;
  }[];
};
type Invoice = { reference: string; total: number; delivery_fee?: number; method: string; lines: Line[]; history: Voucher[] };
type Pick = { quantity: number; counter_quantity: number; expires: string };
const empty: Pick = { quantity: 0, counter_quantity: 0, expires: "" };

export function ReturnsPage({ kind, onBusyChange, onBack, stock, initialId = "", onSaved }: ReturnProps) {
  const sales = kind === "sales";
  const base = "/returns/" + kind;
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<Summary[]>([]);
  const [selected, setSelected] = useState(initialId);
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [original, setOriginal] = useState<{ sale: Sale; operator: string } | null>(null);
  const [picks, setPicks] = useState<Record<number, Pick>>({});
  const [reason, setReason] = useState("");
  const [refund,setRefund]=useState("");
  const [quote, setQuote] = useState<{ total: number; id: string; cash_refund?: number | null } | null>(null);
  const [printed, setPrinted] = useState<Voucher | null>(null);
  const [busy, setWorking] = useState(false);
  function setBusy(value: boolean) {
    setWorking(value);
    onBusyChange?.(value);
  }
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    if (!sales) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const rows = await request<Summary[]>(base + "?q=" + encodeURIComponent(query.trim()), {
          signal: controller.signal,
        });
        if (!controller.signal.aborted) {
          setMatches(rows);
          setLoading(false);
        }
      } catch (e) {
        if (!controller.signal.aborted) {
          setError(String(e));
          setLoading(false);
        }
      }
    }, 120);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [base, query, sales]);
  useEffect(() => {
    if (!selected) return;
    const controller = new AbortController();
    request<Invoice>(base + "/" + selected, { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) setInvoice(result);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(String(e));
      });
    return () => controller.abort();
  }, [base, selected, version]);

  function select(id: string) {
    setOriginal(null);
    setSelected(id);
    setRefund("");
    setInvoice(null);
    setPicks({});
    setQuote(null);
    setReason("");
    setPrinted(null);
    setError("");
  }
  function edit(id: number, change: Partial<Pick>) {
    setQuote(null);
    setError("");
    setPicks((old) => ({ ...old, [id]: { ...(old[id] ?? empty), ...change } }));
  }
  function full() {
    if (!invoice) return;
    setQuote(null);
    setError("");
    const reserved = new Map<number | null, number>();
    setPicks(
      Object.fromEntries(
        invoice.lines.map((l) => {
          // Lots of one product can share the same pool of whole packs at the counter.
          const used = reserved.get(l.medicine_id) ?? 0;
          const counter = sales
            ? 0
            : Math.min(l.counter, Math.max(0, l.counter_stock - used), Math.max(0, l.remaining - l.warehouse));
          reserved.set(l.medicine_id, used + counter);
          return [
            l.id,
            {
              quantity: sales ? l.remaining : Math.min(l.remaining, l.warehouse + counter),
              counter_quantity: counter,
              expires: "",
            },
          ];
        }),
      ),
    );
  }
  const originalBill=stock?.purchases.find(b=>b.id===Number(selected));
  const destination=refund || (originalBill && Number(originalBill.paid??originalBill.total)<Number(originalBill.total)
    ? "ACCOUNT" : invoice?.method??"CASH");
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !invoice) return;
    setBusy(true);
    setError("");
    const id = quote?.id ?? crypto.randomUUID();
    const lines = invoice.lines
      .filter((l) => picks[l.id]?.quantity > 0)
      .map((l) => ({
        line_id: l.id,
        quantity: picks[l.id].quantity,
        counter_quantity: picks[l.id].counter_quantity,
        expires: picks[l.id].expires || null,
      }));
    const options = {
      method: "POST",
      body: JSON.stringify({
        lines,
        reason,
        request_id: id,
        ...(!sales ? {supplier_method:destination} : {}),
        expected_total: quote?.total ?? null,
        expected_cash: quote?.cash_refund ?? null,
      }),
    };
    try {
      if (quote) {
        const result = await request<Voucher>(base + "/" + selected + "/post", options);
        setPrinted(result);
        setInvoice(null);
        setVersion((n) => n + 1);
        setPicks({});
        setQuote(null);
        setReason("");
        onSaved?.();
      } else {
        const result = await request<{ total: number; cash_refund?: number | null }>(
          base + "/" + selected + "/preview",
          options,
        );
        setQuote({ id, total: Number(result.total), cash_refund: result.cash_refund });
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      setError(message);
      if (message.includes("balance changed") || message.includes("رصيد العميل")) setQuote(null);
    } finally {
      setBusy(false);
    }
  }
  const hasQty = Object.values(picks).some((l) => l.quantity > 0);
  if (kind === "purchases") {
    const supplierNames = new Map(stock.suppliers.map((s) => [s.id, s.name]));
    const bills = stock.purchases.filter((b) =>
      [b.reference, b.supplier_name, supplierNames.get(b.supplier_id), invoiceDate(b)].some((value) =>
        value?.toLowerCase().includes(query.toLowerCase().trim()),
      ),
    );
    const bill = bills.find((b) => b.id === Number(selected));
    const warehouse = stock.warehouses.find((w) => w.id === bill?.warehouse_id);
    const rows = invoice?.lines ?? [];
    const selectedRows = rows.filter((r) => picks[r.id]?.quantity > 0);
    const estimate = selectedRows.reduce((sum, r) => sum + cents(r.unit_price) * picks[r.id].quantity, 0) / 100;
    const used = new Map<number | null, number>();
    for (const r of selectedRows) used.set(r.medicine_id, (used.get(r.medicine_id) ?? 0) + picks[r.id].counter_quantity);
    function limit(r: Line) {
      const other = (used.get(r.medicine_id) ?? 0) - (picks[r.id]?.counter_quantity ?? 0);
      return Math.min(r.remaining, r.warehouse + Math.min(r.counter, Math.max(0, r.counter_stock - other)));
    }
    const invalid = rows.find((r) => {
      const p = picks[r.id] ?? empty;
      return (
        !Number.isInteger(p.quantity) ||
        p.quantity < 0 ||
        p.quantity > limit(r) ||
        !Number.isInteger(p.counter_quantity) ||
        p.counter_quantity < Math.max(0, p.quantity - r.warehouse) ||
        p.counter_quantity > Math.min(p.quantity, r.counter) ||
        (used.get(r.medicine_id) ?? 0) > r.counter_stock
      );
    });
    const message = invalid
      ? invalid.name +
        " · " +
        bi(
          "Check the warehouse and shared counter quantities.",
          "راجع الكمية المتاحة من المخزن والكاونتر المشترك لنفس الصنف.",
        )
      : error;
    function reload() {
      select(selected);
      setVersion((v) => v + 1);
      onSaved?.();
    }
    return (
      <div className="ops-stack">
        <header className="ops-bar">
          <h1>{bi("Supplier return", "مرتجع مورد")}</h1>
          <div className="ops-actions">
            <button className="button button-secondary" disabled={busy} onClick={onBack}>
              <ArrowRight size={16} />
              {bi("Invoices", "سجل الفواتير")}
            </button>
            <button
              className="button ops-add"
              disabled={busy || !rows.some((r) => r.remaining > 0 && (r.warehouse || r.counter))}
              onClick={full}
            >
              <ListChecks size={17} />
              {bi("Return all available", "إرجاع كل المتاح")}
            </button>
          </div>
        </header>
        <div className="station-panel ops-return-filters">
          <label>
            {bi("Find invoice", "ابحث برقم الفاتورة أو المورد")}
            <input
              type="search"
              disabled={busy}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                select("");
              }}
            />
          </label>
          <label>
            {bi("Original invoice", "فاتورة الشراء الأصلية")}
            <select disabled={busy} value={selected} onChange={(e) => select(e.target.value)}>
              <option value="">
                {bills.length ? bi("Choose invoice", "اختر فاتورة") : bi("No matches", "لا توجد فواتير مطابقة")}
              </option>
              {bills.map((b) => (
                <option key={b.id} value={b.id}>
                  {englishDigits(b.reference)} · {b.supplier_name??supplierNames.get(b.supplier_id)} · {invoiceDate(b)} · {currency(Number(b.total))}
                </option>
              ))}
            </select>
          </label>
          <div className="ops-inline">
            {selected && (
              <div>
                <small>{bi("Warehouse", "المخزن")}</small>
                <b>{bill?.warehouse_name??warehouse?.name}</b>
              </div>
            )}
            <button
              disabled={busy}
              className="ops-icon"
              aria-label={bi("Reload quantities", "تحديث الكميات")}
              onClick={reload}
            >
              <RefreshCw size={16} />
            </button>
          </div>
        </div>
        {message && !quote && (
          <p role="alert" className="inline-error">
            {message}
          </p>
        )}
        {selected && !invoice && !error && <p role="status">{bi("Loading…", "جارٍ تحميل الأصناف…")}</p>}
        {invoice && (
          <form className="station-panel ops-sheet" onSubmit={submit}>
            <div className="station-scroll">
              <table className="ops-return-table">
                <thead>
                  <tr>
                    {[
                      bi("Product / cost", "الصنف وسعر الشراء"),
                      bi("Received", "المستلم"),
                      bi("Returned", "سبق إرجاعه"),
                      bi("Warehouse", "المخزن"),
                      bi("Counter", "الكاونتر"),
                      bi("Available", "متاح للإرجاع"),
                      bi("Return qty", "الكمية المرتجعة"),
                      bi("Of which from counter", "المسحوب من الكاونتر"),
                    ].map((t) => (
                      <th key={t}>{t}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const p = picks[r.id] ?? empty;
                    const max = limit(r);
                    const minCounter = Math.max(0, p.quantity - r.warehouse);
                    const maxCounter = Math.min(
                      p.quantity,
                      r.counter,
                      Math.max(0, r.counter_stock - (used.get(r.medicine_id) ?? 0) + p.counter_quantity),
                    );
                    return (
                      <tr key={r.id}>
                        <td>
                          <bdi>{r.name}</bdi>
                          <small>
                            {r.batch && <><bdi>{englishDigits(r.batch)}</bdi> · </>}<bdi>{r.batch ? r.expires : displayExpiry(r.expires || "")}</bdi> · {currency(Number(r.unit_price))}
                          </small>
                        </td>
                        <td>{r.quantity}</td>
                        <td>{r.returned}</td>
                        <td>{r.warehouse}</td>
                        <td>{r.counter}</td>
                        <td>
                          <b className="ops-accent">{max}</b>
                        </td>
                        <td>
                          <input
                            type="number"
                            aria-label={bi("Return quantity ", "كمية المرتجع ") + r.name}
                            min="0"
                            max={max}
                            placeholder="0"
                            value={p.quantity || ""}
                            disabled={busy || (!max && !p.quantity)}
                            onChange={(e) => {
                              const n = Number(e.target.value);
                              edit(r.id, { quantity: n, counter_quantity: Math.max(0, n - r.warehouse) });
                            }}
                          />
                        </td>
                        <td>
                          <input
                            type="number"
                            aria-label={bi("From counter ", "من الكاونتر ") + r.name}
                            min={minCounter}
                            max={maxCounter}
                            placeholder="0"
                            value={p.counter_quantity || ""}
                            disabled={busy || !p.quantity || (!r.counter && !p.counter_quantity)}
                            onChange={(e) => edit(r.id, { counter_quantity: Number(e.target.value) })}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="ops-pad ops-stack">
              {selectedRows.some((r) => picks[r.id].counter_quantity > 0) && (
                <p className="station-notice">
                  {bi(
                    "Check that the counter packs match the expiry on the invoice.",
                    "طابق صلاحية عبوات الكاونتر مع الصلاحية في الفاتورة قبل التأكيد.",
                  )}
                </p>
              )}
              <label>
                {bi("Reason (optional)", "سبب الإرجاع (اختياري)")}
                <input
                  value={reason}
                  maxLength={200}
                  disabled={busy}
                  onChange={(e) => {
                    setReason(e.target.value);
                    setQuote(null);
                  }}
                />
              </label>
            </div>
            <div className="ops-footer">
              <div className="ops-inline">
                <div>
                  <small>{bi("Return value", "قيمة المرتجع")}</small>
                  <strong className="ops-total" aria-live="polite">
                    {invalid ? "—" : currency(estimate)}
                  </strong>
                </div>
                <label className="ops-count">{bi("Refund to","استرداد القيمة")}
                  <select disabled={busy} value={destination} onChange={e=>{setRefund(e.target.value);setQuote(null)}}>
                    {["ACCOUNT","CASH","CARD"].map(m=><option key={m} value={m}>{payment(m)}</option>)}
                  </select>
                </label>
              </div>
              <button className="button button-primary" disabled={!hasQty || busy || !!invalid} type="submit">
                {bi("Review return", "مراجعة المرتجع")}
              </button>
            </div>
          </form>
        )}
        {invoice && invoice.history.length > 0 && (
          <div className="ops-actions">
            <b>{bi("Previous receipts", "إيصالات سابقة")}</b>
            {invoice.history.map((h) => (
              <button type="button" key={h.id} className="button button-secondary" onClick={() => setPrinted(h)}>
                <Printer size={16} />
                {h.number} · {currency(Number(h.total))}
              </button>
            ))}
          </div>
        )}
        {quote && invoice && (
          <Modal
            wide
            title={bi("Review return", "مراجعة المرتجع") + " · " + englishDigits(invoice.reference)}
            busy={busy}
            close={() => {
              setQuote(null);
              setError("");
            }}
          >
            <div className="station-scroll">
              <table>
                <thead>
                  <tr>
                    {[
                      bi("Product", "الصنف"),
                      bi("Warehouse", "من المخزن"),
                      bi("Counter", "من الكاونتر"),
                      bi("Total", "القيمة"),
                    ].map((t) => (
                      <th key={t}>{t}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {selectedRows.map((r) => (
                    <tr key={r.id}>
                      <td>
                        {r.name} · <bdi>{r.batch ? englishDigits(r.batch) : displayExpiry(r.expires || "")}</bdi>
                      </td>
                      <td>{picks[r.id].quantity - picks[r.id].counter_quantity}</td>
                      <td>{picks[r.id].counter_quantity}</td>
                      <td>{currency((cents(r.unit_price) * picks[r.id].quantity) / 100)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {reason && <p>{reason}</p>}
            {error && (
              <p role="alert" className="inline-error">
                {error}
              </p>
            )}
            <form className="ops-bar" onSubmit={submit}>
              <strong>
                {payment(destination)} · {currency(quote.total)}
              </strong>
              <button className="button button-primary" disabled={busy}>
                <Check size={16} />
                {bi("Confirm return", "تأكيد المرتجع")}
              </button>
            </form>
          </Modal>
        )}
        {printed && (
          <Modal title={bi("Supplier return receipt", "إيصال مرتجع المورد")} close={() => setPrinted(null)}>
            <PrintableReturn voucher={printed} reference={bill?.reference ?? invoice?.reference ?? ""} sales={false} />
          </Modal>
        )}
      </div>
    );
  }
  return (
    <section className="station-page returns-page">
      <section className="station-panel">
        <div className="station-fields">
          <label>
            {bi("Find an invoice", "ابحث برقم الفاتورة أو الاسم")}
            <input
              autoFocus
              type="search"
              value={query}
              disabled={busy}
              maxLength={120}
              onChange={(e) => {
                setQuery(e.target.value);
                setMatches([]);
                setLoading(true);
                select("");
              }}
            />
          </label>
          <label>
            {bi("Original invoice", "الفاتورة الأصلية")}
            <select
              aria-label={bi("Original invoice", "الفاتورة الأصلية")}
              value={selected}
              disabled={busy}
              onChange={(e) => select(e.target.value)}
            >
              <option value="">
                {loading
                  ? bi("Loading…", "جارٍ التحميل…")
                  : matches.length
                    ? bi("Select an invoice", "اختر الفاتورة")
                    : bi("No matching invoices", "لم تُعثر على فاتورة مطابقة")}
              </option>
              {matches.map((m) => (
                <option key={m.id} value={m.id}>
                  {englishDigits(m.reference)} · {m.party || bi("Walk-in", "عميل نقدي")} · {formatDateTime(m.created_at)} ·{" "}
                  {formatCurrency(Number(m.total))}
                </option>
              ))}
            </select>
          </label>
        </div>
      </section>
      {error && (
        <p role="alert" className="inline-error">
          {error}
        </p>
      )}
      {original && <SaleReceipt sale={original.sale} operator={original.operator} />}
      {printed && (
        <PrintableReturn
          voucher={printed}
          reference={matches.find((m) => String(m.id) === selected)?.reference ?? invoice?.reference ?? ""}
          sales={sales}
        />
      )}
      {invoice && (
        <>
          <form className="station-panel" onSubmit={submit}>
            <div className="station-actions">
              <h2>
                {englishDigits(invoice.reference)} · {formatCurrency(Number(invoice.total))}
                {Number(invoice.delivery_fee) > 0 && <small className="pos-refund-fee">
                  {bi("Delivery fee excluded from item refunds", "رسوم التوصيل خارج مرتجع الأصناف")} · {formatCurrency(Number(invoice.delivery_fee))}
                </small>}
              </h2>
              <button
                type="button"
                className="button button-secondary"
                disabled={busy}
                onClick={async () => {
                  if (original) {
                    setOriginal(null);
                    return;
                  }
                  setBusy(true);
                  try {
                    setOriginal(await request<{ sale: Sale; operator: string }>("/sales/" + selected + "/receipt"));
                  } catch (e) {
                    setError(String(e));
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {original
                  ? bi("Hide original receipt", "إخفاء الفاتورة الأصلية")
                  : bi("View original receipt", "عرض الفاتورة الأصلية")}
              </button>
              <button
                type="button"
                disabled={busy || !invoice.lines.some((l) => l.remaining)}
                className="button button-secondary"
                onClick={full}
              >
                {bi("Return all outstanding units", "إرجاع كل الكميات المتبقية")}
              </button>
            </div>
            <div className="station-scroll">
              <table>
                <thead>
                  <tr>
                    {[
                      bi("Product", "الصنف"),
                      bi("Original / returned", "الأصلي / المرتجع"),
                      bi("Return quantity", "كمية المرتجع"),
                      bi("Restock at counter", "منها صالح للعودة للكاونتر"),
                    ].map((label) => (
                      <th key={label}>{label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {invoice.lines.map((l) => {
                    const choice = picks[l.id] ?? empty;
                    return (
                      <tr key={l.id}>
                        <td>
                          <strong>{l.name}</strong>
                          <small>
                            {[unitLabel(l.unit_label || ""), l.batch, l.expires, formatCurrency(Number(l.unit_price))]
                              .filter(Boolean)
                              .join(" · ")}
                          </small>
                        </td>
                        <td>
                          {l.quantity} / {l.returned}
                        </td>
                        <td>
                          <input
                            aria-label={bi("Return quantity", "كمية المرتجع") + " " + l.name}
                            type="number"
                            min="0"
                            max={l.remaining}
                            disabled={!l.remaining || busy}
                            value={choice.quantity || ""}
                            placeholder="0"
                            onChange={(e) => {
                              const n = Number(e.target.value);
                              edit(l.id, { quantity: n, counter_quantity: Math.min(choice.counter_quantity, n) });
                            }}
                          />
                        </td>
                        {l.medicine_id === null ? <td>{bi("Refund only", "رد مبلغ فقط")}</td> : <td>
                          <input
                            aria-label={bi("Counter quantity", "كمية الكاونتر") + " " + l.name}
                            type="number"
                            min="0"
                            max={choice.quantity}
                            disabled={!choice.quantity || busy}
                            value={choice.counter_quantity || ""}
                            placeholder="0"
                            onChange={(e) => edit(l.id, { counter_quantity: Number(e.target.value) })}
                          />
                          {choice.counter_quantity > 0 && !l.expires && (
                            <label>
                              {bi("Expiry on pack", "الصلاحية على العبوة")}
                              <input
                                type="date"
                                required
                                value={choice.expires}
                                onChange={(e) => edit(l.id, { expires: e.target.value })}
                              />
                            </label>
                          )}
                        </td>}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {invoice.lines.some((line) => line.medicine_id !== null) && <p>
              {bi(
                "Stock items not returned to the counter are quarantined.",
                "العبوات اللي مش هترجع للكاونتر بتتسجّل كمرتجع معزول عن البيع.",
              )}
            </p>}
            <label>
              {bi("Reason (optional)", "سبب الإرجاع (اختياري)")}
              <input
                value={reason}
                maxLength={200}
                disabled={busy}
                onChange={(e) => {
                  setReason(e.target.value);
                  setQuote(null);
                }}
              />
            </label>
            <div className="purchase-totals">
              {quote && (
                <strong role="status">
                  {bi("Refund", "قيمة المرتجع")} {formatCurrency(quote.total)} ·{" "}
                  {invoice.method === "CREDIT"
                    ? bi("Cash refund ", "رد نقدي ") +
                      formatCurrency(Number(quote.cash_refund)) +
                      " · " +
                      bi("Debt reduction ", "تخفيض المديونية ") +
                      formatCurrency(quote.total - Number(quote.cash_refund))
                    : invoice.method === "CASH"
                      ? bi("Cash", "نقدي")
                      : bi("Card", "بطاقة")}
                </strong>
              )}
              <button disabled={!hasQty || busy} className="button button-primary">
                {quote ? bi("Confirm return", "تأكيد المرتجع") : bi("Review refund", "مراجعة قيمة المرتجع")}
              </button>
            </div>
          </form>
          {invoice.history.length > 0 && (
            <section className="station-panel">
              <h2>{bi("Return receipts", "إيصالات المرتجع")}</h2>
              {invoice.history.map((h) => (
                <button className="button button-secondary" key={h.id} onClick={() => setPrinted(h)}>
                  {h.number} · {formatDateTime(h.created_at)} · {formatCurrency(Number(h.total))}
                </button>
              ))}
            </section>
          )}
        </>
      )}
    </section>
  );
}
