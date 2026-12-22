from decimal import Decimal
from typing import Literal

from sqlalchemy.ext.asyncio import AsyncSession

from app.commands.operations import DirectoryKind, NewDirectory, Settlement
from app.core.errors import DomainError
from app.models import User
from app.operations_models import (
    Supplier,
    SupplierEntry,
    Warehouse,
)
from app.repositories import directory_repository as records
from app.repositories.directory_repository import lock_directory, supplier_balance
from app.services.transactions import posting, save


async def directory(
    kind: Literal["warehouses", "suppliers"], data: NewDirectory, user: User, db: AsyncSession
):
    model = Warehouse if kind == "warehouses" else Supplier
    obj = model(
        pharmacy_id=user.pharmacy_id,
        name=data.name,
        contact=data.contact.strip(),
        address=data.address.strip(),
    )
    opening = getattr(data, "opening_balance", 0)
    if opening and model is Warehouse:
        raise DomainError(422, "Warehouses carry stock, not supplier balances.")
    async with posting(db, "This name already exists."):
        db.add(obj)
        if opening:
            await db.flush()
            db.add(
                SupplierEntry(
                    pharmacy_id=user.pharmacy_id,
                    supplier_id=obj.id,
                    user_id=user.id,
                    change=opening,
                    kind="OPENING",
                    method="ACCOUNT",
                    reference="",
                )
            )
    return {"id": obj.id, "name": obj.name}


async def rename(kind: DirectoryKind, key: int, data: NewDirectory, user: User, db: AsyncSession):
    model = Warehouse if kind == "warehouses" else Supplier
    row = await lock_directory(db, model, user.pharmacy_id, key)
    opening = getattr(data, "opening_balance", 0)
    if opening:
        if model is Warehouse:
            raise DomainError(422, "Warehouses carry stock, not supplier balances.")
        changed = await records.has_balance_history(db, user.pharmacy_id, key)
        if changed:
            raise DomainError(409, "An opening balance can only be recorded before the first balance change.")
        db.add(
            SupplierEntry(
                pharmacy_id=user.pharmacy_id,
                supplier_id=key,
                user_id=user.id,
                change=opening,
                kind="OPENING",
                method="ACCOUNT",
                reference="",
            )
        )
    row.name, row.contact, row.address = data.name, data.contact.strip(), data.address.strip()
    await save(db, "This name already exists.")
    return {"id": key, "name": row.name}


async def remove_directory(kind: DirectoryKind, key: int, user: User, db: AsyncSession):
    model = Warehouse if kind == "warehouses" else Supplier
    row = await lock_directory(db, model, user.pharmacy_id, key)
    if model is Supplier:
        if await supplier_balance(db, user.pharmacy_id, key):
            raise DomainError(409, "Settle the supplier balance before removing this supplier.")
        linked = await records.supplier_in_use(db, key)
    else:
        has_stock, linked = await records.warehouse_usage(db, key)
        if has_stock:
            raise DomainError(409, "Move remaining stock before removing this warehouse.")
    if linked:
        row.active = False
    else:
        await db.delete(row)
    await save(db, "This record is in use.")
    return {"archived": bool(linked)}


async def restore_directory(kind: DirectoryKind, key: int, user: User, db: AsyncSession):
    model = Warehouse if kind == "warehouses" else Supplier
    row = await lock_directory(db, model, user.pharmacy_id, key, active=False)
    row.active = True
    await db.commit()
    return {"id": key}


async def statement(key: int, user: User, db: AsyncSession):

    rows, balance = [], Decimal(0)
    for row in await records.supplier_entries(db, user.pharmacy_id, key):
        balance += row.change
        rows.append(dict(row, balance=balance))
    return {"balance": balance, "entries": rows[::-1]}


async def settle(key: int, data: Settlement, user: User, db: AsyncSession):
    await lock_directory(db, Supplier, user.pharmacy_id, key)
    uid = str(data.request_id)
    change = -data.amount if data.direction == "PAY" else data.amount
    note = data.note.strip()
    prior = await records.settlement(db, uid)
    balance = await supplier_balance(db, user.pharmacy_id, key)
    if prior:
        if (prior.supplier_id, prior.user_id, prior.change, prior.method, prior.reference) != (
            key,
            user.id,
            change,
            data.method,
            note,
        ):
            raise DomainError(409, "This payment reference was already used.")
        return {"balance": balance}
    if change * balance >= 0 or abs(change) > abs(balance):
        raise DomainError(409, "Check the supplier balance and payment direction.")
    db.add(
        SupplierEntry(
            pharmacy_id=user.pharmacy_id,
            supplier_id=key,
            user_id=user.id,
            method=data.method,
            change=change,
            kind=data.direction,
            reference=note,
            request_id=uid,
        )
    )
    await save(db, "This payment reference was already used.")
    return {"balance": balance + change}
