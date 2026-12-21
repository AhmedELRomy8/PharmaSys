import { useState } from "react";
import { Minus, Plus, Trash2 } from "lucide-react";
import { englishDigits } from "../digits";
import { formatCurrency } from "../format";
import { bi } from "../preferences";
import { unitLabel } from "../packageUnits";
import { cashPrice, lineKey, unitsFor, type CartLine } from "../posCart";
import type { SaleUnit } from "../types";
import { t } from "../i18n";

interface Props {
  line: CartLine;
  cart: CartLine[];
  locked: boolean;
  selected: boolean;
  onSelect: () => void;
  onPrice: (price: number) => void;
  onNext: () => void;
  onQuantity: (quantity: number) => void;
  onUnit: (unit: SaleUnit) => void;
}

export function CartProduct({
  line,
  cart,
  locked,
  selected,
  onSelect,
  onPrice,
  onNext,
  onQuantity,
  onUnit,
}: Props) {
  const units = line.saleUnit === "cash" ? [] : unitsFor(cart, line, line);
  const current = units.find((unit) => unit.kind === line.saleUnit);
  const maximum = current?.max ?? 999;
  const [draft, setDraft] = useState<string | null>(null);
  const qty = bi("Quantity for ", "كمية ") + line.name;
  const sellingUnit = bi("Selling unit for ", "وحدة بيع ") + line.name;
  function finishEdit() {
    if (draft !== null && Number(draft) !== line.quantity) onQuantity(Number(draft) || line.quantity);
    setDraft(null);
  }
  return (
    <article
      className="pos-line"
      data-medicine-id={line.saleUnit === "cash" ? undefined : line.id}
      data-cart-key={lineKey(line)}
      aria-current={selected}
      tabIndex={locked ? -1 : 0}
      onFocus={() => !locked && onSelect()}
      onClick={(event) => {
        if (locked || (event.target as Element).closest("input, select, button, form")) return;
        event.currentTarget.focus({ preventScroll: true });
        onSelect();
      }}
    >
      <div className="pos-product">
        <strong>
          <bdi>{line.name}</bdi>
        </strong>
        {line.saleUnit === "cash" ? (
          <small>{bi("No stock deduction", "بدون خصم من المخزون")}</small>
        ) : (
          current && (
            <small>
              <bdi>{line.dosage}</bdi>
              {line.dosage && " · "}
              {bi("Available", "المتاح")} {current.stock} {unitLabel(current.label)}
            </small>
          )
        )}
      </div>
      <div className="pos-unit" inert={locked}>
        {line.saleUnit === "cash" ? (
          <small>{bi("Manual price", "سعر يدوي")}</small>
        ) : (
          <select
            aria-label={sellingUnit}
            value={line.saleUnit}
            disabled={units.length === 1}
            onChange={(e) => onUnit(e.target.value as SaleUnit)}
          >
            {units.map((unit) => (
              <option key={unit.kind} value={unit.kind} disabled={!unit.enabled}>
                {unitLabel(unit.label)}
                {!unit.enabled ? bi(" · unavailable", " · غير متاح") : ""}
              </option>
            ))}
          </select>
        )}
      </div>
      <div className="pos-price">
        <small>{bi("Unit price", "سعر الوحدة")}</small>
        {line.saleUnit === "cash" ? (
          <ManualPrice price={line.salePrice} locked={locked} onChange={onPrice} onNext={onNext} />
        ) : (
          <bdi>{formatCurrency(line.salePrice)}</bdi>
        )}
      </div>
      <div className="quantity-control" dir="ltr" inert={locked}>
        <button
          type="button"
          aria-label={t("Decrease ") + line.name + t(" quantity")}
          disabled={line.quantity <= 1}
          onClick={() => onQuantity(line.quantity - 1)}
        >
          <Minus size={15} />
        </button>
        <input
          aria-label={qty}
          type="number"
          inputMode="numeric"
          value={draft ?? line.quantity}
          min={1}
          max={maximum}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => {
            const raw = e.target.value;
            if (raw === "") {
              setDraft("");
              return;
            }
            if (Number.isInteger(Number(raw)) && Number(raw) > 0) {
              setDraft(null);
              onQuantity(Number(raw));
            }
          }}
          onBlur={finishEdit}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
        />
        <button
          type="button"
          aria-label={t("Increase ") + line.name + t(" quantity")}
          disabled={line.quantity >= maximum}
          onClick={() => onQuantity(line.quantity + 1)}
        >
          <Plus size={15} />
        </button>
      </div>
      <div className="pos-line-amount">
        <small>{bi("Total", "الإجمالي")}</small>
        <bdi>{formatCurrency(line.salePrice * line.quantity)}</bdi>
      </div>
      <button
        className="icon-button cart-remove"
        disabled={locked}
        type="button"
        aria-label={t("Remove ") + line.name}
        onClick={() => onQuantity(0)}
      >
        <Trash2 size={17} />
      </button>
    </article>
  );
}

function ManualPrice({
  price,
  locked,
  onChange,
  onNext,
}: {
  price: number;
  locked: boolean;
  onChange: (price: number) => void;
  onNext: () => void;
}) {
  const [value, setValue] = useState(price ? String(price) : "");
  return (
    <input
      className="pos-manual-price"
      aria-label={bi("Price for كاش مني", "سعر كاش مني")}
      placeholder="0.00"
      autoFocus
      autoComplete="off"
      dir="ltr"
      inputMode="decimal"
      disabled={locked}
      value={value}
      aria-invalid={!!value && !price}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => {
        const raw = englishDigits(e.target.value);
        setValue(raw);
        onChange(cashPrice(raw));
      }}
      onBlur={() => {
        if (price) setValue(price.toFixed(2));
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" && price) {
          e.preventDefault();
          onNext();
        }
      }}
    />
  );
}
