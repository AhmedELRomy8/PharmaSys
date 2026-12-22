import {
  Activity,
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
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
import { checkoutSettings } from "../api";
import type { Customer } from "../components/CustomerAccounts";
import { CartProduct } from "../components/CartProduct";
import { Modal } from "../components/OperationsUI";
import { PaymentPanel } from "../components/PaymentPanel";
import { POSAlternatives } from "../components/POSAlternatives";
import { SaleReceipt } from "../components/ThermalReceipt";
import { englishDigits } from "../digits";
import { formatCurrency } from "../format";
import { t } from "../i18n";
import { reservedPieces, stockPieces } from "../packageUnits";
import { cashLine, lineKey, putUnit, unitsFor, type CartLine } from "../posCart";
import { bi, prefs } from "../preferences";
import type { Medicine, Sale, SaleUnit, User } from "../types";

import { useMedicineSearch } from "../pos/useMedicineSearch";
import { useSaleShortcuts } from "../pos/useSaleShortcuts";
import { MedicineResults } from "../pos/MedicineResults";
import { isExpired } from "../pos/saleRules";

const ReturnsPage = lazy(() => import("./ReturnsPage").then((m) => ({ default: m.ReturnsPage })));

export function PointOfSalePage({ user }: { user: User }) {
  const [returnsOpen, setReturnsOpen] = useState(false);
  const [returnBusy, setReturnBusy] = useState(false);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [selection, setSelection] = useState<string | null>(null);
  const [newLine, setNewLine] = useState(false);
  const [alternativeSource, setAlternativeSource] = useState<Medicine | null>(null);
  const [taxRate, setTaxRate] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const [alert, setAlert] = useState("");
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
  const { search, setSearch, searching, pendingScans, scanOrSearch, searchProps, results } =
    useMedicineSearch({ busy, revision, setAlert, problem, addCash, addToCart });
  const frozen = busy || pendingScans > 0;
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
  useSaleShortcuts({
    showReturns, blocked: frozen || !!alternativeSource || preview || printing,
    newLine, searching, selection, cart, scannerInput, newLineInput,
    setNewLine, setAlert, setSearch, setMessage, setSelection, problem, focusScanner, switchUnit, changeQuantity,
  });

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
              <MedicineResults
                results={results}
                cart={cart}
                frozen={frozen}
                addCash={addCash}
                addToCart={addToCart}
                setAlternativeSource={setAlternativeSource}
              />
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
