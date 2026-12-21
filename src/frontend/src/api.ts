import { t } from "./i18n";
import { prefs } from "./preferences";
import type {
  DashboardSummary,
  CheckoutSettings,
  LoginResult,
  Medicine,
  NewMedicine,
  NewStaffMember,
  Sale,
  SaleLine,
  SetupStatus,
  StaffMember,
  StaffUpdate,
  ShiftRecord,
  StaffWorkingTime,
  SalesReport,
  User,
} from "./types";

export const API_BASE = window.pharmasys?.apiBaseUrl ?? import.meta.env.VITE_API_URL ?? "http://127.0.0.1:8000/api";
const TOKEN_KEY = "pharmasys.access-token";

window.localStorage.removeItem(TOKEN_KEY);

export function getToken(): string | null {
  return window.sessionStorage.getItem(TOKEN_KEY);
}

export function saveToken(token: string | null): void {
  if (token) {
    window.sessionStorage.setItem(TOKEN_KEY, token);
  } else {
    window.sessionStorage.removeItem(TOKEN_KEY);
  }
}

export async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set("Accept", "application/json");
  if (options.body && !headers.has("Content-Type") && !(options.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }

  const token = getToken();
  if (token) headers.set("Authorization", "Bearer " + token);

  let response: Response;
  try {
    response = await fetch(API_BASE + path, { ...options, headers });
  } catch {
    if (window.pharmasys?.station === "client") {
      throw new Error(prefs.language === "ar" ?
        "تعذّر الاتصال بالجهاز الرئيسي. تأكد إن البرنامج مفتوح عليه واتصال الشبكة شغّال." :
        "Cannot reach the main computer. Check the network and keep PharmaSys open on the main computer.");
    }
    throw new Error("The PharmaSys API is not reachable. Start the backend and try again.");
  }

  const payload = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 503 && window.pharmasys?.station === "client" && prefs.language === "ar")
      throw new Error("الجهاز الرئيسي غير متاح. راجع اتصال الشبكة وتشغيل البرنامج عليه.");
    if (token && (response.status === 401 || response.status === 403)) {
      if (response.status === 401 && path === "/auth/me" && token === getToken()) saveToken(null);
      if (path !== "/auth/me") window.dispatchEvent(new Event("pharmasys-access-changed"));
    }
    throw new Error(t(readErrorDetail(payload)));
  }
  return payload as T;
}

function readErrorDetail(payload: unknown): string {
  if (!payload || typeof payload !== "object" || !("detail" in payload)) return "Something went wrong.";
  const detail = payload.detail;
  if (typeof detail === "string") return detail;
  if (!Array.isArray(detail)) return "Something went wrong.";

  const issues = detail.flatMap((issue: unknown) => {
    if (!issue || typeof issue !== "object") return [];
    const record = issue as { loc?: unknown; msg?: unknown };
    if (typeof record.msg !== "string") return [];
    const location = Array.isArray(record.loc) ? record.loc.at(-1) : null;
    const field = typeof location === "string"
      ? location.replaceAll("_", " ").replace(/^./, (letter) => letter.toUpperCase())
      : "";
    return [field ? `${field}: ${record.msg}` : record.msg];
  });

  return issues.length ? issues.join("; ") : "Something went wrong.";
}

export function login(username: string, password: string): Promise<LoginResult> {
  return request<LoginResult>("/auth/login", {
    method: "POST",
    body: JSON.stringify({ username, password }),
  });
}

export function currentUser(): Promise<User> {
  return request<User>("/auth/me");
}

export function setupStatus(): Promise<SetupStatus> {
  return request<SetupStatus>("/setup/status");
}

export function createInitialAdmin(username: string, fullName: string, password: string): Promise<LoginResult> {
  return request<LoginResult>("/setup/admin", {
    method: "POST",
    body: JSON.stringify({ username, full_name: fullName, password }),
  });
}

export function listStaff(): Promise<StaffMember[]> {
  return request<StaffMember[]>("/staff");
}

export function createStaff(member: NewStaffMember): Promise<StaffMember> {
  return request<StaffMember>("/staff", {
    method: "POST",
    body: JSON.stringify(member),
  });
}

export function updateStaff(userId: number, changes: StaffUpdate): Promise<StaffMember> {
  return request<StaffMember>(`/staff/${userId}`, {
    method: "PATCH",
    body: JSON.stringify(changes),
  });
}

export type StockFilter = "all" | "low" | "out" | "expiring" | "inactive";
export interface InventoryResult {
  items: Medicine[];
  count: number;
  counts: Record<Exclude<StockFilter, "inactive">, number> & { inactive?: number };
  summary: {total: number; units: number; loose: number; low: number; expiring: number; today: string};
}
export function inventoryPage(search: string, view: StockFilter | "attention", offset: number, limit: number, signal?: AbortSignal, field="all", sort="default") {
  const query = new URLSearchParams({search, view, field, sort, offset: String(offset), limit: String(limit)});
  return request<InventoryResult>(
    "/medicines/inventory?" + query, { signal },
  );
}

export function listMedicines(search = "", limit = 500, signal?: AbortSignal): Promise<Medicine[]> {
  const query = new URLSearchParams({limit: String(limit)});
  if (search) query.set("search",search);
  return request<Medicine[]>("/medicines?" + query, {signal});
}

export function addMedicine(medicine: NewMedicine): Promise<Medicine> {
  return request<Medicine>("/medicines", {
    method: "POST",
    body: JSON.stringify({ ...medicine, barcode: medicine.barcode?.trim() || null }),
  });
}

export function updateMedicine(medicineId: number, changes: Partial<NewMedicine>): Promise<Medicine> {
  return request<Medicine>(`/medicines/${medicineId}`, {
    method: "PATCH",
    body: JSON.stringify(changes),
  });
}

export function discontinueMedicine(medicineId: number): Promise<void> {
  return request<void>(`/medicines/${medicineId}`, { method: "DELETE" });
}

export function reactivateMedicine(medicineId: number): Promise<Medicine> {
  return request<Medicine>(`/medicines/${medicineId}/reactivate`, { method: "POST" });
}

export function createSale(
  items: SaleLine[],
  paymentMethod: "CASH" | "CARD" | "CREDIT",
  amountReceived: number,
  discount: number,
  customerName: string,
  customerPhone: string,
  customerId?: number,
  checkoutKey?: string,
  delivery?: { address: string; fee: number },
): Promise<Sale> {
  return request<Sale>("/sales", {
    method: "POST",
    body: JSON.stringify({
      items,
      payment_method: paymentMethod,
      amount_received: amountReceived,
      discount,
      customer_name: customerName || null,
      customer_phone: customerPhone || null,
      customer_id: customerId,
      checkout_key: checkoutKey,
      delivery_address: delivery?.address,
      delivery_fee: delivery?.fee,
    }),
  });
}

export function dashboardSummary(): Promise<DashboardSummary> {
  return request<DashboardSummary>("/dashboard/summary");
}

export function salesReport(startDate: string, endDate: string): Promise<SalesReport> {
  const query = new URLSearchParams({ start_date: startDate, end_date: endDate });
  return request<SalesReport>(`/reports/sales?${query.toString()}`);
}

export async function downloadSalesReportCsv(startDate: string, endDate: string): Promise<void> {
  const query = new URLSearchParams({ start_date: startDate, end_date: endDate });
  const headers = new Headers({ Accept: "text/csv" });
  const token = getToken();
  if (token) headers.set("Authorization", "Bearer " + token);

  let response: Response;
  try {
    response = await fetch(`${API_BASE}/reports/sales.csv?${query.toString()}`, { headers });
  } catch {
    throw new Error("The PharmaSys API is not reachable. Start the backend and try again.");
  }
  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    throw new Error(payload && typeof payload.detail === "string" ? payload.detail : "Could not download this report.");
  }

  downloadFile(await response.blob(), `pharmasys-sales-${startDate}-to-${endDate}.csv`);
}

export function downloadFile(blob: Blob, filename: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

export function checkoutSettings(): Promise<CheckoutSettings> {
  return request<CheckoutSettings>("/sales/settings");
}

export function currentShift(signal?: AbortSignal): Promise<ShiftRecord | null> {
  return request<ShiftRecord | null>("/shifts/current", {signal});
}

export function staffWorkedHours(): Promise<StaffWorkingTime[]> {
  return request<StaffWorkingTime[]>("/shifts/worked-hours");
}

export function listShifts(): Promise<ShiftRecord[]> {
  return request<ShiftRecord[]>("/shifts");
}

export function startShift(openingCash: number): Promise<ShiftRecord> {
  return request<ShiftRecord>("/shifts/start", {
    method: "POST",
    body: JSON.stringify({ opening_cash: openingCash }),
  });
}

export function endShift(shiftId: number, closingCash: number): Promise<ShiftRecord> {
  return request<ShiftRecord>(`/shifts/${shiftId}/end`, {
    method: "POST",
    body: JSON.stringify({ closing_cash: closingCash }),
  });
}
