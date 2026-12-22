from sqlalchemy import func, or_, select, update

from app.core.errors import DomainError
from app.models import Sale
from app.operations_models import AccountCash, Customer, OpeningPayment


async def search(db, pharmacy, term, code, after, archived):
    balance = (
        select(func.coalesce(func.sum(Sale.balance_due), 0))
        .where(Sale.customer_id == Customer.id, Sale.pharmacy_id == pharmacy)
        .scalar_subquery()
    )
    stmt = select(
        Customer.id,
        Customer.name,
        Customer.phone,
        Customer.opening_due,
        (balance + Customer.opening_due).label("balance"),
    ).where(Customer.pharmacy_id == pharmacy, Customer.id > after, Customer.active.is_(not archived))
    if term:
        if term.startswith("#"):
            stmt = stmt.where(Customer.id == code)
        else:
            match = or_(
                Customer.name.icontains(term, autoescape=True), Customer.phone.contains(term, autoescape=True)
            )
            if code:
                # Pin an exact number ahead of partial phone hits only on page one.
                if not after:
                    stmt = stmt.where(or_(Customer.id == code, match)).order_by((Customer.id == code).desc())
                else:
                    stmt = stmt.where(Customer.id != code, match)
            else:
                stmt = stmt.where(match)
    return (await db.execute(stmt.order_by(Customer.id).limit(30))).mappings().all()


async def lock_customer(db, pharmacy, key, active=True):
    customer = await db.scalar(
        update(Customer)
        .where(Customer.id == key, Customer.pharmacy_id == pharmacy, Customer.active.is_(active))
        .values(name=Customer.name)
        .returning(Customer)
        .execution_options(populate_existing=True)
    )
    if not customer:
        raise DomainError(404, "Customer was not found.")
    return customer


async def invoice_totals(db, pharmacy, customer_id):
    return (
        await db.execute(
            select(func.count(Sale.id), func.sum(Sale.balance_due)).where(
                Sale.customer_id == customer_id, Sale.pharmacy_id == pharmacy
            )
        )
    ).one()


async def get_customer(db, pharmacy, customer_id):
    return await db.scalar(
        select(Customer).where(Customer.id == customer_id, Customer.pharmacy_id == pharmacy)
    )


async def outstanding(db, pharmacy, customer_id, before):
    scope = (Sale.customer_id == customer_id, Sale.pharmacy_id == pharmacy, Sale.balance_due > 0)
    balance = await db.scalar(select(func.coalesce(func.sum(Sale.balance_due), 0)).where(*scope))
    stmt = select(Sale.id, Sale.invoice_number, Sale.balance_due, Sale.total, Sale.created_at).where(*scope)
    if before:
        stmt = stmt.where(Sale.id < before)
    invoices = (await db.execute(stmt.order_by(Sale.id.desc()).limit(30))).mappings().all()
    return balance, invoices


async def opening_payment(db, key):
    return await db.scalar(select(OpeningPayment).where(OpeningPayment.request_id == key))


async def lock_invoice(db, pharmacy, customer_id, sale_id):
    # Use the same invoice lock as a return, including on SQLite.
    return await db.scalar(
        update(Sale)
        .where(Sale.id == sale_id, Sale.customer_id == customer_id, Sale.pharmacy_id == pharmacy)
        .values(balance_due=Sale.balance_due)
        .returning(Sale)
    )


async def invoice_payment(db, key):
    return await db.scalar(select(AccountCash).where(AccountCash.request_id == key))
