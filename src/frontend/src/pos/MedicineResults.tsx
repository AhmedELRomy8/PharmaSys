import type { Medicine } from "../types";
import { formatCurrency } from "../format";
import { t } from "../i18n";
import { bi } from "../preferences";
import { cashName, type CartLine } from "../posCart";
import { balanceText, reservedPieces, stockPieces } from "../packageUnits";
import type { useMedicineSearch } from "./useMedicineSearch";
import { isExpired } from "./saleRules";

interface Props {
  results: ReturnType<typeof useMedicineSearch>["results"];
  cart: CartLine[];
  frozen: boolean;
  addCash: () => void;
  setAlternativeSource: (medicine: Medicine) => void;
  addToCart: (medicine: Medicine) => void;
}

export function MedicineResults({ results, cart, frozen, addCash, setAlternativeSource, addToCart }: Props) {
  const { resultsList, highlighted, visibleMedicines, cashMatch, loading } = results;
  return (
    <section className="sale-results" ref={resultsList} aria-label={t("Search results")}>
      <h2>{t("Search results")}</h2>
      <div id="pos-results" role="listbox" aria-label={t("Search results")}>
        {cashMatch && (
          <div
            className="sale-result"
            role="option"
            aria-selected={highlighted === 0}
            id="pos-option-0"
          >
            <strong>{cashName}</strong>
            <span>{bi("Manual price", "سعر يدوي")}</span>
            <button
              type="button"
              className="button button-small button-secondary"
              onClick={addCash}
              disabled={frozen}
            >
              {t("Add")}
            </button>
          </div>
        )}
        {loading ? (
          <p role="status">{t("Loading medicines…")}</p>
        ) : !visibleMedicines.length && !cashMatch ? (
          <p>{t("No matching medicine")}</p>
        ) : (
          visibleMedicines.map((medicine, index) => {
            const position = index + Number(cashMatch);
            const available = stockPieces(medicine) - reservedPieces(cart, medicine.id);
            const expired = isExpired(medicine);
            return (
              <div
                className="sale-result"
                key={medicine.id}
                role="option"
                id={"pos-option-" + position}
                aria-selected={position === highlighted}
              >
                <div>
                  <strong>
                    <bdi>{medicine.name}</bdi>
                  </strong>
                  <small>
                    <bdi>{medicine.barcode}</bdi> ·{" "}
                    {available <= 0
                      ? bi("Out of stock", "نفد من الكاونتر")
                      : expired
                        ? bi("Expired", "منتهي الصلاحية")
                        : balanceText(medicine, available)}
                  </small>
                </div>
                <b>{medicine.unit_price ? formatCurrency(medicine.unit_price) : "—"}</b>
                {available <= 0 || expired ? (
                  <button
                    className="button button-small button-secondary"
                    type="button"
                    onClick={() => setAlternativeSource(medicine)}
                  >
                    {bi("View alternatives", "عرض البدائل")}
                  </button>
                ) : (
                  <button
                    className="button button-small button-secondary"
                    type="button"
                    disabled={!medicine.expiry_date || !medicine.unit_price}
                    onClick={() => addToCart(medicine)}
                  >
                    {t("Add")}
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
