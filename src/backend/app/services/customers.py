from sqlalchemy.ext.asyncio import AsyncSession

from app.commands.customers import NewCustomer, Payment
from app.core.errors import DomainError
from app.models import User
from app.operations_models import Customer, OpeningPayment
from app.repositories import customer_repository as accounts
from app.repositories.account_cash import open_shift_id, post_account_cash
from app.services.transactions import save

CUSTOMER_CONFLICT = "A customer with this name and phone already exists."
PAYMENT_CONFLICT = "This payment reference was already used."


async def find_customers(user: User, db: AsyncSession, q: str, after: int, archived: bool):
    term = q.strip()
    code = 0
    if term:
        number = term.removeprefix("#").strip()
        code = int(number) if number.isdecimal() and len(number) <= 10 else 0
        if code > 2147483647:
            code = 0
    return await accounts.search(db, user.pharmacy_id, term, code, after, archived)


async def new_customer(data: NewCustomer, user: User, db: AsyncSession):
    customer = Customer(
        pharmacy_id=user.pharmacy_id,
        name=data.name,
        phone=data.phone,
        opening_balance=data.opening_balance,
        opening_due=data.opening_balance,
    )
    await save(db, CUSTOMER_CONFLICT, customer)
    return dict(
        id=customer.id,
        name=customer.name,
        phone=customer.phone,
        balance=customer.opening_due,
        opening_due=customer.opening_due,
    )


async def edit_customer(customer_id: int, data: NewCustomer, user: User, db: AsyncSession):
    customer = await accounts.lock_customer(db, user.pharmacy_id, customer_id)
    customer.name, customer.phone = data.name, data.phone
    await save(db, CUSTOMER_CONFLICT)
    return {"id": customer_id}


async def remove_customer(customer_id: int, user: User, db: AsyncSession):
    customer = await accounts.lock_customer(db, user.pharmacy_id, customer_id)
    count, due = await accounts.invoice_totals(db, user.pharmacy_id, customer_id)
    if due or customer.opening_due:
        raise DomainError(409, "Collect the outstanding balance before removing this customer.")
    archived = bool(count or customer.opening_balance)
    if archived:
        customer.active = False
    else:
        await db.delete(customer)
    await db.commit()
    return {"archived": archived}


async def restore_customer(customer_id: int, user: User, db: AsyncSession):
    customer = await accounts.lock_customer(db, user.pharmacy_id, customer_id, False)
    customer.active = True
    await db.commit()
    return {"id": customer_id}


async def open_invoices(customer_id: int, user: User, db: AsyncSession, before: int | None = None):
    customer = await accounts.get_customer(db, user.pharmacy_id, customer_id)
    if not customer:
        raise DomainError(404, "Customer was not found.")
    balance, invoices = await accounts.outstanding(db, user.pharmacy_id, customer_id, before)
    return dict(
        balance=balance + customer.opening_due,
        opening_balance=customer.opening_balance,
        opening_due=customer.opening_due,
        invoices=invoices,
    )


async def collect_opening(customer_id: int, data: Payment, user: User, db: AsyncSession):
    customer = await accounts.lock_customer(db, user.pharmacy_id, customer_id)
    key = str(data.request_id)
    prior = await accounts.opening_payment(db, key)
    if prior:
        if (prior.customer_id, prior.user_id, prior.amount) != (customer.id, user.id, data.amount):
            raise DomainError(409, PAYMENT_CONFLICT)
        return {"balance_due": customer.opening_due}
    if data.amount > customer.opening_due:
        raise DomainError(409, "Payment exceeds the remaining opening balance.")
    shift_id = await open_shift_id(db, user.pharmacy_id, user.id)
    customer.opening_due -= data.amount
    db.add(
        OpeningPayment(
            customer_id=customer.id,
            user_id=user.id,
            pharmacy_id=user.pharmacy_id,
            amount=data.amount,
            shift_id=shift_id,
            request_id=key,
        )
    )
    await save(db, PAYMENT_CONFLICT)
    return {"balance_due": customer.opening_due}


async def receive_payment(customer_id: int, sale_id: int, data: Payment, user: User, db: AsyncSession):
    sale = await accounts.lock_invoice(db, user.pharmacy_id, customer_id, sale_id)
    if sale is None:
        raise DomainError(404, "Invoice was not found.")
    key = str(data.request_id)
    prior = await accounts.invoice_payment(db, key)
    if prior:
        if (prior.sale_id, prior.user_id, prior.amount) != (sale.id, user.id, data.amount):
            raise DomainError(409, PAYMENT_CONFLICT)
        return dict(balance_due=sale.balance_due)
    if data.amount > sale.balance_due:
        raise DomainError(409, "Payment exceeds the remaining invoice balance.")
    sale.balance_due -= data.amount
    await post_account_cash(db, sale, user.id, data.amount, request_id=key)
    await save(db, PAYMENT_CONFLICT)
    return dict(balance_due=sale.balance_due)
