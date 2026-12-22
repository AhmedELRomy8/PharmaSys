import { englishDigits } from "../digits";
import { useEffect, useId, useRef, useState } from "react";
import { Plus, ScanBarcode } from "lucide-react";
import { listMedicines } from "../api";
import { packageBarcode } from "../barcodes";
import { bi } from "../preferences";
import type { Medicine } from "../types";
import { currency as formatCurrency } from "./OperationsUI";

export function PurchaseItemSearch({ add, disabled }: { add: (m: Medicine) => void; disabled: boolean }) {
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<Medicine[]>([]);
  const [index, setIndex] = useState(0);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const pending = useRef<AbortController | null>(null);
  const listId = useId();
  function close() {
    pending.current?.abort();
    setOpen(false);
    setLoading(false);
    setRows([]);
    setIndex(0);
    setError("");
  }
  function pick(m: Medicine) {
    if (disabled) return;
    close();
    setQuery("");
    add(m);
  }
  async function lookup(text: string, submit: boolean) {
    pending.current?.abort();
    const c = new AbortController();
    pending.current = c;
    const term = packageBarcode(text.trim());
    setOpen(true);
    setLoading(true);
    setError("");
    try {
      const result = await listMedicines(term, 8, c.signal);
      if (c.signal.aborted) return;
      const exact = term && result.find((m) => m.barcode === term);
      if (submit && (exact || (term && result.length === 1))) {
        pick(exact || result[0]);
        return;
      }
      setRows(result);
      setIndex(0);
    } catch (e) {
      if (!c.signal.aborted) setError(String(e));
    } finally {
      if (!c.signal.aborted) setLoading(false);
    }
  }
  useEffect(() => {
    if (!query.trim()) return;
    const timer = window.setTimeout(() => {
      if (!pending.current && search.current === document.activeElement) void lookup(query, false);
    }, 140);
    return () => window.clearTimeout(timer);
  }, [query]);
  useEffect(() => {
    const focus = (e: KeyboardEvent) => {
      if (e.key === "F2" && !document.querySelector("dialog[open]")) {
        e.preventDefault();
        search.current?.focus();
        search.current?.select();
      }
    };
    window.addEventListener("keydown", focus);
    return () => {
      pending.current?.abort();
      window.removeEventListener("keydown", focus);
    };
  }, []);
  function choose() {
    if (open && rows.length)
      pick(rows.find((m) => m.barcode === packageBarcode(query.trim())) ?? rows[index]);
    else {
      search.current?.focus();
      void lookup(query, true);
    }
  }
  const label = bi("Search by name or scan a barcode", "ابحث باسم الصنف أو امسح الباركود");
  return (
    <div
      className="ops-lookup"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) close();
      }}
    >
      <div className="ops-search">
        <label className="ops-searchbox">
          <ScanBarcode size={20} />
          <input
            type="search"
            role="combobox"
            aria-label={label}
            placeholder={label}
            autoComplete="off"
            maxLength={120}
            aria-expanded={open}
            aria-controls={listId}
            aria-autocomplete="list"
            disabled={disabled}
            ref={search}
            aria-activedescendant={open && rows[index] ? listId + "-" + index : undefined}
            value={query}
            onChange={(e) => {
              close();
              pending.current = null;
              setQuery(englishDigits(e.target.value));
            }}
            onFocus={() => {
              if (query.trim()) void lookup(query, false);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                choose();
              }
              if (e.key === "Escape") {
                e.preventDefault();
                close();
              }
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                if (!rows.length) {
                  void lookup(query, false);
                  return;
                }
                const next = (index + (e.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length;
                setIndex(next);
                document.getElementById(listId + "-" + next)?.scrollIntoView({ block: "nearest" });
              }
            }}
          />
          <kbd>F2</kbd>
        </label>
        <button type="button" disabled={disabled} className="button ops-add" onClick={choose}>
          <Plus size={18} />
          {bi("Add item", "إضافة صنف")}
        </button>
      </div>
      {open && (
        <div className="ops-results" id={listId} role="listbox" aria-label={bi("Products", "الأصناف")}>
          {loading || error || !rows.length ? (
            <p role="status">
              {error ||
                (loading ? bi("Searching…", "جارٍ البحث…") : bi("No matching products", "لا يوجد صنف مطابق"))}
            </p>
          ) : (
            rows.map((m, i) => (
              <button
                type="button"
                id={listId + "-" + i}
                role="option"
                aria-selected={index === i}
                key={m.id}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(m)}
              >
                <span>
                  <bdi>{m.name}</bdi>
                  <small>
                    <bdi>{m.barcode}</bdi> · {m.manufacturer}
                  </small>
                </span>
                <bdi>{formatCurrency(Number(m.unit_price))}</bdi>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
