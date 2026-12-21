import { englishDigits } from "../digits";
import { displayExpiry } from "../purchasePricing";
import { useState, type FormEvent } from "react";
import { Printer } from "lucide-react";
import { formatDate } from "../format";
import { bi } from "../preferences";
import type { Lot, Stock } from "../purchasing";
import { amount, currency as formatCurrency, cents, Pager, PaperPreview, today } from "./OperationsUI";

export function WarehouseBalances({
  stock,
  busy,
  transfer,
  pharmacy,
}: {
  stock: Stock;
  busy: boolean;
  transfer: (id: number, quantity: number) => Promise<boolean>;
  pharmacy: string;
}) {
  const [warehouse, setWarehouse] = useState("");
  const [q, setQ] = useState("");
  const [showEmpty, setShowEmpty] = useState(false);
  const [print, setPrint] = useState(false);
  const [page, setPage] = useState(0);
  const day = today();
  const size = 40;
  const rows = stock.lots.filter(
    (r) =>
      (showEmpty || r.remaining > 0) &&
      (!warehouse || r.warehouse_id === +warehouse) &&
      [r.name, r.barcode, r.batch, r.reference, r.supplier].some((v) => englishDigits(v ?? "").toLowerCase().includes(englishDigits(q.trim()).toLowerCase())),
  );
  const current = Math.min(page, Math.max(0, Math.ceil(rows.length / size) - 1));
  const unknown = rows.some((r) => r.remaining && r.cost == null);
  const summary = (
    <div className="ops-paper-info">
      <b>
        {bi("Packs on hand", "الرصيد بالعبوات")} {rows.reduce((s, r) => s + r.remaining, 0)}
      </b>
      <b>
        {unknown
          ? bi("Value excluding unpriced stock", "القيمة بدون الأصناف غير المسعّرة")
          : bi("Value at cost", "القيمة بسعر الشراء")}{" "}
        {formatCurrency(rows.reduce((s, r) => s + r.remaining * cents(r.cost ?? 0), 0) / 100)}
      </b>
    </div>
  );
  async function submit(e: FormEvent<HTMLFormElement>, lot: Lot) {
    e.preventDefault();
    const form = e.currentTarget;
    if (await transfer(lot.id, Number(new FormData(form).get("quantity")))) form.reset();
  }
  function grid(paper = false) {
    return (
      <table className="ops-balances">
        <thead>
          <tr>
            {[
              bi("Product", "الصنف"),
              bi("Warehouse", "المخزن"),
              bi("Supplier / invoice", "المورد والفاتورة"),
              bi("Expiry", "الصلاحية"),
              bi("Purchase / retail", "شراء / جمهور"),
              bi("Received", "المستلم"),
              bi("On hand", "المتبقي"),
              bi("Value", "القيمة"),
            ].map((t) => (
              <th key={t}>{t}</th>
            ))}
            {!paper && <th>{bi("To counter", "صرف للكاونتر")}</th>}
          </tr>
        </thead>
        <tbody>
          {(paper ? rows : rows.slice(current * size, (current + 1) * size)).map((r) => (
            <tr key={r.id}>
              <td>
                <bdi>{r.name}</bdi>
                <small>
                  {r.batch && <><bdi>{englishDigits(r.batch)}</bdi> · </>}<bdi>{r.barcode}</bdi>
                </small>
              </td>
              <td>{r.warehouse}</td>
              <td>
                {r.supplier || bi("Opening stock", "رصيد افتتاحي")}
                <small>
                  <bdi>{englishDigits(r.reference ?? "")}</bdi>
                </small>
              </td>
              <td className={r.expires <= day ? "ops-negative" : ""}>
                <bdi>{r.batch ? r.expires : displayExpiry(r.expires)}</bdi>
                {r.expires <= day && <small>{bi("Expired", "منتهي")}</small>}
              </td>
              <td>
                <bdi>
                  {r.cost == null ? "—" : amount(r.cost)} / {r.retail_price == null ? "—" : amount(r.retail_price)}
                </bdi>
              </td>
              <td>{r.quantity}</td>
              <td>
                <b>{r.remaining}</b>
              </td>
              <td>{r.cost == null ? "—" : amount((cents(r.cost) * r.remaining) / 100)}</td>
              {!paper && (
                <td>
                  {r.remaining > 0 && r.expires > day && (
                    <form className="ops-inline" onSubmit={(e) => void submit(e, r)}>
                      <input
                        name="quantity"
                        type="number"
                        aria-label={bi("Packs to move ", "عدد العبوات للصرف ") + r.name}
                        min="1"
                        max={r.remaining}
                        defaultValue="1"
                        required
                      />
                      <button className="button button-secondary" disabled={busy}>
                        {bi("Move", "صرف")}
                      </button>
                    </form>
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    );
  }
  const names = [bi("All warehouses", "كل المخازن"), ...stock.warehouses.map((w) => w.name)];
  return (
    <>
      <header className="ops-bar">
        <h1>{bi("Warehouse balances", "أرصدة المخازن")}</h1>
        <button className="button button-secondary" disabled={!rows.length} onClick={() => setPrint(true)}>
          <Printer size={17} />
          {bi("Print balances", "طباعة الأرصدة")}
        </button>
      </header>
      <div className="station-panel ops-sheet">
        <div className="ops-filters ops-pad">
          <select
            aria-label={bi("Warehouse", "المخزن")}
            value={warehouse}
            onChange={(e) => {
              setPage(0);
              setWarehouse(e.target.value);
            }}
          >
            <option value="">{names[0]}</option>
            {stock.warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
          <input
            type="search"
            value={q}
            aria-label={bi("Search stock", "بحث في الأرصدة")}
            onChange={(e) => {
              setPage(0);
              setQ(e.target.value);
            }}
            placeholder={bi(
              "Product, barcode, batch, invoice or supplier",
              "الصنف أو الباركود أو التشغيلة أو الفاتورة أو المورد",
            )}
          />
          <label className="ops-toggle">
            <input
              type="checkbox"
              checked={showEmpty}
              onChange={(e) => {
                setPage(0);
                setShowEmpty(e.target.checked);
              }}
            />
            {bi("Include zero balances", "عرض الأرصدة الصفرية")}
          </label>
        </div>
        <div className="station-scroll">{grid()}</div>
        {!rows.length && <p className="ops-empty">{bi("No matching stock", "لا توجد أرصدة مطابقة")}</p>}
        <Pager page={current} setPage={setPage} size={size} total={rows.length} />
        <div className="ops-pad">{summary}</div>
      </div>
      {print && (
        <PaperPreview title={bi("Print preview", "معاينة الطباعة")} close={() => setPrint(false)}>
          <div className="ops-paper-head">
            <h1>{bi("Warehouse balances", "كشف أرصدة المخازن")}</h1>
            <b>
              {pharmacy} · {formatDate(day)}
            </b>
          </div>
          <p>
            {stock.warehouses.find((w) => w.id === +warehouse)?.name || names[0]} · {bi("EGP", "بالجنيه المصري")}{" "}
            {q && " · " + q}
          </p>
          {grid(true)}
          {summary}
        </PaperPreview>
      )}
    </>
  );
}
