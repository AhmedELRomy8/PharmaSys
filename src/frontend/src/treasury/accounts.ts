import { request } from "../api";
import { bi } from "../preferences";
import { type Account, type TreasuryReport } from "../treasuryReport";
import { currency as formatCurrency } from "../components/OperationsUI";

export const accountName = (key: Account) =>
  key === "safe"
    ? bi("Central safe", "الخزينة الرئيسية")
    : key === "drawer"
      ? bi("Cash drawers", "أدراج البيع")
      : bi("Bank / card", "البنك والبطاقة");
export const cash = (minor: number) => formatCurrency(minor / 100);
export const reportPath = (start: string, end: string) => "/operations/movements?" + new URLSearchParams({ start, end });

export function loadMovements(path: string, signal: AbortSignal) {
  return request<TreasuryReport>(path, { signal });
}
