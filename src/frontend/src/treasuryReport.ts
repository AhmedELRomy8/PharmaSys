import { bi } from "./preferences";

export type Movement = {
  at: string;
  kind: string;
  reference: string;
  actor: string;
  safe: number;
  drawer: number;
  card: number;
};
export type Handover = {
  id: number;
  ended_at: string;
  opening: number;
  cash_sales: number;
  actor: string;
  expected: number;
  counted: number;
  variance: number;
  note: string | null;
  reviewer: string | null;
};
export type TreasuryReport = {
  opening: number;
  drawer_opening: number;
  closing: number;
  rows: Movement[];
  handovers: Handover[];
};
export type Account = "safe" | "drawer" | "card";

export function accountLedger(report: TreasuryReport, account: Account) {
  // Running balances include every transaction, even when the display is filtered.
  const minor = (value: number) => Math.round(Number(value) * 100);
  const opening = account === "safe" ? minor(report.opening) : account === "drawer" ? minor(report.drawer_opening) : 0;
  let balance = opening,
    incoming = 0,
    outgoing = 0;
  const rows = report.rows.flatMap((row) => {
    const value = minor(row[account]);
    if (!value) return [];
    balance += value;
    if (value > 0) incoming += value;
    else outgoing -= value;
    return [{ row, value, balance }];
  });
  return { opening, incoming, outgoing, balance, rows: rows.reverse() };
}
export const movementLabels: Record<string, string> = {
  Sale: "بيع",
  "Account payment": "تحصيل حساب عميل",
  "Opening debt payment": "تحصيل رصيد سابق لعميل",
  "Account refund": "رد نقدي لعميل آجل",
  "Customer return": "مرتجع بيع",
  "Supplier return": "مرتجع مورد",
  Purchase: "شراء",
  "Supplier payment": "سداد لمورد",
  "Supplier collection": "تحصيل من مورد",
  "Cash in": "قبض",
  "Cash out": "صرف",
  "Drawer float": "عهدة افتتاح",
  "Drawer handover": "تسليم درج",
  "Drawer variance": "فرق الجرد",
};

export function movementLabel(key: string) {
  return bi(key, movementLabels[key] || key);
}
