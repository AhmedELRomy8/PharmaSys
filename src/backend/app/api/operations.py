from datetime import date
from typing import Literal

from fastapi import APIRouter

from app.api.dependencies import DB, PurchasingUser, TreasuryUser
from app.commands.operations import (
    CashMovement,
    DirectoryKind,
    NewDirectory,
    Receipt,
    Review,
    Settlement,
    Transfer,
)
from app.commands.operations import Line as Line
from app.commands.operations import Named as Named
from app.services import cash_movements, directories, purchasing, stock_overview

router = APIRouter(prefix="/operations", tags=["Pharmacy operations"])


@router.get("/stock")
async def stock(user: PurchasingUser, db: DB, medicine_id: int | None = None):
    return await stock_overview.stock(user, db, medicine_id)


@router.get("/reorder-draft")
async def reorder_draft(user: PurchasingUser, db: DB):
    return await stock_overview.reorder_draft(user, db)


@router.post("/directories/{kind}", status_code=201)
async def directory(
    kind: Literal["warehouses", "suppliers"], data: NewDirectory, user: PurchasingUser, db: DB
):
    return await directories.directory(kind, data, user, db)


@router.put("/directories/{kind}/{key}")
async def rename(kind: DirectoryKind, key: int, data: NewDirectory, user: PurchasingUser, db: DB):
    return await directories.rename(kind, key, data, user, db)


@router.delete("/directories/{kind}/{key}")
async def remove_directory(kind: DirectoryKind, key: int, user: PurchasingUser, db: DB):
    return await directories.remove_directory(kind, key, user, db)


@router.post("/directories/{kind}/{key}/restore")
async def restore_directory(kind: DirectoryKind, key: int, user: PurchasingUser, db: DB):
    return await directories.restore_directory(kind, key, user, db)


@router.get("/suppliers/{key}/statement")
async def statement(key: int, user: PurchasingUser, db: DB):
    return await directories.statement(key, user, db)


@router.post("/suppliers/{key}/settlements", status_code=201)
async def settle(key: int, data: Settlement, user: PurchasingUser, db: DB):
    return await directories.settle(key, data, user, db)


@router.post("/purchases", status_code=201)
async def receive(data: Receipt, user: PurchasingUser, db: DB):
    return await purchasing.receive(data, user, db)


@router.post("/lots/{lot_id}/transfer", status_code=201)
async def transfer(lot_id: int, data: Transfer, user: PurchasingUser, db: DB):
    return await purchasing.transfer(lot_id, data, user, db)


@router.post("/cash", status_code=201)
async def cash(data: CashMovement, user: TreasuryUser, db: DB):
    return await cash_movements.cash(data, user, db)


@router.post("/handovers/{shift_id}", status_code=201)
async def review(shift_id: int, data: Review, user: TreasuryUser, db: DB):
    return await cash_movements.review(shift_id, data, user, db)


@router.get("/movements")
async def report(start: date, end: date, user: TreasuryUser, db: DB):
    return await cash_movements.report(start, end, user, db)
