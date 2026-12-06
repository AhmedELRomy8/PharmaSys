import type {
  DashboardSummary,
  CheckoutSettings,
  LoginResult,
  Medicine,
  NewMedicine,
  Sale,
  SaleLine,
  SetupStatus,
  User,
} from "./types";

const API_BASE = window.pharmasys?.apiBaseUrl ?? import.meta.env.VITE_API_URL ?? "http://127.0.0.1:8000/api";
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
    throw new Error(readErrorDetail(payload));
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

export function login(email: string, password: string): Promise<LoginResult> {
  return request<LoginResult>("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
}

export function currentUser(): Promise<User> {
  return request<User>("/auth/me");
}

export function setupStatus(): Promise<SetupStatus> {
  return request<SetupStatus>("/setup/status");
}

export function createInitialAdmin(email: string, fullName: string, password: string): Promise<LoginResult> {
  return request<LoginResult>("/setup/admin", {
    method: "POST",
    body: JSON.stringify({ email, full_name: fullName, password }),
  });
}

export function listMedicines(search = ""): Promise<Medicine[]> {
  const query = search ? "?search=" + encodeURIComponent(search) : "";
  return request<Medicine[]>("/medicines" + query);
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

export function checkoutSettings(): Promise<CheckoutSettings> {
  return request<CheckoutSettings>("/sales/settings");
}
