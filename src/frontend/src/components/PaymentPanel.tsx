import { useEffect, useRef, useState, type FormEvent } from "react";
import { Check, ChevronDown, Phone, Store, Truck, UserRound } from "lucide-react";
import { createSale } from "../api";
import { englishDigits } from "../digits";
import { formatCurrency } from "../format";
import { t } from "../i18n";
import { checkoutPayment, paymentTotals, saleLines, type CartLine } from "../posCart";
import { bi } from "../preferences";
import type { Sale, User } from "../types";
import type { Customer } from "./CustomerAccounts";
import { SaleCustomerPicker } from "./SaleCustomerPicker";

interface Props {
  cart: CartLine[];
  customer: Customer | null;
  setCustomer: (customer: Customer | null) => void;
  focusScanner: () => void;
  user: User;
  taxRate: number | null;
  blocked: boolean;
  busy: boolean;
  setBusy: (value: boolean) => void;
  onComplete: (sale: Sale) => void;
}

export function PaymentPanel({
  cart,
  customer,
  setCustomer,
  focusScanner,
  user,
  taxRate,
  blocked,
  busy,
  setBusy,
  onComplete,
}: Props) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const pickerWasOpen = useRef(false);
  const [contact, setContact] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [delivery, setDelivery] = useState(false);
  const [address, setAddress] = useState("");
  const [fee, setFee] = useState("");
  const [discount, setDiscount] = useState("");
  const [paid, setPaid] = useState<string | null>(null);
  const [error, setError] = useState("");
  const form = useRef<HTMLFormElement>(null);
  const attempt = useRef({ key: "", signature: "" });
  const posting = useRef(false);
  // Wait until the modal has closed and released focus, including async Enter selection.
  useEffect(() => {
    if (pickerWasOpen.current && !pickerOpen) focusScanner();
    pickerWasOpen.current = pickerOpen;
  }, [pickerOpen, focusScanner]);

  const discountAmount = user.role === "ADMIN" ? Number(discount) : 0;
  const deliveryFee = delivery ? Number(fee) : 0;
  const { subtotal, taxAmount, amountDue } = paymentTotals(
    cart,
    discountAmount,
    taxRate ?? 0,
    Math.max(0, deliveryFee),
  );
  const { canCharge, defaultPaid, received, difference, onAccount } = checkoutPayment(
    amountDue,
    paid,
    !!customer,
    delivery,
  );
  const method = onAccount ? "CREDIT" : "CASH";
  const enabled = !blocked && !busy && !!cart.length && taxRate !== null && !pickerOpen;
  const invalid = cart.some((line) => line.saleUnit === "cash" && line.salePrice <= 0)
    ? bi("Enter a valid price for كاش مني.", "اكتب سعر صحيح لكاش مني، زي 12.50.")
    : discountAmount > subtotal || discountAmount < 0
      ? bi("Check the discount.", "راجع قيمة الخصم.")
      : delivery && deliveryFee < 0
        ? bi("Check the delivery fee.", "راجع رسوم التوصيل.")
        : difference < 0 && !onAccount
          ? bi("Cash received is below the total.", "المستلم أقل من المطلوب.")
          : "";
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (event.key !== "F10" || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      event.preventDefault();
      if (
        enabled &&
        !event.repeat &&
        !event.isComposing &&
        !document.querySelector("dialog[open],.modal-backdrop")
      ) {
        form.current?.requestSubmit();
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [enabled]);

  async function completeSale(event: FormEvent) {
    event.preventDefault();
    if (!enabled || posting.current || invalid) return;
    if (delivery && (!address.trim() || phone.replace(/\D/g, "").length < 7)) {
      setError(t("Enter a delivery address and a valid phone number."));
      return;
    }
    posting.current = true;
    setBusy(true);
    setError("");
    try {
      const lines = saleLines(cart);
      const shipment = delivery ? { address: address.trim(), fee: deliveryFee } : undefined;
      const contactPhone = !delivery && customer ? customer.phone : phone.trim();
      const signature = JSON.stringify([
        lines,
        method,
        received,
        discountAmount,
        customer?.id,
        name,
        contactPhone,
        shipment,
      ]);
      if (attempt.current.signature !== signature) attempt.current = { signature, key: crypto.randomUUID() };
      const sale = await createSale(
        lines,
        method,
        received,
        discountAmount,
        name.trim(),
        contactPhone,
        customer?.id,
        attempt.current.key,
        shipment,
      );
      onComplete(sale);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("Sale could not be completed."));
    } finally {
      posting.current = false;
      setBusy(false);
    }
  }

  return (
    <>
      <form
        className="pos-pay"
        aria-label={bi("Payment summary", "ملخص الدفع")}
        onSubmit={completeSale}
        ref={form}
        onChange={() => setError("")}
        onKeyDown={(e) => {
          if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault();
        }}
      >
        <div className="pos-pay-scroll">
          <div className="pos-segments" role="group" aria-label={bi("Order type", "نوع البيع")}>
            <button
              type="button"
              aria-pressed={!delivery}
              onClick={() => {
                if (!delivery) return;
                setDelivery(false);
                setError("");
                setPaid(null);
              }}
            >
              <Store size={17} />
              {bi("In store", "في الصيدلية")}
            </button>
            <button
              type="button"
              aria-pressed={delivery}
              onClick={() => {
                if (delivery) return;
                setDelivery(true);
                setPaid(null);
                setError("");
              }}
            >
              <Truck size={18} />
              {bi("Delivery", "ديلفري")}
            </button>
          </div>
          <div className="pos-customer">
            <button
              type="button"
              className="pos-customer-select"
              aria-haspopup="dialog"
              onClick={() => setPickerOpen(true)}
            >
              <UserRound size={17} />
              {customer && (
                <bdi dir="ltr" className="customer-code">
                  #{customer.id}
                </bdi>
              )}
              <span title={customer?.name}>
                {customer?.name || name || bi("Walk-in customer", "عميل نقدي")}
              </span>
              <b>{customer ? bi("Change", "تغيير") : bi("Select customer", "اختيار عميل")}</b>
            </button>
            {!delivery && !customer && (
              <button
                type="button"
                className="icon-button"
                aria-expanded={contact}
                title={bi("Receipt contact details", "بيانات العميل على الإيصال")}
                aria-label={bi("Receipt contact details", "بيانات العميل على الإيصال")}
                onClick={() => setContact((v) => !v)}
              >
                <Phone size={15} />
                <ChevronDown size={12} />
              </button>
            )}
          </div>
          {(delivery || (contact && !customer)) && (
            <div className="pos-contact">
              {!customer && (
                <label>
                  {bi("Name (optional)", "الاسم (اختياري)")}
                  <input dir="auto" maxLength={160} value={name} onChange={(e) => setName(e.target.value)} />
                </label>
              )}
              <label className={customer ? "wide" : ""}>
                {bi("Phone", "رقم التليفون")}
                <input
                  type="tel"
                  dir="ltr"
                  maxLength={40}
                  required={delivery}
                  value={phone}
                  onChange={(e) => setPhone(englishDigits(e.target.value))}
                />
              </label>
              {delivery && (
                <>
                  <label className="wide">
                    {bi("Delivery address", "عنوان التوصيل")}
                    <input
                      dir="auto"
                      required
                      maxLength={300}
                      value={address}
                      onChange={(e) => setAddress(englishDigits(e.target.value))}
                    />
                  </label>
                  <label className="pos-money wide">
                    {bi("Delivery fee", "رسوم التوصيل")}
                    <input
                      type="number"
                      min="0"
                      max="9999999.99"
                      step="0.01"
                      placeholder="0.00"
                      value={fee}
                      onChange={(e) => setFee(e.target.value)}
                    />
                  </label>
                </>
              )}
            </div>
          )}
          <div className="pos-pay-rows">
            <div>
              {bi("Items", "قيمة الأصناف")}
              <bdi>{formatCurrency(subtotal)}</bdi>
            </div>
            {user.role === "ADMIN" && (
              <label className="pos-money">
                {bi("Discount", "الخصم")}
                <input
                  aria-label={t("Admin discount in EGP")}
                  type="number"
                  min="0"
                  max={subtotal}
                  step="0.01"
                  value={discount}
                  onChange={(e) => setDiscount(e.target.value)}
                  placeholder="0.00"
                />
              </label>
            )}
            {!!taxRate && (
              <div>
                {bi("Tax", "الضريبة")} {taxRate}%<bdi>{formatCurrency(taxAmount)}</bdi>
              </div>
            )}
          </div>
          <div className="pos-received">
            <label className="pos-money">
              {canCharge ? bi("Paid now", "المدفوع الآن") : bi("Cash received", "المستلم")}
              <input
                type="number"
                dir="ltr"
                min="0"
                step="0.01"
                required={!canCharge}
                placeholder="0.00"
                value={paid ?? defaultPaid.toFixed(2)}
                onFocus={(e) => e.target.select()}
                onChange={(e) => setPaid(e.target.value)}
                onBlur={() => {
                  if (paid === "") setPaid(null);
                }}
              />
            </label>
            {canCharge && (
              <button
                className="pos-full-payment"
                type="button"
                disabled={amountDue <= 0 || difference === 0}
                onClick={() => {
                  setPaid(amountDue.toFixed(2));
                  setError("");
                }}
              >
                {bi("Paid in full", "دفع بالكامل")}
              </button>
            )}
          </div>
          <div className="pos-change" data-state={onAccount ? "credit" : difference < 0 ? "short" : "change"}>
            {onAccount
              ? bi("Added to debt", "المتبقي على الحساب")
              : difference < 0
                ? bi("Short by", "ناقص")
                : bi("Change", "الباقي")}
            <bdi>{formatCurrency(Math.abs(difference))}</bdi>
          </div>
        </div>
        <div className="pos-total">
          {(error || invalid) && (
            <div className="pos-problem" role="alert">
              {error || invalid}
            </div>
          )}
          <div>
            <span>{bi("Total due", "المطلوب")}</span>
            <strong>
              <bdi>{formatCurrency(amountDue)}</bdi>
            </strong>
          </div>
          <button
            type="submit"
            aria-keyshortcuts="F10"
            disabled={!enabled || !!invalid}
            className="button button-primary"
          >
            <Check size={19} />
            {busy
              ? t("Processing…")
              : onAccount
                ? received === 0
                  ? bi("Charge sale to account", "تسجيل البيع على الحساب")
                  : bi("Complete & charge balance", "إتمام البيع وتسجيل الباقي")
                : bi("Complete sale", "إتمام البيع")}
          </button>
        </div>
      </form>
      {pickerOpen && (
        <SaleCustomerPicker
          selected={customer}
          onClose={() => setPickerOpen(false)}
          onChoose={(c) => {
            setPickerOpen(false);
            if (c?.id === customer?.id) return;
            setCustomer(c);
            setName(c?.name ?? "");
            setPhone(englishDigits(c?.phone ?? ""));
            setAddress("");
            setFee("");
            setContact(false);
            setPaid(null);
            setError("");
          }}
        />
      )}
    </>
  );
}
