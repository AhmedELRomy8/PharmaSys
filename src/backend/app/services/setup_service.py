from app.core.config import settings
from app.core.errors import DomainError
from app.core.security import hash_password
from app.models import User
from app.repositories.contracts import UserRepository


class SetupService:
    def __init__(self, users: UserRepository) -> None:
        self.users = users

    async def required(self) -> bool:
        return settings.allow_initial_admin_setup and await self.users.count() == 0

    async def create_initial_admin(self, username: str, full_name: str, password: str) -> User:
        if not settings.allow_initial_admin_setup:
            raise DomainError(403, "Initial account setup is disabled.")
        if await self.users.count() != 0:
            raise DomainError(409, "The initial admin account has already been created.")

        if len(password.encode("utf-8")) > 72:
            raise DomainError(422, "The password must fit in 72 UTF-8 bytes.")
        if len(full_name.strip()) < 2:
            raise DomainError(422, "Enter your full name.")
        user = User(
            # One deterministic primary key also serializes competing bootstrap requests.
            id=1,
            pharmacy_id=settings.default_pharmacy_id,
            username=username.strip().lower(),
            full_name=full_name.strip(),
            password_hash=hash_password(password),
            role="ADMIN",
        )
        return await self.users.add(user)
