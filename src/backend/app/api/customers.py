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
from app.models import Sale, Shift
from app.operations_models import AccountCash, Customer, OpeningPayment
from app.services.account_cash import post_account_cash

router = APIRouter(prefix="/customers", tags=["Customer accounts"])


class NewCustomer(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    name: str = Field(min_length=2, max_length=160)
    phone: str = Field(default="", max_length=40)
    opening_balance: Decimal = Field(default=Decimal(0), ge=0, max_digits=12, decimal_places=2)


class Payment(BaseModel):
    request_id: UUID
    amount: Decimal = Field(gt=0, max_digits=12, decimal_places=2)


@router.get("")
async def find_customers(user: SalesUser, db: DB, q: Annotated[str, Query(max_length=160)] = "",
                         after: Annotated[int, Query(ge=0)] = 0, archived: bool = False):
    balance = select(func.coalesce(func.sum(Sale.balance_due), 0)).where(
        Sale.customer_id == Customer.id, Sale.pharmacy_id == user.pharmacy_id).scalar_subquery()
    stmt = select(Customer.id, Customer.name, Customer.phone, Customer.opening_due,
                  (balance + Customer.opening_due).label("balance")).where(
        Customer.pharmacy_id == user.pharmacy_id, Customer.id > after, Customer.active.is_(not archived))
    if term := q.strip():
        number = term.removeprefix("#").strip()
        code = int(number) if number.isdecimal() and len(number) <= 10 else 0
        if code > 2147483647:
            code = 0
        if term.startswith("#"):
            stmt = stmt.where(Customer.id == code)
        else:
            match = or_(Customer.name.icontains(term, autoescape=True), Customer.phone.contains(term, autoescape=True))
            if code:
                # Pin an exact number ahead of partial phone hits only on page one.
                if not after:
                    stmt = stmt.where(or_(Customer.id == code, match)).order_by((Customer.id == code).desc())
                else:
                    stmt = stmt.where(Customer.id != code, match)
            else:
                stmt = stmt.where(match)
    return (await db.execute(stmt.order_by(Customer.id).limit(30))).mappings().all()


@router.post("", status_code=201)
async def new_customer(data: NewCustomer, user: SalesUser, db: DB):
    customer = Customer(pharmacy_id=user.pharmacy_id, name=data.name, phone=data.phone,
                        opening_balance=data.opening_balance, opening_due=data.opening_balance)
    db.add(customer)
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise DomainError(409, "A customer with this name and phone already exists.") from exc
    return dict(id=customer.id, name=customer.name, phone=customer.phone, balance=customer.opening_due,
                opening_due=customer.opening_due)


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
    if due or customer.opening_due:
        raise DomainError(409, "Collect the outstanding balance before removing this customer.")
    archived = bool(count or customer.opening_balance)
    if archived:
        customer.active = False
    else:
        await db.delete(customer)
    await db.commit()
    return {"archived": archived}


@router.post("/{customer_id}/restore")
async def restore_customer(customer_id: int, user: SalesUser, db: DB):
    customer = await lock_customer(db, user.pharmacy_id, customer_id, False)
    customer.active = True
    await db.commit()
    return {"id": customer_id}


@router.get("/{customer_id}/invoices")
async def open_invoices(customer_id: int, user: SalesUser, db: DB, before: Annotated[int | None, Query(gt=0)] = None):
    customer = await db.scalar(select(Customer).where(Customer.id == customer_id, Customer.pharmacy_id == user.pharmacy_id))
    if not customer:
        raise DomainError(404, "Customer was not found.")
    scope = (Sale.customer_id == customer_id, Sale.pharmacy_id == user.pharmacy_id, Sale.balance_due > 0)
    balance = await db.scalar(select(func.coalesce(func.sum(Sale.balance_due), 0)).where(*scope))
    stmt = select(Sale.id, Sale.invoice_number, Sale.balance_due, Sale.total, Sale.created_at).where(*scope)
    if before:
        stmt = stmt.where(Sale.id < before)
    invoices = (await db.execute(stmt.order_by(Sale.id.desc()).limit(30))).mappings().all()
    return dict(balance=balance + customer.opening_due, opening_balance=customer.opening_balance,
                opening_due=customer.opening_due, invoices=invoices)


@router.post("/{customer_id}/opening-payments")
async def collect_opening(customer_id: int, data: Payment, user: SalesUser, db: DB):
    customer = await lock_customer(db, user.pharmacy_id, customer_id)
    key = str(data.request_id)
    prior = await db.scalar(select(OpeningPayment).where(OpeningPayment.request_id == key))
    if prior:
        if (prior.customer_id, prior.user_id, prior.amount) != (customer.id, user.id, data.amount):
            raise DomainError(409, "This payment reference was already used.")
        return {"balance_due": customer.opening_due}
    if data.amount > customer.opening_due:
        raise DomainError(409, "Payment exceeds the remaining opening balance.")
    shift_id = await db.scalar(select(Shift.id).where(
        Shift.pharmacy_id == user.pharmacy_id, Shift.user_id == user.id, Shift.ended_at.is_(None)).with_for_update())
    customer.opening_due -= data.amount
    db.add(OpeningPayment(customer_id=customer.id, user_id=user.id, pharmacy_id=user.pharmacy_id,
                          amount=data.amount, shift_id=shift_id, request_id=key))
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise DomainError(409, "This payment reference was already used.") from exc
    return {"balance_due": customer.opening_due}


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
