from datetime import date
from decimal import Decimal
from typing import cast
from uuid import uuid4

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.errors import DomainError
from app.core.clock import pharmacy_day_bounds_utc
from app.models import Medicine, Sale
from app.operations_models import Customer, InvoiceReturn
from app.repositories.account_cash import post_account_cash
from app.services.package_units import available_pieces, pack_size, price_for, sale_unit


class SQLAlchemySaleRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def create_atomic(
        self,
        sale: Sale,
        quantities: list[tuple[int, int]],
        pharmacy_id: str,
        sold_on: date,
    ) -> Sale:
        try:
            if sale.customer_id is not None:
                customer = await self.session.scalar(select(Customer).where(
                    Customer.id == sale.customer_id, Customer.pharmacy_id == pharmacy_id, Customer.active.is_(True)).with_for_update())
                if customer is None:
                    raise DomainError(404, "Customer was not found.")
                sale.customer_name = customer.name
                if not sale.delivery_address:
                    sale.customer_phone = customer.phone or None
            lines = {}
            for item in sale.items:
                lines.setdefault(item.medicine_id, []).append(item)
            for medicine_id, quantity in quantities:
                # Serialize stock, price and packaging updates before reading the latest balance.
                locked = await self.session.execute(update(Medicine).where(
                    Medicine.id == medicine_id, Medicine.pharmacy_id == pharmacy_id,
                    Medicine.is_active.is_(True), Medicine.expiry_date > sold_on, Medicine.unit_price > 0,
                ).values(id=Medicine.id))
                medicine = await self.session.get(Medicine, medicine_id, populate_existing=True) if locked.rowcount else None
                if medicine is None or available_pieces(medicine) < quantity:
                    raise DomainError(409, "Stock changed or the medicine expired. Refresh the cart before completing this sale.")
                size = pack_size(medicine)
                for item in lines.get(medicine_id, []):
                    if item.sale_unit:
                        factor, label = sale_unit(medicine, item.sale_unit)
                        if (size != item.pack_factor or factor != item.unit_factor or label != item.unit_label
                                or price_for(medicine.unit_price, factor, size) != item.unit_price):
                            raise DomainError(409, "The pack or price changed. Select the product again.")
                        item.unit_cost = price_for(medicine.unit_cost, factor, size) if medicine.unit_cost is not None else None
                    item.sold_expiry = medicine.expiry_date
                medicine.stock_quantity, medicine.loose_units = divmod(available_pieces(medicine) - quantity, size)

            sale.invoice_number = f"TEMP-{uuid4().hex}"
            self.session.add(sale)
            await self.session.flush()
            sale.invoice_number = f"INV-{sold_on.year}-{sale.id:05d}"
            if sale.payment_method == "CREDIT" and sale.amount_received:
                await post_account_cash(self.session, sale, sale.cashier_id, sale.amount_received)
            await self.session.flush()
            await self.session.commit()
            await self.session.refresh(sale)
            return sale
        except Exception:
            await self.session.rollback()
            raise

    async def recent_for_pharmacy(self, pharmacy_id: str, limit: int = 6) -> list[Sale]:
        result = await self.session.execute(
            select(Sale)
            .options(selectinload(Sale.items))
            .where(Sale.pharmacy_id == pharmacy_id)
            .order_by(Sale.created_at.desc())
            .limit(limit)
        )
        return list(result.scalars().all())

    async def totals_for_day(self, pharmacy_id: str, start: date, end: date) -> tuple[Decimal, int]:
        start_at, end_at = pharmacy_day_bounds_utc(start, end)
        result = await self.session.execute(
            select(func.coalesce(func.sum(Sale.total), 0), func.count(Sale.id)).where(
                Sale.pharmacy_id == pharmacy_id,
                Sale.created_at >= start_at,
                Sale.created_at < end_at,
            )
        )
        total, count = result.one()
        refunds = await self.session.scalar(select(func.coalesce(func.sum(InvoiceReturn.total), 0)).where(
            InvoiceReturn.sale_id.is_not(None), InvoiceReturn.pharmacy_id == pharmacy_id,
            InvoiceReturn.created_at >= start_at, InvoiceReturn.created_at < end_at))
        return cast(Decimal, total) - (refunds or Decimal(0)), int(count)
