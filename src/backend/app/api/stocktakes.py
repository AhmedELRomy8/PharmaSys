from datetime import date
from hashlib import sha256
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query
from pydantic import BaseModel, Field
from sqlalchemy import func, select, update

from app.api.dependencies import StockEditor
from app.commands.operations import Amount, Name
from app.api.dependencies import DB
from app.services.transactions import save
from app.core.errors import DomainError
from app.services.package_units import pack_size, sale_unit
from app.models import Medicine, User
from app.operations_models import Purchase, PurchaseLot, StocktakeEntry, Warehouse

router = APIRouter(prefix="/stocktakes", tags=["Stocktake"])
Quantity = Annotated[int, Field(ge=0, le=1000000000)]


class Count(BaseModel):
    request_id: UUID
    medicine_id: int
    expected: Quantity
    expected_loose: Quantity | None = None
    counted_loose: Quantity | None = None
    counted: Quantity
    warehouse_id: int | None = None
    lot_id: int | None = None
    batch: Name | None = None
    expires: date | None = None
    retail_price: Amount | None = None
    unit_cost: Amount | None = None
    note: str = Field(default="", max_length=200)


def stale_count():
    return DomainError(409, "Stock changed. Select the product again and recount.")


@router.post("", status_code=201)
async def post_count(data: Count, user: StockEditor, db: DB):
    # Acquire the product write lock before reading either counter or lot quantities.
    locked = await db.execute(update(Medicine).where(
        Medicine.id == data.medicine_id, Medicine.pharmacy_id == user.pharmacy_id,
        Medicine.is_active.is_(True),
    ).values(id=Medicine.id))
    if locked.rowcount != 1:
        raise DomainError(404, "Product was not found.")
    fingerprint = sha256(data.model_dump_json(exclude={k for k in ("expected_loose", "counted_loose") if getattr(data, k) is None}).encode()).hexdigest()
    previous = await db.scalar(select(StocktakeEntry).where(StocktakeEntry.request_id == str(data.request_id)))
    if previous:
        if previous.fingerprint == fingerprint and previous.user_id == user.id:
            return {"id": previous.id, "difference": previous.counted - previous.before}
        raise DomainError(409, "This count reference was already used.")
    medicine = await db.get(Medicine, data.medicine_id)
    lot_id = data.lot_id
    loose_before = loose_after = 0
    loose_label = ""
    if data.warehouse_id is not None and (data.expected_loose or data.counted_loose):
        raise DomainError(422, "Warehouse counts use whole packs.")
    if data.warehouse_id is None:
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
        if (data.counted or loose_after) and (data.expected or medicine.loose_units) and medicine.expiry_date and expires != medicine.expiry_date:
            raise DomainError(409, "Count a different expiry in a warehouse lot.")
        if (data.counted or loose_after) and not (medicine.unit_price or data.retail_price):
            raise DomainError(422, "Enter the retail price for this product.")
        if data.counted or loose_after:
            medicine.expiry_date = expires
            if not data.expected and not medicine.loose_units:
                medicine.unit_cost = data.unit_cost
        medicine.stock_quantity = data.counted
        medicine.loose_units = loose_after
    else:
        warehouse = await db.scalar(select(Warehouse).where(Warehouse.id == data.warehouse_id, Warehouse.active.is_(True)).with_for_update())
        if not warehouse or warehouse.pharmacy_id != user.pharmacy_id:
            raise DomainError(404, "Warehouse was not found.")
        lots = select(PurchaseLot).outerjoin(Purchase).where(
            PurchaseLot.medicine_id == medicine.id,
            func.coalesce(Purchase.warehouse_id, PurchaseLot.opening_warehouse_id) == warehouse.id,
        )
        if lot_id is not None:
            lot = await db.scalar(lots.where(PurchaseLot.id == lot_id).with_for_update(of=PurchaseLot))
            if lot is None or lot.remaining != data.expected:
                raise stale_count()
            lot.remaining = data.counted
        else:
            if data.expected or not data.batch or not data.expires or not data.counted:
                raise DomainError(422, "Enter the batch, expiry and opening quantity.")
            if await db.scalar(lots.where(PurchaseLot.batch == data.batch, PurchaseLot.expires == data.expires).limit(1)):
                raise DomainError(409, "This batch already exists. Select it to record a count.")
            if not (medicine.unit_price or data.retail_price):
                raise DomainError(422, "Enter the retail price for this product.")
            lot = PurchaseLot(opening_warehouse_id=warehouse.id, medicine_id=medicine.id, batch=data.batch,
                              expires=data.expires, remaining=data.counted, quantity=data.counted,
                              cost=data.unit_cost, retail_price=data.retail_price or medicine.unit_price)
            db.add(lot)
            await db.flush()
            lot_id = lot.id
        expires = lot.expires
    if data.retail_price is not None:
        medicine.unit_price = data.retail_price
    entry = StocktakeEntry(request_id=str(data.request_id), fingerprint=fingerprint, pharmacy_id=user.pharmacy_id,
                           user_id=user.id, medicine_id=medicine.id, warehouse_id=data.warehouse_id,
                           lot_id=lot_id, expires=expires, loose_before=loose_before, loose_counted=loose_after, loose_label=loose_label, before=data.expected, counted=data.counted, note=data.note.strip())
    db.add(entry)
    await save(db, "This count reference was already used.")
    return {"id": entry.id, "difference": entry.counted - entry.before}


@router.get("/lots/{medicine_id}")
async def count_lots(medicine_id: int, user: StockEditor, db: DB):
    query = select(PurchaseLot.id, Warehouse.id.label("warehouse_id"), PurchaseLot.batch,
                   PurchaseLot.expires, PurchaseLot.remaining, Purchase.reference).select_from(PurchaseLot).outerjoin(
        Purchase
    ).join(Warehouse, Warehouse.id == func.coalesce(Purchase.warehouse_id, PurchaseLot.opening_warehouse_id)).where(
        Warehouse.pharmacy_id == user.pharmacy_id, Warehouse.active.is_(True), PurchaseLot.medicine_id == medicine_id
    ).order_by(PurchaseLot.expires, PurchaseLot.id)
    return (await db.execute(query)).mappings().all()


@router.get("/warehouses")
async def warehouses(user: StockEditor, db: DB):
    query = select(Warehouse.id, Warehouse.name).where(Warehouse.pharmacy_id == user.pharmacy_id, Warehouse.active.is_(True)).order_by(Warehouse.name)
    return (await db.execute(query)).mappings().all()


@router.get("")
async def history(user: StockEditor, db: DB, before_id: Annotated[int | None, Query(gt=0)] = None):
    query = select(
        StocktakeEntry.id, Medicine.name, Warehouse.name.label("warehouse"), PurchaseLot.batch,
        StocktakeEntry.expires, StocktakeEntry.before, StocktakeEntry.counted, StocktakeEntry.loose_before, StocktakeEntry.loose_counted, StocktakeEntry.loose_label, StocktakeEntry.note,
        StocktakeEntry.created_at, User.full_name.label("operator"),
    ).select_from(StocktakeEntry).join(Medicine).join(User).outerjoin(Warehouse).outerjoin(
        PurchaseLot, PurchaseLot.id == StocktakeEntry.lot_id
    ).where(StocktakeEntry.pharmacy_id == user.pharmacy_id)
    if before_id is not None:
        query = query.where(StocktakeEntry.id < before_id)
    return (await db.execute(query.order_by(StocktakeEntry.id.desc()).limit(30))).mappings().all()
