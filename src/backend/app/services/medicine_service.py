import secrets

from app.core.clock import pharmacy_today
from app.core.errors import DomainError
from app.core.config import settings
from app.models import Medicine, User
from app.repositories.contracts import MedicineRepository
from app.schemas import MedicineCreate, MedicineUpdate


class MedicineService:
    def __init__(self, medicines: MedicineRepository) -> None:
        self.medicines = medicines

    async def list(self, user: User, search: str | None = None) -> list[Medicine]:
        return await self.medicines.list_for_pharmacy(user.pharmacy_id, search)

    async def create(self, user: User, details: MedicineCreate) -> Medicine:
        if details.expiry_date <= pharmacy_today():
            raise DomainError(422, "Expiry date must be in the future.")
        barcode = (details.barcode or "").strip()
        if barcode and len(barcode) < 3:
            raise DomainError(422, "Barcode must contain at least three characters.")
        if not barcode:
            barcode = f"PS{secrets.token_hex(8).upper()}"
        medicine = Medicine(
            pharmacy_id=user.pharmacy_id or settings.default_pharmacy_id,
            barcode=barcode,
            **details.model_dump(exclude={"barcode"}),
        )
        return await self.medicines.add(medicine)

    async def update(self, user: User, medicine_id: int, changes: MedicineUpdate) -> Medicine:
        medicine = await self.medicines.by_id(medicine_id, user.pharmacy_id)
        if medicine is None:
            raise DomainError(404, "Medicine was not found in this pharmacy.")

        values = changes.model_dump(exclude_unset=True)
        if not values:
            raise DomainError(422, "Provide at least one medicine field to update.")
        if any(value is None for field, value in values.items() if field != "unit_cost"):
            raise DomainError(422, "Medicine fields cannot be empty.")
        if "expiry_date" in values and values["expiry_date"] <= pharmacy_today():
            raise DomainError(422, "Expiry date must be in the future.")
        if values.get("stock_quantity", medicine.stock_quantity) > 0 and not values.get("expiry_date", medicine.expiry_date):
            raise DomainError(422, "Enter a batch expiry before adding stock.")

        for field, value in values.items():
            setattr(medicine, field, value)
        return await self.medicines.save(medicine)

    async def deactivate(self, user: User, medicine_id: int) -> Medicine:
        medicine = await self.medicines.by_id(medicine_id, user.pharmacy_id)
        if medicine is None:
            raise DomainError(404, "Medicine was not found in this pharmacy.")
        medicine.is_active = False
        return await self.medicines.save(medicine)
