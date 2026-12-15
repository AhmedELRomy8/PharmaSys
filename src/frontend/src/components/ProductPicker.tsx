import { englishDigits } from "../digits";
import { useEffect, useRef, useState } from "react";
import { listMedicines } from "../api";
import { bi } from "../preferences";
import { packageBarcode } from "../barcodes";
import type { Medicine } from "../types";

export function ProductPicker({ value, name, onChange }: { value: string; name: string; onChange: (medicine?: Medicine) => void }) {
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<Medicine[]>([]);
  const searchField = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const result = await listMedicines(packageBarcode(query.trim()), 8, controller.signal);
        if (!controller.signal.aborted) { setMatches(result); setError(""); }
      } catch (e) {
        if (!controller.signal.aborted) setError(String(e));
      }
    }, 150);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [query]);
  async function pickScan() {
    const term = packageBarcode(query.trim());
    if (!term) return;
    try {
      const result = await listMedicines(term, 8);
      if (!searchField.current || packageBarcode(searchField.current.value.trim()) !== term) return;
      setMatches(result);
      const exact = result.find(item => item.barcode === term);
      if (exact) { onChange(exact); setError(""); }
      else if (!result.length) setError(bi("No matching product", "لا يوجد صنف مطابق"));
    } catch (err) { setError(String(err)); }
  }
  return <div className="purchase-product-picker">
    <label>{bi("Find product by name or barcode", "ابحث باسم الصنف أو الباركود")}
      <input ref={searchField} type="search" maxLength={120} value={query} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); void pickScan(); } }} onChange={e => { setQuery(englishDigits(e.target.value)); setMatches([]); onChange(); }} />
    </label>
    <label>{bi("Product", "المنتج")}
      <select required value={value} onChange={e => onChange(matches.find(m => String(m.id) === e.target.value))}>
        <option value="">{bi("Select a product", "اختر الصنف")}</option>
        {value && !matches.some(m => String(m.id) === value) && <option value={value}>{name}</option>}
        {matches.map(m => <option key={m.id} value={m.id}>{m.name} · {m.barcode}</option>)}
      </select>
    </label>
    {error && <small role="alert">{error}</small>}
  </div>;
}
