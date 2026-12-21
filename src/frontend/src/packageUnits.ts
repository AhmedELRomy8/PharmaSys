import type { Medicine, SaleUnit } from "./types";
import { prefs } from "./preferences";

const ar: Record<string, string> = { Pack:"عبوة", Box:"علبة", Bottle:"زجاجة", Tube:"أنبوبة", Strip:"شريط",
  Tablet:"قرص", Capsule:"كبسولة", Sachet:"كيس", Ampoule:"أمبول", Vial:"فيال", Suppository:"لبوسة", Piece:"وحدة" };
export function unitLabel(label: string, language = prefs.language) {
  if (language !== "ar") return label;
  if (/^box of \d+$/i.test(label)) return ar.Box;
  return ar[label] ?? label;
}
type Package = Pick<Medicine, "strips_per_pack" | "pieces_per_strip" | "dosage_form" | "package_unit">;
export function packSize(m: Package) { return m.strips_per_pack * m.pieces_per_strip; }
export function stockPieces(m: Medicine) { return m.stock_quantity * packSize(m) + m.loose_units; }
export function pieceLabel(m: Pick<Medicine, "dosage_form" | "pieces_per_strip">) {
  return m.pieces_per_strip === 1 ? "Strip" : m.dosage_form === "Injection" ? "Ampoule" : m.dosage_form || "Piece";
}
export function balanceText(m: Medicine, pieces = stockPieces(m)) {
  const size = packSize(m), packs = Math.floor(pieces / size), rest = pieces % size;
  const parts = [];
  if (packs || !rest) parts.push(packs + " " + unitLabel(m.package_unit || "Pack"));
  if (rest) parts.push(rest + " " + unitLabel(pieceLabel(m)));
  return parts.join(" + ");
}
export function sellingUnits(m: Package & Pick<Medicine, "unit_price">) {
  const units: { kind: SaleUnit; label: string; factor: number }[] = [
    {kind:"pack", label:m.package_unit || "Pack", factor:packSize(m)}];
  if (m.strips_per_pack > 1) units.push({kind:"strip",label:"Strip",factor:m.pieces_per_strip});
  if (m.pieces_per_strip > 1) units.push({kind:"piece",label:pieceLabel(m),factor:1});
  const cents = Math.round(m.unit_price * 100);
  return units.map(unit => ({...unit, price: Math.round(cents * unit.factor / packSize(m)) / 100}));
}
export type CartUnit = {id: number; quantity: number; factor: number};
export function reservedPieces(cart: CartUnit[], id: number) {
  return cart.reduce((sum, line) => sum + (line.id === id ? line.quantity * line.factor : 0), 0);
}
