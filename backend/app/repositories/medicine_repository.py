from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Medicine


class SQLAlchemyMedicineRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def list_for_pharmacy(self, pharmacy_id: str, search: str | None = None) -> list[Medicine]:
        query = select(Medicine).where(
            Medicine.pharmacy_id == pharmacy_id,
            Medicine.is_active.is_(True),
        )
        if search:
            match = f"%{search.strip()}%"
            query = query.where(
                or_(
                    Medicine.name.ilike(match),
                    Medicine.generic_name.ilike(match),
                    Medicine.barcode.ilike(match),
                    Medicine.manufacturer.ilike(match),
                )
            )
        result = await self.session.execute(query.order_by(Medicine.name).limit(500))
        return list(result.scalars().all())

    async def by_id(self, medicine_id: int, pharmacy_id: str) -> Medicine | None:
        result = await self.session.execute(
            select(Medicine).where(
                Medicine.id == medicine_id,
                Medicine.pharmacy_id == pharmacy_id,
                Medicine.is_active.is_(True),
            )
        )
        return result.scalar_one_or_none()
