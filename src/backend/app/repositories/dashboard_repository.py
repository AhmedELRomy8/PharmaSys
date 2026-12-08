from datetime import date

from sqlalchemy import Integer, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Medicine


class SQLAlchemyDashboardRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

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
