import { useState, type FormEvent } from "react";
import { Check } from "lucide-react";
import { sellingUnits, unitLabel } from "../packageUnits";
import { bi } from "../preferences";
import type { DraftPack, PackSpec } from "../purchasing";
import { currency, Modal } from "./OperationsUI";

const forms = ["Tablet", "Capsule", "Ampoule", "Vial", "Sachet", "Suppository", "Injection"];
const stripForm = (form: string) => /^(tablet|capsule)$/i.test(form);
const unit = (form: string) => unitLabel(form === "Injection" ? "Ampoule" : form);

export function canSplitPack(pack: DraftPack) {
  const form = pack.expected.dosage_form;
  return !form || forms.some((f) => f.toLowerCase() === form.toLowerCase());
}

export function packSummary(pack: DraftPack) {
  const {
    dosage_form: form,
    strips_per_pack: strips,
    pieces_per_strip: pieces,
  } = pack.updated ?? pack.expected;
  if (strips === 1 && pieces === 1) return "";
  const parts = [];
  if (strips > 1) parts.push(strips + " " + unitLabel("Strip"));
  if (pieces > 1) parts.push(pieces + " " + unit(form));
  return parts.join(" × ");
}

export function PackEditor({
  name,
  price,
  pack,
  close,
  apply,
}: {
  name: string;
  price: number;
  pack: DraftPack;
  close: () => void;
  apply: (pack: DraftPack) => void;
}) {
  const initial = pack.updated ?? pack.expected;
  const [form, setForm] = useState(initial.dosage_form);
  const [strips, setStrips] = useState(String(initial.strips_per_pack));
  const [pieces, setPieces] = useState(String(initial.pieces_per_strip));
  const hasStrips = stripForm(form);
  const spec: PackSpec = {
    dosage_form: form,
    strips_per_pack: hasStrips ? Number(strips) : 1,
    pieces_per_strip: Number(pieces),
  };
  const count = spec.strips_per_pack * spec.pieces_per_strip;
  const valid =
    !!form &&
    [spec.strips_per_pack, spec.pieces_per_strip].every((n) => Number.isInteger(n) && n >= 1 && n <= 1000);
  const saved = pack.expected;
  const prices = sellingUnits({ ...spec, unit_price: price, package_unit: "Box" }).slice(1);
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid) return;
    const unchanged =
      spec.dosage_form === saved.dosage_form &&
      spec.strips_per_pack === saved.strips_per_pack &&
      spec.pieces_per_strip === saved.pieces_per_strip;
    apply({ ...pack, updated: unchanged ? undefined : spec });
  }
  return (
    <Modal title={bi("Pack configuration", "تقسيم العبوة")} close={close}>
      <form className="ops-stack purchase-pack-form" onSubmit={submit}>
        <strong dir="auto">{name}</strong>
        {!saved.dosage_form && (
          <label>
            {bi("Dosage form", "شكل الدواء")}
            <select required data-initial value={form} onChange={(e) => setForm(e.target.value)}>
              <option value="">{bi("Select a form", "اختار شكل الدواء")}</option>
              {forms.map((f) => (
                <option key={f} value={f}>
                  {f === "Injection" ? bi("Injection", "حقن") : unitLabel(f)}
                </option>
              ))}
            </select>
          </label>
        )}
        {form && (
          <div className="purchase-pack-fields">
            {hasStrips && (
              <label>
                {bi("Strips per box", "الشرائط في العلبة")}
                <input
                  required
                  data-initial
                  type="number"
                  min={1}
                  max={1000}
                  step={1}
                  value={strips}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => setStrips(e.target.value)}
                />
              </label>
            )}
            <label>
              {hasStrips
                ? bi("Pieces per strip", "الحبات في الشريط")
                : bi("Units per box", "الوحدات في العلبة")}
              <input
                required
                data-initial
                type="number"
                min={1}
                max={1000}
                step={1}
                value={pieces}
                onFocus={(e) => e.target.select()}
                onChange={(e) => setPieces(e.target.value)}
              />
            </label>
          </div>
        )}
        {valid && (
          <div className="purchase-pack-summary" aria-live="polite">
            <strong>
              {count === 1
                ? bi("Whole pack only", "عبوة كاملة فقط")
                : bi("One box = ", "العلبة = ") +
                  count +
                  " " +
                  (spec.pieces_per_strip === 1 ? unitLabel("Strip") : unit(form))}
            </strong>
            {price > 0 &&
              prices.map((option) => (
                <span key={option.kind}>
                  {unitLabel(option.label)} <bdi>{currency(option.price)}</bdi>
                </span>
              ))}
          </div>
        )}
        <small>
          {bi(
            "Applies to all batches of this product when you save the invoice.",
            "التقسيم هيتحفظ مع الفاتورة لكل تشغيلات الصنف ده.",
          )}
        </small>
        <div className="ops-actions">
          <button type="submit" className="button button-primary" disabled={!valid}>
            <Check size={16} />
            {bi("Apply to invoice", "تطبيق على الفاتورة")}
          </button>
          <button type="button" className="button button-secondary" onClick={close}>
            {bi("Cancel", "إلغاء")}
          </button>
        </div>
      </form>
    </Modal>
  );
}
