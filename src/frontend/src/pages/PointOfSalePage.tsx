import { bi } from "../preferences";
import { t } from "../i18n";
import { printDocument } from "../printing";
import { packageBarcode } from "../barcodes";
import {
  AlertTriangle,
  ArrowRight,
  Barcode,
  CheckCircle2,
  CreditCard,
  Minus,
  Plus,
  Printer,
  Search,
  ShieldCheck,
  ShoppingCart,
  Trash2,
  UserRound,
  Wallet,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { checkoutSettings, createSale, listMedicines } from "../api";
import { formatCurrency, formatDateTime } from "../format";
import type { Medicine, Sale, User } from "../types";

interface PointOfSalePageProps {
  user: User;
}

interface CartLine extends Medicine {
  quantity: number;
}

type PaymentMethod = "CASH" | "CARD";

export function PointOfSalePage({ user }: PointOfSalePageProps) {
  const [visibleMedicines, setCatalog] = useState<Medicine[]>([]);
  const [catalogRevision, setCatalogRevision] = useState(0);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [taxRate, setTaxRate] = useState(0);
  const [search, setSearch] = useState("");
  const [message, setMessage] = useState("");
  const [alert, setAlert] = useState("");
  const [loading, setLoading] = useState(true);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [receipt, setReceipt] = useState<Sale | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("CASH");
  const [amountReceived, setAmountReceived] = useState("");
  const [discount, setDiscount] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const scannerInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    checkoutSettings().then(settings=>setTaxRate(settings.tax_rate_percent)).catch(e=>setAlert(String(e)));
  }, []);
  useEffect(() => {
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
  function addToCart(medicine: Medicine, clearSearch = true) {
    setAlert("");
    setMessage("");
    if (isExpired(medicine.expiry_date)) {
      setAlert(medicine.name + t(" is expired and cannot be sold."));
      return;
    }
    if (medicine.stock_quantity <= 0) {
      setAlert(medicine.name + t(" is out of stock."));
      return;
    }

    if (!medicine.expiry_date || medicine.unit_price <= 0) {
      setAlert(bi("Enter the selling price and batch expiry in Inventory.", "سجّل سعر البيع وصلاحية التشغيلة في المخزون."));
      return;
    }

    setCart((current) => {
      const existing = current.find((line) => line.id === medicine.id);
      if (existing && existing.quantity >= medicine.stock_quantity) {
        setAlert(t("Only ") + medicine.stock_quantity + t(" unit(s) of ") + medicine.name + t(" remain."));
        return current;
      }
      if (existing) {
        return current.map((line) => line.id === medicine.id ? { ...line, quantity: line.quantity + 1 } : line);
      }
      return [...current, { ...medicine, quantity: 1 }];
    });
    setMessage(medicine.name + t(" added to the current sale."));
    if (clearSearch) setSearch("");
    scannerInput.current?.focus();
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

  function changeQuantity(id: number, nextQuantity: number) {
    const medicine = cart.find((item) => item.id === id);
    if (!medicine) return;
    if (nextQuantity > medicine.stock_quantity) {
      setAlert(t("Only ") + medicine.stock_quantity + t(" unit(s) are available."));
      return;
    }
    setAlert("");
    setCart((current) =>
      nextQuantity <= 0
        ? current.filter((line) => line.id !== id)
        : current.map((line) => line.id === id ? { ...line, quantity: nextQuantity } : line),
    );
  }

  function openCheckout() {
    if (!cart.length) return;
    setAmountReceived(amountDue.toFixed(2));
    setCheckoutOpen(true);
  }

  async function completeSale(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setAlert("");
    try {
      const sale = await createSale(
        cart.map((line) => ({ medicine_id: line.id, quantity: line.quantity })),
        paymentMethod,
        paymentMethod === "CASH" ? Number(amountReceived) || 0 : amountDue,
        user.role === "ADMIN" ? discountAmount : 0,
        customerName.trim(),
        customerPhone.trim(),
      );
      setReceipt(sale);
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
      if (event.key === "F2" && cart.length && !checkoutOpen && !receipt) {
        event.preventDefault();
        openCheckout();
      }
      if (event.key === "Escape" && checkoutOpen) setCheckoutOpen(false);
    }
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, [amountDue, cart.length, checkoutOpen, receipt]);

  return (
    <div className="pos-page page-stack">
      <div className="page-heading pos-heading">
        <div>
          <p className="eyebrow">{t("COUNTER 02")} <span className="heading-dot">•</span> {t("NEW SALE")}</p>
          <h1>{t("Point of sale")}</h1>
          <p className="page-subtitle">{t("Scan a barcode or search the medicine catalog to get started.")}</p>
        </div>
        <div className="pos-heading-status">
          <span className="status-live-dot" />
          <span>{t("Catalog ready")}</span>
          <span className="heading-divider" />
          <span>F2 <small>{t("Checkout")}</small></span>
        </div>
      </div>

      <div className="pos-layout">
        <section className="pos-catalog" aria-label={t("Medicine catalog")}>
          <form className="pos-search" onSubmit={scanOrSearch}>
            <span className="pos-search-icon"><Barcode size={20} /></span>
            <label htmlFor="pos-search-input" className="visually-hidden">{t("Scan barcode or search by medicine")}</label>
            <input
              id="pos-search-input"
              ref={scannerInput}
              value={search}
              onChange={(event) => { setSearch(event.target.value); setAlert(""); setMessage(""); }}
              placeholder={t("Scan barcode or search by medicine name…")}
              autoComplete="off"
            />
            <kbd>{t("Enter")}</kbd>
            <button className="button button-primary search-submit" type="submit" aria-label={t("Search medicines")}><Search size={17} /><span>{t("Find medicine")}</span></button>
          </form>

          <div className="catalog-toolbar">
            <div>
              <h2>{search ? t("Search results") : t("Quick add")}</h2>
              <p>{search ? t("Choose the matching medicine") : t("Popular medicines in this pharmacy")}</p>
            </div>
            <span className="catalog-count">{visibleMedicines.length} {t("catalog items")}</span>
          </div>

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

          {loading ? (
            <div className="catalog-loading" aria-live="polite">
              <span className="loading-pulse" />
              <span>{t("Loading medicines…")}</span>
            </div>
          ) : visibleMedicines.length ? (
            <div className="product-grid">
              {visibleMedicines.map((medicine) => {
                const expired = isExpired(medicine.expiry_date);
                const unavailable = medicine.stock_quantity <= 0 || expired;
                const cartQuantity = cart.find((line) => line.id === medicine.id)?.quantity ?? 0;
                return (
                  <article key={medicine.id} className={"product-card" + (unavailable ? " product-unavailable" : "")}>
                    <div className="product-card-top">
                      <span className="product-icon"><MedicineMark form={medicine.dosage_form} /></span>
                      <span className={"product-stock " + (medicine.stock_quantity <= medicine.min_stock ? "product-stock-low" : "")}>
                        {expired ? t("Expired") : medicine.stock_quantity <= 0 ? t("Out of stock") : medicine.stock_quantity + t(" in stock")}
                      </span>
                    </div>
                    <div className="product-copy">
                      <h3>{medicine.name}</h3>
                      <p>{medicine.dosage} · {medicine.dosage_form}</p>
                      <span>{medicine.generic_name || medicine.package_unit}</span>
                    </div>
                    <div className="product-card-bottom">
                      <strong>{formatCurrency(medicine.unit_price)}</strong>
                      <button
                        type="button"
                        className={cartQuantity ? "add-product add-product-added" : "add-product"}
                        disabled={unavailable || cartQuantity >= medicine.stock_quantity}
                        onClick={() => addToCart(medicine)}
                        aria-label={t("Add ") + medicine.name + t(" to cart")}
                      >
                        {cartQuantity ? <><CheckCircle2 size={15} /> {t("Added (")}{cartQuantity})</> : <><Plus size={16} /> {t("Add")}</>}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="empty-state catalog-empty">
              <span className="empty-state-icon"><Search size={22} /></span>
              <strong>{t("No matching medicine")}</strong>
              <span>{t("Try a different name or scan a barcode from the package.")}</span>
            </div>
          )}

          <div className="catalog-tip">
            <span className="keyboard-tip-icon"><Barcode size={17} /></span>
            <span><strong>{t("Scanner ready.")}</strong> {t("Most USB barcode readers work like a keyboard. Scan, then press Enter.")}</span>
            <button type="button" aria-label={t("Clear search")} onClick={() => { setSearch(""); scannerInput.current?.focus(); }}>{t("Clear")} <X size={13} /></button>
          </div>
        </section>

        <aside className="cart-panel" aria-label={t("Current sale")}>
          <div className="cart-panel-heading">
            <div>
              <p className="eyebrow">{t("ACTIVE TRANSACTION")}</p>
              <h2>{t("Current sale")} <span className="cart-count">{cart.length}</span></h2>
            </div>
            <button
              className="cart-clear"
              type="button"
              disabled={!cart.length}
              onClick={() => { setCart([]); setDiscount(""); setAlert(""); }}
            >{t("Clear")} </button>
          </div>

          <div className="customer-strip">
            <span className="customer-icon"><UserRound size={17} /></span>
            <span><strong>{t("Walk-in customer")}</strong><small>{t("Optional details at checkout")}</small></span>
            <span className="optional-label">{t("OPTIONAL")}</span>
          </div>

          {cart.length ? (
            <div className="cart-lines">
              {cart.map((line) => (
                <article key={line.id} className="cart-line">
                  <span className="cart-line-mark"><MedicineMark form={line.dosage_form} /></span>
                  <div className="cart-line-details">
                    <strong>{line.name}</strong>
                    <small>{line.dosage} · {formatCurrency(line.unit_price)}</small>
                    <div className="quantity-control" aria-label={t("Quantity for ") + line.name}>
                      <button type="button" aria-label={t("Decrease ") + line.name + t(" quantity")} onClick={() => changeQuantity(line.id, line.quantity - 1)}><Minus size={13} /></button>
                      <span>{line.quantity}</span>
                      <button type="button" aria-label={t("Increase ") + line.name + t(" quantity")} onClick={() => changeQuantity(line.id, line.quantity + 1)}><Plus size={13} /></button>
                    </div>
                  </div>
                  <div className="cart-line-total">
                    <strong>{formatCurrency(line.unit_price * line.quantity)}</strong>
                    <button type="button" aria-label={t("Remove ") + line.name} onClick={() => changeQuantity(line.id, 0)}><Trash2 size={14} /></button>
                  </div>
                </article>
              ))}
              <button type="button" className="add-another" onClick={() => scannerInput.current?.focus()}>
                <Plus size={15} /> {t("Add another medicine")} </button>
            </div>
          ) : (
            <div className="cart-empty">
              <span className="cart-empty-icon"><ShoppingCart size={23} /></span>
              <strong>{t("Your sale is ready")}</strong>
              <span>{t("Scan or select a medicine to add it to the cart.")}</span>
            </div>
          )}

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
            <div className="cart-summary-note"><ShieldCheck size={14} /> {t("Expiry and stock are checked again at checkout.")}</div>
            <button type="button" className="button button-primary checkout-button" disabled={!cart.length} onClick={openCheckout}>
              <span>{t("Continue to payment")}</span><ArrowRight size={17} /><kbd>F2</kbd>
            </button>
            <p className="checkout-hint">{t("Review the bill, then confirm payment.")}</p>
          </div>
        </aside>
      </div>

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
                <button type="button" className={paymentMethod === "CASH" ? "payment-option payment-option-active" : "payment-option"} aria-pressed={paymentMethod === "CASH"} onClick={() => setPaymentMethod("CASH")}>
                  <Wallet size={18} /><span><strong>{t("Cash")}</strong><small>{t("Calculate change")}</small></span>
                </button>
                <button type="button" className={paymentMethod === "CARD" ? "payment-option payment-option-active" : "payment-option"} aria-pressed={paymentMethod === "CARD"} onClick={() => setPaymentMethod("CARD")}>
                  <CreditCard size={18} /><span><strong>{t("Card")}</strong><small>{t("Exact amount")}</small></span>
                </button>
              </fieldset>

              {paymentMethod === "CASH" && (
                <>
                  <label className="checkout-field">{t("Cash received (EGP)")} <input autoFocus type="number" min={amountDue} step="0.01" value={amountReceived} onChange={(event) => setAmountReceived(event.target.value)} />
                  </label>
                  <div className="change-due-row"><span>{t("Change due")}</span><strong>{formatCurrency(Math.max(0, (Number(amountReceived) || 0) - amountDue))}</strong></div>
                </>
              )}

              <div className="optional-fields">
                <label className="checkout-field">{t("Customer name")} <span>{t("Optional")}</span>
                  <input value={customerName} onChange={(event) => setCustomerName(event.target.value)} placeholder={t("Add a name for the invoice")} />
                </label>
                <label className="checkout-field">{t("Phone number")} <span>{t("Optional")}</span>
                  <input type="tel" value={customerPhone} onChange={(event) => setCustomerPhone(event.target.value)} placeholder="01X XXX XXXX" />
                </label>
              </div>
              {alert && <p className="form-error" role="alert">{alert}</p>}
              <div className="checkout-confirm-row">
                <button className="button button-secondary" type="button" onClick={() => setCheckoutOpen(false)}>{t("Back to sale")}</button>
                <button className="button button-primary" type="submit" disabled={submitting || (paymentMethod === "CASH" && (Number(amountReceived) || 0) < amountDue)}>
                  {submitting ? t("Processing…") : t("Confirm sale")} <ArrowRight size={16} />
                </button>
              </div>
              <p className="secure-checkout-note"><ShieldCheck size={14} /> {t("Stock is reduced only after the sale is saved.")}</p>
            </form>
          </section>
        </div>
      )}

      {receipt && <ReceiptDialog sale={receipt} onClose={() => setReceipt(null)} />}
    </div>
  );
}

function ReceiptDialog({ sale, onClose }: { sale: Sale; onClose: () => void }) {
  const [printError,setPrintError]=useState("");
  return (
    <div className="modal-backdrop receipt-backdrop" role="presentation" onMouseDown={onClose}>
      <section className="modal-card receipt-modal" role="dialog" aria-modal="true" aria-labelledby="receipt-title" onMouseDown={(event) => event.stopPropagation()}>
        <div className="receipt-success">
          <span><CheckCircle2 size={24} /></span>
          <div><h2 id="receipt-title">{t("Sale complete")}</h2><p>{t("Invoice")} {sale.invoice_number} {t("is ready.")}</p></div>
          <button type="button" className="icon-button" aria-label={t("Close receipt")} onClick={onClose}><X size={19} /></button>
        </div>
        <div className="receipt-sheet">
          <div className="receipt-brand">
            <span className="brand-mark" aria-hidden="true"><span /></span>
            <div><strong>PharmaSys</strong><small>{t("Damanhour University Hospital Pharmacy")}</small></div>
          </div>
          <div className="receipt-meta">
            <span>{t("Invoice")}<strong>{sale.invoice_number}</strong></span>
            <span>{t("Date and time")}<strong>{formatDateTime(sale.created_at)}</strong></span>
            <span>{t("Payment")}<strong>{sale.payment_method === "CASH" ? t("Cash") : t("Card")}</strong></span>
            {sale.customer_name && <span>{t("Customer")}<strong>{sale.customer_name}</strong></span>}
          </div>
          <div className="receipt-items">
            {sale.items.map((item) => (
              <div className="receipt-item" key={item.medicine_id}>
                <span>{item.medicine_name}<small>{item.quantity} × {formatCurrency(item.unit_price)}</small></span>
                <strong>{formatCurrency(item.line_total)}</strong>
              </div>
            ))}
          </div>
          <div className="receipt-totals">
            <div><span>{t("Subtotal")}</span><strong>{formatCurrency(sale.subtotal)}</strong></div>
            {sale.discount > 0 && <div><span>{t("Discount")}</span><strong>−{formatCurrency(sale.discount)}</strong></div>}
            {sale.tax > 0 && <div><span>{t("Tax")}</span><strong>{formatCurrency(sale.tax)}</strong></div>}
            <div className="receipt-grand-total"><span>{t("Total paid")}</span><strong>{formatCurrency(sale.total)}</strong></div>
            {sale.payment_method === "CASH" && <div><span>{t("Change")}</span><strong>{formatCurrency(sale.change_due)}</strong></div>}
          </div>
          <p className="receipt-thanks">{t("Thank you. Please keep this receipt for your records.")}</p>
        </div>
        <div className="receipt-actions">
          <button className="button button-secondary" type="button" onClick={onClose}>{t("New sale")}</button>
          <button className="button button-primary" type="button" onClick={() => printDocument("receipt",document.querySelector(".receipt-sheet")).catch(e=>setPrintError(String(e)))}><Printer size={16} /> {t("Print receipt")}</button>
          {printError&&<span role="alert">{printError}</span>}
        </div>
      </section>
    </div>
  );
}

function MedicineMark({ form }: { form: string }) {
  const label = form.toLowerCase();
  const mark = label.includes("syrup") || label.includes("spray") ? "S" : label.includes("cream") || label.includes("gel") ? "G" : "T";
  return <span className="medicine-mark" aria-hidden="true">{mark}</span>;
}

function isExpired(expiryDate: string | null): boolean {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return new Date(expiryDate + "T00:00:00") <= today;
}

function money(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}
