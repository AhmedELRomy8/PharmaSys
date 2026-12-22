import { useEffect, useRef, useState, type FormEvent } from "react";
import { createSale } from "../api";
import { t } from "../i18n";
import { checkoutPayment, paymentTotals, saleLines, type CartLine } from "../posCart";
import type { Sale, User } from "../types";
import type { Customer } from "../components/CustomerAccounts";
import { hasDeliveryContact, paymentIssue } from "./saleRules";

export interface PaymentProps {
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

interface PaymentDraft {
  pickerOpen: boolean;
  name: string;
  phone: string;
  delivery: boolean;
  address: string;
  fee: string;
  discount: string;
  paid: string | null;
}

export function usePayment(
  { cart, customer, user, taxRate, blocked, busy, setBusy, onComplete }: PaymentProps,
  { pickerOpen, name, phone, delivery, address, fee, discount, paid }: PaymentDraft,
) {
  const [error, setError] = useState("");
  const form = useRef<HTMLFormElement>(null);
  const attempt = useRef({ key: "", signature: "" });
  const posting = useRef(false);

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
  const invalid = paymentIssue({ cart, discountAmount, subtotal, delivery, deliveryFee, difference, onAccount });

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
    if (delivery && !hasDeliveryContact(address, phone)) {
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

  return {
    form, completeSale, enabled, error, setError, invalid,
    subtotal, taxAmount, amountDue, canCharge, defaultPaid, received, difference, onAccount,
  };
}
