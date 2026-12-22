from hashlib import sha256

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import DomainError
from app.models import User
from app.repositories import checkout_repository as checkouts
from app.repositories.medicine_repository import SQLAlchemyMedicineRepository
from app.repositories.sale_repository import SQLAlchemySaleRepository
from app.schemas import SaleCreate, SaleRead
from app.services.sale_service import SaleService


async def original_receipt(sale_id: int, user: User, session: AsyncSession):
    row = await checkouts.invoice_with_operator(session, user.pharmacy_id, sale_id)
    if row is None:
        raise DomainError(404, "Invoice was not found.")
    return {"sale": SaleRead.model_validate(row[0]), "operator": row[1]}


def checkout_fingerprint(request: SaleCreate) -> str:
    # Preserve pre-upgrade account retries, whose lines contained only ID and quantity.
    omitted = {}
    for index, item in enumerate(request.items):
        if item.sale_unit == "cash":
            continue
        fields = {
            key
            for key in ("expected_price", "expected_unit_factor", "expected_pack_factor")
            if getattr(item, key) is None
        }
        if item.sale_unit == "pack":
            fields.add("sale_unit")
        omitted[index] = fields
    exclude = {"items": omitted}
    if request.delivery_address is None and not request.delivery_fee:
        exclude.update(delivery_address=True, delivery_fee=True)
    return sha256(request.model_dump_json(exclude=exclude).encode()).hexdigest()


async def checkout(request: SaleCreate, user: User, session: AsyncSession) -> SaleRead:
    fingerprint = None
    if request.checkout_key is not None:
        await checkouts.lock_checkout(session, user, request.customer_id)
        fingerprint = checkout_fingerprint(request)
        previous = await checkouts.by_key(session, request.checkout_key)
        if previous:
            if (
                previous.pharmacy_id != user.pharmacy_id
                or previous.cashier_id != user.id
                or previous.checkout_hash != fingerprint
            ):
                raise DomainError(409, "Checkout reference was already used.")
            return SaleRead.model_validate(previous)
    sale = await SaleService(
        SQLAlchemyMedicineRepository(session),
        SQLAlchemySaleRepository(session),
    ).checkout(user, request, checkout_hash=fingerprint)
    return SaleRead.model_validate(sale)
