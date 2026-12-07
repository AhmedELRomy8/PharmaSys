from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import DomainError
from app.models import Medicine


class SQLAlchemyMedicineRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def list_for_pharmacy(self, pharmacy_id: str, search: str | None = None, limit: int = 500) -> list[Medicine]:
        query = select(Medicine).where(
            Medicine.pharmacy_id == pharmacy_id,
            Medicine.is_active.is_(True),
        )
        if search:
            term = search.strip()
            match = "%" + term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
            if limit <= 8:
                exact = await self.session.scalar(query.where(Medicine.barcode == term))
                if exact is not None:
                    return [exact]
            query = query.where(
                or_(
                    Medicine.name.ilike(match, escape="\\"),
                    Medicine.generic_name.ilike(match, escape="\\"),
                    Medicine.barcode.ilike(match, escape="\\"),
                    Medicine.manufacturer.ilike(match, escape="\\"),
                    Medicine.dosage.ilike(match, escape="\\"),
                )
            )
        result = await self.session.execute(query.order_by(Medicine.name, Medicine.id).limit(limit))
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

    async def add(self, medicine: Medicine) -> Medicine:
        self.session.add(medicine)
        return await self._commit(medicine)

    async def save(self, medicine: Medicine) -> Medicine:
        return await self._commit(medicine)

    async def _commit(self, medicine: Medicine) -> Medicine:
        try:
            await self.session.commit()
        except IntegrityError as error:
            await self.session.rollback()
            raise DomainError(409, "A medicine with this barcode already exists.") from error
        await self.session.refresh(medicine)
        return medicine
