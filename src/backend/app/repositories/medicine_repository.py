from datetime import timedelta

from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import DomainError
from app.core.clock import pharmacy_today
from app.models import Medicine


class SQLAlchemyMedicineRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    def _query(self, pharmacy_id: str, search: str | None = None):
        query = select(Medicine).where(
            Medicine.pharmacy_id == pharmacy_id,
            Medicine.is_active.is_(True),
        )
        if search:
            term = search.strip()
            match = "%" + term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
            query = query.where(
                or_(
                    Medicine.name.ilike(match, escape="\\"),
                    Medicine.generic_name.ilike(match, escape="\\"),
                    Medicine.barcode.ilike(match, escape="\\"),
                    Medicine.manufacturer.ilike(match, escape="\\"),
                    Medicine.dosage.ilike(match, escape="\\"),
                )
            )
        return query

    async def list_for_pharmacy(self, pharmacy_id: str, search: str | None = None, limit: int = 500) -> list[Medicine]:
        if search and limit <= 8:
            exact = await self.session.scalar(self._query(pharmacy_id).where(Medicine.barcode == search.strip()))
            if exact is not None:
                return [exact]
        query = self._query(pharmacy_id, search)
        result = await self.session.execute(query.order_by((Medicine.stock_quantity > 0).desc(), Medicine.name, Medicine.id).limit(limit))
        return list(result.scalars().all())

    async def inventory_page(self, pharmacy_id, search, view, offset, limit, field="all"):
        today = pharmacy_today()
        valid = Medicine.expiry_date > today
        low = valid & (Medicine.stock_quantity <= Medicine.min_stock)
        soon = valid & (Medicine.expiry_date <= today + timedelta(days=90))
        summary = (await self.session.execute(select(
            func.count().label("total"),
            func.coalesce(func.sum(Medicine.stock_quantity).filter(valid), 0).label("units"),
            func.count().filter(low).label("low"),
            func.count().filter(soon).label("expiring"),
        ).where(Medicine.pharmacy_id == pharmacy_id, Medicine.is_active.is_(True)))).mappings().one()
        query = self._query(pharmacy_id, search if field == "all" else None)
        if field != "all" and search:
            column = Medicine.generic_name if field == "ingredient" else Medicine.manufacturer
            query = query.where(column.icontains(search.strip(), autoescape=True))
        if view != "all":
            query = query.where({"low": low, "expiring": soon, "attention": low | soon}[view])
        count = await self.session.scalar(select(func.count()).select_from(query.subquery())) if search or view != "all" else summary["total"]
        ordering = (low.desc(), Medicine.stock_quantity, Medicine.expiry_date) if view == "attention" else ()
        items = await self.session.scalars(query.order_by(*ordering, Medicine.name, Medicine.id).offset(offset).limit(limit))
        return summary, count, items.all()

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
        from app.services.composition import composition_key
        medicine.composition = composition_key(medicine.generic_name)
        try:
            await self.session.commit()
        except IntegrityError as error:
            await self.session.rollback()
            raise DomainError(409, "A medicine with this barcode already exists.") from error
        await self.session.refresh(medicine)
        return medicine
