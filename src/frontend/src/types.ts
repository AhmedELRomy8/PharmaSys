export type PageKey = "dashboard" | "pos" | "customers" | "inventory" | "staff" | "shifts" | "reports" | "purchasing" | "treasury" | "settings";
export type Permission = Exclude<PageKey, "customers"> | "inventory_manage" | "sale_returns" | "purchase_returns";

export type Role = "ADMIN" | "STAFF";

export interface User {
  id: number;
  permissions: Permission[];
  username: string;
  full_name: string;
  role: Role;
}

export interface StaffMember extends User {
  default_permissions: Permission[];
  is_active: boolean;
}

export interface NewStaffMember {
  username: string;
  full_name: string;
  password: string;
  role: Role;
}

export interface StaffUpdate {
  permissions?: Permission[] | null;
  username?: string;
  full_name?: string;
  password?: string;
  role?: Role;
  is_active?: boolean;
}

export interface LoginResult {
  access_token: string;
  token_type: string;
  user: User;
}

export interface SetupStatus {
  required: boolean;
}

export interface Medicine {
  id: number;
  barcode: string;
  name: string;
  generic_name: string;
  dosage: string;
  dosage_form: string;
  package_unit: string;
  strips_per_pack: number;
  pieces_per_strip: number;
  loose_units: number;
  manufacturer: string;
  unit_price: number;
  unit_cost: number | null;
  stock_quantity: number;
  min_stock: number;
  expiry_date: string | null;
  is_active: boolean;
}

export type SaleUnit = "pack" | "strip" | "piece";
export type SaleLine = { sale_unit: "cash"; cash_price: number; quantity: number } | {
  sale_unit?: SaleUnit;
  expected_price?: number;
  expected_unit_factor?: number;
  expected_pack_factor?: number;
  medicine_id: number;
  quantity: number;
};

export interface SaleItem {
  unit_label?: string;
  medicine_id: number | null;
  medicine_name: string;
  barcode: string;
  unit_price: number;
  quantity: number;
  line_total: number;
}

export interface Sale {
  id: number;
  invoice_number: string;
  customer_id?: number | null;
  customer_name: string | null;
  customer_phone: string | null;
  delivery_address?: string | null;
  delivery_fee?: number;
  payment_method: string;
  subtotal: number;
  tax: number;
  discount: number;
  total: number;
  amount_received: number;
  change_due: number;
  created_at: string;
  items: SaleItem[];
}

export interface DashboardSummary {
  top_medicines: { medicine_id: number; name: string; packs_sold: number }[];
  sales_today: number;
  orders_today: number;
  items_in_stock: number;
  low_stock_count: number;
  expiring_soon_count: number;
  recent_sales: Sale[];
}

export interface SalesReportPeriod {
  total_revenue: number;
  invoice_count: number;
  cash_revenue: number;
  card_revenue: number;
  gross_profit: number | null;
  costed_invoice_count: number;
  uncosted_invoice_count: number;
  profit_coverage_percent: number;
}

export interface DailySalesReport extends SalesReportPeriod {
  report_date: string;
}

export interface WeeklySalesReport extends SalesReportPeriod {
  start_date: string;
  end_date: string;
  is_partial: boolean;
}

export interface SalesReport extends SalesReportPeriod {
  start_date: string;
  end_date: string;
  timezone_name: string;
  average_invoice: number;
  daily: DailySalesReport[];
  weekly: WeeklySalesReport[];
}

export interface CheckoutSettings {
  tax_rate_percent: number;
}

export interface StaffWorkingTime {
  user_id: number;
  username: string;
  full_name: string;
  closed_shifts: number;
  total_seconds: number;
}

export interface ShiftRecord {
  id: number;
  user_id: number;
  user_full_name: string;
  started_at: string;
  ended_at: string | null;
  opening_cash: number;
  closing_cash: number | null;
  cash_sales_total: number;
  invoice_count: number;
  expected_cash: number;
  variance: number | null;
}

export interface NewMedicine {
  barcode: string | null;
  name: string;
  generic_name: string;
  dosage: string;
  dosage_form: string;
  package_unit: string;
  strips_per_pack: number;
  pieces_per_strip: number;
  loose_units: number;
  manufacturer: string;
  unit_price: number;
  unit_cost?: number | null;
  stock_quantity: number;
  min_stock: number;
  expiry_date: string;
}
