from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import pharmacy_today
from app.models import User
from app.operations_models import (
    Supplier,
    Warehouse,
)
from app.repositories import stock_overview as inventory


async def stock(user: User, db: AsyncSession, medicine_id: int | None = None):
    pharmacy = user.pharmacy_id
    balances = await inventory.supplier_balances(db, pharmacy)
    lots = await inventory.lots(db, pharmacy, medicine_id)
    purchases = await inventory.invoices(db, pharmacy) if medicine_id is None else []
    stores = await inventory.names(db, pharmacy, Warehouse)
    vendors = await inventory.names(db, pharmacy, Supplier)
    for row in vendors:
        balance, changed = balances.get(row["id"], (0, 0))
        row.update(balance=balance, can_open_balance=not changed)
    return {
        "warehouses": [r for r in stores if r["active"]],
        "suppliers": [r for r in vendors if r["active"]],
        "archived": {
            "warehouses": [r for r in stores if not r["active"]],
            "suppliers": [r for r in vendors if not r["active"]],
        },
        "lots": lots,
        "purchases": purchases,
    }


async def reorder_draft(user: User, db: AsyncSession):
    return await inventory.shortfalls(db, user.pharmacy_id, pharmacy_today())
