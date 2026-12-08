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
type Handover = {
  id: number;
  actor: string;
  expected: number;
  counted: number;
  variance: number;
  note: string | null;
  reviewer: string | null;
};
export type TreasuryReport = {
  opening: number;
  closing: number;
  rows: Movement[];
  handovers: Handover[];
};
export const movementLabels: Record<string, string> = {
  Sale: "بيع",
  "Account payment": "تحصيل حساب عميل",
  "Account refund": "رد نقدي لعميل آجل",
  "Customer return": "مرتجع بيع",
  "Supplier return": "مرتجع مورد",
  Purchase: "شراء",
  "Cash in": "قبض",
  "Cash out": "صرف",
  "Drawer float": "عهدة افتتاح",
  "Drawer handover": "تسليم درج",
  "Drawer variance": "فرق الجرد",
};

export function movementLabel(key: string) {
  return bi(key, movementLabels[key] || key);
}
