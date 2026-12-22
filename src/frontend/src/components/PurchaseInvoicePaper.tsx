import { englishDigits } from "../digits";
import { displayExpiry, unitCost } from "../purchasePricing";
import { formatReceiptDateTime, formatCurrency as receiptCurrency } from "../format";
import { prefs, receiptText as text } from "../preferences";
import { productName, ReceiptSheet, type Layout } from "./ThermalReceipt";
import { terms, subtotal, total, type Bill, type Draft, type Stock } from "../purchasing";
import { amount } from "./OperationsUI";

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
