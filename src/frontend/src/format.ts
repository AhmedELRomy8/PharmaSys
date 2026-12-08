import { locale, prefs } from "./preferences";
export function formatCurrency(amount: number, language = prefs.language): string {
  return new Intl.NumberFormat(locale(language), {
    style: "currency",
    currency: "EGP",
    minimumFractionDigits: 2,
  }).format(amount);
}

export function formatCompactCurrency(amount: number): string {
  return new Intl.NumberFormat(locale(), {
    style: "currency", currency: "EGP", minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatDate(value: string): string {
  return new Intl.DateTimeFormat(locale(), {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "Africa/Cairo",
  }).format(new Date(value + "T12:00:00Z"));
}

export function formatTime(value: string): string {
  return new Intl.DateTimeFormat(locale(), {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Africa/Cairo",
  }).format(parseApiTimestamp(value));
}

export function formatDateTime(value: string): string {
  return new Intl.DateTimeFormat(locale(), {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Africa/Cairo",
  }).format(parseApiTimestamp(value));
}

export function formatReceiptDateTime(value: string, language = prefs.receiptLanguage): string {
  const instant = parseApiTimestamp(value);
  const timeZone = "Africa/Cairo";
  const date = new Intl.DateTimeFormat("en-GB", {
    timeZone, day: "2-digit", month: "2-digit", year: "numeric",
  }).format(instant);
  const time = new Intl.DateTimeFormat(locale(language), {
    timeZone, hour: "2-digit", minute: "2-digit", hour12: true, numberingSystem: "latn",
  }).format(instant);
  return date + " " + time;
}

function parseApiTimestamp(value: string): Date {
  const hasOffset = /(?:Z|[+-]\d{2}:\d{2})$/i.test(value);
  return new Date(hasOffset ? value : `${value}Z`);
}
