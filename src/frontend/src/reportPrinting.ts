import { pieceLabel, unitLabel } from "./packageUnits";
import { request } from "./api";
import { formatDate } from "./format";
import { bi } from "./preferences";
import { buildDocument } from "./reportDocument";
import { amount, type ReportCell, type ReportTable } from "./reportGrid";
import { printDocument } from "./printing";
import { accountLedger, movementLabel, type Movement, type TreasuryReport } from "./treasuryReport";
import type { SalesReport, SalesReportPeriod } from "./types";
export type { ReportTable } from "./reportGrid";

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

function addTable(tables: ReportTable[], key: ReportTable["key"], title: string, headings: string[], rows: ReportCell[][]) {
  tables.push({ key, title, headings, rows });
}
type StockLine = { loose_units?: number; dosage_form:string; pieces_per_strip:number; name: string; barcode: string; warehouse?: string; batch?: string; quantity: number; expires: string | null };
type DocumentLine = { unit_label?:string; created_at: string; reference: string; name: string; quantity: number; amount: number;
  party?: string; price?: number | null; return_id?: number };
function profit(period: SalesReportPeriod) {
  if (period.gross_profit !== null) return amount(period.gross_profit);
  return period.invoice_count ? bi("Cost unavailable", "التكلفة غير متاحة") : bi("No sales", "لا توجد مبيعات");
}
function paymentMix(period: SalesReportPeriod) {
  return [amount(period.cash_revenue), amount(period.card_revenue),
    amount((Math.round(period.total_revenue*100) - Math.round(period.cash_revenue*100) - Math.round(period.card_revenue*100))/100)];
}
function addMovements(paper: ReportTable[], rows: Movement[], title: string) {
  addTable(paper, "movements", title, [bi("Date & time", "التاريخ والوقت"), bi("Movement", "الحركة"), bi("Reference", "المرجع"),
    bi("User", "المستخدم"), bi("Safe", "الخزينة"), bi("Drawer", "الدرج"), bi("Card", "البطاقة")],
    rows.map(row => [{stamp: row.at}, movementLabel(row.kind), row.reference, row.actor,
      amount(row.safe), amount(row.drawer), amount(row.card)]));
}
export function printMovement(row: Movement) {
  const tables: ReportTable[] = [];
  addMovements(tables, [row], movementLabel(row.kind));
  return printDocument("report", buildDocument(bi("Movement slip", "إيصال حركة مالية"), row.reference, tables));
}

export async function reportTables(report: SalesReport, sections: ReportSection[], kind: string, signal: AbortSignal) {
  const {start_date: start, end_date: end} = report;
  const treasury = sections.includes("movements") || sections.includes("handovers")
    ? await request<TreasuryReport>("/operations/movements?" + new URLSearchParams({start, end}), {signal})
    : null;
  const tables: ReportTable[] = [];
  const cash = bi("Cash", "نقدي"), card = bi("Card", "بطاقة"), credit = bi("On account", "آجل");
  const invoices = bi("Invoices", "عدد الفواتير"), revenue = bi("Net sales", "صافي المبيعات");
  const gross = bi("Gross profit", "مجمل الربح"), costed = bi("Costed invoices", "فواتير بتكلفة مسجّلة");
  const field = bi("Item", "البيان"), value = bi("Value", "القيمة");
  for (const key of sections) {
    if (signal.aborted) return [];
    const title = sectionTitle(key);
    const detailUrl = "/reports/lines/" + key + "?" + new URLSearchParams({start, end});
    switch (key) {
      case "summary":
        addTable(tables, key, title, [field, value], [
          [invoices, report.invoice_count], [revenue, amount(report.total_revenue)],
          [bi("Average invoice", "متوسط الفاتورة"), amount(report.average_invoice)], [gross, profit(report)],
          [costed, { costed: report.costed_invoice_count, invoices: report.invoice_count }],
          [bi("Cost coverage", "تغطية التكلفة"), report.profit_coverage_percent.toFixed(1) + "%"]]);
        break;
      case "payments":
        addTable(tables, key, title, [bi("Payment method", "طريقة الدفع"), revenue],
          paymentMix(report).map((total, i) => [[cash, card, credit][i], total]));
        break;
      case "daily":
        addTable(tables, key, title, [bi("Date", "التاريخ"), invoices, cash, card, credit, revenue, gross, costed],
          [...report.daily].reverse().map(d => [formatDate(d.report_date), d.invoice_count, ...paymentMix(d), amount(d.total_revenue),
            profit(d), { costed: d.costed_invoice_count, invoices: d.invoice_count }]));
        break;
      case "weekly":
        addTable(tables, key, title, [bi("Period", "الفترة"), invoices, revenue, gross],
          [...report.weekly].reverse().map(w => [formatDate(w.start_date) + " – " + formatDate(w.end_date),
            w.invoice_count, amount(w.total_revenue), profit(w)]));
        break;
      case "stock": {
        const stock = await request<StockLine[]>(detailUrl, {signal});
        addTable(tables, key, title + " · " + bi("at retrieval", "وقت الاستعلام"), [bi("Product", "الصنف"),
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
        addTable(tables, key, title, [bi("Date & time", "التاريخ والوقت"), bi("Invoice", "الفاتورة"),
          ...(returned ? [bi("Return no.", "رقم المرتجع")] : []), ...(purchase ? [bi("Supplier", "المورد")] : []),
          bi("Product", "الصنف"), bi("Qty", "الكمية"), ...(returned ? [] : [bi("Unit price", "سعر الوحدة")]),
          bi("Line amount", "الإجمالي")],
          rows.map(r => [{stamp: r.created_at}, r.reference,
            ...(returned ? ["RET-" + String(r.return_id).padStart(6, "0")] : []), ...(purchase ? [r.party ?? "—"] : []),
            r.name, [r.quantity, unitLabel(r.unit_label || "")].filter(Boolean).join(" "), ...(returned ? [] : [r.price == null ? "—" : amount(r.price)]), amount(r.amount)]));
        break;
      }
      case "movements":
        if (!kind) {
          const safe = accountLedger(treasury!, "safe");
          addTable(tables, "balance", bi("Safe balance", "رصيد الخزينة"), [field, value], [
            [bi("Opening balance", "رصيد أول المدة"), amount(treasury!.opening)],
            [bi("Total in", "إجمالي الوارد"), amount(safe.incoming / 100)],
            [bi("Total out", "إجمالي الصادر"), amount(safe.outgoing / 100)],
            [bi("Closing balance", "رصيد آخر المدة"), amount(treasury!.closing)]]);
        }
        addMovements(tables, treasury!.rows.filter(r => !kind || kind === r.kind), kind ? title + " · " + movementLabel(kind) : title);
        break;
      case "handovers":
        addTable(tables, key, title, [bi("Shift", "الوردية"), bi("Closed", "وقت الإغلاق"), bi("Cashier", "الكاشير"),
          bi("Opening cash", "العهدة"), bi("Cash sales", "المبيعات النقدية"), bi("Expected", "المتوقع"),
          bi("Counted", "الفعلي"), bi("Variance", "الفرق"), bi("Review", "المراجعة")],
          treasury!.handovers.map(h => [h.id, {stamp:h.ended_at}, h.actor, amount(h.opening), amount(h.cash_sales), amount(h.expected), amount(h.counted), amount(h.variance),
            h.reviewer ? [h.reviewer, h.note].filter(Boolean).join(" · ") : bi("Awaiting review", "في انتظار المراجعة")]));
        break;
    }
  }
  if (report.uncosted_invoice_count) {
    for (const table of tables) {
      if (["summary", "daily", "weekly"].includes(table.key)) {
        table.note = bi("Profit excludes invoices without cost data", "الربح يستبعد الفواتير غير المسجّلة التكلفة");
      }
    }
  }
  return tables;
}

export function printTables(report: SalesReport, tables: ReportTable[], search = "") {
  const context = bi("From ", "من ") + formatDate(report.start_date) + bi(" to ", " إلى ") + formatDate(report.end_date);
  const title = bi("Pharmacy report", "تقرير الصيدلية");
  return printDocument("report", buildDocument(title, context, tables, search));
}

export async function printReport(report: SalesReport, sections: ReportSection[], kind: string, signal: AbortSignal) {
  const tables = await reportTables(report, sections, kind, signal);
  if (!signal.aborted) return printTables(report, tables);
}
