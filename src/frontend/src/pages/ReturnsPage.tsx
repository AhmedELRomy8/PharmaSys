import { useEffect, useState, type FormEvent } from "react";
import { request } from "../api";
import { formatCurrency, formatDateTime } from "../format";
import { unitLabel } from "../packageUnits";
import { bi } from "../preferences";
import type { Sale } from "../types";
import { SaleReceipt, PrintableReturn } from "../components/ThermalReceipt";

type Kind = "sales" | "purchases";
type Summary = { id: number; reference: string; party: string | null; created_at: string; total: number };
type Line = { unit_label?:string; id: number; name: string; unit_price: number; quantity: number; returned: number; remaining: number;
  counter: number; warehouse: number; batch: string | null; expires: string | null };
export type Voucher = { cash_refund?: number|null; id: number; number: string; total: number; net: number; reason: string; method: string; operator: string;
  created_at: string; lines: { unit_label?:string; name: string; quantity: number; counter_quantity: number; amount: number }[] };
type Invoice = { reference: string; total: number; method: string; lines: Line[]; history: Voucher[] };
type Pick = { quantity: number; counter_quantity: number; expires: string };
const empty: Pick = { quantity: 0, counter_quantity: 0, expires: "" };

export function ReturnsPage({ kind, onBack }: { kind: Kind; onBack: () => void }) {
  const sales = kind === "sales";
  const base = "/returns/" + kind;
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<Summary[]>([]);
  const [selected, setSelected] = useState("");
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [original, setOriginal] = useState<{sale:Sale;operator:string}|null>(null);
  const [picks, setPicks] = useState<Record<number, Pick>>({});
  const [reason, setReason] = useState("");
  const [quote, setQuote] = useState<{ total: number; id: string; cash_refund?: number | null } | null>(null);
  const [printed, setPrinted] = useState<Voucher | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const rows = await request<Summary[]>(base + "?q=" + encodeURIComponent(query.trim()), { signal: controller.signal });
        if (!controller.signal.aborted) { setMatches(rows); setLoading(false); }
      } catch (e) { if (!controller.signal.aborted) { setError(String(e)); setLoading(false); } }
    }, 120);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [base, query]);
  useEffect(() => {
    if (!selected) return;
    const controller = new AbortController();
    request<Invoice>(base + "/" + selected, { signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) setInvoice(result);
    }).catch(e => { if (!controller.signal.aborted) setError(String(e)); });
    return () => controller.abort();
  }, [base, selected, version]);

  function select(id: string) {
    setOriginal(null); setSelected(id); setInvoice(null); setPicks({}); setQuote(null); setReason(""); setPrinted(null); setError("");
  }
  function edit(id: number, change: Partial<Pick>) {
    setQuote(null); setError("");
    setPicks(old => ({ ...old, [id]: { ...(old[id] ?? empty), ...change } }));
  }
  function full() {
    if (!invoice) return;
    setQuote(null); setError("");
    setPicks(Object.fromEntries(invoice.lines.map(l => [l.id, { quantity: l.remaining,
      counter_quantity: sales ? 0 : Math.max(0, l.remaining - l.warehouse), expires: "" }])));
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !invoice) return;
    setBusy(true); setError("");
    const id = quote?.id ?? crypto.randomUUID();
    const lines = invoice.lines.filter(l => picks[l.id]?.quantity > 0).map(l => ({
      line_id: l.id, quantity: picks[l.id].quantity, counter_quantity: picks[l.id].counter_quantity, expires: picks[l.id].expires || null,
    }));
    const options = {method: "POST", body: JSON.stringify({ lines, reason, request_id: id, expected_total: quote?.total ?? null, expected_cash: quote?.cash_refund ?? null })};
    try {
      if (quote) {
        const result = await request<Voucher>(base + "/" + selected + "/post", options);
        setPrinted(result); setInvoice(null); setVersion(n => n + 1); setPicks({}); setQuote(null); setReason("");
      } else {
        const result = await request<{total: number; cash_refund?: number|null}>(base + "/" + selected + "/preview", options);
        setQuote({ id, total: Number(result.total), cash_refund: result.cash_refund });
      }
    } catch (e) { const message=e instanceof Error ? e.message : String(e); setError(message); if(message.includes("balance changed") || message.includes("رصيد العميل"))setQuote(null); }
    finally { setBusy(false); }
  }
  const hasQty = Object.values(picks).some(l => l.quantity > 0);
  return <section className="station-page returns-page">
    <header className="page-heading"><h1>{sales ? bi("Customer returns", "مرتجعات البيع") : bi("Supplier returns", "مرتجعات الموردين")}</h1>
      <button className="button button-secondary" disabled={busy} onClick={onBack}>{sales ? bi("Back to checkout", "العودة لنقطة البيع") : bi("Back to purchasing", "العودة للمشتريات")}</button></header>
    <section className="station-panel"><div className="station-fields">
      <label>{bi("Find an invoice", "ابحث برقم الفاتورة أو الاسم")}<input type="search" value={query} disabled={busy} maxLength={120} onChange={e => {
        setQuery(e.target.value); setMatches([]); setLoading(true); select("");
      }} /></label>
      <label>{bi("Original invoice", "الفاتورة الأصلية")}<select aria-label={bi("Original invoice", "الفاتورة الأصلية")} value={selected} disabled={busy} onChange={e => select(e.target.value)}>
        <option value="">{loading ? bi("Loading…", "جارٍ التحميل…") : matches.length ? bi("Select an invoice", "اختر الفاتورة") : bi("No matching invoices", "لم تُعثر على فاتورة مطابقة")}</option>
        {matches.map(m => <option key={m.id} value={m.id}>{m.reference} · {m.party || bi("Walk-in", "عميل نقدي")} · {formatDateTime(m.created_at)} · {formatCurrency(Number(m.total))}</option>)}
      </select></label></div></section>
    {error && <p role="alert" className="inline-error">{error}</p>}
    {original && <SaleReceipt sale={original.sale} operator={original.operator}/>}
    {printed && <PrintableReturn voucher={printed} reference={matches.find(m => String(m.id) === selected)?.reference ?? invoice?.reference ?? ""} sales={sales} />}
    {invoice && <><form className="station-panel" onSubmit={submit}>
      <div className="station-actions"><h2>{invoice.reference} · {formatCurrency(Number(invoice.total))}</h2>
        {sales && <button type="button" className="button button-secondary" disabled={busy} onClick={async()=>{
          if (original) { setOriginal(null); return; }
          setBusy(true);
          try {setOriginal(await request<{sale:Sale;operator:string}>("/sales/"+selected+"/receipt"));}catch(e){setError(String(e));}finally{setBusy(false);}
        }}>{original ? bi("Hide original receipt", "إخفاء الفاتورة الأصلية") : bi("View original receipt", "عرض الفاتورة الأصلية")}</button>}
        <button type="button" disabled={busy || !invoice.lines.some(l => l.remaining)} className="button button-secondary" onClick={full}>{bi("Return all outstanding units", "إرجاع كل الكميات المتبقية")}</button></div>
      <div className="station-scroll"><table><thead><tr>
        {[bi("Product", "الصنف"),bi("Original / returned", "الأصلي / المرتجع"),bi("Return quantity", "كمية المرتجع"), sales ? bi("Restock at counter", "منها صالح للعودة للكاونتر") : bi("Take from counter", "منها يُسحب من الكاونتر")].map(label => <th key={label}>{label}</th>)}
      </tr></thead><tbody>{invoice.lines.map(l => {
        const choice = picks[l.id] ?? empty;
        return <tr key={l.id}><td><strong>{l.name}</strong><small>{[unitLabel(l.unit_label || ""),l.batch,l.expires,formatCurrency(Number(l.unit_price))].filter(Boolean).join(" · ")}</small>
          {!sales && <small>{bi("Warehouse", "المخزن")} {l.warehouse} · {bi("Eligible counter stock", "المتاح من الكاونتر")} {l.counter}</small>}</td>
          <td>{l.quantity} / {l.returned}</td>
          <td><input aria-label={bi("Return quantity", "كمية المرتجع") + " " + l.name} type="number" min="0" max={l.remaining} disabled={!l.remaining || busy} value={choice.quantity || ""} placeholder="0" onChange={e => {
            const n = Number(e.target.value); edit(l.id, {quantity:n,counter_quantity:sales ? Math.min(choice.counter_quantity,n) : Math.max(0,n-l.warehouse)});
          }}/></td>
          <td><input aria-label={bi("Counter quantity", "كمية الكاونتر") + " " + l.name} type="number" min="0" max={sales ? choice.quantity : Math.min(choice.quantity,l.counter)} disabled={!choice.quantity || busy}
            value={choice.counter_quantity || ""} placeholder="0" onChange={e => edit(l.id,{counter_quantity:Number(e.target.value)})}/>
          {sales && choice.counter_quantity > 0 && !l.expires && <label>{bi("Expiry on pack", "الصلاحية على العبوة")}<input type="date" required value={choice.expires} onChange={e=>edit(l.id,{expires:e.target.value})}/></label>}</td>
        </tr>;
      })}</tbody></table></div>
      <p>{sales ? bi("Units excluded from counter stock are recorded as quarantined.", "أي عبوات لا ترجع للكاونتر تُسجَّل كمرتجع معزول عن البيع.") :
        bi("Verify the batch on any packs taken from the counter. The rest is deducted from the original warehouse lot.", "راجع التشغيلة على أي عبوات بتسحبها من الكاونتر. باقي الكمية يتخصم من تشغيلة المخزن الأصلية.")}</p>
      <label>{bi("Reason (optional)", "سبب الإرجاع (اختياري)")}<input value={reason} maxLength={200} disabled={busy} onChange={e => {setReason(e.target.value);setQuote(null);}}/></label>
      <div className="purchase-totals">{quote && <strong role="status">{bi("Refund", "قيمة المرتجع")} {formatCurrency(quote.total)} · {invoice.method === "CREDIT" ? bi("Cash refund ", "رد نقدي ") + formatCurrency(Number(quote.cash_refund)) + " · " + bi("Debt reduction ", "تخفيض المديونية ") + formatCurrency(quote.total-Number(quote.cash_refund)) : invoice.method === "CASH" ? bi("Cash", "نقدي") : bi("Card", "بطاقة")}</strong>}
        <button disabled={!hasQty || busy} className="button button-primary">{quote ? bi("Confirm return", "تأكيد المرتجع") : bi("Review refund", "مراجعة قيمة المرتجع")}</button></div>
    </form>
    {invoice.history.length > 0 && <section className="station-panel"><h2>{bi("Return receipts", "إيصالات المرتجع")}</h2>
      {invoice.history.map(h => <button className="button button-secondary" key={h.id} onClick={()=>setPrinted(h)}>{h.number} · {formatDateTime(h.created_at)} · {formatCurrency(Number(h.total))}</button>)}</section>}</>}
  </section>;
}
