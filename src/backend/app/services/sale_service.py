from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP

from app.core.config import settings
from app.core.clock import pharmacy_today
from app.core.errors import DomainError
from app.models import Sale, SaleItem, User
from app.repositories.contracts import MedicineRepository, SaleRepository
from app.schemas import SaleCreate

CENT = Decimal("0.01")


def money(value: Decimal) -> Decimal:
    return value.quantize(CENT, rounding=ROUND_HALF_UP)


class SaleService:
    def __init__(self, medicines: MedicineRepository, sales: SaleRepository) -> None:
        self.medicines = medicines
        self.sales = sales

    async def checkout(self, user: User, request: SaleCreate, *, checkout_hash: str | None = None) -> Sale:
        today = pharmacy_today()
        consolidated: dict[int, int] = {}
        for line in request.items:
            consolidated[line.medicine_id] = consolidated.get(line.medicine_id, 0) + line.quantity

        sale_items: list[SaleItem] = []
        quantities: list[tuple[int, int]] = []
        subtotal = Decimal("0.00")

        for medicine_id, quantity in consolidated.items():
            medicine = await self.medicines.by_id(medicine_id, user.pharmacy_id)
            if medicine is None:
                raise DomainError(404, "One of the selected medicines is no longer available.")
            if medicine.expiry_date is not None and medicine.expiry_date <= today:
                raise DomainError(409, f"{medicine.name} is expired and cannot be sold.")
            if medicine.stock_quantity < quantity:
                raise DomainError(409, f"Only {medicine.stock_quantity} unit(s) of {medicine.name} remain.")
            if medicine.unit_price <= 0 or medicine.expiry_date is None:
                raise DomainError(409, "Set a selling price and receive a dated batch before checkout.")

            line_total = money(medicine.unit_price * quantity)
            subtotal += line_total
            quantities.append((medicine.id, quantity))
            sale_items.append(
                SaleItem(
                    medicine_id=medicine.id,
                    medicine_name=medicine.name,
                    sold_expiry=medicine.expiry_date,
                    barcode=medicine.barcode,
                    unit_price=medicine.unit_price,
                    unit_cost=medicine.unit_cost,
                    quantity=quantity,
                    line_total=line_total,
                )
            )

        subtotal = money(subtotal)
        if request.discount > 0 and user.role != "ADMIN":
            raise DomainError(403, "Only an admin can approve a discount.")
        if request.discount > subtotal:
            raise DomainError(422, "Discount cannot exceed the sale subtotal.")

        tax_rate = Decimal(str(settings.tax_rate_percent)) / Decimal("100")
        tax = money((subtotal - request.discount) * tax_rate)
        total = money(subtotal - request.discount + tax)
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
            customer_phone=request.customer_phone or None,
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
