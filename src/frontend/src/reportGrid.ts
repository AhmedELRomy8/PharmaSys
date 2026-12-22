import { englishDigits } from "./digits";
import { formatCurrency, formatDateTime, formatReceiptDateTime } from "./format";
import { bi, prefs } from "./preferences";
import type { ReportSection } from "./reportSections";

// Keep currency in piastres until display so totals can be recomputed after filtering.
export type ReportCell = string | number | { piastres: number } | { stamp: string } | { costed: number; invoices: number };
export type ReportTable = {
  key: ReportSection | "balance";
  title: string;
  headings: string[];
  rows: ReportCell[][];
  note?: string;
};

export const amount = (value: number | string) => ({ piastres: Math.round(Number(value) * 100) || 0 });
const decimal = new Intl.NumberFormat("en-US", {minimumFractionDigits: 2, maximumFractionDigits: 2});

export function cellText(cell: ReportCell, print = false): string {
  if (typeof cell !== "object") return englishDigits(String(cell));
  if ("costed" in cell) return cell.costed + " / " + cell.invoices;
  if ("stamp" in cell) {
    if (!print) return formatDateTime(cell.stamp);
    const stamp = formatReceiptDateTime(cell.stamp, prefs.language);
    return stamp.replace(" ", "\n");
  }
  return print ? decimal.format(cell.piastres / 100) : formatCurrency(cell.piastres / 100);
}

// Never add unit prices, mixed quantities, running balances or percentages.
export function totalsFor(table: ReportTable): ReportCell[] | null {
  const { rows, headings, key } = table;
  if (!rows.length) return null;
  const last = headings.length - 1;
  const columns: Partial<Record<ReportTable["key"], number[]>> = {
    daily: [1, 2, 3, 4, 5, 6], weekly: [1, 2, 3], payments: [1],
    sold: [last], received: [last], customer_returns: [last], supplier_returns: [last],
    movements: [4, 5, 6], handovers: [3, 4, 5, 6, 7],
  };
  const sum = columns[key];
  if (!sum) return null;
  const result: ReportCell[] = headings.map(() => "");
  result[0] = key === "movements" ? bi("Net movement", "صافي الحركة") : bi("Total", "الإجمالي");
  for (const i of sum) {
    if (i === 1 && (key === "daily" || key === "weekly")) {
      result[i] = rows.reduce((count, row) => count + Number(row[i]), 0);
      continue;
    }
    // Match the period summary by including only gross profit with recorded costs.
    let piastres = 0, found = false;
    const profit = (key === "daily" && i === 6) || (key === "weekly" && i === 3);
    for (const row of rows) {
      const cell = row[i];
      if (typeof cell === "object" && "piastres" in cell) {
        piastres += cell.piastres;
        found = true;
      }
    }
    result[i] = found ? {piastres} : profit ? rows[0][i] : "—";
    if (profit && !found && Number(result[1]) > 0) result[i] = bi("Cost unavailable", "التكلفة غير متاحة");
  }
  if (key === "daily") {
    const costed = rows.reduce((sum, row) => {
      const ratio = row[7];
      return sum + (typeof ratio === "object" && "costed" in ratio ? ratio.costed : 0);
    }, 0);
    result[7] = { costed, invoices: Number(result[1]) };
  }
  return result;
}
