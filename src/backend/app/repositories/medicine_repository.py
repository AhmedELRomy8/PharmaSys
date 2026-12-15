from datetime import timedelta

from sqlalchemy import case, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import DomainError
from app.core.clock import pharmacy_today
from app.models import Medicine


class SQLAlchemyMedicineRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    def _query(self, pharmacy_id: str, search: str | None = None, *, active: bool = True):
        query = select(Medicine).where(
            Medicine.pharmacy_id == pharmacy_id,
            Medicine.is_active.is_(active),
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

    def _inventory_search(self, pharmacy_id, search, field, *, active=True):
        query = self._query(pharmacy_id, search if field == "all" else None, active=active)
        if field != "all" and search:
            column = {"name": Medicine.name, "barcode": Medicine.barcode,
                      "ingredient": Medicine.generic_name, "company": Medicine.manufacturer}[field]
            query = query.where(column.icontains(search.strip(), autoescape=True))
        return query

    async def inventory_page(self, pharmacy_id, search, view, offset, limit, field="all", sort="default",
                             *, include_inactive=False):
        if view == "inactive" and not include_inactive:
            raise DomainError(403, "You do not have permission for this action.")
        today = pharmacy_today()
        valid = Medicine.expiry_date > today
        stocked = (Medicine.stock_quantity > 0) | (Medicine.loose_units > 0)
        low = valid & ((Medicine.stock_quantity < Medicine.min_stock) |
                       ((Medicine.stock_quantity == Medicine.min_stock) & (Medicine.loose_units == 0)))
        soon = valid & (Medicine.expiry_date <= today + timedelta(days=90))
        # The dashboard's attention list still includes depleted products with a recorded expiry.
        views = {"low": stocked & low, "out": ~stocked, "expiring": stocked & soon, "attention": low | soon}
        totals = [func.count().label("all"), *(
            func.count().filter(condition).label(key) for key, condition in views.items()
        )]
        scope = self._query(pharmacy_id)
        aggregate = (await self.session.execute(scope.with_only_columns(
            *totals,
            func.coalesce(func.sum(Medicine.stock_quantity).filter(valid), 0).label("units"),
            func.coalesce(func.sum(Medicine.loose_units).filter(valid), 0).label("loose"),
        ))).mappings().one()
        summary = {"total": aggregate["all"], "units": aggregate["units"], "loose": aggregate["loose"],
                   "low": aggregate["low"], "expiring": aggregate["expiring"], "today": today}
        query = self._inventory_search(pharmacy_id, search, field)
        counts = {key: aggregate[key] for key in ("all", *views)}
        if search:
            counts = dict((await self.session.execute(query.with_only_columns(*totals))).mappings().one())
        if include_inactive:
            inactive = self._inventory_search(pharmacy_id, search, field, active=False)
            counts["inactive"] = await self.session.scalar(inactive.with_only_columns(func.count()))
            if view == "inactive":
                query = inactive
        if view in views:
            query = query.where(views[view])
        # Imported names are stored as "English · Arabic". Keep the stored name intact.
        separator = func.instr(Medicine.name, " · ")
        arabic_name = case((separator > 0, func.substr(Medicine.name, separator + 3)), else_=Medicine.name)
        ordering = {
            "default": (stocked.desc(),),
            "name": (func.lower(Medicine.name),),
            "name_ar": (arabic_name,),
            "stock": (Medicine.stock_quantity, Medicine.loose_units /
                      (Medicine.strips_per_pack * Medicine.pieces_per_strip)),
            "expiry": (Medicine.expiry_date.asc().nulls_last(),),
            "price": ((Medicine.unit_price <= 0), Medicine.unit_price),
        }[sort]
        if view == "attention":
            ordering = (low.desc(), Medicine.stock_quantity, Medicine.expiry_date)
        items = await self.session.scalars(query.order_by(*ordering, Medicine.name, Medicine.id).offset(offset).limit(limit))
        return summary, counts, items.all()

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
