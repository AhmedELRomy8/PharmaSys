import {
  Activity,
  lazy,
  Suspense,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as InputKeyEvent,
} from "react";
import {
  AlertTriangle,
  Barcode,
  CheckCircle2,
  Plus,
  Printer,
  RefreshCw,
  Search,
  ShoppingCart,
  Undo2,
  X,
} from "lucide-react";
import { checkoutSettings, listMedicines } from "../api";
import { packageBarcode } from "../barcodes";
import type { Customer } from "../components/CustomerAccounts";
import { CartProduct } from "../components/CartProduct";
import { Modal, today } from "../components/OperationsUI";
import { PaymentPanel } from "../components/PaymentPanel";
import { POSAlternatives } from "../components/POSAlternatives";
import { SaleReceipt } from "../components/ThermalReceipt";
import { englishDigits } from "../digits";
import { formatCurrency } from "../format";
import { t } from "../i18n";
import { balanceText, reservedPieces, stockPieces } from "../packageUnits";
import { cashLine, cashName, lineKey, putUnit, unitKeys, unitsFor, type CartLine } from "../posCart";
import { bi, prefs } from "../preferences";
import type { Medicine, Sale, SaleUnit, User } from "../types";

const ReturnsPage = lazy(() => import("./ReturnsPage").then((m) => ({ default: m.ReturnsPage })));

export function PointOfSalePage({ user }: { user: User }) {
  const [returnsOpen, setReturnsOpen] = useState(false);
  const [returnBusy, setReturnBusy] = useState(false);
  const [catalog, setCatalog] = useState<{ query: string; items: Medicine[] } | null>(null);
  const [highlight, setHighlight] = useState(0);
  const resultsList = useRef<HTMLDivElement>(null);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [selection, setSelection] = useState<string | null>(null);
  const [newLine, setNewLine] = useState(false);
  const [alternativeSource, setAlternativeSource] = useState<Medicine | null>(null);
  const [taxRate, setTaxRate] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [message, setMessage] = useState("");
  const [alert, setAlert] = useState("");
  const [loading, setLoading] = useState(false);
  const [pendingScans, setPendingScans] = useState(0);
  const [receipt, setReceipt] = useState<Sale | null>(null);
  const [preview, setPreview] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const scannerInput = useRef<HTMLInputElement>(null);
  const cartList = useRef<HTMLDivElement>(null);
  const newLineInput = useRef<HTMLInputElement>(null);
  const cashSequence = useRef(0);
  const cartRef = useRef<CartLine[]>([]);
  const frozen = busy || pendingScans > 0;
  const searching = !!search.trim();
  const cashQuery = search.trim().toLowerCase();
  const cashMatch =
    cashQuery.length >= 2 && [cashName, "كاش منى", "cash money"].some((s) => s.startsWith(cashQuery));
  // Ignore a previous query immediately, even before the debounce effect runs.
  const visibleMedicines = catalog?.query === search ? catalog.items : [];
  const resultCount = visibleMedicines.length + Number(cashMatch);
  const highlighted = Math.min(highlight, resultCount - 1);
  const focusScanner = () =>
    requestAnimationFrame(() => (newLineInput.current ?? scannerInput.current)?.focus());

  function changeCart(next: CartLine[]) {
    cartRef.current = next;
    setCart(next);
  }

  useEffect(() => {
    const list = cartList.current;
    if (!list) return;
    if (newLine && !selection) {
      list.scrollTop = list.scrollHeight;
      return;
    }
    if (!selection) return;
    list.querySelector<HTMLElement>(`[data-cart-key="${selection}"]`)?.scrollIntoView({ block: "nearest" });
  }, [cart, selection, newLine]);

  function loadSettings() {
    checkoutSettings()
      .then((settings) => setTaxRate(settings.tax_rate_percent))
      .catch((e) => setAlert(String(e)));
  }
  useEffect(() => {
    loadSettings();
    scannerInput.current?.focus();
  }, []);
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
  }, [search, revision]);

  function problem(text: string) {
    setAlert(text);
    setMessage("");
  }

  function addCash() {
    if (frozen) return;
    const line = cashLine(++cashSequence.current);
    setNewLine(false);
    setSearch("");
    setAlert("");
    setMessage("");
    setSelection(lineKey(line));
    changeCart([...cartRef.current, line]);
  }

  function addToCart(medicine: Medicine, clearSearch = true) {
    const current = cartRef.current;
    if (stockPieces(medicine) - reservedPieces(current, medicine.id) <= 0 || isExpired(medicine)) {
      setAlternativeSource(medicine);
      return;
    }
    if (!medicine.expiry_date || medicine.unit_price <= 0) {
      problem(
        bi(
          "Enter the selling price and batch expiry in Inventory.",
          "سجّل سعر البيع وصلاحية التشغيلة في المخزون.",
        ),
      );
      return;
    }
    const options = unitsFor(current, medicine).filter((option) => option.enabled);
    // If the last pack is already open, allow selling strips and loose pieces together.
    const unit =
      options.find(
        (option) =>
          option.kind === "pack" || !current.some((l) => l.id === medicine.id && l.saleUnit === option.kind),
      ) ?? options[0];
    if (!unit) {
      problem(bi("No more units available.", "لا توجد وحدات إضافية متاحة."));
      return;
    }
    setSelection(medicine.id + "-" + unit.kind);
    setNewLine(false);
    changeCart(putUnit(current, medicine, unit.kind));
    setAlert("");
    setMessage("");
    if (clearSearch) setSearch("");
    focusScanner();
  }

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

  function changeQuantity(line: CartLine, next: number) {
    const max =
      line.saleUnit === "cash" ? 999 : unitsFor(cart, line, line).find((u) => u.kind === line.saleUnit)!.max;
    if (next > max || next < 0 || !Number.isInteger(next)) {
      problem(bi("Maximum quantity for this unit", "أقصى كمية للوحدة دي") + " · " + max);
      return;
    }
    setAlert("");
    const result =
      next === 0
        ? cart.filter((l) => l !== line)
        : cart.map((l) => (l === line ? { ...l, quantity: next } : l));
    if (!result.length) clearSale();
    else {
      if (next === 0 && selection === lineKey(line)) {
        setSelection(lineKey(result[Math.min(cart.indexOf(line), result.length - 1)]));
      }
      changeCart(result);
    }
  }

  function switchUnit(line: CartLine, kind: SaleUnit) {
    if (line.saleUnit === "cash") {
      problem(bi("This item has a manual price only.", "كاش مني سعره يدوي ومفيهوش تقسيم عبوة."));
      return;
    }
    setAlert("");
    if (kind === line.saleUnit) return;
    const next = putUnit(cart, line, kind, line);
    if (next === cart) {
      problem(
        bi(
          "Unit unavailable. Check the stock or purchase invoice.",
          "الوحدة غير متاحة. راجع الرصيد أو فاتورة الشراء.",
        ),
      );
      return;
    }
    setSelection(line.id + "-" + kind);
    changeCart(next);
  }

  function clearSale() {
    setCustomer(null);
    changeCart([]);
    setSelection(null);
    setNewLine(false);
    setSearch("");
    setAlert("");
    setMessage("");
    setRevision((n) => n + 1);
    focusScanner();
  }

  function complete(sale: Sale) {
    clearSale();
    setReceipt(sale);
    setPrinting(prefs.autoPrintReceipt);
    setMessage(
      bi("Sale completed", "تم البيع") +
        " · " +
        sale.invoice_number +
        " · " +
        formatCurrency(sale.total) +
        (sale.payment_method === "CREDIT"
          ? " · " + bi("On account", "على الحساب") + " " + formatCurrency(sale.total - sale.amount_received)
          : "") +
        (sale.change_due > 0 ? " · " + bi("Change", "الباقي") + " " + formatCurrency(sale.change_due) : ""),
    );
  }

  const showReturns = returnsOpen && user.permissions.includes("sale_returns");
  const handleShortcut = useEffectEvent((event: KeyboardEvent) => {
    if (
      showReturns ||
      event.defaultPrevented ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      event.isComposing
    )
      return;
    const key = event.key;
    const unit = unitKeys[key];
    if (!unit && !["F1", "F12", "Escape", "ArrowUp", "ArrowDown", "+", "-", "Delete"].includes(key)) return;
    if (event.shiftKey && key !== "+") return;
    if (unit || key === "F1" || key === "F12") event.preventDefault();
    if (
      frozen ||
      alternativeSource ||
      preview ||
      printing ||
      document.querySelector("dialog[open],.modal-backdrop") ||
      event.repeat
    )
      return;
    if (key === "F1" || key === "F12") {
      const inline = key === "F12";
      setNewLine(inline);
      setAlert("");
      if (inline) {
        if (!newLine) setSearch("");
        setSelection(null);
        setMessage("");
      }
      requestAnimationFrame(() => {
        const field = inline ? newLineInput.current : scannerInput.current;
        field?.focus();
        field?.select();
      });
      return;
    }
    const index = cart.findIndex((line) => lineKey(line) === selection);
    const selected = cart[index];
    if (unit) {
      if (selected) switchUnit(selected, unit);
      else problem(bi("Select a product first.", "اختار صنف من الفاتورة الأول."));
      return;
    }
    const target = event.target;
    const scanner = target === scannerInput.current || target === newLineInput.current;
    if (
      !scanner &&
      target instanceof HTMLElement &&
      target.closest("input,textarea,select,[contenteditable=true]")
    )
      return;
    if (key === "Escape") {
      setNewLine(false);
      setSearch("");
      setSelection(null);
      setAlert("");
      focusScanner();
      return;
    }
    if (!cart.length || searching || newLine) return;
    if (key === "ArrowUp" || key === "ArrowDown") {
      event.preventDefault();
      const next =
        key === "ArrowUp"
          ? index < 0
            ? cart.length - 1
            : Math.max(0, index - 1)
          : Math.min(cart.length - 1, index + 1);
      setSelection(lineKey(cart[next]));
      setAlert("");
    } else if (selected && ["+", "-", "Delete"].includes(key)) {
      event.preventDefault();
      changeQuantity(
        selected,
        key === "Delete" ? 0 : Math.max(1, selected.quantity + (key === "+" ? 1 : -1)),
      );
    }
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => handleShortcut(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  return (
    <div className="pos-page page-stack" data-registered={!!customer && !showReturns}>
      <h1 className="visually-hidden">{t("Point of sale")}</h1>
      <nav className="purchase-tabs pos-tabs" aria-label={t("Point of sale")}>
        <button
          type="button"
          aria-pressed={!showReturns}
          disabled={returnBusy}
          onClick={() => {
            setReturnsOpen(false);
            focusScanner();
          }}
        >
          <ShoppingCart size={17} />
          {bi("Sale", "البيع")}
        </button>
        {user.permissions.includes("sale_returns") && (
          <button
            type="button"
            aria-pressed={showReturns}
            disabled={frozen || printing}
            onClick={() => setReturnsOpen(true)}
          >
            <Undo2 size={17} />
            {bi("Sales returns", "مرتجعات البيع")}
          </button>
        )}
        {customer && !showReturns && (
          <span role="status" className="pos-registered">
            <CheckCircle2 size={16} />
            {bi("Registered customer", "عميل مسجّل")} <bdi dir="ltr">#{customer.id}</bdi>
          </span>
        )}
        {receipt && !showReturns && (
          <button
            type="button"
            className="ops-refresh"
            disabled={busy || printing}
            onClick={() => setPreview(true)}
          >
            <Printer size={16} />
            {printing ? bi("Printing…", "جارٍ الطباعة…") : bi("Last receipt", "آخر إيصال")}
          </button>
        )}
      </nav>
      {showReturns && (
        <Suspense fallback={<p role="status">{bi("Loading…", "جارٍ التحميل…")}</p>}>
          <ReturnsPage kind="sales" onBusyChange={setReturnBusy} />
        </Suspense>
      )}
      <Activity mode={showReturns ? "hidden" : "visible"}>
        <div className="pos-layout">
          <section className="pos-catalog" aria-label={t("Medicine catalog")} inert={busy}>
            <form className="pos-search" onSubmit={scanOrSearch}>
              <span className="pos-search-icon">
                <Barcode size={20} />
              </span>
              <label htmlFor="pos-search-input" className="visually-hidden">
                {t("Scan barcode or search by medicine")}
              </label>
              <input
                id="pos-search-input"
                ref={scannerInput}
                {...(!newLine && searchProps)}
                aria-keyshortcuts="F1"
                value={newLine ? "" : search}
                onFocus={() => setNewLine(false)}
                onChange={(e) => {
                  setSearch(englishDigits(e.target.value));
                  setAlert("");
                  setMessage("");
                }}
                placeholder={t("Scan barcode or search by medicine name…")}
                autoComplete="off"
              />
              {searching && !newLine ? (
                <button
                  className="icon-button"
                  type="button"
                  aria-label={bi("Clear search", "مسح البحث")}
                  onClick={() => {
                    setSearch("");
                    focusScanner();
                  }}
                >
                  <X size={16} />
                </button>
              ) : (
                <kbd>{t("Enter")}</kbd>
              )}
              <button
                className="button button-quiet search-submit"
                type="submit"
                aria-label={searching ? bi("Choose result", "اختيار النتيجة") : t("Search medicines")}
              >
                <Search size={17} />
                <span>{searching ? bi("Select", "اختيار") : bi("Find", "بحث")}</span>
              </button>
            </form>
            {(alert || message) && (
              <div
                className={"pos-alert " + (alert ? "pos-alert-error" : "pos-alert-success")}
                role={alert ? "alert" : "status"}
              >
                {alert ? <AlertTriangle size={17} /> : <CheckCircle2 size={17} />}
                <span dir="auto">{alert || message}</span>
                <button
                  type="button"
                  aria-label={t("Dismiss alert")}
                  onClick={() => {
                    setAlert("");
                    setMessage("");
                  }}
                >
                  <X size={16} />
                </button>
              </div>
            )}
            {taxRate === null && (
              <button className="button button-secondary" onClick={loadSettings}>
                <RefreshCw size={15} />
                {bi("Reload tax settings", "إعادة تحميل إعدادات الضريبة")}
              </button>
            )}
            {searching && (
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
            )}
            {(!searching || !!cart.length || newLine) && (
              <section className="sale-lines-panel" aria-label={t("Current sale")}>
                <div className="cart-panel-heading">
                  <h2>
                    {t("Current sale")} <span className="cart-count">{cart.length}</span>
                  </h2>
                  <button
                    className="cart-clear"
                    type="button"
                    disabled={!cart.length || frozen}
                    onClick={clearSale}
                  >
                    {t("Clear")}
                  </button>
                </div>
                {cart.length ? (
                  <div className="pos-items" ref={cartList}>
                    <div className="pos-line pos-columns" aria-hidden="true">
                      <span>{bi("Product", "الصنف")}</span>
                      <span>{bi("Unit", "الوحدة")}</span>
                      <span>{bi("Unit price", "سعر الوحدة")}</span>
                      <span>{bi("Quantity", "الكمية")}</span>
                      <span>{bi("Total", "الإجمالي")}</span>
                      <span />
                    </div>
                    {cart.map((line) => (
                      <CartProduct
                        key={lineKey(line)}
                        line={line}
                        selected={selection === lineKey(line)}
                        onSelect={() => setSelection(lineKey(line))}
                        onPrice={(price) =>
                          changeCart(cart.map((l) => (l === line ? { ...l, salePrice: price } : l)))
                        }
                        onNext={focusScanner}
                        cart={cart}
                        locked={frozen}
                        onQuantity={(next) => changeQuantity(line, next)}
                        onUnit={(kind) => switchUnit(line, kind)}
                      />
                    ))}
                  </div>
                ) : (
                  !newLine && (
                    <div className="cart-empty">
                      <span className="cart-empty-icon">
                        <ShoppingCart size={23} />
                      </span>
                      <strong>{bi("Start a sale", "ابدأ فاتورة بيع")}</strong>
                      <span>
                        {bi(
                          "Scan a barcode or search by name, then choose the unit in the row.",
                          "امسح الباركود أو ابحث بالاسم، واختار وحدة البيع من سطر الصنف.",
                        )}
                      </span>
                    </div>
                  )
                )}
                {newLine && (
                  <form className="pos-search pos-new-line" onSubmit={scanOrSearch}>
                    <Plus size={18} />
                    <input
                      ref={newLineInput}
                      {...searchProps}
                      autoFocus
                      aria-label={bi("Add another product", "إضافة صنف تاني")}
                      aria-keyshortcuts="F12"
                      placeholder={bi(
                        "Scan a barcode or enter a product name",
                        "امسح الباركود أو اكتب اسم الصنف",
                      )}
                      value={search}
                      autoComplete="off"
                      onChange={(e) => {
                        setSearch(englishDigits(e.target.value));
                        setAlert("");
                      }}
                    />
                    <button
                      type="submit"
                      className="button button-small button-secondary"
                      disabled={!searching || frozen}
                    >
                      {t("Add")}
                    </button>
                    <button
                      type="button"
                      aria-label={t("Cancel")}
                      className="icon-button"
                      onClick={() => {
                        setSearch("");
                        setNewLine(false);
                        focusScanner();
                      }}
                    >
                      <X size={16} />
                    </button>
                  </form>
                )}
              </section>
            )}
          </section>
          <aside className="pos-pay-area" inert={busy}>
            <PaymentPanel
              key={revision}
              customer={customer}
              setCustomer={setCustomer}
              focusScanner={focusScanner}
              cart={cart}
              user={user}
              taxRate={taxRate}
              busy={busy}
              setBusy={setBusy}
              blocked={searching || printing || !!alternativeSource || preview || pendingScans > 0}
              onComplete={complete}
            />
          </aside>
        </div>
        {alternativeSource && (
          <POSAlternatives
            key={alternativeSource.id}
            source={alternativeSource}
            cart={cart}
            onClose={() => {
              setAlternativeSource(null);
              focusScanner();
            }}
            onAdd={(item) => {
              setAlternativeSource(null);
              addToCart(item);
            }}
          />
        )}
        {receipt && preview && (
          <Modal
            title={bi("Receipt", "إيصال البيع") + " · " + receipt.invoice_number}
            close={() => {
              setPreview(false);
              focusScanner();
            }}
          >
            <SaleReceipt sale={receipt} operator={user.full_name} language={prefs.receiptLanguage} />
          </Modal>
        )}
        {receipt && printing && (
          <div hidden>
            <SaleReceipt
              key={receipt.id}
              sale={receipt}
              operator={user.full_name}
              language={prefs.receiptLanguage}
              onAutoPrintDone={(failed) => {
                setPrinting(false);
                if (failed)
                  problem(
                    bi(
                      "Sale saved. Print again from Last receipt.",
                      "اتسجّل البيع. الطباعة فشلت، جرّب من آخر إيصال.",
                    ),
                  );
              }}
            />
          </div>
        )}
      </Activity>
    </div>
  );
}

function isExpired(medicine: Medicine) {
  return !!medicine.expiry_date && medicine.expiry_date <= today();
}
