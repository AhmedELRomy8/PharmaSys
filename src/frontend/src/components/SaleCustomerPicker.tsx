import { useEffect, useId, useRef, useState } from "react";
import { Check, Search, UserRound } from "lucide-react";
import { request } from "../api";
import { englishDigits } from "../digits";
import { bi } from "../preferences";
import type { Customer } from "./CustomerAccounts";
import { Modal } from "./OperationsUI";

type Props = {
  selected: Customer | null;
  onChoose: (customer: Customer | null) => void;
  onClose: () => void;
};

export function SaleCustomerPicker({ selected, onChoose, onClose }: Props) {
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<Customer[]>([]);
  const [more, setMore] = useState(false);
  const [after, setAfter] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [index, setIndex] = useState<number | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();
  const pendingEnter = useRef(false);
  const term = query.trim();
  const number = /^#?\d+$/.test(term) ? term.replace(/^#/, "") : "";
  const label = bi("Customer number, name or phone", "رقم العميل أو الاسم أو التليفون");

  // Enter on a customer number or phone must never select a partial phone match.
  const exactIndex = number ? rows.findIndex((c) => c.id === Number(number)) : -1;
  const phoneIndex = number && !term.startsWith("#") ? rows.findIndex((c) => c.phone === number) : -1;
  const current =
    index ?? (number ? (exactIndex >= 0 ? exactIndex : phoneIndex) : term && rows.length ? 0 : -1);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(
      async () => {
        try {
          const matches = await request<Customer[]>(
            "/customers?q=" + encodeURIComponent(query.trim()) + "&after=" + after,
            { signal: controller.signal },
          );
          if (controller.signal.aborted) return;
          setRows((old) => (after ? [...old, ...matches] : matches));
          setMore(matches.length === 30);
        } catch (e) {
          if (!controller.signal.aborted) setError(String(e));
        } finally {
          if (!controller.signal.aborted) setLoading(false);
        }
      },
      query && !after ? 120 : 0,
    );
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, after]);

  useEffect(() => {
    if (current >= 0) list.current?.children[current]?.scrollIntoView({ block: "nearest" });
    if (!loading && pendingEnter.current) {
      pendingEnter.current = false;
      if (rows[current]) onChoose(rows[current]);
    }
  }, [current, loading, rows, onChoose]);

  return (
    <div className="ops-page sale-picker">
      <Modal title={bi("Select customer", "اختيار عميل")} close={onClose}>
        <label className="ops-searchbox">
          <Search size={18} />
          <input
            data-initial
            type="search"
            role="combobox"
            aria-label={label}
            placeholder={label}
            autoComplete="off"
            maxLength={160}
            aria-controls={id}
            aria-expanded="true"
            aria-autocomplete="list"
            aria-activedescendant={current >= 0 ? id + "-" + current : undefined}
            value={query}
            onChange={(e) => {
              const next = englishDigits(e.target.value);
              if (next === query) return;
              pendingEnter.current = false;
              setQuery(next);
              setRows([]);
              setAfter(0);
              setMore(false);
              setError("");
              setIndex(null);
              setLoading(true);
              if (list.current) list.current.scrollTop = 0;
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === "Enter") {
                e.preventDefault();
                if (e.repeat) return;
                if (rows[current]) onChoose(rows[current]);
                else if (loading && term) pendingEnter.current = true;
              } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && rows.length) {
                e.preventDefault();
                setIndex(
                  e.key === "ArrowDown" ? Math.min(rows.length - 1, current + 1) : Math.max(0, current - 1),
                );
              }
            }}
          />
        </label>
        {selected && (
          <button className="picker-cash" type="button" onClick={() => onChoose(null)}>
            <UserRound size={16} />
            {bi("Use walk-in customer", "الرجوع لعميل نقدي")}
          </button>
        )}
        <div className="picker-list" id={id} ref={list} role="listbox" aria-label={label} aria-busy={loading}>
          {rows.map((customer, i) => (
            <button
              key={customer.id}
              id={id + "-" + i}
              type="button"
              role="option"
              aria-selected={i === current}
              onClick={() => onChoose(customer)}
            >
              <bdi dir="ltr" className="customer-code">
                #{customer.id}
              </bdi>
              <strong dir="auto">{customer.name}</strong>
              {customer.phone && (
                <bdi dir="ltr" className="picker-phone">
                  {englishDigits(customer.phone)}
                </bdi>
              )}
              {customer.id === selected?.id && (
                <Check size={16} aria-label={bi("Current customer", "العميل الحالي")} />
              )}
            </button>
          ))}
        </div>
        {error ? (
          <p role="alert" className="inline-error">
            {error}
          </p>
        ) : loading ? (
          <p role="status">{bi("Searching…", "جارٍ البحث…")}</p>
        ) : !rows.length ? (
          <p role="status">
            {term
              ? bi("No matching customer", "لا يوجد عميل مطابق")
              : bi("Add customers from Customers.", "أضف العملاء من تابة العملاء.")}
          </p>
        ) : (
          more && (
            <button
              className="picker-more"
              type="button"
              onClick={() => {
                setLoading(true);
                setAfter(rows[rows.length - 1].id);
              }}
            >
              {bi("More customers", "عرض المزيد")}
            </button>
          )
        )}
      </Modal>
    </div>
  );
}
