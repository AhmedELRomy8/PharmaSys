import { englishDigits } from "../digits";
import { lazy, Suspense } from "react";
const ReturnsPage = lazy(() => import("./ReturnsPage").then(m => ({default:m.ReturnsPage})));
import { ReceiptLanguageSelect, type ReceiptLanguage } from "../components/ReceiptLanguageSelect";
import { balanceText, packSize, reservedPieces, sellingUnits, stockPieces, unitLabel } from "../packageUnits";
import { SellingUnitPicker } from "../components/SellingUnitPicker";
import type { SaleUnit } from "../types";
import { SaleReceipt } from "../components/ThermalReceipt";
import { POSAlternatives } from "../components/POSAlternatives";
import type { Customer } from "../components/CustomerAccounts";
const CustomerAccounts = lazy(() => import("../components/CustomerAccounts").then(m=>({default:m.CustomerAccounts})));
import { bi, prefs } from "../preferences";
import { t } from "../i18n";
import { packageBarcode } from "../barcodes";
import {
  AlertTriangle,
  ArrowRight,
  Barcode,
  CheckCircle2,
  CreditCard,
  Minus,
  Plus,
  Search,
  ShieldCheck,
  ShoppingCart,
  Trash2,
  UserRound,
  Wallet,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { checkoutSettings, createSale, listMedicines } from "../api";
import { formatCurrency } from "../format";
import type { Medicine, Sale, User } from "../types";

interface PointOfSalePageProps {
  user: User;
}

interface CartLine extends Medicine {
  saleUnit: SaleUnit;
  factor: number;
  label: string;
  quantity: number;
}

type PaymentMethod = "CASH" | "CARD" | "CREDIT";

export function PointOfSalePage({ user }: PointOfSalePageProps) {
  const [returnsOpen, setReturnsOpen] = useState(false);
  const [visibleMedicines, setCatalog] = useState<Medicine[]>([]);
  const [catalogRevision, setCatalogRevision] = useState(0);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [unitSource, setUnitSource] = useState<Medicine | null>(null);
  const [alternativeSource, setAlternativeSource] = useState<Medicine | null>(null);
  const [taxRate, setTaxRate] = useState(0);
  const [search, setSearch] = useState("");
  const [message, setMessage] = useState("");
  const [alert, setAlert] = useState("");
  const [loading, setLoading] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [receiptLanguage, setReceiptLanguage] = useState(prefs.receiptLanguage);
  const [receipt, setReceipt] = useState<Sale | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("CASH");
  const [amountReceived, setAmountReceived] = useState("");
  const [discount, setDiscount] = useState("");
  const [customer, setCustomer] = useState<Customer|null>(null);
  const [accountsOpen, setAccountsOpen] = useState(false);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const scannerInput = useRef<HTMLInputElement>(null);
  const checkoutAttempt = useRef({signature:"", key:""});
  const cartList = useRef<HTMLDivElement>(null);
  const scannedLine = useRef<string | null>(null);

  useEffect(() => {
    const list = cartList.current;
    if (!list || scannedLine.current === null) return;
    const line = list.querySelector<HTMLElement>(`[data-cart-key="${scannedLine.current}"]`);
    if (!line) return;
    const bounds = list.getBoundingClientRect();
    const visibleTop = bounds.top + (list.querySelector<HTMLElement>(".cart-column-headings")?.offsetHeight ?? 0);
    const item = line.getBoundingClientRect();
    if (item.bottom > bounds.bottom) list.scrollTop += item.bottom - bounds.bottom;
    else if (item.top < visibleTop) list.scrollTop -= visibleTop - item.top;
    scannedLine.current = null;
  }, [cart, search]);

  useEffect(() => {
    checkoutSettings().then(settings=>setTaxRate(settings.tax_rate_percent)).catch(e=>setAlert(String(e)));
  }, []);
  useEffect(() => {
    setCatalog([]);
    if (!search.trim()) { setLoading(false); return; }
    const controller = new AbortController();
    setLoading(true);
    const timer = window.setTimeout(() => {
      listMedicines(packageBarcode(search), 8, controller.signal)
        .then(items=>{if (!controller.signal.aborted) setCatalog(items);})
        .catch(e=>{if (!controller.signal.aborted) {setCatalog([]);setAlert(String(e));}})
        .finally(()=>{if (!controller.signal.aborted) setLoading(false);});
    }, search ? 140 : 0);
    return () => {window.clearTimeout(timer);controller.abort();};
  }, [search,catalogRevision]);

  useEffect(() => {
    scannerInput.current?.focus();
  }, []);

  const subtotal = useMemo(
    () => money(cart.reduce((sum, item) => sum + item.unit_price * item.quantity, 0)),
    [cart],
  );
  const discountAmount = money(Math.min(Math.max(Number(discount) || 0, 0), subtotal));
  const taxAmount = money((subtotal - discountAmount) * taxRate / 100);
  const amountDue = money(Math.max(0, subtotal - discountAmount + taxAmount));
  function addToCart(medicine: Medicine, clearSearch = true, chosen?: SaleUnit) {
    setAlert("");
    setMessage("");
    const available = stockPieces(medicine) - reservedPieces(cart, medicine.id);
    if (available <= 0 || isExpired(medicine.expiry_date)) { setAlternativeSource(medicine); return; }
    if (!medicine.expiry_date || medicine.unit_price <= 0) {
      setAlert(bi("Enter the selling price and batch expiry in Inventory.", "سجّل سعر البيع وصلاحية التشغيلة في المخزون."));
      return;
    }
    const options = sellingUnits(medicine);
    if (options.length > 1 && !chosen) { setUnitSource(medicine); return; }
    const unit = options.find(u => u.kind === (chosen ?? "pack"));
    if (!unit || unit.price <= 0 || available < unit.factor) return;
    scannedLine.current = medicine.id + "-" + unit.kind;
    setCart(current => {
      if (stockPieces(medicine) - reservedPieces(current, medicine.id) < unit.factor) return current;
      const matches = (l: CartLine) => l.id === medicine.id && l.saleUnit === unit.kind;
      if (current.some(matches)) return current.map(l => matches(l) ? {...l, quantity:l.quantity + 1} : l);
      return [...current, {...medicine, saleUnit:unit.kind, factor:unit.factor, label:unit.label, unit_price:unit.price, quantity:1}];
    });
    setMessage(medicine.name + t(" added to the current sale."));
    if (clearSearch) setSearch("");
    requestAnimationFrame(()=>scannerInput.current?.focus());
  }

  async function scanOrSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = packageBarcode(search);
    if (!query) return;
    setSearch("");
    try {
      const matches = await listMedicines(query, 8);
      const exact=matches.find(m=>m.barcode.toLowerCase()===query.toLowerCase());
      if(exact || matches.length===1){addToCart(exact ?? matches[0],false);return;}
      if (!matches.length) setAlert(t("No medicine found. Check the barcode or try another name."));
      else {setSearch(current=>current || query);setMessage(t("Choose the matching medicine"));}
    } catch(e){setAlert(String(e));}
  }

  function changeQuantity(line: CartLine, next: number) {
    const free = stockPieces(line) - reservedPieces(cart, line.id);
    if ((next - line.quantity) * line.factor > free) {
      setAlert(bi("Insufficient stock for this unit.", "الرصيد مش كافي لوحدة البيع دي."));
      if (!free) setAlternativeSource(line);
      return;
    }
    setAlert("");
    const matches = (l: CartLine) => l.id === line.id && l.saleUnit === line.saleUnit;
    setCart(current => next <= 0 ? current.filter(l => !matches(l))
      : current.map(l => matches(l) ? {...l, quantity:next} : l));
  }

  function openCheckout() {
    if (!cart.length) return;
    setReceiptLanguage(prefs.receiptLanguage);
    setAmountReceived(paymentMethod === "CREDIT" ? "0" : amountDue.toFixed(2));
    setCheckoutOpen(true);
  }

  async function completeSale(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setAlert("");
    try {
      const lines = cart.map((line) => ({medicine_id:line.id, quantity:line.quantity, sale_unit:line.saleUnit, expected_price:line.unit_price, expected_unit_factor:line.factor, expected_pack_factor:packSize(line)}));
      const signature = JSON.stringify([customer?.id,lines,paymentMethod,amountReceived,discountAmount,customerName,customerPhone]);
      if(customer && checkoutAttempt.current.signature!==signature)checkoutAttempt.current={signature,key:crypto.randomUUID()};
      const sale = await createSale(
        lines,
        paymentMethod,
        paymentMethod === "CARD" ? amountDue : Number(amountReceived) || 0,
        user.role === "ADMIN" ? discountAmount : 0,
        customerName.trim(),
        customerPhone.trim(),
        customer?.id,
        customer ? checkoutAttempt.current.key : undefined,
      );
      checkoutAttempt.current.signature="";
      setReceipt(sale);
      setCustomer(null);
      setPaymentMethod("CASH");
      setCart([]);
      setDiscount("");
      setCustomerName("");
      setCustomerPhone("");
      setCheckoutOpen(false);
      setCatalogRevision(v=>v+1);
      setMessage(t("Sale ") + sale.invoice_number + t(" completed."));
    } catch (saleError) {
      setAlert(saleError instanceof Error ? saleError.message : t("Sale could not be completed."));
    } finally {
      setSubmitting(false);
    }
  }

  useEffect(() => {
    function handleShortcut(event: KeyboardEvent) {
      if (event.key === "F2" && !alternativeSource && !unitSource && !accountsOpen && !returnsOpen && cart.length && !checkoutOpen && !receipt) {
        event.preventDefault();
        openCheckout();
      }
      if (event.key === "Escape" && checkoutOpen) setCheckoutOpen(false);
    }
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, [amountDue, cart.length, checkoutOpen, receipt, returnsOpen, accountsOpen, alternativeSource, unitSource]);

  if (returnsOpen && user.permissions.includes("sale_returns")) return <Suspense fallback={<p role="status">{bi("Loading…","جارٍ التحميل…")}</p>}><ReturnsPage kind="sales" onBack={() => { setReturnsOpen(false); setCatalogRevision(n => n + 1); }} /></Suspense>;

  return (
    <div className="pos-page page-stack">
      <div className="page-heading pos-heading">
        <div>

          <h1>{t("Point of sale")}</h1>
          <p className="page-subtitle">{t("Scan a barcode or search the medicine catalog to get started.")}</p>
        </div>
        {user.permissions.includes("sale_returns") && <button className="button button-secondary" onClick={() => setReturnsOpen(true)}>{bi("Customer returns", "مرتجعات البيع")}</button>}
      </div>

      <div className="pos-scan-area">
          <form className="pos-search" onSubmit={scanOrSearch}>
            <span className="pos-search-icon"><Barcode size={20} /></span>
            <label htmlFor="pos-search-input" className="visually-hidden">{t("Scan barcode or search by medicine")}</label>
            <input
              id="pos-search-input"
              ref={scannerInput}
              value={search}
              onChange={(event) => { setSearch(englishDigits(event.target.value)); setAlert(""); setMessage(""); }}
              placeholder={t("Scan barcode or search by medicine name…")}
              autoComplete="off"
            />
            <kbd>{t("Enter")}</kbd>
            <button className="button button-primary search-submit" type="submit" aria-label={t("Search medicines")}><Search size={17} /><span>{t("Find medicine")}</span></button>
          </form>

          {alert && (
            <div className="pos-alert pos-alert-error" role="alert">
              <AlertTriangle size={17} />
              <span>{alert}</span>
              <button type="button" aria-label={t("Dismiss alert")} onClick={() => setAlert("")}><X size={16} /></button>
            </div>
          )}
          {message && !alert && (
            <div className="pos-alert pos-alert-success" role="status">
              <CheckCircle2 size={17} />
              <span>{message}</span>
            </div>
          )}
      </div>

      <div className="pos-layout">
        <section className="pos-catalog" aria-label={t("Medicine catalog")}>
          {search.trim() && <section className="sale-results" aria-label={t("Search results")}>
            <h2>{t("Search results")}</h2>
            {loading ? <p role="status">{t("Loading medicines…")}</p> : !visibleMedicines.length ?
              <p>{t("No matching medicine")}</p> : <>
                {visibleMedicines.map(medicine => (
                  <div className="sale-result" key={medicine.id}>
                    <div><strong>{medicine.name}</strong><small><bdi>{medicine.barcode}</bdi> · {stockPieces(medicine) <= 0
                      ? bi("Out of stock", "نفد من الكاونتر") : isExpired(medicine.expiry_date)
                        ? bi("Expired", "منتهي الصلاحية") : balanceText(medicine)}</small></div>
                    <b>{medicine.unit_price ? formatCurrency(medicine.unit_price) : "—"}</b>
                    {stockPieces(medicine) <= 0 || isExpired(medicine.expiry_date) ?
                      <button className="button button-small button-secondary" type="button" onClick={()=>setAlternativeSource(medicine)}>
                        {bi("View alternatives","عرض البدائل")}</button> :
                      <button className="button button-small button-secondary" type="button" disabled={!medicine.expiry_date || !medicine.unit_price}
                        onClick={() => addToCart(medicine)}>{t("Add")}</button>}
                  </div>
                ))}
              </>}
          </section>}

          {!search.trim() && <section className="sale-lines-panel" aria-label={t("Current sale")}>
          <div className="cart-panel-heading">
            <h2>{t("Current sale")} <span className="cart-count">{cart.length}</span></h2>
            <button
              className="cart-clear"
              type="button"
              disabled={!cart.length}
              onClick={() => { setCart([]); setDiscount(""); setAlert(""); }}
            >{t("Clear")} </button>
          </div>

          {cart.length ? (
            <div className="cart-lines" ref={cartList}>
              <div className="cart-column-headings" aria-hidden="true">
                <span>{bi("Product", "الصنف")}</span>
                <span>{bi("Unit price", "سعر الوحدة")}</span>
                <span>{bi("Quantity", "الكمية")}</span>
                <span>{bi("Line total", "إجمالي الصنف")}</span>
              </div>
              {cart.map((line) => (
                <article key={line.id + "-" + line.saleUnit} data-medicine-id={line.id} data-cart-key={line.id + "-" + line.saleUnit} className="cart-line">
                  <div className="cart-line-details">
                    <strong><bdi>{line.name}</bdi></strong>
                    <small><bdi>{[unitLabel(line.label), line.dosage].filter(Boolean).join(" · ")}</bdi></small>
                  </div>
                  <div className="cart-line-unit">
                    <span className="cart-field-label">{bi("Unit price", "سعر الوحدة")}</span>
                    <bdi>{formatCurrency(line.unit_price)}</bdi>
                  </div>
                  <div className="cart-line-quantity">
                    <span className="cart-field-label">{bi("Quantity", "الكمية")}</span>
                    <div className="quantity-control" role="group" aria-label={t("Quantity for ") + line.name}>
                      <button type="button" aria-label={t("Decrease ") + line.name + t(" quantity")} onClick={() => changeQuantity(line, line.quantity - 1)}><Minus size={16} /></button>
                      <span>{line.quantity}</span>
                      <button type="button" aria-label={t("Increase ") + line.name + t(" quantity")} onClick={() => changeQuantity(line, line.quantity + 1)}><Plus size={16} /></button>
                    </div>
                  </div>
                  <div className="cart-line-total">
                    <span className="cart-field-label">{bi("Line total", "إجمالي الصنف")}</span>
                    <strong><bdi>{formatCurrency(line.unit_price * line.quantity)}</bdi></strong>
                  </div>
                  <button className="icon-button cart-remove" type="button" aria-label={t("Remove ") + line.name} onClick={() => changeQuantity(line, 0)}><Trash2 size={17} /></button>
                </article>
              ))}
            </div>
          ) : (
            <div className="cart-empty">
              <span className="cart-empty-icon"><ShoppingCart size={23} /></span>
              <strong>{t("Your sale is ready")}</strong>
              <span>{t("Scan or select a medicine to add it to the cart.")}</span>
            </div>
          )}

          </section>}
        </section>
        <aside className="cart-panel" aria-label={bi("Payment summary", "ملخص الدفع")}>
          <div className="cart-panel-heading"><h2>{bi("Payment summary", "ملخص الدفع")}</h2></div>
          <button type="button" className="customer-strip customer-picker" onClick={()=>setAccountsOpen(true)}>
            <span className="customer-icon"><UserRound size={17} /></span>
            <span><strong>{customer?.name || t("Walk-in customer")}</strong><small>{bi("Choose customer or collect payment","اختيار عميل أو تحصيل حساب")}</small></span>
          </button>

          <div className="cart-summary">
            <div className="summary-row"><span>{t("Subtotal")}</span><strong>{formatCurrency(subtotal)}</strong></div>
            {user.role === "ADMIN" && (
              <label className="discount-row">
                <span>{t("Admin discount")}</span>
                <span className="discount-input"><span>{t("EGP")}</span><input aria-label={t("Admin discount in EGP")} type="number" min="0" max={subtotal} step="0.01" value={discount} onChange={(event) => setDiscount(event.target.value)} placeholder="0.00" /></span>
              </label>
            )}
            {taxRate > 0 && <div className="summary-row"><span>{t("Tax (")}{taxRate}%)</span><strong>{formatCurrency(taxAmount)}</strong></div>}
            <div className="summary-row summary-total"><span>{t("Total due")}</span><strong>{formatCurrency(amountDue)}</strong></div>
            <button type="button" className="button button-primary checkout-button" disabled={!cart.length} onClick={openCheckout}>
              <span>{t("Continue to payment")}</span><ArrowRight size={17} /><kbd>F2</kbd>
            </button>
          </div>
        </aside>
      </div>

      {accountsOpen && <Suspense fallback={<p role="status">{bi("Loading…","جارٍ التحميل…")}</p>}><CustomerAccounts selected={customer} onClose={()=>setAccountsOpen(false)} onChoose={c=>{
        setCustomer(c);setAccountsOpen(false);setCustomerName(c?.name??"");setCustomerPhone(c?.phone??"");if(!c)setPaymentMethod("CASH");
      }}/></Suspense>}
      {unitSource && <SellingUnitPicker medicine={unitSource} remaining={stockPieces(unitSource)-reservedPieces(cart,unitSource.id)}
        onClose={()=>{setUnitSource(null);requestAnimationFrame(()=>scannerInput.current?.focus());}}
        onChoose={unit=>{setUnitSource(null);addToCart(unitSource,true,unit);}}/>}
      {alternativeSource && <POSAlternatives key={alternativeSource.id} source={alternativeSource} cart={cart}
        onClose={()=>{setAlternativeSource(null);requestAnimationFrame(()=>scannerInput.current?.focus());}}
        onAdd={item=>{setAlternativeSource(null);addToCart(item);requestAnimationFrame(()=>scannerInput.current?.focus());}}/>}
      {checkoutOpen && (
        <div className="modal-backdrop" role="presentation" onMouseDown={() => setCheckoutOpen(false)}>
          <section className="modal-card checkout-modal" role="dialog" aria-modal="true" aria-labelledby="checkout-title" onMouseDown={(event) => event.stopPropagation()}>
            <div className="modal-heading">
              <div>
                <p className="eyebrow">{t("FINAL REVIEW")}</p>
                <h2 id="checkout-title">{t("Complete sale")}</h2>
                <p>{t("Confirm the amount and payment method.")}</p>
              </div>
              <button type="button" className="icon-button" aria-label={t("Close payment window")} onClick={() => setCheckoutOpen(false)}><X size={19} /></button>
            </div>
            <div className="checkout-summary-box">
              <span>{cart.reduce((count, line) => count + line.quantity, 0)} {t("item(s) in this sale")}</span>
              <strong>{formatCurrency(amountDue)}</strong>
            </div>
            <form className="checkout-form" onSubmit={completeSale}>
              <fieldset className="payment-methods">
                <legend>{t("Payment method")}</legend>
                <button type="button" className={paymentMethod === "CASH" ? "payment-option payment-option-active" : "payment-option"} aria-pressed={paymentMethod === "CASH"} onClick={() => {setPaymentMethod("CASH");setAmountReceived(amountDue.toFixed(2))}}>
                  <Wallet size={18} /><span><strong>{t("Cash")}</strong><small>{t("Calculate change")}</small></span>
                </button>
                <button type="button" className={paymentMethod === "CARD" ? "payment-option payment-option-active" : "payment-option"} aria-pressed={paymentMethod === "CARD"} onClick={() => setPaymentMethod("CARD")}>
                  <CreditCard size={18} /><span><strong>{t("Card")}</strong><small>{t("Exact amount")}</small></span>
                </button>
                {customer && <button type="button" className={paymentMethod==="CREDIT"?"payment-option payment-option-active":"payment-option"} aria-pressed={paymentMethod==="CREDIT"} onClick={()=>{setPaymentMethod("CREDIT");setAmountReceived("0")}}>
                  <UserRound size={18}/><span><strong>{t("On account")}</strong><small>{customer.name}</small></span></button>}
              </fieldset>
              {paymentMethod==="CREDIT" && <><label className="checkout-field">{bi("Cash paid now","المدفوع نقدًا الآن")}<input type="number" min="0" max={amountDue} step=".01" value={amountReceived} onChange={e=>setAmountReceived(e.target.value)}/></label>
                <div className="change-due-row"><span>{bi("Add to customer balance","يُضاف إلى حساب العميل")}</span><strong>{formatCurrency(Math.max(0,amountDue-Number(amountReceived)))}</strong></div></>}

              {paymentMethod === "CASH" && (
                <>
                  <label className="checkout-field">{t("Cash received (EGP)")} <input autoFocus type="number" min={amountDue} step="0.01" value={amountReceived} onChange={(event) => setAmountReceived(event.target.value)} />
                  </label>
                  <div className="change-due-row"><span>{t("Change due")}</span><strong>{formatCurrency(Math.max(0, (Number(amountReceived) || 0) - amountDue))}</strong></div>
                </>
              )}

              {customer ? <p>{bi("Customer","العميل")} · <strong>{customer.name}</strong> <bdi>{englishDigits(customer.phone)}</bdi></p> : <div className="optional-fields">
                <label className="checkout-field">{t("Customer name")} <span>{t("Optional")}</span>
                  <input value={customerName} onChange={(event) => setCustomerName(event.target.value)} placeholder={t("Add a name for the invoice")} />
                </label>
                <label className="checkout-field">{t("Phone number")} <span>{t("Optional")}</span>
                  <input type="tel" value={customerPhone} onChange={(event) => setCustomerPhone(englishDigits(event.target.value))} placeholder="01X XXX XXXX" />
                </label>
              </div>}
              <ReceiptLanguageSelect value={receiptLanguage} onChange={setReceiptLanguage} disabled={submitting} />
              {alert && <p className="form-error" role="alert">{alert}</p>}
              <div className="checkout-confirm-row">
                <button className="button button-secondary" type="button" onClick={() => setCheckoutOpen(false)}>{t("Back to sale")}</button>
                <button className="button button-primary" type="submit" disabled={submitting || (paymentMethod === "CREDIT" && (!customer || Number(amountReceived)<0 || Number(amountReceived)>=amountDue)) || (paymentMethod === "CASH" && (Number(amountReceived) || 0) < amountDue)}>
                  {submitting ? t("Processing…") : t("Confirm sale")} <ArrowRight size={16} />
                </button>
              </div>
              <p className="secure-checkout-note"><ShieldCheck size={14} /> {t("Stock is reduced only after the sale is saved.")}</p>
            </form>
          </section>
        </div>
      )}

      {receipt && <ReceiptDialog language={receiptLanguage} key={receipt.id} sale={receipt} operator={user.full_name} onClose={() => setReceipt(null)} />}
    </div>
  );
}

function ReceiptDialog({ sale, operator, language, onClose }: { language: ReceiptLanguage; sale: Sale; operator: string; onClose: () => void }) {
  const [autoPrintPending, setAutoPrintPending] = useState(prefs.autoPrintReceipt);
  const finishAutoPrint = useCallback(() => setAutoPrintPending(false), []);
  return (
    <div className="modal-backdrop receipt-backdrop" role="presentation" onMouseDown={autoPrintPending ? undefined : onClose}>
      <section className="modal-card receipt-modal" role="dialog" aria-modal="true" aria-labelledby="receipt-title" onMouseDown={(event) => event.stopPropagation()}>
        <div className="receipt-success">
          <span><CheckCircle2 size={24} /></span>
          <div><h2 id="receipt-title">{t("Sale complete")}</h2><p>{t("Invoice")} {sale.invoice_number} {t("is ready.")}</p></div>
          <button type="button" className="icon-button" disabled={autoPrintPending} aria-label={t("Close receipt")} onClick={onClose}><X size={19} /></button>
        </div>
        <SaleReceipt language={language} sale={sale} operator={operator} onAutoPrintDone={autoPrintPending ? finishAutoPrint : undefined} />
        <div className="receipt-actions">
          <button className="button button-secondary" type="button" disabled={autoPrintPending} onClick={onClose}>{t("New sale")}</button>
        </div>
      </section>
    </div>
  );
}

function isExpired(expiryDate: string | null): boolean {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return new Date(expiryDate + "T00:00:00") <= today;
}

function money(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}
