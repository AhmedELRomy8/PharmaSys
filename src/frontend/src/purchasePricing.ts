import { englishDigits } from "./digits";

export type Prices = {
  retail_price: string;
  cost: string;
  discount: string;
  vat: string;
  vatMode: "amount" | "percent";
  basis: "discount" | "cost";
};

export const priceFields = ["retail_price", "cost", "discount", "vat"] as const;
export type PriceField = (typeof priceFields)[number];

export function expiryInput(raw: string, editing = false) {
  const value = englishDigits(raw.trim()).replace(/[.-]/g, "/");
  const iso = /^(\d{4})\/(\d{2})(?:\/\d{2})?$/.exec(value);
  if (iso) return iso[2] + "/" + iso[1];
  const short = /^(0[1-9]|1[0-2])(\d{2})$/.exec(value);
  if (short) {
    // Keep MM20 open for the last two digits of a full MM20YY entry.
    if (editing && short[2] === "20") return value;
    return short[1] + "/20" + short[2];
  }
  if (/^\d{5}$/.test(value) && +value.slice(0, 2) > 12) return value[0] + "/" + value.slice(1);
  return value.replace(/^(\d{2})(\d{3,4})$/, "$1/$2");
}

export function expiryMonth(raw: string) {
  const match = /^(\d{1,2})\/(\d{4})$/.exec(expiryInput(raw));
  if (!match || +match[1] < 1 || +match[1] > 12 || +match[2] < 1000) return "";
  return match[2] + "-" + match[1].padStart(2, "0");
}

export function displayExpiry(raw: string) {
  const month = expiryMonth(raw);
  return month ? month.slice(5) + "/" + month.slice(0, 4) : raw;
}

export function validExpiry(raw: string, today: string) {
  const month = expiryMonth(raw);
  if (!month) return false;
  const last = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5), 0)).getUTCDate();
  return month + "-" + last > today;
}

// Currency and rates are both scaled by 100. Round exactly once per pack.
const scaled = (value: string) => Math.round(Number(value || "0") * 100);
function ratio(value: number, factor: number, divisor: number) {
  if (!divisor || ![value, factor, divisor].every(Number.isSafeInteger)) return 0;
  return Number((BigInt(value) * BigInt(factor) + BigInt(Math.floor(divisor / 2))) / BigInt(divisor));
}

function discountFor(retail: string, cost: string) {
  const price = scaled(retail),
    net = scaled(cost);
  return !price || !net || net > price ? "" : String(ratio(price - net, 10000, price) / 100);
}

export function initialPrices(retail: number, cost: number | null): Prices {
  const retail_price = retail > 0 ? String(retail) : "";
  const net = cost && cost > 0 ? String(cost) : "";
  return {
    retail_price,
    cost: net,
    discount: discountFor(retail_price, net),
    vat: "",
    vatMode: "amount",
    basis: "cost",
  };
}

export function editPrice<T extends Prices>(item: T, field: PriceField, value: string): T {
  const next = { ...item, [field]: value };
  if (field === "vat") return next;
  if (field === "cost" || field === "discount") next.basis = field;
  if (next.basis === "cost") {
    next.discount = discountFor(next.retail_price, next.cost);
  } else {
    const rate = scaled(next.discount);
    next.cost =
      next.retail_price && rate >= 0 && rate < 10000
        ? (ratio(scaled(next.retail_price), 10000 - rate, 10000) / 100).toFixed(2)
        : "";
  }
  return next;
}

export function unitCost(item: Prices) {
  const cost = scaled(item.cost);
  return cost + (item.vatMode === "amount" ? scaled(item.vat) : ratio(cost, scaled(item.vat), 10000));
}
