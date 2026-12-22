export type Voucher = {
  cash_refund?: number | null;
  id: number;
  number: string;
  total: number;
  net: number;
  reason: string;
  method: string;
  operator: string;
  created_at: string;
  lines: {
    batch?: string | null;
    unit_label?: string;
    name: string;
    quantity: number;
    counter_quantity: number;
    non_stock?: boolean;
    amount: number;
  }[];
};

export type ReturnLine = {
  unit_label?: string;
  id: number;
  name: string;
  unit_price: number;
  quantity: number;
  returned: number;
  remaining: number;
  medicine_id: number | null;
  counter_stock: number;
  counter: number;
  warehouse: number;
  batch: string | null;
  expires: string | null;
};
export type ReturnInvoice = { reference: string; total: number; delivery_fee?: number; method: string; lines: ReturnLine[]; history: Voucher[] };
export type ReturnPick = { quantity: number; counter_quantity: number; expires: string };
