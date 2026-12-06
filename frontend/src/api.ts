import type {
  DashboardSummary,
  CheckoutSettings,
  LoginResult,
  Medicine,
  NewMedicine,
  NewStaffMember,
  Sale,
  SaleLine,
  StaffMember,
  StaffUpdate,
  ShiftRecord,
  SalesReport,
  User,
} from "./types";

const API_BASE = import.meta.env.VITE_API_URL ?? "http://127.0.0.1:8000/api";
const TOKEN_KEY = "pharmasys.access-token";

export function getToken(): string | null {
  return window.localStorage.getItem(TOKEN_KEY);
}

export function saveToken(token: string | null): void {
  if (token) {
    window.localStorage.setItem(TOKEN_KEY, token);
  } else {
    window.localStorage.removeItem(TOKEN_KEY);
  }
}

export async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set("Accept", "application/json");
  if (options.body && !(options.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }

  const token = getToken();
  if (token) headers.set("Authorization", "Bearer " + token);

  let response: Response;
  try {
    response = await fetch(API_BASE + path, { ...options, headers });
  } catch {
    throw new Error("The PharmaSys API is not reachable. Start the backend and try again.");
  }

  const payload = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) {
    const detail = payload && typeof payload.detail === "string" ? payload.detail : "Something went wrong.";
    throw new Error(detail);
  }
  return payload as T;
}

export function login(email: string, password: string): Promise<LoginResult> {
  return request<LoginResult>("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
}

export function currentUser(): Promise<User> {
  return request<User>("/auth/me");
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

export function listMedicines(search = ""): Promise<Medicine[]> {
  const query = search ? "?search=" + encodeURIComponent(search) : "";
  return request<Medicine[]>("/medicines" + query);
}

export function addMedicine(medicine: NewMedicine): Promise<Medicine> {
  return request<Medicine>("/medicines", {
    method: "POST",
    body: JSON.stringify(medicine),
  });
}

export function createSale(
  items: SaleLine[],
  paymentMethod: "CASH" | "CARD",
  amountReceived: number,
  discount: number,
  customerName: string,
  customerPhone: string,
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

  const objectUrl = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = `pharmasys-sales-${startDate}-to-${endDate}.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

export function checkoutSettings(): Promise<CheckoutSettings> {
  return request<CheckoutSettings>("/sales/settings");
}

export function currentShift(): Promise<ShiftRecord | null> {
  return request<ShiftRecord | null>("/shifts/current");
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
