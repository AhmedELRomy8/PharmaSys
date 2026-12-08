import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { request } from "../api";
import { formatCurrency } from "../format";
import { bi } from "../preferences";
import { balanceText, reservedPieces, stockPieces, unitLabel, type CartUnit } from "../packageUnits";
import type { Medicine } from "../types";

const PAGE_SIZE = 20;

interface Props {
  source: Medicine;
  cart?: CartUnit[];
  onAdd?: (item: Medicine) => void;
  onClose: () => void;
}

interface AlternativesPage {
  items: Medicine[];
  composition_known: boolean;
  has_more: boolean;
}

function formulation(item: Medicine) {
  const strength = item.dosage.trim() || bi("Strength not recorded", "التركيز غير مسجّل");
  const form = item.dosage_form.trim() || bi("Form not recorded", "الشكل الدوائي غير مسجّل");
  return [strength, form].join(" · ");
}

export function POSAlternatives({ source, cart = [], onAdd, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [page, setPage] = useState<AlternativesPage | null>(null);
  const [offset, setOffset] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");

  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setPage(null);
    setError("");
    const url = `/medicines/${source.id}/pos-alternatives?offset=${offset}&limit=${PAGE_SIZE}`;
    request<AlternativesPage>(url, { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) setPage(result); })
      .catch(cause => { if (!controller.signal.aborted) setError(String(cause)); });
    return () => controller.abort();
  }, [source.id, offset, attempt]);

  return (
    <dialog ref={dialog} className="pos-alternatives" aria-labelledby="alternatives-title"
      onCancel={event => { event.preventDefault(); onClose(); }}>
      <header className="station-actions">
        <h2 id="alternatives-title">{bi("Available alternatives", "البدائل المتاحة")}</h2>
        <button type="button" className="icon-button" autoFocus
          aria-label={bi("Close alternatives", "إغلاق البدائل")} onClick={onClose}><X size={20} /></button>
      </header>
      <div className="alternative-source">
        <strong><bdi>{source.name}</bdi></strong>
        {stockPieces(source) <= 0 && <span>{bi("Out of stock at the counter", "نفد من الكاونتر")}</span>}
        {page?.composition_known && <span>{bi("Active ingredients", "المواد الفعالة")} · <bdi>{source.generic_name}</bdi></span>}
        <span>{formulation(source)}</span>
      </div>

      {error ? (
        <div role="alert"><p>{error}</p><button type="button" className="button button-secondary"
          onClick={() => setAttempt(n => n + 1)}>{bi("Retry", "إعادة المحاولة")}</button></div>
      ) : !page ? (
        <p role="status">{bi("Checking counter stock…", "جارٍ فحص رصيد الكاونتر…")}</p>
      ) : !page.composition_known ? (
        <p role="status">{bi("No active ingredients are recorded for this product.", "المادة الفعالة غير مسجّلة للصنف ده.")}</p>
      ) : !page.items.length ? (
        <p role="status">{bi("No matching alternatives are available at the counter.", "مفيش بديل مطابق متاح في الكاونتر.")}</p>
      ) : (
        <>
          <p>{bi(
            "These products share the recorded active ingredients. Verify the strength, form and route on the pack before adding.",
            "الأصناف دي بنفس المواد الفعالة المسجّلة. راجع التركيز والشكل وطريقة الاستخدام على العبوة قبل الإضافة."
          )}</p>
          <ul className="alternative-list">
            {page.items.map(item => {
              const inCart = reservedPieces(cart, item.id);
              const remaining = Math.max(0, stockPieces(item) - inCart);
              return (
                <li key={item.id}>
                  <div>
                    <strong><bdi>{item.name}</bdi></strong>
                    <small><bdi>{formulation(item)}</bdi>{item.manufacturer && <> · <bdi>{item.manufacturer}</bdi></>}</small>
                    <small>{onAdd ? bi("Available to add", "المتاح للإضافة") : bi("Counter stock", "رصيد الكاونتر")} · {balanceText(item, remaining)}</small>
                  </div>
                  <bdi>{formatCurrency(item.unit_price)} / {unitLabel(item.package_unit)}</bdi>
                  {onAdd && <button type="button" className="button button-secondary" disabled={remaining === 0}
                    onClick={() => onAdd(item)}>{bi("Add to sale", "إضافة للبيع")}</button>}
                </li>
              );
            })}
          </ul>
        </>
      )}
      {(offset > 0 || page?.has_more) && (
        <div className="station-inline">
          <button type="button" className="button button-secondary" disabled={offset === 0}
            onClick={() => setOffset(n => n - PAGE_SIZE)}>{bi("Previous", "السابق")}</button>
          <button type="button" className="button button-secondary" disabled={!page?.has_more}
            onClick={() => setOffset(n => n + PAGE_SIZE)}>{bi("Next", "التالي")}</button>
        </div>
      )}
    </dialog>
  );
}
