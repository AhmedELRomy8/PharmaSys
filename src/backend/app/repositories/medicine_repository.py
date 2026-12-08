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
        result = await self.session.execute(query.order_by(((Medicine.stock_quantity > 0) | (Medicine.loose_units > 0)).desc(), Medicine.name, Medicine.id).limit(limit))
        return list(result.scalars().all())

    async def pos_alternatives(self, pharmacy_id: str, medicine_id: int, offset: int, limit: int) -> list[Medicine] | None:
        scope = self._query(pharmacy_id)
        source = await self.session.scalar(scope.where(Medicine.id == medicine_id))
        if source is None:
            raise DomainError(404, "Product was not found.")
        if not source.composition:
            return None
        query = scope.where(
            Medicine.id != source.id,
            Medicine.composition == source.composition,
            (Medicine.stock_quantity > 0) | (Medicine.loose_units > 0),
            Medicine.expiry_date > pharmacy_today(),
            Medicine.unit_price > 0,
        )
        # Many imported packages only record strength/form in the trade name. Keep those
        # available for pharmacist review but exclude explicit conflicts in structured fields.
        for column, value in ((Medicine.dosage, source.dosage), (Medicine.dosage_form, source.dosage_form)):
            if value and value.strip():
                recorded = func.lower(func.trim(column))
                query = query.where(or_(recorded == "", recorded == value.strip().lower()))
        rows = await self.session.scalars(query.order_by(Medicine.name, Medicine.id).offset(offset).limit(limit))
        return list(rows)

    async def inventory_page(self, pharmacy_id, search, view, offset, limit, field="all"):
        today = pharmacy_today()
        valid = Medicine.expiry_date > today
        low = valid & ((Medicine.stock_quantity < Medicine.min_stock) | ((Medicine.stock_quantity == Medicine.min_stock) & (Medicine.loose_units == 0)))
        soon = valid & (Medicine.expiry_date <= today + timedelta(days=90))
        summary = (await self.session.execute(select(
            func.count().label("total"),
            func.coalesce(func.sum(Medicine.stock_quantity).filter(valid), 0).label("units"),
            func.coalesce(func.sum(Medicine.loose_units).filter(valid), 0).label("loose"),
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
