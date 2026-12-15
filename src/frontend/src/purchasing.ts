import { bi } from "./preferences";
import { cents, today } from "./components/OperationsUI";

export type Directory = "suppliers" | "warehouses";
export type Named = { id: number; name: string; balance?: number; opening_balance?: number; can_open_balance?: boolean; contact?: string | null; address?: string | null };
export type Lot = {
  id: number;
  purchase_id: number | null;
  warehouse_id: number;
  barcode: string;
  name: string;
  invoice_name: string | null;
  invoice_barcode: string | null;
  warehouse: string;
  supplier: string | null;
  reference: string | null;
  batch: string;
  expires: string;
  remaining: number;
  quantity: number;
  cost: number | null;
  retail_price: number | null;
};
export type Bill = {
  id: number;
  reference: string;
  supplier_id: number;
  warehouse_id: number;
  created_at: string;
  invoice_date: string | null;
  supplier_name?: string;
  supplier_contact?: string;
  warehouse_name?: string;
  paid: number | null;
  prior_balance: number | null;
  operator: string;
  total: number;
  method: string;
};
export type Stock = { archived?: Record<Directory, Named[]>; suppliers: Named[]; warehouses: Named[]; lots: Lot[]; purchases: Bill[] };
export type Item = {
  key: string;
  medicine_id: number;
  name: string;
  barcode: string;
  batch: string;
  expires: string;
  quantity: string;
  cost: string;
  retail_price: string;
};
export type Draft = {
  payMode: "full" | "later" | "custom";
  paid: string;
  supplier_id: string;
  warehouse_id: string;
  method: string;
  reference: string;
  invoice_date: string;
  lines: Item[];
};

export const blankDraft = (): Draft => ({
  payMode:"full", paid:"",
  supplier_id: "",
  warehouse_id: "",
  reference: "",
  method: "CASH",
  invoice_date: today(),
  lines: [],
});
export const payment = (method: string) =>
  method === "ACCOUNT" ? bi("Supplier account","حساب المورد") : method === "CASH" ? bi("Central safe", "الخزينة الرئيسية") : bi("Bank / card", "البنك / البطاقة");
export const subtotal = (r: Item) => cents(r.cost) * Number(r.quantity);
export const total = (lines: Item[]) => lines.reduce((sum, r) => sum + subtotal(r), 0) / 100;
export const invoiceDate = (b: Bill) =>
  b.invoice_date || today(new Date(/(?:Z|[+-]\d\d:\d\d)$/i.test(b.created_at) ? b.created_at : b.created_at + "Z"));

export function terms(draft:Draft, stock:Stock, bill?:Bill) {
  const supplier = stock.suppliers.find(r=>r.id===Number(draft.supplier_id));
  const prior = cents(bill ? bill.prior_balance ?? 0 : supplier?.balance ?? 0);
  const sum = cents(bill?.total ?? total(draft.lines));
  const paid = draft.payMode==="full" ? sum : draft.payMode==="later" ? 0 : cents(draft.paid);
  return {prior:prior/100, paid:paid/100, after:(prior+sum-paid)/100, difference:(sum-paid)/100};
}

export const balanceLabel=(value:number)=>value>0 ? bi("Due to supplier","للمورد") :
  value<0 ? bi("Due to us","لنا عند المورد") : bi("Settled","الحساب متعادل");

export function savedInvoice(b: Bill, lots: Lot[]): Draft {
  return {
    payMode: b.paid == null ? "full" : "custom",
    paid: String(b.paid ?? b.total),
    supplier_id: String(b.supplier_id),
    warehouse_id: String(b.warehouse_id),
    method: b.method,
    reference: b.reference,
    invoice_date: invoiceDate(b),
    lines: lots
      .filter((l) => l.purchase_id === b.id)
      .reverse()
      .map((l) => ({
        key: String(l.id),
        medicine_id: 0,
        name: l.invoice_name || l.name,
        barcode: l.invoice_barcode || l.barcode,
        batch: l.batch,
        expires: l.expires,
        quantity: String(l.quantity),
        cost: String(l.cost ?? ""),
        retail_price: String(l.retail_price ?? ""),
      })),
  };
}
