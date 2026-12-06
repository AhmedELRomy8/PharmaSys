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
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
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
  const [catalog, setCatalog] = useState<Medicine[]>([]);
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

  const refreshCatalog = useCallback(async () => {
    setLoading(true);
    try {
      const [loadedCatalog, settings] = await Promise.all([listMedicines(), checkoutSettings()]);
      setCatalog(loadedCatalog);
      setTaxRate(settings.tax_rate_percent);
      setAlert("");
    } catch (loadError) {
      setAlert(loadError instanceof Error ? loadError.message : "Could not load the medicine catalog.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshCatalog();
  }, [refreshCatalog]);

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
  const visibleMedicines = useMemo(() => {
    const query = search.trim().toLowerCase();
    const matches = catalog.filter((medicine) => {
      if (!query) return true;
      return [medicine.name, medicine.generic_name, medicine.barcode, medicine.dosage]
        .some((value) => value.toLowerCase().includes(query));
    });
    return matches.slice(0, 8);
  }, [catalog, search]);

  function addToCart(medicine: Medicine) {
    setAlert("");
    setMessage("");
    if (isExpired(medicine.expiry_date)) {
      setAlert(medicine.name + " is expired and cannot be sold.");
      return;
    }
    if (medicine.stock_quantity <= 0) {
      setAlert(medicine.name + " is out of stock.");
      return;
    }

    setCart((current) => {
      const existing = current.find((line) => line.id === medicine.id);
      if (existing && existing.quantity >= medicine.stock_quantity) {
        setAlert("Only " + medicine.stock_quantity + " unit(s) of " + medicine.name + " remain.");
        return current;
      }
      if (existing) {
        return current.map((line) => line.id === medicine.id ? { ...line, quantity: line.quantity + 1 } : line);
      }
      return [...current, { ...medicine, quantity: 1 }];
    });
    setMessage(medicine.name + " added to the current sale.");
    setSearch("");
    scannerInput.current?.focus();
  }

  function scanOrSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = search.trim().toLowerCase();
    if (!query) return;
    const exactBarcode = catalog.find((medicine) => medicine.barcode.toLowerCase() === query);
    if (exactBarcode) {
      addToCart(exactBarcode);
      return;
    }
    if (visibleMedicines.length === 1) {
      addToCart(visibleMedicines[0]);
      return;
    }
    if (!visibleMedicines.length) {
      setAlert("No medicine found. Check the barcode or try another name.");
    } else {
      setMessage(visibleMedicines.length + " matches found. Select the correct medicine below.");
    }
  }

  function changeQuantity(id: number, nextQuantity: number) {
    const medicine = catalog.find((item) => item.id === id);
    if (!medicine) return;
    if (nextQuantity > medicine.stock_quantity) {
      setAlert("Only " + medicine.stock_quantity + " unit(s) are available.");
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
      await refreshCatalog();
      setMessage("Sale " + sale.invoice_number + " completed.");
    } catch (saleError) {
      setAlert(saleError instanceof Error ? saleError.message : "Sale could not be completed.");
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
          <p className="eyebrow">COUNTER 02 <span className="heading-dot">•</span> NEW SALE</p>
          <h1>Point of sale</h1>
          <p className="page-subtitle">Scan a barcode or search the medicine catalog to get started.</p>
        </div>
        <div className="pos-heading-status">
          <span className="status-live-dot" />
          <span>Catalog ready</span>
          <span className="heading-divider" />
          <span>F2 <small>Checkout</small></span>
        </div>
      </div>

      <div className="pos-layout">
        <section className="pos-catalog" aria-label="Medicine catalog">
          <form className="pos-search" onSubmit={scanOrSearch}>
            <span className="pos-search-icon"><Barcode size={20} /></span>
            <label htmlFor="pos-search-input" className="visually-hidden">Scan barcode or search by medicine</label>
            <input
              id="pos-search-input"
              ref={scannerInput}
              value={search}
              onChange={(event) => { setSearch(event.target.value); setAlert(""); setMessage(""); }}
              placeholder="Scan barcode or search by medicine name…"
              autoComplete="off"
            />
            <kbd>Enter</kbd>
            <button className="button button-primary search-submit" type="submit" aria-label="Search medicines"><Search size={17} /><span>Find medicine</span></button>
          </form>

          <div className="catalog-toolbar">
            <div>
              <h2>{search ? "Search results" : "Quick add"}</h2>
              <p>{search ? "Choose the matching medicine" : "Popular medicines in this pharmacy"}</p>
            </div>
            <span className="catalog-count">{catalog.length} catalog items</span>
          </div>

          {alert && (
            <div className="pos-alert pos-alert-error" role="alert">
              <AlertTriangle size={17} />
              <span>{alert}</span>
              <button type="button" aria-label="Dismiss alert" onClick={() => setAlert("")}><X size={16} /></button>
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
              <span>Loading medicines…</span>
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
                        {expired ? "Expired" : medicine.stock_quantity <= 0 ? "Out of stock" : medicine.stock_quantity + " in stock"}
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
                        aria-label={"Add " + medicine.name + " to cart"}
                      >
                        {cartQuantity ? <><CheckCircle2 size={15} /> Added ({cartQuantity})</> : <><Plus size={16} /> Add</>}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="empty-state catalog-empty">
              <span className="empty-state-icon"><Search size={22} /></span>
              <strong>No matching medicine</strong>
              <span>Try a different name or scan a barcode from the package.</span>
            </div>
          )}

          <div className="catalog-tip">
            <span className="keyboard-tip-icon"><Barcode size={17} /></span>
            <span><strong>Scanner ready.</strong> Most USB barcode readers work like a keyboard. Scan, then press Enter.</span>
            <button type="button" aria-label="Clear search" onClick={() => { setSearch(""); scannerInput.current?.focus(); }}>Clear <X size={13} /></button>
          </div>
        </section>

        <aside className="cart-panel" aria-label="Current sale">
          <div className="cart-panel-heading">
            <div>
              <p className="eyebrow">ACTIVE TRANSACTION</p>
              <h2>Current sale <span className="cart-count">{cart.length}</span></h2>
            </div>
            <button
              className="cart-clear"
              type="button"
              disabled={!cart.length}
              onClick={() => { setCart([]); setDiscount(""); setAlert(""); }}
            >
              Clear
            </button>
          </div>

          <div className="customer-strip">
            <span className="customer-icon"><UserRound size={17} /></span>
            <span><strong>Walk-in customer</strong><small>Optional details at checkout</small></span>
            <span className="optional-label">OPTIONAL</span>
          </div>

          {cart.length ? (
            <div className="cart-lines">
              {cart.map((line) => (
                <article key={line.id} className="cart-line">
                  <span className="cart-line-mark"><MedicineMark form={line.dosage_form} /></span>
                  <div className="cart-line-details">
                    <strong>{line.name}</strong>
                    <small>{line.dosage} · {formatCurrency(line.unit_price)}</small>
                    <div className="quantity-control" aria-label={"Quantity for " + line.name}>
                      <button type="button" aria-label={"Decrease " + line.name + " quantity"} onClick={() => changeQuantity(line.id, line.quantity - 1)}><Minus size={13} /></button>
                      <span>{line.quantity}</span>
                      <button type="button" aria-label={"Increase " + line.name + " quantity"} onClick={() => changeQuantity(line.id, line.quantity + 1)}><Plus size={13} /></button>
                    </div>
                  </div>
                  <div className="cart-line-total">
                    <strong>{formatCurrency(line.unit_price * line.quantity)}</strong>
                    <button type="button" aria-label={"Remove " + line.name} onClick={() => changeQuantity(line.id, 0)}><Trash2 size={14} /></button>
                  </div>
                </article>
              ))}
              <button type="button" className="add-another" onClick={() => scannerInput.current?.focus()}>
                <Plus size={15} /> Add another medicine
              </button>
            </div>
          ) : (
            <div className="cart-empty">
              <span className="cart-empty-icon"><ShoppingCart size={23} /></span>
              <strong>Your sale is ready</strong>
              <span>Scan or select a medicine to add it to the cart.</span>
            </div>
          )}

          <div className="cart-summary">
            <div className="summary-row"><span>Subtotal</span><strong>{formatCurrency(subtotal)}</strong></div>
            {user.role === "ADMIN" && (
              <label className="discount-row">
                <span>Admin discount</span>
                <span className="discount-input"><span>EGP</span><input aria-label="Admin discount in EGP" type="number" min="0" max={subtotal} step="0.01" value={discount} onChange={(event) => setDiscount(event.target.value)} placeholder="0.00" /></span>
              </label>
            )}
            {taxRate > 0 && <div className="summary-row"><span>Tax ({taxRate}%)</span><strong>{formatCurrency(taxAmount)}</strong></div>}
            <div className="summary-row summary-total"><span>Total due</span><strong>{formatCurrency(amountDue)}</strong></div>
            <div className="cart-summary-note"><ShieldCheck size={14} /> Expiry and stock are checked again at checkout.</div>
            <button type="button" className="button button-primary checkout-button" disabled={!cart.length} onClick={openCheckout}>
              <span>Continue to payment</span><ArrowRight size={17} /><kbd>F2</kbd>
            </button>
            <p className="checkout-hint">Review the bill, then confirm payment.</p>
          </div>
        </aside>
      </div>

      {checkoutOpen && (
        <div className="modal-backdrop" role="presentation" onMouseDown={() => setCheckoutOpen(false)}>
          <section className="modal-card checkout-modal" role="dialog" aria-modal="true" aria-labelledby="checkout-title" onMouseDown={(event) => event.stopPropagation()}>
            <div className="modal-heading">
              <div>
                <p className="eyebrow">FINAL REVIEW</p>
                <h2 id="checkout-title">Complete sale</h2>
                <p>Confirm the amount and payment method.</p>
              </div>
              <button type="button" className="icon-button" aria-label="Close payment window" onClick={() => setCheckoutOpen(false)}><X size={19} /></button>
            </div>
            <div className="checkout-summary-box">
              <span>{cart.reduce((count, line) => count + line.quantity, 0)} item(s) in this sale</span>
              <strong>{formatCurrency(amountDue)}</strong>
            </div>
            <form className="checkout-form" onSubmit={completeSale}>
              <fieldset className="payment-methods">
                <legend>Payment method</legend>
                <button type="button" className={paymentMethod === "CASH" ? "payment-option payment-option-active" : "payment-option"} aria-pressed={paymentMethod === "CASH"} onClick={() => setPaymentMethod("CASH")}>
                  <Wallet size={18} /><span><strong>Cash</strong><small>Calculate change</small></span>
                </button>
                <button type="button" className={paymentMethod === "CARD" ? "payment-option payment-option-active" : "payment-option"} aria-pressed={paymentMethod === "CARD"} onClick={() => setPaymentMethod("CARD")}>
                  <CreditCard size={18} /><span><strong>Card</strong><small>Exact amount</small></span>
                </button>
              </fieldset>

              {paymentMethod === "CASH" && (
                <>
                  <label className="checkout-field">Cash received (EGP)
                    <input autoFocus type="number" min={amountDue} step="0.01" value={amountReceived} onChange={(event) => setAmountReceived(event.target.value)} />
                  </label>
                  <div className="change-due-row"><span>Change due</span><strong>{formatCurrency(Math.max(0, (Number(amountReceived) || 0) - amountDue))}</strong></div>
                </>
              )}

              <div className="optional-fields">
                <label className="checkout-field">Customer name <span>Optional</span>
                  <input value={customerName} onChange={(event) => setCustomerName(event.target.value)} placeholder="Add a name for the invoice" />
                </label>
                <label className="checkout-field">Phone number <span>Optional</span>
                  <input type="tel" value={customerPhone} onChange={(event) => setCustomerPhone(event.target.value)} placeholder="01X XXX XXXX" />
                </label>
              </div>
              {alert && <p className="form-error" role="alert">{alert}</p>}
              <div className="checkout-confirm-row">
                <button className="button button-secondary" type="button" onClick={() => setCheckoutOpen(false)}>Back to sale</button>
                <button className="button button-primary" type="submit" disabled={submitting || (paymentMethod === "CASH" && (Number(amountReceived) || 0) < amountDue)}>
                  {submitting ? "Processing…" : "Confirm sale"} <ArrowRight size={16} />
                </button>
              </div>
              <p className="secure-checkout-note"><ShieldCheck size={14} /> Stock is reduced only after the sale is saved.</p>
            </form>
          </section>
        </div>
      )}

      {receipt && <ReceiptDialog sale={receipt} onClose={() => setReceipt(null)} />}
    </div>
  );
}

function ReceiptDialog({ sale, onClose }: { sale: Sale; onClose: () => void }) {
  return (
    <div className="modal-backdrop receipt-backdrop" role="presentation" onMouseDown={onClose}>
      <section className="modal-card receipt-modal" role="dialog" aria-modal="true" aria-labelledby="receipt-title" onMouseDown={(event) => event.stopPropagation()}>
        <div className="receipt-success">
          <span><CheckCircle2 size={24} /></span>
          <div><h2 id="receipt-title">Sale complete</h2><p>Invoice {sale.invoice_number} is ready.</p></div>
          <button type="button" className="icon-button" aria-label="Close receipt" onClick={onClose}><X size={19} /></button>
        </div>
        <div className="receipt-sheet">
          <div className="receipt-brand">
            <span className="brand-mark" aria-hidden="true"><span /></span>
            <div><strong>PharmaSys</strong><small>Damanhour University Hospital Pharmacy</small></div>
          </div>
          <div className="receipt-meta">
            <span>Invoice<strong>{sale.invoice_number}</strong></span>
            <span>Date & time<strong>{formatDateTime(sale.created_at)}</strong></span>
            <span>Payment<strong>{sale.payment_method === "CASH" ? "Cash" : "Card"}</strong></span>
            {sale.customer_name && <span>Customer<strong>{sale.customer_name}</strong></span>}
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
            <div><span>Subtotal</span><strong>{formatCurrency(sale.subtotal)}</strong></div>
            {sale.discount > 0 && <div><span>Discount</span><strong>−{formatCurrency(sale.discount)}</strong></div>}
            {sale.tax > 0 && <div><span>Tax</span><strong>{formatCurrency(sale.tax)}</strong></div>}
            <div className="receipt-grand-total"><span>Total paid</span><strong>{formatCurrency(sale.total)}</strong></div>
            {sale.payment_method === "CASH" && <div><span>Change</span><strong>{formatCurrency(sale.change_due)}</strong></div>}
          </div>
          <p className="receipt-thanks">Thank you. Please keep this receipt for your records.</p>
        </div>
        <div className="receipt-actions">
          <button className="button button-secondary" type="button" onClick={onClose}>New sale</button>
          <button className="button button-primary" type="button" onClick={() => window.print()}><Printer size={16} /> Print receipt</button>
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

function isExpired(expiryDate: string): boolean {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return new Date(expiryDate + "T00:00:00") <= today;
}

function money(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}
