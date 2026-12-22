import { useState, useEffect, useRef } from "react";
import { Check, ChevronDown, Phone, Store, Truck, UserRound } from "lucide-react";
import { englishDigits } from "../digits";
import { formatCurrency } from "../format";
import { t } from "../i18n";
import { bi } from "../preferences";
import { SaleCustomerPicker } from "./SaleCustomerPicker";
import { usePayment, type PaymentProps } from "../pos/usePayment";

export function PaymentPanel(props: PaymentProps) {
  const { customer, setCustomer, user, busy, taxRate, focusScanner } = props;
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
  // Wait until the modal has closed and released focus, including async Enter selection.
  useEffect(() => {
    if (pickerWasOpen.current && !pickerOpen) focusScanner();
    pickerWasOpen.current = pickerOpen;
  }, [pickerOpen, focusScanner]);
  const {
    form, completeSale, enabled, error, setError, invalid,
    subtotal, taxAmount, amountDue, canCharge, defaultPaid, received, difference, onAccount,
  } = usePayment(props, { pickerOpen, name, phone, delivery, address, fee, discount, paid });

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
