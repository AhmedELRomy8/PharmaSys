import { englishDigits } from "../digits";
import { displayExpiry, unitCost } from "../purchasePricing";
import { useState, type FormEvent } from "react";
import { Pencil, Trash2, FilePlus2, Plus, Printer, Undo2 } from "lucide-react";
import { formatDate, formatReceiptDateTime, formatCurrency as receiptCurrency } from "../format";
import { bi, prefs, receiptText as text } from "../preferences";
import { productName, ReceiptSheet, type Layout } from "./ThermalReceipt";
import {
  terms,
  invoiceDate,
  payment,
  subtotal,
  total,
  type Bill,
  type Directory,
  type Draft,
  type Named,
  type Stock,
} from "../purchasing";
import { request } from "../api";
import { SupplierAccount, SupplierBalance } from "./SupplierAccount";
import { amount, currency as formatCurrency, Modal, Pager } from "./OperationsUI";

const size = 40;
export function DirectoryForm({
  kind,
  record,
  busy,
  error,
  close,
  save,
  select,
}: {
  kind: Directory;
  record: Named | null;
  busy: boolean;
  error: string;
  close: () => void;
  select: boolean;
  save: (data: { name: string; contact: string; address: string; opening_balance?: number }) => void;
}) {
  const supplier = kind === "suppliers";
  const canOpenBalance = supplier && (!record || record.can_open_balance);
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const field = (key: string) => String(data.get(key) ?? "").trim();
    save({
      name: field("name"),
      contact: field("contact"),
      address: field("address"),
      ...(canOpenBalance ? { opening_balance: Number(field("opening")) * Number(field("sign")) } : {}),
    });
  }
  return (
    <Modal
      title={
        record
          ? supplier
            ? bi("Edit supplier", "تعديل المورد")
            : bi("Edit warehouse", "تعديل المخزن")
          : supplier
            ? bi("Add supplier", "إضافة مورد")
            : bi("Add warehouse", "إضافة مخزن")
      }
      busy={busy}
      close={close}
    >
      <form onSubmit={submit} className="ops-stack">
        <label>
          {supplier ? bi("Supplier name", "اسم المورد") : bi("Warehouse name", "اسم المخزن")}
          <input
            data-initial
            defaultValue={record?.name}
            name="name"
            pattern=".*\S.*"
            required
            maxLength={100}
          />
        </label>
        <label>
          {supplier ? bi("Phone", "رقم الهاتف") : bi("Manager", "المسؤول")}
          <input
            defaultValue={record?.contact ?? ""}
            name="contact"
            type={supplier ? "tel" : "text"}
            maxLength={100}
          />
        </label>
        <label>
          {supplier ? bi("Address", "العنوان") : bi("Location", "مكان المخزن")}
          <input defaultValue={record?.address ?? ""} name="address" maxLength={200} />
        </label>
        {canOpenBalance && (
          <>
            <div className="ops-inline">
              <label>
                {bi("Opening balance", "رصيد افتتاحي (ج.م.)")}
                <input
                  type="number"
                  name="opening"
                  min="0"
                  max="999999999999.99"
                  step=".01"
                  defaultValue="0"
                />
              </label>
              <div className="ops-field">
                <span>{bi("Owed to", "الرصيد لصالح")}</span>
                <div className="ops-actions opening-side">
                  <label>
                    <input type="radio" name="sign" value="1" defaultChecked />
                    {bi("Supplier", "المورد")}
                  </label>
                  <label>
                    <input type="radio" name="sign" value="-1" />
                    {bi("Pharmacy", "الصيدلية")}
                  </label>
                </div>
              </div>
            </div>
            <small>
              {bi(
                "Record the existing balance once. This does not move any cash.",
                "اكتب الرصيد القديم مرة واحدة. الرصيد الافتتاحي مش بيغيّر الخزينة.",
              )}
            </small>
          </>
        )}
        {error && (
          <p className="inline-error" role="alert">
            {error}
          </p>
        )}
        <div className="ops-actions">
          <button type="button" disabled={busy} className="button button-secondary" onClick={close}>
            {bi("Cancel", "إلغاء")}
          </button>
          <button disabled={busy} className="button button-primary">
            {select ? bi("Save and select", "حفظ واختيار للفاتورة") : bi("Save", "حفظ")}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function matches(query: string, ...fields: (string | null | undefined)[]) {
  return fields.some((s) =>
    englishDigits(s ?? "")
      .toLocaleLowerCase()
      .includes(englishDigits(query.trim()).toLocaleLowerCase()),
  );
}

export function DirectoryList({
  kind,
  stock,
  busy,
  edit,
  add,
  choose,
  clearSelection,
  reload,
}: {
  kind: Directory;
  stock: Stock;
  busy: boolean;
  edit: (row: Named) => void;
  add: () => void;
  choose: (id: number) => void;
  clearSelection: (id: number) => void;
  reload: () => void;
}) {
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);
  const [archived, showArchive] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [account, openAccount] = useState<Named | null>(null);
  const supplier = kind === "suppliers";
  const rows = archived ? (stock.archived?.[kind] ?? []) : stock[kind];
  const filtered = rows.filter((r) => matches(q, r.name, r.contact, r.address));
  const current = Math.min(page, Math.max(0, Math.ceil(filtered.length / size) - 1));
  const packs = new Map<number, number>();
  if (!supplier)
    for (const l of stock.lots) packs.set(l.warehouse_id, (packs.get(l.warehouse_id) ?? 0) + l.remaining);
  async function changeStatus(r: Named) {
    if (working || busy) return;
    if (
      !archived &&
      !window.confirm(
        bi("Remove ", "حذف ") +
          r.name +
          bi(
            "? Records with history will be archived. Unused records will be deleted.",
            "؟ لو ليه حركات سابقة هيتنقل للأرشيف. السجل غير المستخدم هيتحذف نهائيًا.",
          ),
      )
    )
      return;
    setWorking(true);
    setError("");
    setNotice("");
    try {
      const result = await request<{ archived?: boolean }>(
        "/operations/directories/" + kind + "/" + r.id + (archived ? "/restore" : ""),
        { method: archived ? "POST" : "DELETE" },
      );
      if (!archived) clearSelection(r.id);
      setNotice(
        (archived
          ? bi("Restored", "تم الاسترجاع")
          : result.archived
            ? bi("Archived", "تم النقل للأرشيف")
            : bi("Deleted", "تم الحذف")) +
          " · " +
          r.name,
      );
      reload();
    } catch (e) {
      setError(String(e));
    } finally {
      setWorking(false);
    }
  }
  return (
    <>
      <header className="ops-bar">
        <h1>{supplier ? bi("Supplier accounts", "حسابات الموردين") : bi("Warehouses", "المخازن")}</h1>
        <button className="button button-primary" onClick={add}>
          <Plus size={17} />
          {supplier ? bi("Add supplier", "إضافة مورد") : bi("Add warehouse", "إضافة مخزن")}
        </button>
      </header>
      <div className="station-panel ops-sheet">
        <div className="ops-bar ops-pad directory-tools">
          <input
            aria-label={bi("Search", "بحث")}
            type="search"
            value={q}
            placeholder={bi("Search by name or contact", "ابحث بالاسم أو بيانات التواصل")}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(0);
            }}
          />
          <div className="ops-actions">
            {[false, true].map((a) => (
              <button
                className="button button-secondary"
                key={String(a)}
                aria-pressed={archived === a}
                onClick={() => {
                  showArchive(a);
                  setPage(0);
                  setError("");
                  setNotice("");
                  setQ("");
                }}
              >
                {a ? bi("Archived", "الأرشيف") : bi("Active", "النشط")} ·{" "}
                {a ? (stock.archived?.[kind]?.length ?? 0) : stock[kind].length}
              </button>
            ))}
          </div>
        </div>
        {error && (
          <p className="ops-pad inline-error" role="alert">
            {error}
          </p>
        )}
        {notice && (
          <p className="ops-pad" role="status">
            {notice}
          </p>
        )}
        <div className="station-scroll">
          <table>
            <thead>
              <tr>
                <th>{bi("Name", "الاسم")}</th>
                <th>{supplier ? bi("Phone", "الهاتف") : bi("Manager", "المسؤول")}</th>
                <th>{supplier ? bi("Balance", "رصيد الحساب") : bi("Packs", "الرصيد بالعبوات")}</th>
                <th>{bi("Actions", "إجراءات")}</th>
              </tr>
            </thead>
            <tbody>
              {filtered.slice(current * size, (current + 1) * size).map((r) => (
                <tr key={r.id}>
                  <td>
                    <b>{r.name}</b>
                    <small>{r.address}</small>
                  </td>
                  <td>
                    <bdi>{englishDigits(r.contact || "—")}</bdi>
                  </td>
                  <td>
                    {supplier ? <SupplierBalance value={Number(r.balance ?? 0)} /> : (packs.get(r.id) ?? 0)}
                  </td>
                  <td>
                    <div className="ops-actions">
                      {supplier && (
                        <button className="button ops-add" onClick={() => openAccount(r)}>
                          {archived
                            ? bi("Statement", "كشف الحساب")
                            : bi("Statement & settlement", "كشف حساب وتسوية")}
                        </button>
                      )}
                      {archived ? (
                        <button
                          className="button button-secondary"
                          disabled={working || busy}
                          onClick={() => changeStatus(r)}
                        >
                          {bi("Restore", "استرجاع")}
                        </button>
                      ) : (
                        <>
                          <button className="button button-secondary" onClick={() => choose(r.id)}>
                            <FilePlus2 size={15} />
                            {bi("Use in invoice", "اختيار للفاتورة")}
                          </button>
                          <button className="button button-secondary" onClick={() => edit(r)}>
                            <Pencil size={15} />
                            {bi("Edit", "تعديل")}
                          </button>
                          <button
                            className="ops-icon ops-negative"
                            aria-label={bi("Delete ", "حذف ") + r.name}
                            title={bi("Delete", "حذف")}
                            disabled={working || busy}
                            onClick={() => changeStatus(r)}
                          >
                            <Trash2 size={16} />
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!filtered.length && <p className="ops-empty">{bi("No records", "لا توجد بيانات")}</p>}
        <Pager page={current} size={size} total={filtered.length} setPage={setPage} />
      </div>
      {account && <SupplierAccount supplier={account} close={() => openAccount(null)} reload={reload} />}
    </>
  );
}

export function InvoicePaper({
  draft,
  stock,
  bill,
  layout,
}: {
  draft: Draft;
  stock: Stock;
  bill?: Bill;
  layout: Layout;
}) {
  const supplier = stock.suppliers.find((s) => s.id === +draft.supplier_id);
  const warehouse = stock.warehouses.find((w) => w.id === +draft.warehouse_id);
  const summary = terms(draft, stock, bill);
  const money = (v: number) => receiptCurrency(Math.abs(v), prefs.receiptLanguage);
  const balance = (v: number) =>
    v > 0
      ? text("To supplier", "للمورد") + " " + money(v)
      : v < 0
        ? text("To us", "لنا") + " " + money(v)
        : money(0);
  const contact = bill?.supplier_contact ?? supplier?.contact;
  const visible = (field: string) => !layout.hidden.includes(field);
  const pair = (label: string, value?: string | number) => (
    <div className="thermal-pair">
      <span>{label}</span>
      <bdi>{englishDigits(String(value ?? "—"))}</bdi>
    </div>
  );
  return (
    <ReceiptSheet layout={layout}>
      <section className="thermal-header" style={{ textAlign: layout.alignment }}>
        <strong>{englishDigits(layout.name)}</strong>
        {(["address", "phone", "registration", "header"] as const).map(
          (field) => visible(field) && layout[field] && <div key={field}>{englishDigits(layout[field])}</div>,
        )}
        <h3>
          {text("Purchase invoice", "فاتورة شراء")}
          {!bill && text(" · Draft", " · مسودة")}
        </h3>
      </section>
      <section className="purchase-meta">
        {pair(text("Invoice no.", "رقم الفاتورة"), draft.reference)}
        {pair(text("Date", "التاريخ"), draft.invoice_date)}
        {pair(text("Supplier", "المورد"), bill?.supplier_name ?? supplier?.name)}
        {contact && pair(text("Contact", "تواصل"), contact)}
        {pair(text("Warehouse", "المخزن"), bill?.warehouse_name ?? warehouse?.name)}
        {pair(
          text("Payment", "الدفع"),
          !summary.paid
            ? text("On account", "آجل")
            : draft.method === "CASH"
              ? text("Central safe", "الخزينة الرئيسية")
              : text("Bank / card", "البنك / البطاقة"),
        )}
      </section>
      <section className="purchase-items">
        {draft.lines.map((r) => (
          <article key={r.key}>
            <strong dir="auto">{productName(r.name, prefs.receiptLanguage)}</strong>
            <div className="thermal-pair">
              <bdi dir="ltr">
                {r.quantity} × {r.cost ? amount(unitCost(r) / 100) : "—"}
              </bdi>
              <bdi>{amount(subtotal(r) / 100)}</bdi>
            </div>
            {visible("barcode") && r.barcode && (
              <div>
                <bdi>{englishDigits(r.barcode)}</bdi>
              </div>
            )}
            {r.batch && pair(text("Batch", "التشغيلة"), r.batch)}
            {pair(text("Expiry", "الصلاحية"), displayExpiry(r.expires))}
            {r.retail_price && pair(text("Retail", "سعر الجمهور"), amount(r.retail_price))}
            {r.cost && pair(text("Pharmacy price", "سعر الصيدلي"), amount(r.cost))}
            {!!Number(r.discount) && pair(text("Pharmacy discount", "خصم الصيدلي"), amount(r.discount) + "%")}
            {!!Number(r.vat) &&
              pair(
                text("VAT / pack", "الضريبة للعبوة"),
                (r.vatMode === "percent" ? amount(r.vat) + "% · " : "") +
                  amount(unitCost(r) / 100 - Number(r.cost)),
              )}
          </article>
        ))}
      </section>
      <section>
        {pair(
          text("Packs", "العبوات"),
          draft.lines.reduce((sum, item) => sum + Number(item.quantity), 0),
        )}
        <strong className="thermal-total">
          {pair(
            text("Total", "الإجمالي"),
            receiptCurrency(bill ? Number(bill.total) : total(draft.lines), prefs.receiptLanguage),
          )}
        </strong>
        {pair(text("Paid now", "المدفوع الآن"), money(summary.paid))}
        {pair(text("Previous balance", "الرصيد السابق"), balance(summary.prior))}
        {pair(text("After invoice", "الرصيد بعد الفاتورة"), balance(summary.after))}
        {bill && (
          <div className="purchase-meta">
            {visible("operator") && pair(text("Posted by", "سجّلها"), bill.operator)}
            <bdi dir="ltr">{formatReceiptDateTime(bill.created_at)}</bdi>
          </div>
        )}
      </section>
    </ReceiptSheet>
  );
}

export function InvoiceRegister({
  stock,
  open,
  start,
  returnBill,
}: {
  stock: Stock;
  open: (b: Bill) => void;
  start: () => void;
  returnBill?: (b: Bill) => void;
}) {
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);
  const suppliers = new Map(stock.suppliers.map((r) => [r.id, r.name]));
  const warehouses = new Map(stock.warehouses.map((r) => [r.id, r.name]));
  const rows = stock.purchases.filter((b) =>
    matches(
      q,
      b.reference,
      invoiceDate(b),
      b.supplier_name,
      b.warehouse_name,
      suppliers.get(b.supplier_id),
      warehouses.get(b.warehouse_id),
    ),
  );
  return (
    <>
      <header className="ops-bar">
        <h1>{bi("Purchase history", "سجل فواتير الشراء")}</h1>
        <button className="button button-primary" onClick={start}>
          <Plus size={17} />
          {bi("Purchase invoice", "فاتورة شراء")}
        </button>
      </header>
      <div className="station-panel ops-sheet">
        <div className="ops-pad">
          <input
            type="search"
            aria-label={bi("Search invoices", "البحث في الفواتير")}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(0);
            }}
            placeholder={bi(
              "Invoice number, supplier, warehouse or date",
              "ابحث برقم الفاتورة أو المورد أو المخزن أو التاريخ",
            )}
          />
        </div>
        <div className="station-scroll">
          <table className="ops-register">
            <thead>
              <tr>
                {[
                  bi("Invoice", "الفاتورة"),
                  bi("Supplier and warehouse", "المورد والمخزن"),
                  bi("Paid from", "الدفع من"),
                  bi("Total", "الإجمالي"),
                  bi("Actions", "إجراءات"),
                ].map((t) => (
                  <th key={t}>{t}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.slice(page * size, (page + 1) * size).map((b) => (
                <tr key={b.id}>
                  <td>
                    <bdi>{englishDigits(b.reference)}</bdi>
                    <small>{formatDate(invoiceDate(b))}</small>
                  </td>
                  <td>
                    <b>{b.supplier_name ?? suppliers.get(b.supplier_id)}</b>
                    <small>{b.warehouse_name ?? warehouses.get(b.warehouse_id)}</small>
                  </td>
                  <td>
                    {Number(b.paid ?? b.total) === 0 ? bi("On account", "آجل") : payment(b.method)}
                    <small>
                      {bi("Paid", "المدفوع")} · {formatCurrency(Number(b.paid ?? b.total))}
                    </small>
                  </td>
                  <td>
                    <bdi>{formatCurrency(Number(b.total))}</bdi>
                  </td>
                  <td>
                    <div className="ops-actions">
                      <button className="button button-secondary" onClick={() => open(b)}>
                        <Printer size={16} />
                        {bi("View and print", "عرض وطباعة")}
                      </button>
                      {returnBill && (
                        <button className="button button-secondary" onClick={() => returnBill(b)}>
                          <Undo2 size={16} />
                          {bi("Return", "مرتجع")}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!rows.length && <p className="ops-empty">{bi("No matching invoices", "لا توجد فواتير مطابقة")}</p>}
        <Pager page={page} size={size} total={rows.length} setPage={setPage} />
      </div>
    </>
  );
}
