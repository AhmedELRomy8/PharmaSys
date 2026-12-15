from decimal import Decimal
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, or_, select, update
from sqlalchemy.exc import IntegrityError

from app.api.dependencies import SalesUser
from app.api.operations import DB
from app.core.errors import DomainError
from app.models import Sale
from app.operations_models import AccountCash, Customer
from app.services.account_cash import post_account_cash

router = APIRouter(prefix="/customers", tags=["Customer accounts"])


class NewCustomer(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    name: str = Field(min_length=2, max_length=160)
    phone: str = Field(default="", max_length=40)


class Payment(BaseModel):
    request_id: UUID
    amount: Decimal = Field(gt=0, max_digits=12, decimal_places=2)


@router.get("")
async def find_customers(user: SalesUser, db: DB, q: Annotated[str, Query(max_length=160)] = "",
                         after: Annotated[int, Query(ge=0)] = 0, archived: bool = False):
    balance = select(func.coalesce(func.sum(Sale.balance_due), 0)).where(
        Sale.customer_id == Customer.id, Sale.pharmacy_id == user.pharmacy_id).scalar_subquery()
    stmt = select(Customer.id, Customer.name, Customer.phone, balance.label("balance")).where(
        Customer.pharmacy_id == user.pharmacy_id, Customer.id > after, Customer.active.is_(not archived))
    if term := q.strip():
        stmt = stmt.where(or_(Customer.name.icontains(term, autoescape=True), Customer.phone.contains(term, autoescape=True)))
    return (await db.execute(stmt.order_by(Customer.id).limit(30))).mappings().all()


@router.post("", status_code=201)
async def new_customer(data: NewCustomer, user: SalesUser, db: DB):
    customer = Customer(pharmacy_id=user.pharmacy_id, name=data.name, phone=data.phone)
    db.add(customer)
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise DomainError(409, "A customer with this name and phone already exists.") from exc
    return dict(id=customer.id, name=customer.name, phone=customer.phone, balance=0)


async def lock_customer(db, pharmacy, key, active=True):
    customer = await db.scalar(update(Customer).where(Customer.id == key, Customer.pharmacy_id == pharmacy,
        Customer.active.is_(active)).values(name=Customer.name).returning(Customer).execution_options(populate_existing=True))
    if not customer:
        raise DomainError(404, "Customer was not found.")
    return customer


@router.put("/{customer_id}")
async def edit_customer(customer_id: int, data: NewCustomer, user: SalesUser, db: DB):
    customer = await lock_customer(db, user.pharmacy_id, customer_id)
    customer.name, customer.phone = data.name, data.phone
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise DomainError(409, "A customer with this name and phone already exists.") from exc
    return {"id": customer_id}


@router.delete("/{customer_id}")
async def remove_customer(customer_id: int, user: SalesUser, db: DB):
    customer = await lock_customer(db, user.pharmacy_id, customer_id)
    count, due = (await db.execute(select(func.count(Sale.id), func.sum(Sale.balance_due))
                     .where(Sale.customer_id == customer_id, Sale.pharmacy_id == user.pharmacy_id))).one()
    if due:
        raise DomainError(409, "Collect the outstanding balance before removing this customer.")
    if count:
        customer.active = False
    else:
        await db.delete(customer)
    await db.commit()
    return {"archived": bool(count)}


@router.post("/{customer_id}/restore")
async def restore_customer(customer_id: int, user: SalesUser, db: DB):
    customer = await lock_customer(db, user.pharmacy_id, customer_id, False)
    customer.active = True
    await db.commit()
    return {"id": customer_id}


@router.get("/{customer_id}/invoices")
async def open_invoices(customer_id: int, user: SalesUser, db: DB, before: Annotated[int | None, Query(gt=0)] = None):
    scope = (Sale.customer_id == customer_id, Sale.pharmacy_id == user.pharmacy_id, Sale.balance_due > 0)
    balance = await db.scalar(select(func.coalesce(func.sum(Sale.balance_due), 0)).where(*scope))
    stmt = select(Sale.id, Sale.invoice_number, Sale.balance_due, Sale.total, Sale.created_at).where(*scope)
    if before:
        stmt = stmt.where(Sale.id < before)
    invoices = (await db.execute(stmt.order_by(Sale.id.desc()).limit(30))).mappings().all()
    return dict(balance=balance, invoices=invoices)


@router.post("/{customer_id}/invoices/{sale_id}/payments")
async def receive_payment(customer_id: int, sale_id: int, data: Payment, user: SalesUser, db: DB):
    # Use the same invoice lock as a return, including on SQLite.
    sale = await db.scalar(update(Sale).where(Sale.id == sale_id, Sale.customer_id == customer_id,
        Sale.pharmacy_id == user.pharmacy_id).values(balance_due=Sale.balance_due).returning(Sale))
    if sale is None:
        raise DomainError(404, "Invoice was not found.")
    key = str(data.request_id)
    prior = await db.scalar(select(AccountCash).where(AccountCash.request_id == key))
    if prior:
        if (prior.sale_id, prior.user_id, prior.amount) != (sale.id, user.id, data.amount):
            raise DomainError(409, "This payment reference was already used.")
        return dict(balance_due=sale.balance_due)
    if data.amount > sale.balance_due:
        raise DomainError(409, "Payment exceeds the remaining invoice balance.")
    sale.balance_due -= data.amount
    await post_account_cash(db, sale, user.id, data.amount, request_id=key)
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise DomainError(409, "This payment reference was already used.") from exc
    return dict(balance_due=sale.balance_due)
