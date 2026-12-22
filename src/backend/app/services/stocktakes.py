from hashlib import sha256

from sqlalchemy.ext.asyncio import AsyncSession

from app.commands.stocktakes import Count
from app.core.errors import DomainError
from app.models import Medicine, User
from app.operations_models import PurchaseLot, StocktakeEntry
from app.repositories import stocktake_repository as counts
from app.services.package_units import pack_size, sale_unit
from app.services.transactions import save


def stale_count():
    return DomainError(409, "Stock changed. Select the product again and recount.")


def _count_counter(data: Count, medicine: Medicine):
    lot_id = data.lot_id
    loose_label = ""
    loose_before = medicine.loose_units
    loose_after = loose_before if data.counted_loose is None else data.counted_loose
    if data.counted_loose is not None and data.expected_loose != loose_before:
        raise stale_count()
    if loose_after >= pack_size(medicine):
        raise DomainError(422, "Enter whole packs separately from loose units.")
    if pack_size(medicine) > 1:
        _, loose_label = sale_unit(medicine, "piece" if medicine.pieces_per_strip > 1 else "strip")
    if lot_id is not None or data.batch is not None:
        raise DomainError(422, "Choose a warehouse for this lot.")
    if medicine.stock_quantity != data.expected:
        raise stale_count()
    expires = data.expires or (medicine.expiry_date if data.expected or medicine.loose_units else None)
    if (data.counted or loose_after) and not expires:
        raise DomainError(422, "Enter the expiry printed on the pack.")
    if (
        (data.counted or loose_after)
        and (data.expected or medicine.loose_units)
        and medicine.expiry_date
        and expires != medicine.expiry_date
    ):
        raise DomainError(409, "Count a different expiry in a warehouse lot.")
    if (data.counted or loose_after) and not (medicine.unit_price or data.retail_price):
        raise DomainError(422, "Enter the retail price for this product.")
    if data.counted or loose_after:
        medicine.expiry_date = expires
        if not data.expected and not medicine.loose_units:
            medicine.unit_cost = data.unit_cost
    medicine.stock_quantity = data.counted
    medicine.loose_units = loose_after
    return expires, loose_before, loose_after, loose_label


async def _count_warehouse(db, data: Count, medicine: Medicine, user: User):
    lot_id = data.lot_id
    warehouse = await counts.warehouse(db, data.warehouse_id)
    if not warehouse or warehouse.pharmacy_id != user.pharmacy_id:
        raise DomainError(404, "Warehouse was not found.")

    if lot_id is not None:
        lot = await counts.lock_lot(db, medicine.id, warehouse.id, lot_id)
        if lot is None or lot.remaining != data.expected:
            raise stale_count()
        lot.remaining = data.counted
    else:
        if data.expected or not data.batch or not data.expires or not data.counted:
            raise DomainError(422, "Enter the batch, expiry and opening quantity.")
        if await counts.matching_batch(db, medicine.id, warehouse.id, data.batch, data.expires):
            raise DomainError(409, "This batch already exists. Select it to record a count.")
        if not (medicine.unit_price or data.retail_price):
            raise DomainError(422, "Enter the retail price for this product.")
        lot = PurchaseLot(
            opening_warehouse_id=warehouse.id,
            medicine_id=medicine.id,
            batch=data.batch,
            expires=data.expires,
            remaining=data.counted,
            quantity=data.counted,
            cost=data.unit_cost,
            retail_price=data.retail_price or medicine.unit_price,
        )
        db.add(lot)
        await db.flush()
        lot_id = lot.id
    expires = lot.expires
    return lot_id, expires


async def post_count(data: Count, user: User, db: AsyncSession):
    await counts.lock_product(db, user.pharmacy_id, data.medicine_id)
    fingerprint = sha256(
        data.model_dump_json(
            exclude={k for k in ("expected_loose", "counted_loose") if getattr(data, k) is None}
        ).encode()
    ).hexdigest()
    previous = await counts.previous_count(db, data.request_id)
    if previous:
        if previous.fingerprint == fingerprint and previous.user_id == user.id:
            return {"id": previous.id, "difference": previous.counted - previous.before}
        raise DomainError(409, "This count reference was already used.")
    medicine = await counts.product(db, data.medicine_id)
    lot_id = data.lot_id
    loose_before = loose_after = 0
    loose_label = ""
    if data.warehouse_id is not None and (data.expected_loose or data.counted_loose):
        raise DomainError(422, "Warehouse counts use whole packs.")
    if data.warehouse_id is None:
        expires, loose_before, loose_after, loose_label = _count_counter(data, medicine)
    else:
        lot_id, expires = await _count_warehouse(db, data, medicine, user)
    if data.retail_price is not None:
        medicine.unit_price = data.retail_price
    entry = StocktakeEntry(
        request_id=str(data.request_id),
        fingerprint=fingerprint,
        pharmacy_id=user.pharmacy_id,
        user_id=user.id,
        medicine_id=medicine.id,
        warehouse_id=data.warehouse_id,
        lot_id=lot_id,
        expires=expires,
        loose_before=loose_before,
        loose_counted=loose_after,
        loose_label=loose_label,
        before=data.expected,
        counted=data.counted,
        note=data.note.strip(),
    )
    db.add(entry)
    await save(db, "This count reference was already used.")
    return {"id": entry.id, "difference": entry.counted - entry.before}


async def count_lots(medicine_id: int, user: User, db: AsyncSession):
    return await counts.count_lots(db, user.pharmacy_id, medicine_id)


async def warehouses(user: User, db: AsyncSession):
    return await counts.warehouses(db, user.pharmacy_id)


async def history(user: User, db: AsyncSession, before_id: int | None):
    return await counts.history(db, user.pharmacy_id, before_id)
