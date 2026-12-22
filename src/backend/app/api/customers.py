from typing import Annotated

from fastapi import APIRouter, Query

from app.api.dependencies import DB, SalesUser
from app.commands.customers import NewCustomer, Payment
from app.services import customers

router = APIRouter(prefix="/customers", tags=["Customer accounts"])


@router.get("")
async def find_customers(
    user: SalesUser,
    db: DB,
    q: Annotated[str, Query(max_length=160)] = "",
    after: Annotated[int, Query(ge=0)] = 0,
    archived: bool = False,
):
    return await customers.find_customers(user, db, q, after, archived)


@router.post("", status_code=201)
async def new_customer(data: NewCustomer, user: SalesUser, db: DB):
    return await customers.new_customer(data, user, db)


@router.put("/{customer_id}")
async def edit_customer(customer_id: int, data: NewCustomer, user: SalesUser, db: DB):
    return await customers.edit_customer(customer_id, data, user, db)


@router.delete("/{customer_id}")
async def remove_customer(customer_id: int, user: SalesUser, db: DB):
    return await customers.remove_customer(customer_id, user, db)


@router.post("/{customer_id}/restore")
async def restore_customer(customer_id: int, user: SalesUser, db: DB):
    return await customers.restore_customer(customer_id, user, db)


@router.get("/{customer_id}/invoices")
async def open_invoices(
    customer_id: int, user: SalesUser, db: DB, before: Annotated[int | None, Query(gt=0)] = None
):
    return await customers.open_invoices(customer_id, user, db, before)


@router.post("/{customer_id}/opening-payments")
async def collect_opening(customer_id: int, data: Payment, user: SalesUser, db: DB):
    return await customers.collect_opening(customer_id, data, user, db)


@router.post("/{customer_id}/invoices/{sale_id}/payments")
async def receive_payment(customer_id: int, sale_id: int, data: Payment, user: SalesUser, db: DB):
    # Use the same invoice lock as a return, including on SQLite.
    return await customers.receive_payment(customer_id, sale_id, data, user, db)
