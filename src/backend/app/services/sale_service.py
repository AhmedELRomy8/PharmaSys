from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP

from app.core.config import settings
from app.core.clock import pharmacy_today
from app.core.errors import DomainError
from app.models import Sale, SaleItem, User
from app.repositories.contracts import MedicineRepository, SaleRepository
from app.schemas import SaleCreate
from app.services.package_units import available_pieces, pack_size, price_for, sale_unit

CENT = Decimal("0.01")


def money(value: Decimal) -> Decimal:
    return value.quantize(CENT, rounding=ROUND_HALF_UP)


def allocation(target: Decimal, subtotal: Decimal, start: Decimal, end: Decimal) -> Decimal:
    # Use the same cumulative rounding for sales and refunds, including partial quantities.
    return money(target * end / subtotal) - money(target * start / subtotal) if subtotal else Decimal(0)


class SaleService:
    def __init__(self, medicines: MedicineRepository, sales: SaleRepository) -> None:
        self.medicines = medicines
        self.sales = sales

    async def checkout(self, user: User, request: SaleCreate, *, checkout_hash: str | None = None) -> Sale:
        address = request.delivery_address.strip() if request.delivery_address is not None else None
        phone = (request.customer_phone or "").strip()
        if address is not None:
            if not address or sum(ch.isdecimal() for ch in phone) < 7:
                raise DomainError(422, "Enter a delivery address and a valid phone number.")
            if request.payment_method == "CREDIT":
                raise DomainError(422, "Delivery must be paid at checkout.")
        elif request.delivery_fee:
            raise DomainError(422, "Delivery fees require a delivery address.")
        today = pharmacy_today()
        by_unit = {}
        sale_items = []
        medicines = {}
        required = {}
        for line in request.items:
            if line.sale_unit == "cash":
                # Keep independent manual prices even when a receipt has several such lines.
                sale_items.append(SaleItem(
                    medicine_id=None, medicine_name="كاش مني", barcode="", sale_unit="cash",
                    unit_label="", unit_factor=1, pack_factor=1, unit_price=money(line.cash_price),
                    unit_cost=Decimal("0.00"), quantity=line.quantity,
                ))
                continue
            medicine = medicines.get(line.medicine_id)
            if medicine is None:
                medicine = await self.medicines.by_id(line.medicine_id, user.pharmacy_id)
                if medicine is None:
                    raise DomainError(404, "One of the selected medicines is no longer available.")
                medicines[line.medicine_id] = medicine
            if medicine.expiry_date is not None and medicine.expiry_date <= today:
                raise DomainError(409, f"{medicine.name} is expired and cannot be sold.")
            factor, label = sale_unit(medicine, line.sale_unit)
            size = pack_size(medicine)
            required[medicine.id] = required.get(medicine.id, 0) + factor * line.quantity
            if required[medicine.id] > available_pieces(medicine):
                raise DomainError(409, f"Only {available_pieces(medicine)} unit(s) of {medicine.name} remain.")
            if medicine.unit_price <= 0 or medicine.expiry_date is None:
                raise DomainError(409, "Set a selling price and receive a dated batch before checkout.")
            price = price_for(medicine.unit_price, factor, size)
            if not price:
                raise DomainError(422, "The selling unit price must be at least 0.01.")
            if ((line.expected_price is not None and price != line.expected_price)
                    or (line.expected_pack_factor is not None and line.expected_pack_factor != size)
                    or (line.expected_unit_factor is not None and line.expected_unit_factor != factor)):
                raise DomainError(409, "The pack or price changed. Select the product again.")
            key = (medicine.id, line.sale_unit)
            if key not in by_unit:
                by_unit[key] = SaleItem(medicine_id=medicine.id, medicine_name=medicine.name, sold_expiry=medicine.expiry_date,
                    barcode=medicine.barcode, sale_unit=line.sale_unit, unit_label=label, unit_factor=factor, pack_factor=size,
                    unit_price=price, unit_cost=price_for(medicine.unit_cost, factor, size) if medicine.unit_cost is not None else None,
                    quantity=0)
                sale_items.append(by_unit[key])
            by_unit[key].quantity += line.quantity
        subtotal = Decimal("0.00")
        for item in sale_items:
            item.line_total = money(item.unit_price * item.quantity)
            subtotal += item.line_total
        quantities = sorted(required.items())

        subtotal = money(subtotal)
        if request.discount > 0 and user.role != "ADMIN":
            raise DomainError(403, "Only an admin can approve a discount.")
        if request.discount > subtotal:
            raise DomainError(422, "Discount cannot exceed the sale subtotal.")

        tax_rate = Decimal(str(settings.tax_rate_percent)) / Decimal("100")
        tax = money((subtotal - request.discount) * tax_rate)
        # Delivery is charged once, separately from merchandise discounts and tax.
        total = money(subtotal - request.discount + tax + request.delivery_fee)
        if max(subtotal, total) > Decimal("9999999999.99"):
            raise DomainError(422, "Invoice total is too large.")
        received = total if request.payment_method == "CARD" else request.amount_received
        if request.payment_method == "CASH" and received < total:
            raise DomainError(422, "Cash received is less than the total due.")
        if request.payment_method == "CREDIT" and (not request.customer_id or received >= total):
            raise DomainError(422, "Select a customer and enter a payment below the invoice total.")

        sale = Sale(
            pharmacy_id=user.pharmacy_id,
            invoice_number="",
            cashier_id=user.id,
            customer_id=request.customer_id,
            checkout_key=str(request.checkout_key) if request.checkout_key else None,
            checkout_hash=checkout_hash,
            balance_due=max(Decimal(0), total - received),
            customer_name=request.customer_name or None,
            customer_phone=phone or None,
            delivery_address=address,
            delivery_fee=request.delivery_fee,
            payment_method=request.payment_method,
            subtotal=subtotal,
            tax=tax,
            discount=money(request.discount),
            total=total,
            amount_received=money(received),
            change_due=money(max(Decimal(0), received - total)),
            created_at=datetime.now(timezone.utc),
            items=sale_items,
        )
        return await self.sales.create_atomic(sale, quantities, user.pharmacy_id, today)
