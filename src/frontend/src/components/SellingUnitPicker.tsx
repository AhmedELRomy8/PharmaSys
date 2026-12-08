import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { formatCurrency } from "../format";
import { bi } from "../preferences";
import { sellingUnits, unitLabel } from "../packageUnits";
import type { Medicine, SaleUnit } from "../types";

export function SellingUnitPicker({medicine, remaining, onChoose, onClose}: {
  medicine: Medicine; remaining: number; onChoose: (kind: SaleUnit) => void; onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const dialog = ref.current!; dialog.showModal(); return () => dialog.close(); }, []);
  return <dialog ref={ref} className="pos-alternatives selling-units" aria-labelledby="selling-unit-title"
    onCancel={e => {e.preventDefault(); onClose();}}>
    <header className="station-actions"><h2 id="selling-unit-title">{bi("Choose selling unit", "اختار وحدة البيع")}</h2>
      <button type="button" className="icon-button" onClick={onClose} aria-label={bi("Close", "إغلاق")}><X size={18}/></button></header>
    <p><bdi>{medicine.name}</bdi></p>
    {sellingUnits(medicine).map(u => <button key={u.kind} className="button button-secondary unit-choice"
      type="button" disabled={remaining < u.factor || u.price <= 0} onClick={()=>onChoose(u.kind)}>
      <strong>{unitLabel(u.label)}</strong><span>{bi("Available", "المتاح")} {Math.floor(remaining/u.factor)}</span>
      <bdi>{formatCurrency(u.price)}</bdi></button>)}
  </dialog>;
}
