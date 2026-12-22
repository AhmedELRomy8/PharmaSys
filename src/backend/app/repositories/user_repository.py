from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import DomainError
from app.models import User


class SQLAlchemyUserRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def by_login(self, username: str) -> User | None:
        identifier = username.strip().lower()
        column = User.legacy_email if "@" in identifier else User.username
        result = await self.session.execute(select(User).where(column == identifier))
        return result.scalar_one_or_none()

    async def by_id(self, user_id: int) -> User | None:
        return await self.session.get(User, user_id)

    async def count(self) -> int:
        return int((await self.session.scalar(select(func.count(User.id)))) or 0)

    async def list_for_pharmacy(self, pharmacy_id: str) -> list[User]:
        result = await self.session.execute(
            select(User).where(User.pharmacy_id == pharmacy_id).order_by(User.full_name)
        )
        return list(result.scalars().all())

    async def add(self, user: User) -> User:
        self.session.add(user)
        return await self._commit(user)

    async def save(self, user: User) -> User:
        return await self._commit(user)

    async def active_admin_count(self, pharmacy_id: str) -> int:
        result = await self.session.execute(
            select(func.count(User.id)).where(
                User.pharmacy_id == pharmacy_id,
                User.role == "ADMIN",
                User.is_active.is_(True),
            )
        )
        return int(result.scalar_one())

    async def _commit(self, user: User) -> User:
        try:
            await self.session.commit()
        except IntegrityError as error:
            await self.session.rollback()
            raise DomainError(409, "An account with this username already exists.") from error
        await self.session.refresh(user)
        return user


async def refresh_locked_manager(admin: User, session: AsyncSession) -> None:
    # A manager may lose access while another account change is committing.
    await session.execute(update(User).where(User.id == admin.id).values(id=User.id))
    await session.refresh(admin)
