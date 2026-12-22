from decimal import Decimal

from sqlalchemy.ext.asyncio import AsyncSession

from app.commands.operations import PackChange, PackSpec, Receipt, Transfer
from app.core.clock import pharmacy_today
from app.core.errors import DomainError
from app.models import Medicine, User
from app.operations_models import (
    CounterTransfer,
    Purchase,
    PurchaseLot,
    Supplier,
    SupplierEntry,
    Warehouse,
)
from app.repositories import purchase_repository as stock
from app.repositories.directory_repository import lock_directory, supplier_balance
from app.services.package_units import PIECES, validate_pack
from app.services.transactions import posting


def _check_lines(data: Receipt, user: User, products: dict[int, Medicine]):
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
        if spec.dosage_form.lower() not in PIECES or (
            med.dosage_form.strip() and med.dosage_form != spec.dosage_form
        ):
            raise DomainError(422, "Choose a countable dosage form to sell individual units.")
        validate_pack(spec.dosage_form, spec.strips_per_pack, spec.pieces_per_strip, med.loose_units)
    return prices, packs


def _apply_transfer(medicine: Medicine, lot: PurchaseLot, quantity: int) -> None:
    if not medicine.is_active or (
        (medicine.stock_quantity or medicine.loose_units) and medicine.expiry_date != lot.expires
    ):
        raise DomainError(409, "Sell through the existing counter expiry before moving this lot.")
    old = Decimal(medicine.stock_quantity) + Decimal(medicine.loose_units) / (
        medicine.strips_per_pack * medicine.pieces_per_strip
    )
    if lot.cost is None:
        medicine.unit_cost = None
    elif old == 0 or medicine.unit_cost is not None:
        medicine.unit_cost = (
            ((medicine.unit_cost or 0) * old + lot.cost * quantity) / (old + quantity)
        ).quantize(Decimal("0.01"))
    medicine.stock_quantity += quantity
    medicine.expiry_date = lot.expires


async def receive(data: Receipt, user: User, db: AsyncSession):
    if data.invoice_date > pharmacy_today():
        raise DomainError(422, "Invoice date cannot be in the future.")
    store = await lock_directory(db, Warehouse, user.pharmacy_id, data.warehouse_id)
    supplier = await lock_directory(db, Supplier, user.pharmacy_id, data.supplier_id)
    prior = await supplier_balance(db, user.pharmacy_id, supplier.id)
    if data.expected_balance is not None and prior != data.expected_balance:
        raise DomainError(409, "Supplier balance changed. Refresh before posting.")
    ids = {line.medicine_id for line in data.lines}
    products = await stock.lock_products(db, user.pharmacy_id, ids)
    if products.keys() != ids or any(line.expires <= pharmacy_today() for line in data.lines):
        raise DomainError(422, "Choose active products and a future expiry for each lot.")
    prices, packs = _check_lines(data, user, products)
    costs = [line.purchase_cost() for line in data.lines]
    value = sum(cost * line.quantity for line, cost in zip(data.lines, costs))
    if value >= Decimal(1000000000000):
        raise DomainError(422, "Invoice total is too large.")
    paid = value if data.paid is None else data.paid
    bill = Purchase(
        paid=paid,
        prior_balance=prior,
        supplier_name=supplier.name,
        supplier_contact=supplier.contact or "",
        warehouse_name=store.name,
        pharmacy_id=user.pharmacy_id,
        user_id=user.id,
        warehouse_id=data.warehouse_id,
        supplier_id=data.supplier_id,
        reference=data.reference,
        invoice_date=data.invoice_date,
        method=data.method,
        total=value,
    )
    async with posting(db, "This supplier invoice was already received."):
        db.add(bill)
        await db.flush()
        db.add(
            SupplierEntry(
                pharmacy_id=user.pharmacy_id,
                supplier_id=supplier.id,
                user_id=user.id,
                purchase_id=bill.id,
                change=value - paid,
                kind="INVOICE",
                method=data.method,
                reference=bill.reference,
            )
        )
        for medicine_id, price in prices.items():
            products[medicine_id].unit_price = price
        for mid, change in packs.items():
            med = products[mid]
            med.dosage_form = change.updated.dosage_form
            med.strips_per_pack = change.updated.strips_per_pack
            med.pieces_per_strip = change.updated.pieces_per_strip
        for line, cost in zip(data.lines, costs):
            med = products[line.medicine_id]
            db.add(
                PurchaseLot(
                    purchase_id=bill.id,
                    remaining=line.quantity,
                    cost=cost,
                    pharmacy_price=line.cost,
                    invoice_name=med.name,
                    invoice_barcode=med.barcode,
                    **line.model_dump(exclude={"pack", "cost", "price_basis"}),
                )
            )

    return {"id": bill.id, "total": value, "paid": paid, "balance": prior + value - paid}


async def transfer(lot_id: int, data: Transfer, user: User, db: AsyncSession):
    lot = await stock.lot_by_id(db, user.pharmacy_id, lot_id)
    if not lot or lot.expires <= pharmacy_today():
        raise DomainError(409, "Choose an unexpired lot in this pharmacy.")
    async with posting(db, "This transfer was already posted."):
        if not await stock.deduct_lot(db, lot_id, data.quantity):
            raise DomainError(409, "Warehouse quantity is insufficient.")
        # The counter has one expiry per SKU. Keep unlike batches in reserve.
        medicine = await stock.lock_counter(db, lot.medicine_id)
        _apply_transfer(medicine, lot, data.quantity)
        db.add(
            CounterTransfer(
                request_id=str(data.request_id), lot_id=lot.id, user_id=user.id, quantity=data.quantity
            )
        )
    return {"quantity": data.quantity}
