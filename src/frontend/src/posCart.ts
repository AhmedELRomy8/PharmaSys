import { packSize, reservedPieces, sellingUnits, stockPieces } from "./packageUnits";
import type { Medicine, SaleLine, SaleUnit } from "./types";
import { englishDigits } from "./digits";

export interface MedicineLine extends Medicine {
  saleUnit: SaleUnit;
  factor: number;
  label: string;
  quantity: number;
  salePrice: number;
}

export const cashName = "كاش مني";
export type CashLine = {
  id: number;
  name: typeof cashName;
  saleUnit: "cash";
  quantity: number;
  salePrice: number;
  factor: 1;
};
export type CartLine = MedicineLine | CashLine;
export const lineKey = (line: CartLine) => line.id + "-" + line.saleUnit;
export const unitKeys: Partial<Record<string, SaleUnit>> = { F4: "pack", F5: "strip", F6: "piece" };

export function cashLine(sequence: number): CashLine {
  // Temporary negative row IDs never enter the catalogue or checkout request.
  return { id: -sequence, name: cashName, saleUnit: "cash", quantity: 1, salePrice: 0, factor: 1 };
}

export function cashPrice(input: string) {
  const value = englishDigits(input.trim()).replace(/[٫,]/, ".");
  return /^(?:\d{1,10}(?:\.\d{0,2})?|\.\d{1,2})$/.test(value) ? Number(value) : 0;
}

export function unitsFor(cart: CartLine[], medicine: Medicine, replacing?: MedicineLine) {
  const available =
    stockPieces(medicine) -
    reservedPieces(cart, medicine.id) +
    (replacing ? replacing.quantity * replacing.factor : 0);
  return sellingUnits(medicine).map((unit) => {
    const existing = cart.find((l) => l !== replacing && l.id === medicine.id && l.saleUnit === unit.kind);
    const stock = Math.floor(available / unit.factor);
    const max = Math.min(999 - (existing?.quantity ?? 0), stock);
    return { ...unit, stock, max, enabled: unit.price > 0 && max >= (replacing?.quantity ?? 1) };
  });
}

// Keep the pack price intact, including after several changes of selling unit.
export function putUnit(cart: CartLine[], medicine: Medicine, kind: SaleUnit, replacing?: MedicineLine) {
  if (replacing && (!cart.includes(replacing) || replacing.saleUnit === kind)) return cart;
  const unit = unitsFor(cart, medicine, replacing).find((u) => u.kind === kind);
  if (!unit?.enabled) return cart;
  const quantity = replacing?.quantity ?? 1;
  const other = cart.find((l) => l.id === medicine.id && l.saleUnit === kind);
  if (other) {
    return cart
      .filter((l) => l !== replacing)
      .map((l) => (l === other ? { ...l, quantity: l.quantity + quantity } : l));
  }
  const line: CartLine = {
    ...medicine,
    saleUnit: kind,
    factor: unit.factor,
    label: unit.label,
    salePrice: unit.price,
    quantity,
  };
  return replacing ? cart.map((l) => (l === replacing ? line : l)) : [...cart, line];
}

export function saleLines(cart: CartLine[]): SaleLine[] {
  return cart.map((line) =>
    line.saleUnit === "cash"
      ? { sale_unit: "cash", cash_price: line.salePrice, quantity: line.quantity }
      : {
          medicine_id: line.id,
          quantity: line.quantity,
          sale_unit: line.saleUnit,
          expected_price: line.salePrice,
          expected_unit_factor: line.factor,
          expected_pack_factor: packSize(line),
        },
  );
}

export function money(n: number) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function paymentTotals(cart: CartLine[], discount: number, taxRate: number, fee = 0) {
  const subtotal =
    cart.reduce((sum, line) => sum + Math.round(line.salePrice * 100) * line.quantity, 0) / 100;
  const discounted = money(subtotal - Math.min(Math.max(discount, 0), subtotal));
  const taxAmount = money((discounted * taxRate) / 100);
  return { subtotal, taxAmount, amountDue: money(discounted + taxAmount + fee) };
}

export function checkoutPayment(
  amountDue: number,
  paid: string | null,
  registered: boolean,
  delivery: boolean,
) {
  const canCharge = registered && !delivery;
  const defaultPaid = canCharge ? 0 : amountDue;
  const received = paid === null ? defaultPaid : Number(paid);
  const difference = money(received - amountDue);
  const onAccount = canCharge && received >= 0 && difference < 0;
  return { canCharge, defaultPaid, received, difference, onAccount };
}
