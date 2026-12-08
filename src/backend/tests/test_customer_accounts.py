from datetime import date, timedelta
from decimal import Decimal
from uuid import uuid4

import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.api.customers import Payment, receive_payment
from app.api.returns import ReturnRequest, Selection, process
from app.api.sales import checkout
from app.core.errors import DomainError
from app.models import Base, Medicine, SaleItem, User
from app.operations_models import AccountCash, Customer
from app.schemas import SaleCreate, SaleLineCreate


@pytest.mark.asyncio
async def test_credit_sale_replay_collection_and_split_return():
    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    try:
        async with engine.begin() as connection:
            await connection.run_sync(Base.metadata.create_all)
        async with async_sessionmaker(engine, expire_on_commit=False)() as db:
            user = User(username="tester", full_name="Test cashier", password_hash="unused", role="ADMIN", pharmacy_id="shop")
            customer = Customer(name="Customer", phone="", pharmacy_id="shop")
            item = Medicine(name="Test product", barcode="TEST", pharmacy_id="shop", unit_price=Decimal("40.00"), stock_quantity=3,
                            min_stock=0, expiry_date=date.today()+timedelta(days=180))
            db.add_all([user, customer, item])
            await db.commit()
            sale_request = SaleCreate(payment_method="CREDIT", items=[SaleLineCreate(medicine_id=item.id,quantity=3)],
                                      customer_id=customer.id, amount_received=30, checkout_key=uuid4())
            sale = await checkout(sale_request, user, db)
            assert (await checkout(sale_request, user, db)).id == sale.id
            installment = Payment(request_id=uuid4(), amount=50)
            for _ in range(2):
                assert (await receive_payment(customer.id, sale.id, installment, user, db))["balance_due"] == 40
            with pytest.raises(DomainError):
                await receive_payment(customer.id, sale.id, Payment(request_id=uuid4(),amount=41),user,db)
            line_id = await db.scalar(select(SaleItem.id).where(SaleItem.sale_id == sale.id))
            refund = ReturnRequest(request_id=uuid4(),lines=[Selection(line_id=line_id,quantity=2)])
            quote = await process("sales",sale.id,"preview",refund,user,db)
            assert (quote["total"],quote["cash_refund"]) == (80,40)
            confirmed = refund.model_copy(update={"expected_total":Decimal(80),"expected_cash":Decimal(40)})
            for _ in range(2):
                voucher = await process("sales",sale.id,"post",confirmed,user,db)
                assert voucher["cash_refund"] == 40
            assert await db.scalar(select(func.sum(AccountCash.amount))) == 40
            assert await db.scalar(select(func.count(AccountCash.id))) == 3
    finally:
        await engine.dispose()
