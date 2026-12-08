from datetime import timedelta

import pytest
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.api.operations import reorder_draft
from app.core.clock import pharmacy_today
from app.models import Base, Medicine, User
from app.operations_models import Purchase, PurchaseLot, Supplier, Warehouse


@pytest.mark.asyncio
async def test_reorder_suggestions_use_sellable_counter_and_warehouse_packs():
    today = pharmacy_today()
    future = today + timedelta(days=10)
    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    async with async_sessionmaker(engine, expire_on_commit=False)() as db:
        user = User(pharmacy_id="p", full_name="Buyer", username="buyer", password_hash="test")
        warehouse = Warehouse(pharmacy_id="p", name="Store")
        other_store = Warehouse(pharmacy_id="other", name="Store")
        supplier = Supplier(pharmacy_id="p", name="Supplier")
        db.add_all([user, warehouse, other_store, supplier])
        await db.flush()
        receipt = Purchase(pharmacy_id="p", warehouse_id=warehouse.id, supplier_id=supplier.id,
                           user_id=user.id, reference="P-1", total=100, method="CASH")
        def product(code, stock, minimum, expiry=future, **kwargs):
            return Medicine(name=code, barcode=code, unit_price=1, pharmacy_id=kwargs.pop("pharmacy_id", "p"),
                            stock_quantity=stock, min_stock=minimum, expiry_date=expiry, **kwargs)
        low = product("low", 1, 9, pieces_per_strip=10, loose_units=8)
        expired = product("expired", 20, 5, today)
        db.add_all([receipt, low, expired, product("enough", 5, 5), product("catalog", 0, 0, None),
                    product("retired", 0, 5, is_active=False), product("other", 0, 8, pharmacy_id="other")])
        await db.flush()
        for batch, qty, expiry, source in [
            ("received", 2, future, {"purchase_id": receipt.id}),
            ("opening", 3, future, {"opening_warehouse_id": warehouse.id}),
            ("expired", 4, today, {"opening_warehouse_id": warehouse.id}),
            ("elsewhere", 5, future, {"opening_warehouse_id": other_store.id}),
        ]:
            db.add(PurchaseLot(medicine_id=low.id, batch=batch, expires=expiry, quantity=qty, remaining=qty, **source))
        await db.flush()
        rows = await reorder_draft(user, db)
        assert [(r["barcode"], r["available"], r["suggested"]) for r in rows] == [
            ("expired", 0, 5), ("low", 6, 3)
        ]
    await engine.dispose()
