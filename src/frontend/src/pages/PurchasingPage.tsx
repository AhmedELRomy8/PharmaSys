import { useEffect, useRef, useState, type FormEvent } from "react";
import { listMedicines, request } from "../api";
import { ClipboardList, PackageOpen, Building2, Plus } from "lucide-react";
import { bi } from "../preferences";
import { packageBarcode } from "../barcodes";
import { formatCurrency } from "../format";
import type { Medicine } from "../types";

type Named = { id: number; name: string };
type Lot = {
  id: number;
  name: string;
  warehouse: string;
  supplier: string;
  reference: string;
  batch: string;
  expires: string;
  remaining: number;
  quantity: number;
  cost: number;
  retail_price: number | null;
};
type Stock = { warehouses: Named[]; suppliers: Named[]; lots: Lot[] };
const newLine = () => ({
  key: crypto.randomUUID(),
  medicine_id: "",
  quantity: "1",
  cost: "",
  retail_price: "",
  productName: "",
  batch: "",
  expires: "",
});
export function PurchasingPage() {
  const transferRequests = useRef(new Map<string, string>());
  const [stock, setStock] = useState<Stock>({
    warehouses: [],
    suppliers: [],
    lots: [],
  });
  const [tab, setTab] = useState<"receipt" | "stock" | "directory">("receipt");
  const [lineIndex, setLineIndex] = useState(0);
  const [supplier, setSupplier] = useState("");
  const [warehouse, setWarehouse] = useState("");
  const [ref, setRef] = useState("");
  const [method, setMethod] = useState("CASH");
  const [lines, setLines] = useState([newLine()]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState("");
  async function refresh() {
    setStock(await request<Stock>("/operations/stock"));
  }
  useEffect(() => {
    refresh().catch((e) => setNote(String(e)));
  }, []);
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setNote("");
    try {
      await fn();
      await refresh();
      setNote(bi("Saved.", "تم الحفظ."));
    } catch (e) {
      setNote(String(e));
    } finally {
      setBusy(false);
    }
  }
  function directory(e: FormEvent<HTMLFormElement>, kind: string) {
    e.preventDefault();
    const form = e.currentTarget;
    const name = new FormData(form).get("name");
    void run(async () => {
      const item = await request<Named>("/operations/directories/" + kind, {
        method: "POST",
        body: JSON.stringify({ name }),
      });
      (kind === "warehouses" ? setWarehouse : setSupplier)(String(item.id));
      form.reset();
    });
  }
  function change(i: number, k: keyof ReturnType<typeof newLine>, v: string) {
    setLines((ls) =>
      ls.map((line, n) => (n === i ? { ...line, [k]: v } : line)),
    );
  }
  const activeLine = lines[lineIndex];
  const total = lines.reduce((sum, line) => sum + Number(line.quantity) * Number(line.cost), 0);
  function selectProduct(medicine?: Medicine) {
    setLines(current => current.map(line => line.key !== activeLine.key ? line : {
      ...line, medicine_id: medicine ? String(medicine.id) : "", productName: medicine?.name ?? "",
      retail_price: medicine?.unit_price ? String(medicine.unit_price) : "",
      cost: medicine?.unit_cost ? String(medicine.unit_cost) : "",
    }));
  }

  return (
    <section className="station-page purchasing-page">
      <header className="purchase-heading"><h1>{bi("Purchasing and warehouses", "المشتريات والمخازن")}</h1></header>
      <nav className="purchase-tabs" aria-label={bi("Purchasing tasks", "مهام المشتريات")}>
        {([
          ["receipt", ClipboardList, bi("Receive invoice", "استلام فاتورة")],
          ["stock", PackageOpen, bi("Warehouse stock", "أرصدة المخازن")],
          ["directory", Building2, bi("Suppliers and warehouses", "الموردون والمخازن")],
        ] as const).map(([id, Icon, label]) => <button key={id} type="button" aria-pressed={tab === id}
          onClick={() => { setTab(id); setNote(""); }}><Icon size={16} />{label}</button>)}
      </nav>
      {note && <p role="status" className="station-notice">{note}</p>}
      {tab === "directory" && <div className="station-grid">
        {(["warehouses", "suppliers"] as const).map((kind) => (
          <form
            className="station-panel"
            key={kind}
            onSubmit={(e) => directory(e, kind)}
          >
            <label>
              {kind === "warehouses"
                ? bi("New warehouse", "مخزن جديد")
                : bi("New supplier", "مورد جديد")}
              <input name="name" maxLength={100} required />
            </label>
            <button disabled={busy} className="button button-secondary">
              {bi("Add", "إضافة")}
            </button>
          </form>
        ))}
      </div>}
      {tab === "receipt" && <form
        className="station-panel purchase-invoice"
        onSubmit={(e) => {
          e.preventDefault();
          const incomplete = lines.findIndex(line => !line.medicine_id || !line.batch.trim() || !line.expires ||
            !Number.isInteger(Number(line.quantity)) || Number(line.quantity) < 1 || Number(line.cost) <= 0 || Number(line.retail_price) <= 0);
          if (incomplete >= 0) {
            setLineIndex(incomplete);
            setNote(bi("Complete the selected invoice line.", "أكمل بيانات بند الفاتورة المحدد."));
            return;
          }
          void run(async () => {
            await request("/operations/purchases", {
              method: "POST",
              body: JSON.stringify({
                warehouse_id: Number(warehouse),
                supplier_id: Number(supplier),
                reference: ref,
                method,
                lines: lines.map(({key, productName, ...line}) => line),
              }),
            });
            setLineIndex(0);
            setLines([newLine()]);
            setRef("");
          });
        }}
      >
        <h2>{bi("Receive supplier invoice", "استلام فاتورة مورد")}</h2>
        <div className="station-fields">
          {(
            [
              [
                "warehouses",
                warehouse,
                setWarehouse,
                bi("Destination warehouse", "مخزن الاستلام"),
              ],
              ["suppliers", supplier, setSupplier, bi("Supplier", "المورد")],
            ] as const
          ).map(([k, v, set, title]) => (
            <label key={k}>
              {title}
              <select required value={v} onChange={(e) => set(e.target.value)}>
                <option value="">—</option>
                {stock[k].map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <label>
            {bi("Invoice reference", "رقم فاتورة المورد")}
            <input
              required
              maxLength={100}
              value={ref}
              onChange={(e) => setRef(e.target.value)}
            />
          </label>
          <label>
            {bi("Paid from", "الدفع من")}
            <select value={method} onChange={(e) => setMethod(e.target.value)}>
              <option value="CASH">
                {bi("Central safe", "الخزينة الرئيسية")}
              </option>
              <option value="CARD">
                {bi("Card / bank", "البطاقة / البنك")}
              </option>
            </select>
          </label>
        </div>
        <div className="purchase-line-nav">
          <label>{bi("Invoice line", "بند الفاتورة")}
            <select value={lineIndex} onChange={e => setLineIndex(Number(e.target.value))}>
              {lines.map((line, i) => <option key={line.key} value={i}>{i + 1} / {lines.length} · {line.productName || bi("New product", "صنف جديد")}</option>)}
            </select>
          </label>
          <button type="button" className="button button-secondary" disabled={lines.length >= 100}
            onClick={() => { setLineIndex(lines.length); setLines([...lines, newLine()]); }}><Plus size={15}/>{bi("Add item", "إضافة صنف")}</button>
          {lines.length > 1 && <button type="button" className="button button-quiet-danger" onClick={() => {
            setLineIndex(Math.max(0, lineIndex - 1)); setLines(lines.filter((_, i) => i !== lineIndex));
          }}>{bi("Remove line", "حذف البند")}</button>}
        </div>
        <fieldset className="purchase-line" key={activeLine.key}>
          <legend className="visually-hidden">{bi("Line details", "بيانات البند")}</legend>
          <ProductPicker value={activeLine.medicine_id} name={activeLine.productName} onChange={selectProduct}/>
            <label>
              {bi("Batch", "التشغيلة")}
              <input
                required
                maxLength={100}
                value={activeLine.batch}
                onChange={(e) => change(lineIndex, "batch", e.target.value)}
              />
            </label>
            <label>
              {bi("Expiry", "الصلاحية")}
              <input
                type="date"
                required
                value={activeLine.expires}
                onChange={(e) => change(lineIndex, "expires", e.target.value)}
              />
            </label>
            <label>
              {bi("Packages", "عدد العبوات")}
              <input
                type="number"
                min="1"
                step="1"
                required
                value={activeLine.quantity}
                onChange={(e) => change(lineIndex, "quantity", e.target.value)}
              />
            </label>
            <label>
              {bi("Purchase price per pack (EGP)", "سعر الشراء للعبوة (ج.م.)")}
              <input
                type="number"
                min=".01"
                step=".01"
                required
                value={activeLine.cost}
                onChange={(e) => change(lineIndex, "cost", e.target.value)}
              />
            </label>
          <label>{bi("Retail price per pack (EGP)", "سعر الجمهور للعبوة (ج.م.)")}
            <input type="number" min=".01" step=".01" required value={activeLine.retail_price}
              onChange={e => change(lineIndex, "retail_price", e.target.value)} />
          </label>
        </fieldset>
        <div className="purchase-totals">
          <div><small>{bi("Line cost", "تكلفة البند")}</small><strong>{formatCurrency(Number(activeLine.cost) * Number(activeLine.quantity))}</strong></div>
          <div><small>{bi("Supplier invoice total", "إجمالي فاتورة المورد")}</small><strong>{formatCurrency(total)}</strong></div>
          <button disabled={busy} className="button button-primary">
            {bi("Post paid invoice", "تسجيل الفاتورة المدفوعة")}
          </button>
        </div>
      </form>}
      {tab === "stock" && <section className="station-panel">
        <h2>{bi("Warehouse stock", "أرصدة المخازن")}</h2>
        <label>
          {bi("Filter by warehouse", "عرض مخزن")}
          <select value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="">{bi("All", "الكل")}</option>
            {stock.warehouses.map((w) => (
              <option key={w.id}>{w.name}</option>
            ))}
          </select>
        </label>
        <div className="station-scroll">
          <table>
            <thead>
              <tr>
                {[
                  bi("Warehouse", "المخزن"),
                  bi("Product / batch", "الصنف / التشغيلة"),
                  bi("Invoice / supplier", "الفاتورة / المورد"),
                  bi("Purchase / retail", "الشراء / الجمهور"),
                  bi("Expiry", "الصلاحية"),
                  bi("Available / received", "المتاح / المستلم"),
                  bi("Move to counter", "صرف لنقطة البيع"),
                ].map((s) => (
                  <th key={s}>{s}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {stock.lots
                .filter((l) => !filter || l.warehouse === filter)
                .map((l) => (
                  <tr key={l.id}>
                    <td>{l.warehouse}</td>
                    <td>
                      {l.name} · {l.batch}
                    </td>
                    <td>
                      {l.reference} · {l.supplier}
                    </td>
                    <td>{formatCurrency(l.cost)} / {l.retail_price == null ? "—" : formatCurrency(l.retail_price)}</td>
                    <td>{l.expires}</td>
                    <td>
                      {l.remaining} / {l.quantity}
                    </td>
                    <td>
                      {l.remaining > 0 && (
                        <form
                          className="station-inline"
                          onSubmit={(e) => {
                            e.preventDefault();
                            const quantity = Number(
                              new FormData(e.currentTarget).get("quantity"),
                            );
                            void run(async () => {
                              const key = l.id + ":" + quantity;
                              const requestId = transferRequests.current.get(key) ?? crypto.randomUUID();
                              transferRequests.current.set(key, requestId);
                              await request(
                                "/operations/lots/" + l.id + "/transfer",
                                {
                                  method: "POST",
                                  body: JSON.stringify({
                                    quantity,
                                    request_id: requestId,
                                  }),
                                },
                              );
                              transferRequests.current.delete(key);
                            });
                          }}
                        >
                          <input
                            aria-label={bi("Transfer quantity", "كمية الصرف")}
                            name="quantity"
                            type="number"
                            defaultValue="1"
                            min="1"
                            max={l.remaining}
                            required
                          />
                          <button
                            disabled={busy}
                            className="button button-secondary"
                          >
                            {bi("Transfer", "صرف")}
                          </button>
                        </form>
                      )}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </section>}
    </section>
  );
}

function ProductPicker({ value, name, onChange }: { value: string; name: string; onChange: (medicine?: Medicine) => void }) {
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<Medicine[]>([]);
  const searchField = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const result = await listMedicines(packageBarcode(query.trim()), 8, controller.signal);
        if (!controller.signal.aborted) { setMatches(result); setError(""); }
      } catch (e) {
        if (!controller.signal.aborted) setError(String(e));
      }
    }, 150);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [query]);
  async function pickScan() {
    const term = packageBarcode(query.trim());
    if (!term) return;
    try {
      const result = await listMedicines(term, 8);
      if (!searchField.current || packageBarcode(searchField.current.value.trim()) !== term) return;
      setMatches(result);
      const exact = result.find(item => item.barcode === term);
      if (exact) { onChange(exact); setError(""); }
      else if (!result.length) setError(bi("No matching product", "لا يوجد صنف مطابق"));
    } catch (err) { setError(String(err)); }
  }
  return <div className="purchase-product-picker">
    <label>{bi("Find product by name or barcode", "ابحث باسم الصنف أو الباركود")}
      <input ref={searchField} type="search" maxLength={120} value={query} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); void pickScan(); } }} onChange={e => { setQuery(e.target.value); setMatches([]); onChange(); }} />
    </label>
    <label>{bi("Product", "المنتج")}
      <select required value={value} onChange={e => onChange(matches.find(m => String(m.id) === e.target.value))}>
        <option value="">{bi("Select a product", "اختر الصنف")}</option>
        {value && !matches.some(m => String(m.id) === value) && <option value={value}>{name}</option>}
        {matches.map(m => <option key={m.id} value={m.id}>{m.name} · {m.barcode}</option>)}
      </select>
    </label>
    {error && <small role="alert">{error}</small>}
  </div>;
}
