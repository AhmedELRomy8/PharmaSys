import { useEffect, useRef, useState, type FormEvent } from "react";
import { listMedicines, request } from "../api";
import { bi } from "../preferences";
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
};
type Stock = { warehouses: Named[]; suppliers: Named[]; lots: Lot[] };
const newLine = () => ({
  key: crypto.randomUUID(),
  medicine_id: "",
  quantity: "1",
  cost: "",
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
  return (
    <section className="station-page">
      <h1>{bi("Purchasing and warehouses", "المشتريات والمخازن")}</h1>
      <div className="station-grid">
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
      </div>
      <form
        className="station-panel"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            await request("/operations/purchases", {
              method: "POST",
              body: JSON.stringify({
                warehouse_id: Number(warehouse),
                supplier_id: Number(supplier),
                reference: ref,
                method,
                lines: lines.map(({key, ...line}) => line),
              }),
            });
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
        {lines.map((l, i) => (
          <fieldset key={l.key} className="station-fields">
            <legend>
              {bi("Item", "صنف")} {i + 1}
            </legend>
            <ProductPicker value={l.medicine_id} onChange={id => change(i, "medicine_id", id)} />
            <label>
              {bi("Batch", "التشغيلة")}
              <input
                required
                maxLength={100}
                value={l.batch}
                onChange={(e) => change(i, "batch", e.target.value)}
              />
            </label>
            <label>
              {bi("Expiry", "الصلاحية")}
              <input
                type="date"
                required
                value={l.expires}
                onChange={(e) => change(i, "expires", e.target.value)}
              />
            </label>
            <label>
              {bi("Packages", "عدد العبوات")}
              <input
                type="number"
                min="1"
                step="1"
                required
                value={l.quantity}
                onChange={(e) => change(i, "quantity", e.target.value)}
              />
            </label>
            <label>
              {bi("Cost per package", "تكلفة العبوة")}
              <input
                type="number"
                min=".01"
                step=".01"
                required
                value={l.cost}
                onChange={(e) => change(i, "cost", e.target.value)}
              />
            </label>
            {lines.length > 1 && (
              <button
                type="button"
                className="button button-secondary"
                onClick={() => setLines((ls) => ls.filter((_, n) => n !== i))}
              >
                {bi("Remove", "حذف")}
              </button>
            )}
          </fieldset>
        ))}
        <div className="station-actions">
          <button
            type="button"
            className="button button-secondary"
            onClick={() => setLines((ls) => [...ls, newLine()])}
          >
            {bi("Add item", "إضافة صنف")}
          </button>
          <strong>
            {formatCurrency(
              lines.reduce(
                (n, l) => n + Number(l.quantity) * Number(l.cost),
                0,
              ),
            )}
          </strong>
          <button disabled={busy} className="button button-primary">
            {bi("Post paid invoice", "تسجيل الفاتورة المدفوعة")}
          </button>
        </div>
      </form>
      {note && (
        <p role="status" className="station-notice">
          {note}
        </p>
      )}
      <section className="station-panel">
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
      </section>
    </section>
  );
}

function ProductPicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<Medicine[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const result = await listMedicines(query.trim(), 8, controller.signal);
        if (!controller.signal.aborted) { setMatches(result); setError(""); }
      } catch (e) {
        if (!controller.signal.aborted) setError(String(e));
      }
    }, 150);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [query]);
  return <div>
    <label>{bi("Find product by name or barcode", "ابحث باسم الصنف أو الباركود")}
      <input type="search" maxLength={120} value={query} onChange={e => { setQuery(e.target.value); setMatches([]); onChange(""); }} />
    </label>
    <label>{bi("Product", "المنتج")}
      <select required value={value} onChange={e => onChange(e.target.value)}>
        <option value="">{bi("Select a product", "اختر الصنف")}</option>
        {matches.map(m => <option key={m.id} value={m.id}>{m.name} · {m.barcode}</option>)}
      </select>
    </label>
    {error && <small role="alert">{error}</small>}
  </div>;
}
