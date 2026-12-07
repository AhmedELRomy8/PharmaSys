from app.models import Medicine, User
from app.repositories.contracts import MedicineRepository


class CatalogService:
    def __init__(self, medicines: MedicineRepository) -> None:
        self.medicines = medicines

    async def search(self, user: User, search: str | None = None) -> list[Medicine]:
        return await self.medicines.list_for_pharmacy(user.pharmacy_id, search)
