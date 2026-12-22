from sqlalchemy import select, update

from app.core.errors import DomainError
from app.models import Sale, User
from app.operations_models import Customer


async def invoice_with_operator(session, pharmacy, sale_id):
    return (
        await session.execute(
            select(Sale, User.full_name)
            .join(User, User.id == Sale.cashier_id)
            .where(Sale.id == sale_id, Sale.pharmacy_id == pharmacy)
        )
    ).one_or_none()


async def lock_checkout(session, user, customer_id):
    # Serialize retries before reading stock, including walk-in cash and card sales.
    if customer_id is None:
        await session.execute(
            update(User).where(User.id == user.id, User.pharmacy_id == user.pharmacy_id).values(id=User.id)
        )
    else:
        locked = await session.scalar(
            update(Customer)
            .where(
                Customer.id == customer_id,
                Customer.pharmacy_id == user.pharmacy_id,
                Customer.active.is_(True),
            )
            .values(name=Customer.name)
            .returning(Customer.id)
        )
        if locked is None:
            raise DomainError(404, "Customer was not found.")


async def by_key(session, key):
    return await session.scalar(select(Sale).where(Sale.checkout_key == str(key)))
