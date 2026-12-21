import { useEffect, useState, type FormEvent } from "react";
import { downloadFile, request } from "../api";
import { bi } from "../preferences";
import { draftPack, type Item, type PackSource } from "../purchasing";
import { initialPrices } from "../purchasePricing";

type Suggestion = PackSource & {
  unit_price: number;
  unit_cost: number | null;
  id: number;
  name: string;
  barcode: string;
  available: number;
  min_stock: number;
  suggested: number;
};
type Supplier = { id: number; name: string };
const pageSize = 30;

function csvCell(value: string | number) {
  const text = String(value);
  const safe = /^\s*[=+@-]|^[\t\r\n]/.test(text) ? "'" + text : text;
  return '"' + safe.replaceAll('"', '""') + '"';
}

export function ReorderDraft({
  active,
  suppliers,
  onReceive,
}: {
  active: boolean;
  suppliers: Supplier[];
  onReceive: (supplier: string, lines: Item[]) => void;
}) {
  const [rows, setRows] = useState<Suggestion[] | null>(null);
  const [edits, setEdits] = useState<Record<number, string>>({});
  const [supplierId, setSupplierId] = useState("");
  const [page, setPage] = useState(0);
  const [error, setError] = useState("");
  const [generation, setGeneration] = useState(0);

  useEffect(() => {
    if (!active || rows !== null) return;
    const controller = new AbortController();
    request<Suggestion[]>("/operations/reorder-draft", { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) setRows(result);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(String(e));
      });
    return () => controller.abort();
  }, [active, rows, generation]);
  if (!active) return null;
  const pages = Math.ceil((rows?.length ?? 0) / pageSize);
  const supplier = suppliers.find((item) => String(item.id) === supplierId);
  const quantity = (row: Suggestion) => edits[row.id] ?? String(row.suggested);

  function regenerate() {
    setEdits({});
    setPage(0);
    setError("");
    setRows(null);
    setGeneration((n) => n + 1);
  }
  function exportOrder(event: FormEvent) {
    event.preventDefault();
    if (!rows || !supplier) return;
    const lines = [
      [
        bi("Supplier", "المورد"),
        bi("Barcode", "الباركود"),
        bi("Product", "الصنف"),
        bi("Packs to order", "العبوات المطلوبة"),
      ],
    ];
    for (const [index, row] of rows.entries()) {
      const value = quantity(row);
      if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) {
        setPage(Math.floor(index / pageSize));
        setError(bi("Enter a whole number of packs for", "أدخل عدد عبوات صحيحًا للصنف") + " " + row.name);
        return;
      }
      if (Number(value) > 0) lines.push([supplier.name, row.barcode, row.name, String(Number(value))]);
    }
    if (lines.length === 1) {
      setError(bi("Enter a quantity for at least one product.", "أدخل كمية لصنف واحد على الأقل."));
      return;
    }
    if ((event.nativeEvent as SubmitEvent).submitter?.getAttribute("name") === "receive") {
      setError("");
      onReceive(
        supplierId,
        rows
          .filter((row) => Number(quantity(row)) > 0)
          .map((row) => ({
            key: crypto.randomUUID(),
            medicine_id: row.id,
            pack: draftPack(row),
            name: row.name,
            barcode: row.barcode,
            expires: "",
            quantity: quantity(row),
            ...initialPrices(row.unit_price, row.unit_cost),
          })),
      );
      return;
    }
    const csv = lines.map((line) => line.map(csvCell).join(",")).join("\r\n");
    downloadFile(
      new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }),
      `PharmaSys-PO-${supplier.id}-${new Date().toISOString().slice(0, 10)}.csv`,
    );
    setError("");
  }

  return (
    <form className="station-panel" onSubmit={exportOrder}>
      <div className="station-actions">
        <h2>{bi("Draft purchase order", "مسودة طلب شراء")}</h2>
        <button type="button" className="button button-secondary" disabled={!rows && !error} onClick={regenerate}>
          {bi("Regenerate from current stock", "إنشاء مسودة جديدة من الرصيد الحالي")}
        </button>
      </div>
      {error && (
        <p role="alert" className="inline-error">
          {error}
        </p>
      )}
      {!rows && !error && <p role="status">{bi("Loading…", "جارٍ التحميل…")}</p>}
      {rows?.length === 0 && (
        <p role="status">{bi("All products meet their minimum stock level.", "كل الأصناف مستوفية الحد الأدنى للمخزون.")}</p>
      )}
      {rows && rows.length > 0 && (
        <>
          <p>
            {bi(
              "Available packs include the counter and warehouses. Set a quantity to zero to skip a product.",
              "الرصيد يشمل العبوات الصالحة في الكاونتر والمخازن. أدخل صفرًا لاستبعاد صنف.",
            )}
          </p>
          <div className="station-fields">
            <label>
              {bi("Supplier", "المورد")}
              <select required value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                <option value="">{bi("Choose supplier", "اختر المورد")}</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="station-scroll">
            <table>
              <thead>
                <tr>
                  {[
                    bi("Product", "الصنف"),
                    bi("Available packs", "العبوات المتاحة"),
                    bi("Minimum", "الحد الأدنى"),
                    bi("Packs to order", "العبوات المطلوبة"),
                  ].map((heading) => (
                    <th scope="col" key={heading}>
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.slice(page * pageSize, (page + 1) * pageSize).map((row) => (
                  <tr key={row.id}>
                    <td>
                      <bdi>{row.name}</bdi>
                      <small>
                        <bdi>{row.barcode}</bdi>
                      </small>
                    </td>
                    <td>{row.available}</td>
                    <td>{row.min_stock}</td>
                    <td>
                      <input
                        type="number"
                        min="0"
                        required
                        step="1"
                        value={quantity(row)}
                        aria-label={bi("Packs to order for ", "العبوات المطلوبة للصنف ") + row.name}
                        onChange={(e) => {
                          const value = e.target.value;
                          setEdits((old) => ({ ...old, [row.id]: value }));
                          setError("");
                        }}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="station-actions">
            {pages > 1 && (
              <>
                <button type="button" className="button button-secondary" disabled={!page} onClick={() => setPage(page - 1)}>
                  {bi("Previous", "السابق")}
                </button>
                <span>
                  {page + 1} / {pages}
                </span>
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={page + 1 >= pages}
                  onClick={() => setPage(page + 1)}
                >
                  {bi("Next", "التالي")}
                </button>
              </>
            )}
            <div className="ops-actions">
              <button type="submit" className="button button-secondary" disabled={!supplier}>
                {bi("Export order CSV", "تصدير طلب الشراء CSV")}
              </button>
              <button type="submit" name="receive" className="button button-primary" disabled={!supplier}>
                {bi("Add to invoice", "نقل الأصناف للفاتورة")}
              </button>
            </div>
          </div>
          {!suppliers.length && (
            <p>{bi("Add a supplier in Suppliers to export the order.", "أضف موردًا من تبويب الموردون لتصدير الطلب.")}</p>
          )}
        </>
      )}
    </form>
  );
}
