from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import DomainError
from app.models import User
from app.repositories import catalog_repository as catalog
from app.repositories.catalog_repository import label_lots as available_lots
from app.repositories.medicine_repository import SQLAlchemyMedicineRepository
from app.schemas import MedicineRead, MedicineUpdate, POSAlternativesPage
from app.services.medicine_service import MedicineService


async def inventory_page(
    user: User, session: AsyncSession, search: str, view: str, field: str, sort: str, offset: int, limit: int
):
    summary, counts, medicines = await SQLAlchemyMedicineRepository(session).inventory_page(
        user.pharmacy_id,
        search.strip(),
        view,
        offset,
        limit,
        field,
        sort,
        include_inactive="inventory_manage" in user.permissions,
    )
    return {
        "summary": summary,
        "counts": counts,
        "count": counts[view],
        "items": [MedicineRead.model_validate(m) for m in medicines],
    }


async def pos_alternatives(
    medicine_id: int, user: User, session: AsyncSession, offset: int, limit: int
) -> POSAlternativesPage:
    matches = await SQLAlchemyMedicineRepository(session).pos_alternatives(
        user.pharmacy_id, medicine_id, offset, limit + 1
    )
    rows = matches or []
    return POSAlternativesPage(
        items=[MedicineRead.model_validate(row) for row in rows[:limit]],
        has_more=len(rows) > limit,
        composition_known=matches is not None,
    )


async def label_lots(medicine_id: int, user: User, session: AsyncSession):
    return await available_lots(session, user.pharmacy_id, medicine_id)


async def update_medicine(medicine_id: int, request: MedicineUpdate, user: User, session: AsyncSession):
    await catalog.lock_for_update(session, user.pharmacy_id, medicine_id)
    medicine = await MedicineService(SQLAlchemyMedicineRepository(session)).update(user, medicine_id, request)
    return MedicineRead.model_validate(medicine)


async def reactivate_medicine(medicine_id: int, user: User, session: AsyncSession):
    item = await catalog.reactivate(session, user.pharmacy_id, medicine_id)
    if item is None:
        raise DomainError(404, "Medicine was not found in this pharmacy.")
    result = MedicineRead.model_validate(item)
    await session.commit()
    return result
