from datetime import date
from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field, StringConstraints
from sqlalchemy import case, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.dependencies import PurchasingUser, TreasuryUser
from app.core.clock import pharmacy_today
from app.core.errors import DomainError
from app.db import get_session
from app.models import Medicine, Shift
from app.operations_models import (
    CounterTransfer,
    HandoverReview,
    Purchase,
    PurchaseLot,
    Supplier,
    TreasuryEntry,
    Warehouse,
)
from app.services.treasury import movement_report

router = APIRouter(prefix="/operations", tags=["Pharmacy operations"])
DB = Annotated[AsyncSession, Depends(get_session)]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
Amount = Annotated[Decimal, Field(gt=0, max_digits=12, decimal_places=2)]
Units = Annotated[int, Field(gt=0, le=1000000)]


class Named(BaseModel):
    name: Name


class Line(BaseModel):
    medicine_id: int
    batch: Name
    expires: date
    quantity: Units
    cost: Amount
    retail_price: Amount | None = None


class Receipt(BaseModel):
    warehouse_id: int
    supplier_id: int
    reference: Name
    method: Literal["CASH", "CARD"]
    lines: list[Line] = Field(min_length=1, max_length=100)


class Transfer(BaseModel):
    quantity: Units
    request_id: UUID


class CashMovement(BaseModel):
    direction: Literal["IN", "OUT"]
    amount: Amount
    reason: Name
    request_id: UUID


class Review(BaseModel):
    note: Name


async def save(db, conflict):
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise DomainError(409, conflict) from exc


@router.get("/stock")
async def stock(user: PurchasingUser, db: DB, medicine_id: int | None = None):
    async def names(model):
        result = await db.execute(
            select(model.id, model.name)
            .where(model.pharmacy_id == user.pharmacy_id)
            .order_by(model.name)
        )
        return result.mappings().all()

    query = (
        select(
            PurchaseLot.id,
            Warehouse.id.label("warehouse_id"),
            Medicine.name,
            Warehouse.name.label("warehouse"),
            Supplier.name.label("supplier"),
            Purchase.reference,
            PurchaseLot.batch,
            PurchaseLot.expires,
            PurchaseLot.cost,
            PurchaseLot.retail_price,
            PurchaseLot.quantity,
            PurchaseLot.remaining,
        )
        .select_from(PurchaseLot)
        .outerjoin(Purchase)
        .join(Medicine, Medicine.id == PurchaseLot.medicine_id)
        .join(Warehouse, Warehouse.id == func.coalesce(Purchase.warehouse_id, PurchaseLot.opening_warehouse_id))
        .outerjoin(Supplier, Supplier.id == Purchase.supplier_id)
        .where(Warehouse.pharmacy_id == user.pharmacy_id)
        .order_by(PurchaseLot.id.desc())
    )
    if medicine_id is not None:
        query = query.where(PurchaseLot.medicine_id == medicine_id)
    lots = await db.execute(query)
    return {
        "warehouses": await names(Warehouse),
        "suppliers": await names(Supplier),
        "lots": lots.mappings().all(),
    }


@router.get("/reorder-draft")
async def reorder_draft(user: PurchasingUser, db: DB):
    today = pharmacy_today()
    warehouse_packs = (
        select(PurchaseLot.medicine_id, func.sum(PurchaseLot.remaining).label("packs"))
        .select_from(PurchaseLot).outerjoin(Purchase)
        .join(Warehouse, Warehouse.id == func.coalesce(Purchase.warehouse_id, PurchaseLot.opening_warehouse_id))
        .where(Warehouse.pharmacy_id == user.pharmacy_id, PurchaseLot.expires > today, PurchaseLot.remaining > 0)
        .group_by(PurchaseLot.medicine_id).subquery()
    )
    # Minimum levels and supplier orders use whole packs. A partial pack cannot fill a missing pack.
    counter = case((Medicine.expiry_date > today, Medicine.stock_quantity), else_=0)
    available = counter + func.coalesce(warehouse_packs.c.packs, 0)
    shortfall = Medicine.min_stock - available
    query = (
        select(Medicine.id, Medicine.name, Medicine.barcode, Medicine.min_stock,
               available.label("available"), shortfall.label("suggested"))
        .outerjoin(warehouse_packs, warehouse_packs.c.medicine_id == Medicine.id)
        .where(Medicine.pharmacy_id == user.pharmacy_id, Medicine.is_active.is_(True),
               Medicine.min_stock > 0, shortfall > 0)
        .order_by(shortfall.desc(), Medicine.name, Medicine.id)
    )
    return (await db.execute(query)).mappings().all()


@router.post("/directories/{kind}", status_code=201)
async def directory(kind: Literal["warehouses", "suppliers"], data: Named, user: PurchasingUser, db: DB):
    model = Warehouse if kind == "warehouses" else Supplier
    obj = model(pharmacy_id=user.pharmacy_id, name=data.name)
    db.add(obj)
    await save(db, "This name already exists.")
    return {"id": obj.id, "name": obj.name}


@router.post("/purchases", status_code=201)
async def receive(data: Receipt, user: PurchasingUser, db: DB):
    for model, key in [(Warehouse, data.warehouse_id), (Supplier, data.supplier_id)]:
        obj = await db.get(model, key)
        if not obj or obj.pharmacy_id != user.pharmacy_id:
            raise DomainError(404, "Warehouse or supplier was not found.")
    ids = {line.medicine_id for line in data.lines}
    found = set(
        await db.scalars(
            select(Medicine.id).where(
                Medicine.id.in_(ids),
                Medicine.pharmacy_id == user.pharmacy_id,
                Medicine.is_active.is_(True),
            )
        )
    )
    if found != ids or any(line.expires <= pharmacy_today() for line in data.lines):
        raise DomainError(422, "Choose active products and a future expiry for each lot.")
    prices: dict[int, Decimal] = {}
    for line in data.lines:
        if line.retail_price is not None:
            if line.medicine_id in prices and prices[line.medicine_id] != line.retail_price:
                raise DomainError(422, "Use one retail price for each product on this invoice.")
            prices[line.medicine_id] = line.retail_price
    value = sum(line.cost * line.quantity for line in data.lines)
    bill = Purchase(
        pharmacy_id=user.pharmacy_id,
        user_id=user.id,
        warehouse_id=data.warehouse_id,
        supplier_id=data.supplier_id,
        reference=data.reference,
        method=data.method,
        total=value,
    )
    db.add(bill)
    try:
        await db.flush()
        for medicine_id, price in prices.items():
            await db.execute(update(Medicine).where(
                Medicine.id == medicine_id, Medicine.pharmacy_id == user.pharmacy_id
            ).values(unit_price=price))
        for line in data.lines:
            db.add(PurchaseLot(purchase_id=bill.id, remaining=line.quantity, **line.model_dump()))
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise DomainError(409, "This supplier invoice was already received.") from exc
    return {"id": bill.id, "total": value}


@router.post("/lots/{lot_id}/transfer", status_code=201)
async def transfer(lot_id: int, data: Transfer, user: PurchasingUser, db: DB):
    lot = await db.scalar(
        select(PurchaseLot)
        .join(Medicine, Medicine.id == PurchaseLot.medicine_id)
        .where(PurchaseLot.id == lot_id, Medicine.pharmacy_id == user.pharmacy_id)
    )
    if not lot or lot.expires <= pharmacy_today():
        raise DomainError(409, "Choose an unexpired lot in this pharmacy.")
    result = await db.execute(
        update(PurchaseLot)
        .where(PurchaseLot.id == lot_id, PurchaseLot.remaining >= data.quantity)
        .values(remaining=PurchaseLot.remaining - data.quantity)
    )
    if result.rowcount != 1:
        raise DomainError(409, "Warehouse quantity is insufficient.")
    # The current POS catalog has one expiry per SKU. Keep unlike batches in reserve.
    medicine = await db.get(Medicine, lot.medicine_id, with_for_update=True)
    if not medicine.is_active or ((medicine.stock_quantity or medicine.loose_units) and medicine.expiry_date != lot.expires):
        raise DomainError(409, "Sell through the existing counter expiry before moving this lot.")
    old = Decimal(medicine.stock_quantity) + Decimal(medicine.loose_units) / (medicine.strips_per_pack * medicine.pieces_per_strip)
    if lot.cost is None:
        medicine.unit_cost = None
    elif old == 0 or medicine.unit_cost is not None:
        medicine.unit_cost = (
            ((medicine.unit_cost or 0) * old + lot.cost * data.quantity) / (old + data.quantity)
        ).quantize(Decimal("0.01"))
    medicine.stock_quantity += data.quantity
    medicine.expiry_date = lot.expires
    db.add(
        CounterTransfer(
            request_id=str(data.request_id), lot_id=lot.id, user_id=user.id, quantity=data.quantity
        )
    )
    await save(db, "This transfer was already posted.")
    return {"quantity": data.quantity}


@router.post("/cash", status_code=201)
async def cash(data: CashMovement, user: TreasuryUser, db: DB):
    db.add(
        TreasuryEntry(
            pharmacy_id=user.pharmacy_id,
            user_id=user.id,
            request_id=str(data.request_id),
            reason=data.reason,
            amount=data.amount if data.direction == "IN" else -data.amount,
        )
    )
    await save(db, "This cash movement was already posted.")
    return {"posted": True}


@router.post("/handovers/{shift_id}", status_code=201)
async def review(shift_id: int, data: Review, user: TreasuryUser, db: DB):
    shift = await db.get(Shift, shift_id)
    if not shift or shift.pharmacy_id != user.pharmacy_id or not shift.ended_at:
        raise DomainError(409, "Choose a closed shift in this pharmacy.")
    db.add(HandoverReview(shift_id=shift_id, reviewer_id=user.id, note=data.note))
    await save(db, "This handover was already reviewed.")
    return {"reviewed": True}


@router.get("/movements")
async def report(start: date, end: date, user: TreasuryUser, db: DB):
    if start > end or (end - start).days > 366:
        raise DomainError(422, "Choose a date range of up to one year.")
    return await movement_report(db, user.pharmacy_id, start, end)
