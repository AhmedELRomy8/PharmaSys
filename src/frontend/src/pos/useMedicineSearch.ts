import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent as InputKeyEvent } from "react";
import { listMedicines } from "../api";
import { packageBarcode } from "../barcodes";
import { t } from "../i18n";
import { cashName } from "../posCart";
import type { Medicine } from "../types";

interface SearchOptions {
  busy: boolean;
  revision: number;
  setAlert: (message: string) => void;
  problem: (message: string) => void;
  addCash: () => void;
  addToCart: (medicine: Medicine, clearSearch?: boolean) => void;
}

export function useMedicineSearch({ busy, revision, setAlert, problem, addCash, addToCart }: SearchOptions) {
  const [catalog, setCatalog] = useState<{ query: string; items: Medicine[] } | null>(null);
  const [highlight, setHighlight] = useState(0);
  const resultsList = useRef<HTMLDivElement>(null);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [pendingScans, setPendingScans] = useState(0);
  const searching = !!search.trim();
  const cashQuery = search.trim().toLowerCase();
  const cashMatch =
    cashQuery.length >= 2 && [cashName, "كاش منى", "cash money"].some((s) => s.startsWith(cashQuery));
  // Ignore a previous query immediately, even before the debounce effect runs.
  const visibleMedicines = catalog?.query === search ? catalog.items : [];
  const resultCount = visibleMedicines.length + Number(cashMatch);
  const highlighted = Math.min(highlight, resultCount - 1);

  useEffect(() => {
    setCatalog(null);
    setHighlight(0);
    if (!search.trim()) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    const timer = window.setTimeout(() => {
      listMedicines(packageBarcode(search), 8, controller.signal)
        .then((items) => {
          if (!controller.signal.aborted) setCatalog({ query: search, items });
        })
        .catch((e) => {
          if (!controller.signal.aborted) setAlert(String(e));
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 140);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [search, revision, setAlert]);

  useEffect(() => {
    const list = resultsList.current;
    if (!list || highlighted < 0) return;
    if (highlighted === 0) list.scrollTop = 0;
    else list.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [highlighted, catalog]);

  function navigateResults(event: InputKeyEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === "Enter" && event.repeat) event.preventDefault();
    if (!searching || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) return;
    event.preventDefault();
    const last = catalog?.query === search ? Math.max(0, resultCount - 1) : 7 + Number(cashMatch);
    setHighlight((current) => Math.max(0, Math.min(last, current + (event.key === "ArrowDown" ? 1 : -1))));
  }
  const searchProps = {
    role: "combobox",
    "aria-autocomplete": "list" as const,
    "aria-controls": searching ? "pos-results" : undefined,
    "aria-expanded": searching,
    "aria-activedescendant": highlighted >= 0 ? "pos-option-" + highlighted : undefined,
    onKeyDown: navigateResults,
  };

  async function scanOrSearch(event: FormEvent) {
    event.preventDefault();
    const query = packageBarcode(search);
    if (!query || busy) return;
    if (cashMatch && highlight === 0) {
      addCash();
      return;
    }
    const index = Math.max(0, highlight - Number(cashMatch));
    // Use exactly the highlighted row. A fast barcode scanner may submit before
    // suggestions arrive, so resolve that query separately without clearing later scans.
    if (catalog?.query === search && visibleMedicines.length) {
      addToCart(visibleMedicines[Math.min(index, visibleMedicines.length - 1)]);
      return;
    }
    setPendingScans((n) => n + 1);
    setSearch("");
    try {
      const matches = await listMedicines(query, 8);
      if (matches.length) addToCart(matches[Math.min(index, matches.length - 1)], false);
      else problem(t("No medicine found. Check the barcode or try another name."));
    } catch (e) {
      problem(String(e));
    } finally {
      setPendingScans((n) => n - 1);
    }
  }

  return {
    search, setSearch, searching, searchProps, scanOrSearch, pendingScans,
    results: { resultsList, visibleMedicines, highlighted, loading, cashMatch },
  };
}
