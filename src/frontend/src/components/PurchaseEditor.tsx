import { englishDigits } from "../digits";
import {
  displayExpiry,
  editPrice,
  expiryInput,
  priceFields,
  validExpiry,
  type PriceField,
} from "../purchasePricing";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Check, PackageOpen, PackagePlus, Plus, Printer, ScanBarcode, Trash2 } from "lucide-react";
import { listMedicines } from "../api";
import { packageBarcode } from "../barcodes";
import { bi, prefs } from "../preferences";
import { productName } from "./ThermalReceipt";
import {
  pricesForPurchase,
  balanceLabel,
  draftPack,
  terms,
  payment,
  subtotal,
  total,
  type Directory,
  type Draft,
  type Item,
  type Stock,
} from "../purchasing";
import { PackEditor, canSplitPack, packSummary } from "./PurchasePack";
import type { Medicine } from "../types";
import { amount, today, currency as formatCurrency } from "./OperationsUI";

function ItemSearch({ add, disabled }: { add: (m: Medicine) => void; disabled: boolean }) {
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<Medicine[]>([]);
  const [index, setIndex] = useState(0);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const pending = useRef<AbortController | null>(null);
  const listId = useId();
  function close() {
    pending.current?.abort();
    setOpen(false);
    setLoading(false);
    setRows([]);
    setIndex(0);
    setError("");
  }
  function pick(m: Medicine) {
    if (disabled) return;
    close();
    setQuery("");
    add(m);
  }
  async function lookup(text: string, submit: boolean) {
    pending.current?.abort();
    const c = new AbortController();
    pending.current = c;
    const term = packageBarcode(text.trim());
    setOpen(true);
    setLoading(true);
    setError("");
    try {
      const result = await listMedicines(term, 8, c.signal);
      if (c.signal.aborted) return;
      const exact = term && result.find((m) => m.barcode === term);
      if (submit && (exact || (term && result.length === 1))) {
        pick(exact || result[0]);
        return;
      }
      setRows(result);
      setIndex(0);
    } catch (e) {
      if (!c.signal.aborted) setError(String(e));
    } finally {
      if (!c.signal.aborted) setLoading(false);
    }
  }
  useEffect(() => {
    if (!query.trim()) return;
    const timer = window.setTimeout(() => {
      if (!pending.current && search.current === document.activeElement) void lookup(query, false);
    }, 140);
    return () => window.clearTimeout(timer);
  }, [query]);
  useEffect(() => {
    const focus = (e: KeyboardEvent) => {
      if (e.key === "F2" && !document.querySelector("dialog[open]")) {
        e.preventDefault();
        search.current?.focus();
        search.current?.select();
      }
    };
    window.addEventListener("keydown", focus);
    return () => {
      pending.current?.abort();
      window.removeEventListener("keydown", focus);
    };
  }, []);
  function choose() {
    if (open && rows.length)
      pick(rows.find((m) => m.barcode === packageBarcode(query.trim())) ?? rows[index]);
    else {
      search.current?.focus();
      void lookup(query, true);
    }
  }
  const label = bi("Search by name or scan a barcode", "ابحث باسم الصنف أو امسح الباركود");
  return (
    <div
      className="ops-lookup"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) close();
      }}
    >
      <div className="ops-search">
        <label className="ops-searchbox">
          <ScanBarcode size={20} />
          <input
            type="search"
            role="combobox"
            aria-label={label}
            placeholder={label}
            autoComplete="off"
            maxLength={120}
            aria-expanded={open}
            aria-controls={listId}
            aria-autocomplete="list"
            disabled={disabled}
            ref={search}
            aria-activedescendant={open && rows[index] ? listId + "-" + index : undefined}
            value={query}
            onChange={(e) => {
              close();
              pending.current = null;
              setQuery(englishDigits(e.target.value));
            }}
            onFocus={() => {
              if (query.trim()) void lookup(query, false);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                choose();
              }
              if (e.key === "Escape") {
                e.preventDefault();
                close();
              }
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                if (!rows.length) {
                  void lookup(query, false);
                  return;
                }
                const next = (index + (e.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length;
                setIndex(next);
                document.getElementById(listId + "-" + next)?.scrollIntoView({ block: "nearest" });
              }
            }}
          />
          <kbd>F2</kbd>
        </label>
        <button type="button" disabled={disabled} className="button ops-add" onClick={choose}>
          <Plus size={18} />
          {bi("Add item", "إضافة صنف")}
        </button>
      </div>
      {open && (
        <div className="ops-results" id={listId} role="listbox" aria-label={bi("Products", "الأصناف")}>
          {loading || error || !rows.length ? (
            <p role="status">
              {error ||
                (loading ? bi("Searching…", "جارٍ البحث…") : bi("No matching products", "لا يوجد صنف مطابق"))}
            </p>
          ) : (
            rows.map((m, i) => (
              <button
                type="button"
                id={listId + "-" + i}
                role="option"
                aria-selected={index === i}
                key={m.id}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(m)}
              >
                <span>
                  <bdi>{m.name}</bdi>
                  <small>
                    <bdi>{m.barcode}</bdi> · {m.manufacturer}
                  </small>
                </span>
                <bdi>{formatCurrency(Number(m.unit_price))}</bdi>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}

export function PurchaseEditor({
  canManagePacks,
  draft,
  stock,
  change,
  create,
  review,
  preview,
  busy,
}: {
  canManagePacks: boolean;
  draft: Draft;
  stock: Stock;
  change: (d: Draft) => void;
  create: (k: Directory) => void;
  review: () => void;
  preview: () => void;
  busy: boolean;
}) {
  const [error, setError] = useState("");
  const [packKey, setPackKey] = useState<string | null>(null);
  const focusRow = useRef<string | null>(null);
  const day = today();
  const lines = draft.lines;
  const editingPack = lines.find((r) => r.key === packKey);
  const summary = terms(draft, stock);
  const settleTotal = Math.max(0, total(lines) + summary.prior).toFixed(2);
  const table = useRef<HTMLTableElement>(null);
  useEffect(() => {
    if (focusRow.current) {
      table.current?.querySelector<HTMLInputElement>('input[data-row="' + focusRow.current + '"]')?.focus();
      focusRow.current = null;
    }
  }, [lines]);
  function update(patch: Partial<Draft>) {
    setError("");
    change({ ...draft, ...patch });
  }
  function add(m: Medicine) {
    if (lines.length >= 100) return;
    const key = crypto.randomUUID();
    focusRow.current = key;
    update({
      lines: [
        ...lines,
        {
          key,
          medicine_id: m.id,
          pack: lines.find((row) => row.medicine_id === m.id)?.pack ?? draftPack(m),
          name: m.name,
          barcode: m.barcode,
          expires: "",
          quantity: "1",
          ...pricesForPurchase(stock, draft, m.id, m.unit_price, m.unit_cost),
        },
      ],
    });
  }
  function edit(row: Item, field: PriceField | "expires" | "quantity", v: string) {
    update({
      lines: lines.map((r) => {
        if (r.key !== row.key && !(field === "retail_price" && r.medicine_id === row.medicine_id)) return r;
        return field === "expires" || field === "quantity" ? { ...r, [field]: v } : editPrice(r, field, v);
      }),
    });
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    if (
      !stock.suppliers.some((r) => r.id === +draft.supplier_id) ||
      !stock.warehouses.some((r) => r.id === +draft.warehouse_id)
    ) {
      setError(bi("Select an active supplier and warehouse.", "اختار مورد ومخزن متاحين."));
      return;
    }
    if (!draft.reference.trim()) {
      setError(bi("Enter a supplier invoice number.", "أدخل رقم فاتورة المورد."));
      return;
    }
    if (
      stock.purchases.some(
        (b) => String(b.supplier_id) === draft.supplier_id && b.reference === draft.reference.trim(),
      )
    ) {
      setError(
        bi(
          "This invoice is already in the register for that supplier.",
          "الفاتورة مسجلة بالفعل لنفس المورد. راجع سجل الفواتير.",
        ),
      );
      return;
    }
    const invalid = lines.find(
      (l) =>
        !validExpiry(l.expires, day) ||
        !Number.isInteger(+l.quantity) ||
        +l.quantity < 1 ||
        !(+l.cost > 0) ||
        !(+l.retail_price > 0) ||
        +l.cost > +l.retail_price ||
        lines.some((x) => x.medicine_id === l.medicine_id && +x.retail_price !== +l.retail_price),
    );
    if (invalid) {
      setError(
        invalid.name +
          " · " +
          bi(
            "Check the expiry (MM/YYYY) and prices. Pharmacy price cannot exceed retail.",
            "راجع الصلاحية بالشهر والسنة والأسعار. سعر الصيدلي ما ينفعش يتعدى سعر الجمهور.",
          ),
      );
      table.current?.querySelector<HTMLInputElement>('input[data-row="' + invalid.key + '"]')?.focus();
      return;
    }
    if (lines.length) review();
  }
  function directory(kind: Directory, field: "supplier_id" | "warehouse_id", label: string) {
    const action =
      kind === "suppliers" ? bi("Add supplier", "إضافة مورد") : bi("Add warehouse", "إضافة مخزن");
    return (
      <div className="ops-field">
        <label htmlFor={field}>{label}</label>
        <div className="ops-inline">
          <select
            required
            id={field}
            value={draft[field]}
            onChange={(e) =>
              update({
                [field]: e.target.value,
                ...(kind === "suppliers" ? { paid: "", payMode: "full" as const } : {}),
              })
            }
          >
            <option value="">
              {kind === "suppliers"
                ? bi("Choose supplier", "اختر المورد")
                : bi("Choose warehouse", "اختر المخزن")}
            </option>
            {stock[kind].map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="ops-icon ops-add"
            aria-label={action}
            title={action}
            onClick={() => create(kind)}
          >
            <Plus size={18} />
          </button>
        </div>
      </div>
    );
  }
  const labels = [
    bi("Product", "الصنف"),
    bi("Expiry", "الصلاحية"),
    bi("Packs", "العبوات"),
    bi("Retail price", "سعر الجمهور"),
    bi("Pharmacy price", "سعر الصيدلي"),
    bi("Discount %", "خصم الصيدلي %"),
    bi("VAT / pack", "ضريبة مضافة للعبوة"),
    bi("Total", "الإجمالي"),
  ];
  return (
    <>
      <form className="ops-stack" onSubmit={submit}>
        <div className="ops-bar">
          <div className="ops-inline">
            <h1>{bi("Purchase invoice", "فاتورة شراء")}</h1>
            <span className="ops-tag ops-warn">{bi("Draft", "مسودة")}</span>
          </div>
          <button
            type="button"
            className="button button-secondary"
            onClick={preview}
            disabled={!lines.length}
          >
            <Printer size={17} />
            {bi("Print preview", "معاينة الطباعة")}
          </button>
        </div>
        <div className="station-panel ops-fields">
          {directory("suppliers", "supplier_id", bi("Supplier", "المورد"))}
          {directory("warehouses", "warehouse_id", bi("Receiving warehouse", "مخزن الاستلام"))}
          <label>
            {bi("Supplier invoice no.", "رقم فاتورة المورد")}
            <input
              value={draft.reference}
              maxLength={100}
              required
              onChange={(e) => update({ reference: englishDigits(e.target.value) })}
            />
          </label>
          <label>
            {bi("Invoice date", "تاريخ الفاتورة")}
            <input
              type="date"
              value={draft.invoice_date}
              required
              max={day}
              onChange={(e) => update({ invoice_date: e.target.value })}
            />
          </label>
        </div>
        <div className="station-panel ops-sheet">
          <ItemSearch add={add} disabled={busy || lines.length >= 100} />
          {lines.length >= 100 && (
            <p role="status" className="station-notice">
              {bi("Maximum 100 items per invoice.", "وصلت للحد الأقصى، 100 صنف في الفاتورة.")}
            </p>
          )}
          <div className="station-scroll ops-grid">
            <table className="ops-items" ref={table}>
              <thead>
                <tr>
                  {[...labels, ""].map((label) => (
                    <th key={label} scope="col">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {lines.map((r, i) => (
                  <tr key={r.key}>
                    <td>
                      <div className="ops-inline">
                        <span className="ops-index">{i + 1}</span>
                        <div>
                          <bdi title={r.name}>{productName(r.name, prefs.language)}</bdi>
                          <small>
                            <bdi>{r.barcode}</bdi>
                          </small>
                          {r.pack &&
                            canSplitPack(r.pack) &&
                            (canManagePacks && !r.pack.loose ? (
                              <button
                                type="button"
                                className="purchase-pack-link"
                                aria-label={bi("Pack configuration for ", "تقسيم العبوة لصنف ") + r.name}
                                aria-haspopup="dialog"
                                disabled={busy}
                                onClick={() => setPackKey(r.key)}
                              >
                                <PackageOpen size={14} />
                                {packSummary(r.pack) || bi("Set pack counts", "تقسيم العبوة")}
                              </button>
                            ) : (
                              <small
                                title={
                                  r.pack.loose
                                    ? bi(
                                        "Count loose units before changing this pack.",
                                        "راجع جرد الوحدات المفردة قبل تغيير التقسيم.",
                                      )
                                    : undefined
                                }
                              >
                                {packSummary(r.pack)}
                              </small>
                            ))}
                        </div>
                      </div>
                    </td>
                    <td>
                      <input
                        aria-label={labels[1] + " " + r.name}
                        data-row={r.key}
                        dir="ltr"
                        inputMode="numeric"
                        autoComplete="off"
                        maxLength={7}
                        placeholder="MM/YYYY"
                        title={bi("Type 0228 for 02/2028", "اكتب 0228 لتسجيل 02/2028")}
                        required
                        value={r.expires}
                        onFocus={(e) => e.target.select()}
                        onBlur={(e) => edit(r, "expires", displayExpiry(e.target.value))}
                        onChange={(e) => edit(r, "expires", expiryInput(e.target.value, true))}
                      />
                    </td>
                    {(["quantity", ...priceFields] as const).map((key, n) => (
                      <td key={key}>
                        <div className={key === "vat" ? "ops-tax-input" : undefined}>
                          <input
                            type="number"
                            min={n >= 3 ? "0" : n ? ".01" : "1"}
                            step={n ? ".01" : "1"}
                            max={
                              key === "discount"
                                ? "99.99"
                                : key === "vat" && r.vatMode === "percent"
                                  ? "100"
                                  : n
                                    ? "9999999999.99"
                                    : "1000000"
                            }
                            aria-label={labels[n + 2] + " " + r.name}
                            placeholder={n >= 3 ? "0" : undefined}
                            required={n < 3}
                            value={r[key]}
                            onFocus={(e) => e.target.select()}
                            onChange={(e) => edit(r, key, e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" && n === 4) {
                                e.preventDefault();
                                e.currentTarget.form
                                  ?.querySelector<HTMLInputElement>('[role="combobox"]')
                                  ?.focus();
                              }
                            }}
                          />
                          {key === "vat" && (
                            <button
                              type="button"
                              aria-label={
                                bi(
                                  "VAT per pack, switch amount or percent for ",
                                  "تبديل ضريبة العبوة بين جنيه ونسبة لصنف ",
                                ) + r.name
                              }
                              aria-pressed={r.vatMode === "percent"}
                              title={bi(
                                "VAT per pack · switch between EGP and %",
                                "ضريبة العبوة · اضغط للتبديل بين جنيه ونسبة مئوية",
                              )}
                              onClick={() =>
                                update({
                                  lines: lines.map((line) =>
                                    line.key === r.key
                                      ? { ...line, vatMode: line.vatMode === "amount" ? "percent" : "amount" }
                                      : line,
                                  ),
                                })
                              }
                            >
                              {r.vatMode === "percent" ? "%" : bi("EGP", "ج.م")}
                            </button>
                          )}
                        </div>
                      </td>
                    ))}
                    <td>
                      <bdi>{amount(subtotal(r) / 100)}</bdi>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="ops-icon ops-negative"
                        aria-label={bi("Remove ", "حذف ") + r.name}
                        onClick={() => update({ lines: lines.filter((x) => x.key !== r.key) })}
                      >
                        <Trash2 size={16} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!lines.length && (
            <div className="ops-empty">
              <PackagePlus size={30} />
              <b>{bi("Add the first product", "أضف أول صنف للفاتورة")}</b>
              <span>
                {bi(
                  "Search above or scan the package barcode.",
                  "ابحث بالاسم أو امسح باركود العبوة لإضافتها للجدول.",
                )}
              </span>
            </div>
          )}
          {error && (
            <p role="alert" className="inline-error ops-pad">
              {error}
            </p>
          )}
          <div className="purchase-terms">
            <div className="ops-field">
              <span>{bi("Payment", "السداد")}</span>
              <div className="ops-actions" role="radiogroup" aria-label={bi("Payment", "السداد")}>
                {(
                  [
                    ["full", bi("Full", "بالكامل")],
                    ["later", bi("On account", "آجل")],
                    ["custom", bi("Enter amount", "تحديد مبلغ")],
                  ] as const
                ).map(([id, label]) => (
                  <label key={id}>
                    <input
                      type="radio"
                      name="payMode"
                      checked={draft.payMode === id}
                      onChange={() => update({ payMode: id })}
                    />
                    {label}
                  </label>
                ))}
              </div>
            </div>
            <label>
              {bi("Paid now", "المدفوع الآن (ج.م.)")}
              <input
                type="number"
                min="0"
                step=".01"
                required
                max="999999999999.99"
                readOnly={draft.payMode !== "custom"}
                value={draft.payMode === "custom" ? draft.paid : summary.paid.toFixed(2)}
                onChange={(e) => update({ paid: e.target.value })}
              />
            </label>
            <div>
              <small>{bi("Previous balance", "الرصيد السابق")}</small>
              <b>{draft.supplier_id ? balanceLabel(summary.prior) : "—"}</b>{" "}
              {!!summary.prior && <bdi>{amount(Math.abs(summary.prior))}</bdi>}
            </div>
            <div aria-live="polite">
              <small>{bi("After invoice", "بعد الفاتورة")}</small>
              <strong className={summary.after > 0 ? "ops-negative" : "ops-positive"}>
                {draft.supplier_id ? balanceLabel(summary.after) : "—"}
              </strong>{" "}
              {draft.supplier_id && !!summary.after && <bdi>{formatCurrency(Math.abs(summary.after))}</bdi>}
            </div>
            {!!summary.prior && total(lines) > 0 && (
              <div className="ops-actions purchase-offset">
                <button
                  className="ops-tag"
                  type="button"
                  disabled={busy}
                  onClick={() => update({ payMode: "custom", paid: settleTotal })}
                >
                  {summary.prior < 0
                    ? bi("Apply our credit", "خصم رصيدنا عند المورد")
                    : bi("Include previous debt", "سداد المديونية السابقة مع الفاتورة")}
                  {" · "}
                  <bdi>{formatCurrency(Number(settleTotal))}</bdi>
                </button>
              </div>
            )}
          </div>
          <div className="ops-footer">
            <div className="ops-inline">
              <div>
                <small>{bi("Invoice total", "إجمالي الفاتورة")}</small>
                <strong className="ops-total" aria-live="polite">
                  {formatCurrency(total(lines))}
                </strong>
              </div>
              <span className="ops-count">
                {bi("Products", "الأصناف")} {new Set(lines.map((r) => r.medicine_id)).size} ·{" "}
                {bi("Packs", "العبوات")} {lines.reduce((a, r) => a + Number(r.quantity), 0)}
              </span>
            </div>
            <div className="ops-actions">
              {summary.paid > 0 && (
                <select
                  value={draft.method}
                  aria-label={bi("Paid from", "الدفع من")}
                  onChange={(e) => update({ method: e.target.value })}
                >
                  {["CASH", "CARD"].map((m) => (
                    <option key={m} value={m}>
                      {payment(m)}
                    </option>
                  ))}
                </select>
              )}
              <button type="submit" disabled={!lines.length || busy} className="button button-primary">
                <Check size={18} />
                {bi("Review and save", "مراجعة وحفظ")}
              </button>
            </div>
          </div>
        </div>
      </form>
      {editingPack?.pack && (
        <PackEditor
          name={editingPack.name}
          price={Number(editingPack.retail_price)}
          pack={editingPack.pack}
          close={() => setPackKey(null)}
          apply={(pack) => {
            update({
              lines: lines.map((r) => (r.medicine_id === editingPack.medicine_id ? { ...r, pack } : r)),
            });
            setPackKey(null);
          }}
        />
      )}
    </>
  );
}
