from calendar import monthrange
from datetime import date
from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field, StringConstraints, field_validator
from sqlalchemy import case, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.dependencies import PurchasingUser, TreasuryUser
from app.core.clock import pharmacy_today
from app.core.errors import DomainError
from app.db import get_session
from app.models import Medicine, Shift, User
from app.operations_models import (
    CounterTransfer,
    HandoverReview,
    Purchase,
    PurchaseLot,
    Supplier,
    SupplierEntry,
    StocktakeEntry,
    TreasuryEntry,
    Warehouse,
)
from app.services.package_units import PIECES, validate_pack
from app.services.sale_service import money
from app.services.treasury import movement_report

router = APIRouter(prefix="/operations", tags=["Pharmacy operations"])
DB = Annotated[AsyncSession, Depends(get_session)]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
Amount = Annotated[Decimal, Field(gt=0, max_digits=12, decimal_places=2)]
Units = Annotated[int, Field(gt=0, le=1000000)]


class Named(BaseModel):
    name: Name
    contact: str = Field(default="", max_length=100)
    address: str = Field(default="", max_length=200)


class NewDirectory(Named):
    opening_balance: Decimal = Field(default=Decimal(0), max_digits=14, decimal_places=2)


class Settlement(BaseModel):
    direction: Literal["PAY", "COLLECT"]
    method: Literal["CASH", "CARD"]
    amount: Decimal = Field(gt=0, max_digits=14, decimal_places=2)
    note: str = Field(default="", max_length=160)
    request_id: UUID


class PackSpec(BaseModel):
    dosage_form: str = Field(max_length=40)
    strips_per_pack: int = Field(ge=1, le=1000)
    pieces_per_strip: int = Field(ge=1, le=1000)


class PackChange(BaseModel):
    expected: PackSpec
    updated: PackSpec


class Line(BaseModel):
    medicine_id: int
    batch: str = Field(default="", max_length=100)
    expires: date
    quantity: Units
    cost: Amount
    retail_price: Amount | None = None
    discount_percent: Decimal | None = Field(default=None, ge=0, lt=100, decimal_places=2)
    vat_percent: Decimal = Field(default=Decimal(0), ge=0, le=100, decimal_places=2)
    vat_amount: Decimal | None = Field(default=None, ge=0, max_digits=12, decimal_places=2)
    price_basis: Literal["cost", "discount"] = "cost"
    pack: PackChange | None = None

    @field_validator("expires", mode="before")
    @classmethod
    def month_end(cls, value):
        # Older clients submit an exact date. New invoices supply just YYYY-MM.
        if isinstance(value, str) and len(value) == 7 and value[4] == "-":
            first = date.fromisoformat(value + "-01")
            return first.replace(day=monthrange(first.year, first.month)[1])
        return value

    def purchase_cost(self) -> Decimal:
        # Validate the direction the operator used. A rounded percentage may not
        # reconstruct the original price on expensive packs.
        if self.discount_percent is not None:
            retail = self.retail_price
            if not retail or self.cost > retail:
                raise DomainError(422, "Check the retail price and pharmacy price.")
            if self.price_basis == "discount":
                valid = money(retail * (100 - self.discount_percent) / 100) == self.cost
            else:
                valid = money((retail - self.cost) * 100 / retail) == self.discount_percent
            if not valid:
                raise DomainError(422, "The pharmacy price and discount do not match.")
        if self.vat_percent and self.vat_amount is not None:
            raise DomainError(422, "Enter VAT as an amount or a percentage.")
        gross = self.cost + (self.vat_amount if self.vat_amount is not None else money(self.cost * self.vat_percent / 100))
        if gross >= Decimal(10000000000):
            raise DomainError(422, "Invoice total is too large.")
        return gross


class Receipt(BaseModel):
    warehouse_id: int
    supplier_id: int
    reference: Name
    invoice_date: date = Field(default_factory=pharmacy_today)
    method: Literal["CASH", "CARD"]
    paid: Decimal | None = Field(default=None, ge=0, max_digits=14, decimal_places=2)
    expected_balance: Decimal | None = Field(default=None, max_digits=18, decimal_places=2)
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
    balances = {key: (balance, changed) for key, balance, changed in await db.execute(
        select(SupplierEntry.supplier_id, func.sum(SupplierEntry.change),
               func.count().filter(SupplierEntry.change != 0))
        .where(SupplierEntry.pharmacy_id == user.pharmacy_id).group_by(SupplierEntry.supplier_id)
    )}

    async def names(model):
        result = await db.execute(
            select(model.id, model.name, model.contact, model.address, model.active)
            .where(model.pharmacy_id == user.pharmacy_id)
            .order_by(model.name)
        )
        rows = [dict(row) for row in result.mappings()]
        if model is Supplier:
            for row in rows:
                balance, changed = balances.get(row["id"], (0, 0))
                row.update(balance=balance, can_open_balance=not changed)
        return rows

    query = (
        select(
            PurchaseLot.id,
            PurchaseLot.purchase_id,
            PurchaseLot.medicine_id,
            PurchaseLot.invoice_name,
            PurchaseLot.invoice_barcode,
            Warehouse.id.label("warehouse_id"),
            Medicine.name,
            Medicine.barcode,
            Warehouse.name.label("warehouse"),
            Supplier.name.label("supplier"),
            Purchase.reference,
            PurchaseLot.batch,
            PurchaseLot.expires,
            PurchaseLot.cost,
            PurchaseLot.retail_price,
            PurchaseLot.pharmacy_price,
            PurchaseLot.discount_percent,
            PurchaseLot.vat_percent,
            PurchaseLot.vat_amount,
            PurchaseLot.quantity,
            PurchaseLot.remaining,
        )
        .select_from(PurchaseLot)
        .outerjoin(Purchase)
        .join(Medicine, Medicine.id == PurchaseLot.medicine_id)
        .join(Warehouse, Warehouse.id == func.coalesce(Purchase.warehouse_id, PurchaseLot.opening_warehouse_id))
        .outerjoin(Supplier, Supplier.id == Purchase.supplier_id)
        .where(Warehouse.pharmacy_id == user.pharmacy_id, Medicine.pharmacy_id == user.pharmacy_id)
        .order_by(PurchaseLot.id.desc())
    )
    if medicine_id is not None:
        query = query.where(PurchaseLot.medicine_id == medicine_id)
    lots = await db.execute(query)
    purchases = []
    if medicine_id is None:
        bills = await db.execute(
            select(Purchase.id, Purchase.reference, Purchase.supplier_id, Purchase.warehouse_id,
                   Purchase.method, Purchase.invoice_date, Purchase.created_at, Purchase.total, Purchase.paid,
                   Purchase.prior_balance, Purchase.supplier_name, Purchase.supplier_contact, Purchase.warehouse_name,
                   User.full_name.label("operator"))
            .join(User, User.id == Purchase.user_id)
            .where(Purchase.pharmacy_id == user.pharmacy_id)
            .order_by(Purchase.id.desc())
        )
        purchases = bills.mappings().all()
    stores, vendors = await names(Warehouse), await names(Supplier)
    return {
        "warehouses": [r for r in stores if r["active"]],
        "suppliers": [r for r in vendors if r["active"]],
        "archived": {"warehouses": [r for r in stores if not r["active"]],
                     "suppliers": [r for r in vendors if not r["active"]]},
        "lots": lots.mappings().all(),
        "purchases": purchases,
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
        select(Medicine.id, Medicine.name, Medicine.barcode, Medicine.min_stock, Medicine.unit_price, Medicine.unit_cost,
               Medicine.dosage_form, Medicine.strips_per_pack, Medicine.pieces_per_strip, Medicine.loose_units,
               available.label("available"), shortfall.label("suggested"))
        .outerjoin(warehouse_packs, warehouse_packs.c.medicine_id == Medicine.id)
        .where(Medicine.pharmacy_id == user.pharmacy_id, Medicine.is_active.is_(True),
               Medicine.min_stock > 0, shortfall > 0)
        .order_by(shortfall.desc(), Medicine.name, Medicine.id)
    )
    return (await db.execute(query)).mappings().all()


@router.post("/directories/{kind}", status_code=201)
async def directory(kind: Literal["warehouses", "suppliers"], data: NewDirectory, user: PurchasingUser, db: DB):
    model = Warehouse if kind == "warehouses" else Supplier
    obj = model(pharmacy_id=user.pharmacy_id, name=data.name,
                contact=data.contact.strip(), address=data.address.strip())
    opening = getattr(data, "opening_balance", 0)
    if opening and model is Warehouse:
        raise DomainError(422, "Warehouses carry stock, not supplier balances.")
    db.add(obj)
    if opening:
        try:
            await db.flush()
        except IntegrityError as exc:
            await db.rollback()
            raise DomainError(409, "This name already exists.") from exc
        db.add(SupplierEntry(pharmacy_id=user.pharmacy_id, supplier_id=obj.id, user_id=user.id,
                             change=opening, kind="OPENING", method="ACCOUNT", reference=""))
    await save(db, "This name already exists.")
    return {"id": obj.id, "name": obj.name}


async def lock_directory(db, model, pharmacy, key, *, active=True):
    row = await db.scalar(update(model).where(
        model.id == key, model.pharmacy_id == pharmacy, model.active.is_(active)
    ).values(name=model.name).returning(model).execution_options(populate_existing=True))
    if row is None:
        raise DomainError(404, "Warehouse or supplier was not found.")
    return row


async def supplier_balance(db, pharmacy, key):
    return (await db.scalar(select(func.sum(SupplierEntry.change)).where(
        SupplierEntry.pharmacy_id == pharmacy, SupplierEntry.supplier_id == key))) or Decimal("0.00")


DirectoryKind = Literal["warehouses", "suppliers"]


@router.put("/directories/{kind}/{key}")
async def rename(kind: DirectoryKind, key: int, data: NewDirectory, user: PurchasingUser, db: DB):
    model = Warehouse if kind == "warehouses" else Supplier
    row = await lock_directory(db, model, user.pharmacy_id, key)
    opening = getattr(data, "opening_balance", 0)
    if opening:
        if model is Warehouse:
            raise DomainError(422, "Warehouses carry stock, not supplier balances.")
        changed = await db.scalar(select(SupplierEntry.id).where(
            SupplierEntry.supplier_id == key, SupplierEntry.pharmacy_id == user.pharmacy_id,
            SupplierEntry.change != 0).limit(1))
        if changed:
            raise DomainError(409, "An opening balance can only be recorded before the first balance change.")
        db.add(SupplierEntry(pharmacy_id=user.pharmacy_id, supplier_id=key, user_id=user.id,
                             change=opening, kind="OPENING", method="ACCOUNT", reference=""))
    row.name, row.contact, row.address = data.name, data.contact.strip(), data.address.strip()
    await save(db, "This name already exists.")
    return {"id": key, "name": row.name}


@router.delete("/directories/{kind}/{key}")
async def remove_directory(kind: DirectoryKind, key: int, user: PurchasingUser, db: DB):
    model = Warehouse if kind == "warehouses" else Supplier
    row = await lock_directory(db, model, user.pharmacy_id, key)
    if model is Supplier:
        if await supplier_balance(db, user.pharmacy_id, key):
            raise DomainError(409, "Settle the supplier balance before removing this supplier.")
        linked = (await db.scalar(select(Purchase.id).where(Purchase.supplier_id == key).limit(1))
                  or await db.scalar(select(SupplierEntry.id).where(SupplierEntry.supplier_id == key).limit(1)))
    else:
        lots = (select(PurchaseLot.id).outerjoin(Purchase)
                .where(func.coalesce(Purchase.warehouse_id, PurchaseLot.opening_warehouse_id) == key))
        if await db.scalar(lots.where(PurchaseLot.remaining > 0).limit(1)):
            raise DomainError(409, "Move remaining stock before removing this warehouse.")
        linked = (await db.scalar(lots.limit(1))
                  or await db.scalar(select(Purchase.id).where(Purchase.warehouse_id == key).limit(1))
                  or await db.scalar(select(StocktakeEntry.id).where(StocktakeEntry.warehouse_id == key).limit(1)))
    if linked:
        row.active = False
    else:
        await db.delete(row)
    await save(db, "This record is in use.")
    return {"archived": bool(linked)}


@router.post("/directories/{kind}/{key}/restore")
async def restore_directory(kind: DirectoryKind, key: int, user: PurchasingUser, db: DB):
    model = Warehouse if kind == "warehouses" else Supplier
    row = await lock_directory(db, model, user.pharmacy_id, key, active=False)
    row.active = True
    await db.commit()
    return {"id": key}


@router.get("/suppliers/{key}/statement")
async def statement(key: int, user: PurchasingUser, db: DB):
    if not await db.scalar(select(Supplier.id).where(Supplier.id == key, Supplier.pharmacy_id == user.pharmacy_id)):
        raise DomainError(404, "Warehouse or supplier was not found.")
    query = (
        select(SupplierEntry.id, SupplierEntry.created_at, SupplierEntry.kind, SupplierEntry.reference,
               SupplierEntry.method, SupplierEntry.change, SupplierEntry.return_total, User.full_name.label("actor"),
               Purchase.total, Purchase.paid, SupplierEntry.purchase_id)
        .join(User, User.id == SupplierEntry.user_id).outerjoin(Purchase, Purchase.id == SupplierEntry.purchase_id)
        .where(SupplierEntry.pharmacy_id == user.pharmacy_id, SupplierEntry.supplier_id == key)
        .order_by(SupplierEntry.id)
    )
    rows, balance = [], Decimal(0)
    for row in (await db.execute(query)).mappings():
        balance += row.change
        rows.append(dict(row, balance=balance))
    return {"balance": balance, "entries": rows[::-1]}


@router.post("/suppliers/{key}/settlements", status_code=201)
async def settle(key: int, data: Settlement, user: PurchasingUser, db: DB):
    await lock_directory(db, Supplier, user.pharmacy_id, key)
    uid = str(data.request_id)
    change = -data.amount if data.direction == "PAY" else data.amount
    note = data.note.strip()
    prior = await db.scalar(select(SupplierEntry).where(SupplierEntry.request_id == uid))
    balance = await supplier_balance(db, user.pharmacy_id, key)
    if prior:
        if (prior.supplier_id, prior.user_id, prior.change, prior.method, prior.reference) != (
                key, user.id, change, data.method, note):
            raise DomainError(409, "This payment reference was already used.")
        return {"balance": balance}
    if change * balance >= 0 or abs(change) > abs(balance):
        raise DomainError(409, "Check the supplier balance and payment direction.")
    db.add(SupplierEntry(pharmacy_id=user.pharmacy_id, supplier_id=key, user_id=user.id, method=data.method,
                         change=change, kind=data.direction, reference=note, request_id=uid))
    await save(db, "This payment reference was already used.")
    return {"balance": balance + change}


@router.post("/purchases", status_code=201)
async def receive(data: Receipt, user: PurchasingUser, db: DB):
    if data.invoice_date > pharmacy_today():
        raise DomainError(422, "Invoice date cannot be in the future.")
    store = await lock_directory(db, Warehouse, user.pharmacy_id, data.warehouse_id)
    supplier = await lock_directory(db, Supplier, user.pharmacy_id, data.supplier_id)
    prior = await supplier_balance(db, user.pharmacy_id, supplier.id)
    if data.expected_balance is not None and prior != data.expected_balance:
        raise DomainError(409, "Supplier balance changed. Refresh before posting.")
    ids = {line.medicine_id for line in data.lines}
    products = {med.id: med for med in await db.scalars(
        select(Medicine).where(Medicine.id.in_(ids), Medicine.pharmacy_id == user.pharmacy_id,
                               Medicine.is_active.is_(True)).order_by(Medicine.id).with_for_update()
        .execution_options(populate_existing=True)
    )}
    if products.keys() != ids or any(line.expires <= pharmacy_today() for line in data.lines):
        raise DomainError(422, "Choose active products and a future expiry for each lot.")
    prices: dict[int, Decimal] = {}
    packs: dict[int, PackChange] = {}
    for line in data.lines:
        if line.pack is not None:
            if "inventory_manage" not in user.permissions:
                raise DomainError(403, "You do not have permission for this action.")
            if line.medicine_id in packs and packs[line.medicine_id] != line.pack:
                raise DomainError(422, "Use one pack configuration per product on this invoice.")
            packs[line.medicine_id] = line.pack
        if line.retail_price is not None:
            if line.medicine_id in prices and prices[line.medicine_id] != line.retail_price:
                raise DomainError(422, "Use one retail price for each product on this invoice.")
            prices[line.medicine_id] = line.retail_price
    for mid, change in packs.items():
        med = products[mid]
        current = PackSpec.model_validate(med, from_attributes=True)
        if current != change.expected:
            raise DomainError(409, "Pack details changed. Remove this product and add it again.")
        spec = change.updated
        if med.loose_units and current != spec:
            raise DomainError(409, "Count the loose units before changing the pack configuration.")
        if (spec.dosage_form.lower() not in PIECES or
                (med.dosage_form.strip() and med.dosage_form != spec.dosage_form)):
            raise DomainError(422, "Choose a countable dosage form to sell individual units.")
        validate_pack(spec.dosage_form, spec.strips_per_pack, spec.pieces_per_strip, med.loose_units)
    costs = [line.purchase_cost() for line in data.lines]
    value = sum(cost * line.quantity for line, cost in zip(data.lines, costs))
    if value >= Decimal(1000000000000):
        raise DomainError(422, "Invoice total is too large.")
    paid = value if data.paid is None else data.paid
    bill = Purchase(
        paid=paid, prior_balance=prior, supplier_name=supplier.name,
        supplier_contact=supplier.contact or "", warehouse_name=store.name,
        pharmacy_id=user.pharmacy_id,
        user_id=user.id,
        warehouse_id=data.warehouse_id,
        supplier_id=data.supplier_id,
        reference=data.reference,
        invoice_date=data.invoice_date,
        method=data.method,
        total=value,
    )
    db.add(bill)
    try:
        await db.flush()
        db.add(SupplierEntry(pharmacy_id=user.pharmacy_id, supplier_id=supplier.id, user_id=user.id,
                             purchase_id=bill.id, change=value-paid, kind="INVOICE", method=data.method,
                             reference=bill.reference))
        for medicine_id, price in prices.items():
            products[medicine_id].unit_price = price
        for mid, change in packs.items():
            med = products[mid]
            med.dosage_form = change.updated.dosage_form
            med.strips_per_pack = change.updated.strips_per_pack
            med.pieces_per_strip = change.updated.pieces_per_strip
        for line, cost in zip(data.lines, costs):
            med = products[line.medicine_id]
            db.add(PurchaseLot(purchase_id=bill.id, remaining=line.quantity, cost=cost, pharmacy_price=line.cost,
                               invoice_name=med.name, invoice_barcode=med.barcode,
                               **line.model_dump(exclude={"pack", "cost", "price_basis"})))
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise DomainError(409, "This supplier invoice was already received.") from exc
    return {"id": bill.id, "total": value, "paid": paid, "balance": prior + value - paid}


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
    entry = TreasuryEntry(
        pharmacy_id=user.pharmacy_id,
        user_id=user.id,
        request_id=str(data.request_id),
        reason=data.reason,
        amount=data.amount if data.direction == "IN" else -data.amount,
    )
    db.add(entry)
    await save(db, "This cash movement was already posted.")
    return {"posted": True, "id": entry.id, "at": entry.created_at, "actor": user.full_name}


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
