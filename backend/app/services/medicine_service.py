from datetime import date

from app.core.errors import DomainError
from app.core.config import settings
from app.models import Medicine, User
from app.repositories.contracts import MedicineRepository
from app.schemas import MedicineCreate


class MedicineService:
    def __init__(self, medicines: MedicineRepository) -> None:
        self.medicines = medicines

    async def list(self, user: User, search: str | None = None) -> list[Medicine]:
        return await self.medicines.list_for_pharmacy(user.pharmacy_id, search)

    async def create(self, user: User, details: MedicineCreate) -> Medicine:
        if details.expiry_date <= date.today():
            raise DomainError(422, "Expiry date must be in the future.")
        medicine = Medicine(
            pharmacy_id=user.pharmacy_id or settings.default_pharmacy_id,
            **details.model_dump(),
        )
        return await self.medicines.add(medicine)
