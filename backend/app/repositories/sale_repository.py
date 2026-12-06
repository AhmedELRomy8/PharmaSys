from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal
from typing import cast
from uuid import uuid4

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.errors import DomainError
from app.models import Medicine, Sale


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
            for medicine_id, quantity in quantities:
                result = await self.session.execute(
                    update(Medicine)
                    .where(
                        Medicine.id == medicine_id,
                        Medicine.pharmacy_id == pharmacy_id,
                        Medicine.is_active.is_(True),
                        Medicine.stock_quantity >= quantity,
                        Medicine.expiry_date > sold_on,
                    )
                    .values(stock_quantity=Medicine.stock_quantity - quantity)
                )
                if result.rowcount != 1:
                    raise DomainError(
                        409,
                        "Stock changed or the medicine expired. Refresh the cart before completing this sale.",
                    )

            sale.invoice_number = f"TEMP-{uuid4().hex}"
            self.session.add(sale)
            await self.session.flush()
            sale.invoice_number = f"INV-{sold_on.year}-{sale.id:05d}"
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
        start_at = datetime.combine(start, time.min, tzinfo=timezone.utc)
        end_at = datetime.combine(end + timedelta(days=1), time.min, tzinfo=timezone.utc)
        result = await self.session.execute(
            select(func.coalesce(func.sum(Sale.total), 0), func.count(Sale.id)).where(
                Sale.pharmacy_id == pharmacy_id,
                Sale.created_at >= start_at,
                Sale.created_at < end_at,
            )
        )
        total, count = result.one()
        return cast(Decimal, total), int(count)
