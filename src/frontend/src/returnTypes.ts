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
