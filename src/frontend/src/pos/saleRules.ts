import { today } from "../pharmacyDate";
import type { Medicine } from "../types";
import type { CartLine } from "../posCart";
import { bi } from "../preferences";

export function isExpired(medicine: Medicine, date = today()) {
  return !!medicine.expiry_date && medicine.expiry_date <= date;
}

interface PaymentCheck {
  cart: CartLine[];
  discountAmount: number;
  subtotal: number;
  delivery: boolean;
  deliveryFee: number;
  difference: number;
  onAccount: boolean;
}

export function paymentIssue({
  cart, discountAmount, subtotal, delivery, deliveryFee, difference, onAccount,
}: PaymentCheck): string {
  return cart.some((line) => line.saleUnit === "cash" && line.salePrice <= 0)
    ? bi("Enter a valid price for كاش مني.", "اكتب سعر صحيح لكاش مني، زي 12.50.")
    : discountAmount > subtotal || discountAmount < 0
      ? bi("Check the discount.", "راجع قيمة الخصم.")
      : delivery && deliveryFee < 0
        ? bi("Check the delivery fee.", "راجع رسوم التوصيل.")
        : difference < 0 && !onAccount
          ? bi("Cash received is below the total.", "المستلم أقل من المطلوب.")
          : "";
}

export function hasDeliveryContact(address: string, phone: string) {
  return !!address.trim() && phone.replace(/\D/g, "").length >= 7;
}
