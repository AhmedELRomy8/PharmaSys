from datetime import date

from sqlalchemy import Integer, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import pharmacy_day_bounds_utc
from app.models import Medicine, Sale, SaleItem
from app.operations_models import InvoiceReturnLine


class SQLAlchemyDashboardRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def top_medicines(self, pharmacy_id: str, day: date) -> list[tuple[int, str, float]]:
        start, end = pharmacy_day_bounds_utc(day, day)
        # A sale line can have several partial returns. Convert its remaining
        # quantity using the pack configuration captured on the original invoice.
        remaining = SaleItem.quantity - func.coalesce(func.sum(InvoiceReturnLine.quantity), 0)
        lines = (
            select(SaleItem.medicine_id, (remaining * SaleItem.unit_factor * 1.0 / SaleItem.pack_factor).label("packs"))
            .select_from(Sale).join(SaleItem)
            .outerjoin(InvoiceReturnLine, InvoiceReturnLine.sale_item_id == SaleItem.id)
            .where(Sale.pharmacy_id == pharmacy_id, Sale.created_at >= start, Sale.created_at < end)
            .group_by(SaleItem.id, SaleItem.medicine_id, SaleItem.quantity, SaleItem.unit_factor, SaleItem.pack_factor)
            .subquery()
        )
        packs = func.sum(lines.c.packs)
        ranked = (
            select(Medicine.id, Medicine.name, packs).join(lines, Medicine.id == lines.c.medicine_id)
            .where(Medicine.pharmacy_id == pharmacy_id).group_by(Medicine.id, Medicine.name)
            .having(packs > 0).order_by(packs.desc(), Medicine.name, Medicine.id).limit(5)
        )
        return [(med_id, name, float(quantity)) for med_id, name, quantity in await self.session.execute(ranked)]

    async def inventory_counts(
        self,
        pharmacy_id: str,
        today: date,
        expiry_cutoff: date,
    ) -> tuple[int, int, int]:
        valid_stock = Medicine.expiry_date > today
        result = await self.session.execute(
            select(
                func.coalesce(func.sum(Medicine.stock_quantity).filter(valid_stock), 0),
                func.coalesce(
                    func.sum(((Medicine.stock_quantity < Medicine.min_stock) | ((Medicine.stock_quantity == Medicine.min_stock) & (Medicine.loose_units == 0))).cast(Integer)).filter(valid_stock),
                    0,
                ),
                func.coalesce(
                    func.sum(
                        ((Medicine.expiry_date > today) & (Medicine.expiry_date <= expiry_cutoff)).cast(Integer)
                    ),
                    0,
                ),
            ).where(
                Medicine.pharmacy_id == pharmacy_id,
                Medicine.is_active.is_(True),
            )
        )
        stock, low_stock, expiring = result.one()
        return int(stock), int(low_stock), int(expiring)
