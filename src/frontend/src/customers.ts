import { request } from "./api";

export interface Customer {
  id: number;
  name: string;
  phone: string;
  balance: number;
  opening_due: number;
}

export function findCustomers(q: string, after?: number, signal?: AbortSignal, archived?: boolean) {
  let path = "/customers?q=" + encodeURIComponent(q);
  if (after !== undefined) path += "&after=" + after;
  if (archived !== undefined) path += "&archived=" + archived;
  return request<Customer[]>(path, { signal });
}
