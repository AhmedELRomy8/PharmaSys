import { pieceLabel, unitLabel } from "./packageUnits";
import { request } from "./api";
import { formatCurrency, formatDate, formatDateTime } from "./format";
import { bi, prefs } from "./preferences";
import { printDocument } from "./printing";
import { movementLabel, type Movement, type TreasuryReport } from "./treasuryReport";
import type { SalesReport, SalesReportPeriod } from "./types";

export const reportSections = {
  summary: ["Sales and gross profit", "المبيعات ومجمل الربح"],
  payments: ["Payment methods", "طرق الدفع"],
  daily: ["Daily sales", "المبيعات اليومية"],
  weekly: ["Weekly sales", "المبيعات الأسبوعية"],
  sold: ["Sold items", "الأصناف المباعة"],
  received: ["Purchase invoice lines", "أصناف فواتير الشراء"],
  customer_returns: ["Sales return items", "أصناف مرتجعات البيع"],
  supplier_returns: ["Purchase return items", "أصناف مرتجعات الشراء"],
  stock: ["Current stock on hand", "أرصدة المخزون الحالية"],
  movements: ["Money movements", "حركات الأموال"],
  handovers: ["Drawer handovers", "تسليمات الأدراج"],
} as const;
export type ReportSection = keyof typeof reportSections;
const sectionAccess: Partial<Record<ReportSection, string[]>> = {
  stock: ["inventory"], received: ["purchasing"], customer_returns: ["pos", "sale_returns"],
  supplier_returns: ["purchasing", "purchase_returns"], movements: ["treasury"], handovers: ["treasury"]
};
export function printableSections(permissions: string[]) {
  return (Object.keys(reportSections) as ReportSection[]).filter(key =>
    (sectionAccess[key] ?? []).every(access => permissions.includes(access)));
}

export function sectionTitle(key: ReportSection) {
  const [en, ar] = reportSections[key];
  return bi(en, ar);
}

type Cell = string | number;
type StockLine = { loose_units?: number; dosage_form:string; pieces_per_strip:number; name: string; barcode: string; warehouse?: string; batch?: string; quantity: number; expires: string | null };
type DocumentLine = { unit_label?:string; created_at: string; reference: string; name: string; quantity: number; amount: number;
  party?: string; price?: number | null; return_id?: number };
function textElement(tag: "h1" | "h2" | "p", value: string) {
  const node = document.createElement(tag);
  node.textContent = value;
  return node;
}
function documentHeading(title: string, context: string) {
  const paper = document.createElement("section");
  paper.className = "report-paper";
  paper.lang = prefs.language;
  paper.dir = prefs.language === "ar" ? "rtl" : "ltr";
  paper.append(textElement("h1", title), textElement("p", context));
  return paper;
}
function addTable(paper: HTMLElement, title: string, headings: string[], rows: Cell[][]) {
  paper.append(textElement("h2", title));
  if (!rows.length) {
    paper.append(textElement("p", bi("No records for this selection.", "لا توجد سجلات لهذا الاختيار.")));
    return;
  }
  const table = document.createElement("table");
  const header = table.createTHead().insertRow();
  for (const heading of headings) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = heading;
    header.append(th);
  }
  const body = table.createTBody();
  for (const values of rows) {
    const row = body.insertRow();
    for (const value of values) row.insertCell().textContent = String(value);
  }
  paper.append(table);
}
const amount = (value: number | string) => formatCurrency(Number(value));
function profit(period: SalesReportPeriod) {
  if (period.gross_profit !== null) return amount(period.gross_profit);
  return period.invoice_count ? bi("Cost unavailable", "التكلفة غير متاحة") : bi("No sales", "لا توجد مبيعات");
}
function paymentMix(period: SalesReportPeriod) {
  return [amount(period.cash_revenue), amount(period.card_revenue),
    amount(period.total_revenue - period.cash_revenue - period.card_revenue)];
}
function addMovements(paper: HTMLElement, rows: Movement[], title: string) {
  addTable(paper, title, [bi("Time", "الوقت"), bi("Movement", "الحركة"), bi("Reference", "المرجع"),
    bi("User", "المستخدم"), bi("Safe", "الخزينة"), bi("Drawer", "الدرج"), bi("Card", "البطاقة")],
    rows.map(row => [formatDateTime(row.at), movementLabel(row.kind), row.reference, row.actor,
      amount(row.safe), amount(row.drawer), amount(row.card)]));
}
export function printMovement(row: Movement) {
  const paper = documentHeading(bi("Movement slip", "إيصال حركة مالية"), row.reference);
  addMovements(paper, [row], movementLabel(row.kind));
  return printDocument("report", paper);
}

export async function printReport(report: SalesReport, sections: ReportSection[], kind: string, signal: AbortSignal) {
  const {start_date: start, end_date: end} = report;
  const treasury = sections.includes("movements") || sections.includes("handovers")
    ? await request<TreasuryReport>("/operations/movements?" + new URLSearchParams({start, end}), {signal})
    : null;
  if (signal.aborted) return;
  const paper = documentHeading(bi("Pharmacy report", "تقرير الصيدلية"), formatDate(start) + " – " + formatDate(end));
  const cash = bi("Cash", "نقدي"), card = bi("Card", "بطاقة"), credit = bi("On account", "آجل");
  const invoices = bi("Invoices", "عدد الفواتير"), revenue = bi("Net sales", "صافي المبيعات");
  const gross = bi("Gross profit", "مجمل الربح"), costed = bi("Costed invoices", "فواتير بتكلفة مسجّلة");
  const field = bi("Item", "البيان"), value = bi("Value", "القيمة");
  for (const key of sections) {
    if (signal.aborted) return;
    const title = sectionTitle(key);
    const detailUrl = "/reports/lines/" + key + "?" + new URLSearchParams({start, end});
    switch (key) {
      case "summary":
        addTable(paper, title, [field, value], [
          [invoices, report.invoice_count], [revenue, amount(report.total_revenue)],
          [bi("Average invoice", "متوسط الفاتورة"), amount(report.average_invoice)], [gross, profit(report)],
          [costed, report.costed_invoice_count + "/" + report.invoice_count],
          [bi("Cost coverage", "تغطية التكلفة"), report.profit_coverage_percent.toFixed(1) + "%"]]);
        break;
      case "payments":
        addTable(paper, title, [bi("Payment method", "طريقة الدفع"), revenue],
          paymentMix(report).map((total, i) => [[cash, card, credit][i], total]));
        break;
      case "daily":
        addTable(paper, title, [bi("Date", "التاريخ"), invoices, cash, card, credit, revenue, gross, costed],
          report.daily.map(d => [formatDate(d.report_date), d.invoice_count, ...paymentMix(d), amount(d.total_revenue),
            profit(d), d.costed_invoice_count + "/" + d.invoice_count]));
        break;
      case "weekly":
        addTable(paper, title, [bi("Period", "الفترة"), invoices, revenue, gross],
          report.weekly.map(w => [formatDate(w.start_date) + " – " + formatDate(w.end_date),
            w.invoice_count, amount(w.total_revenue), profit(w)]));
        break;
      case "stock": {
        const stock = await request<StockLine[]>(detailUrl, {signal});
        addTable(paper, title + " · " + bi("at print time", "وقت الطباعة"), [bi("Product", "الصنف"),
          bi("Barcode", "الباركود"), bi("Location", "الموقع"), bi("Batch", "التشغيلة"),
          bi("Expiry", "الصلاحية"), bi("Quantity", "الكمية")],
          stock.map(r => [r.name, r.barcode, r.warehouse ?? bi("Counter", "الكاونتر"), r.batch ?? "—",
            r.expires ? formatDate(r.expires) : "—", r.loose_units ? r.quantity + " " + unitLabel("Pack") + " + " + r.loose_units + " " + unitLabel(pieceLabel(r)) : r.quantity]));
        break;
      }
      case "sold":
      case "received":
      case "customer_returns":
      case "supplier_returns": {
        const rows = await request<DocumentLine[]>(detailUrl, {signal});
        const returned = key === "customer_returns" || key === "supplier_returns";
        const purchase = key === "received";
        addTable(paper, title, [bi("Time", "الوقت"), bi("Invoice", "الفاتورة"),
          ...(returned ? [bi("Return no.", "رقم المرتجع")] : []), ...(purchase ? [bi("Supplier", "المورد")] : []),
          bi("Product", "الصنف"), bi("Qty", "الكمية"), ...(returned ? [] : [bi("Unit price", "سعر الوحدة")]),
          bi("Line amount", "مبلغ البند")],
          rows.map(r => [formatDateTime(r.created_at), r.reference,
            ...(returned ? ["RET-" + String(r.return_id).padStart(6, "0")] : []), ...(purchase ? [r.party ?? "—"] : []),
            r.name, [r.quantity, unitLabel(r.unit_label || "")].filter(Boolean).join(" "), ...(returned ? [] : [r.price == null ? "—" : amount(r.price)]), amount(r.amount)]));
        break;
      }
      case "movements":
        if (!kind) addTable(paper, bi("Safe balance", "رصيد الخزينة"), [field, value], [
          [bi("Opening", "أول المدة"), amount(treasury!.opening)], [bi("Closing", "آخر المدة"), amount(treasury!.closing)]]);
        addMovements(paper, treasury!.rows.filter(r => !kind || kind === r.kind), kind ? title + " · " + movementLabel(kind) : title);
        break;
      case "handovers":
        addTable(paper, title, [bi("Shift", "الوردية"), bi("Cashier", "الكاشير"), bi("Expected", "المتوقع"),
          bi("Counted", "الفعلي"), bi("Variance", "الفرق"), bi("Review", "المراجعة")],
          treasury!.handovers.map(h => [h.id, h.actor, amount(h.expected), amount(h.counted), amount(h.variance),
            h.reviewer ? [h.reviewer, h.note].filter(Boolean).join(" · ") : bi("Awaiting review", "في انتظار المراجعة")]));
        break;
    }
  }
  if (!signal.aborted) return printDocument("report", paper);
}
