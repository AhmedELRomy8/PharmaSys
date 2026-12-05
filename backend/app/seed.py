from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.security import hash_password
from app.models import User


async def seed_demo_data(session: AsyncSession) -> None:
    existing = await session.execute(select(User.id).limit(1))
    if existing.scalar_one_or_none() is not None:
        return

    pharmacy_id = settings.default_pharmacy_id
    session.add_all(
        [
            User(
                pharmacy_id=pharmacy_id,
                email="admin@pharmasys.app",
                full_name="Mariam Hassan",
                password_hash=hash_password("Pharmacy123!"),
                role="ADMIN",
            ),
            User(
                pharmacy_id=pharmacy_id,
                email="cashier@pharmasys.app",
                full_name="Omar Khaled",
                password_hash=hash_password("Pharmacy123!"),
                role="STAFF",
            ),
        ]
    )

    await session.commit()
