from app.core.errors import DomainError
from app.core.security import create_access_token, read_access_token, verify_password
from app.models import User
from app.repositories.contracts import UserRepository


class AuthService:
    def __init__(self, users: UserRepository) -> None:
        self.users = users

    async def login(self, username: str, password: str) -> tuple[str, User]:
        user = await self.users.by_login(username)
        if user is None or not verify_password(password, user.password_hash):
            raise DomainError(401, "Username or password is incorrect.")
        if not user.is_active:
            raise DomainError(403, "This account has been deactivated.")
        return create_access_token(user.id), user

    async def current_user(self, token: str) -> User:
        user_id = read_access_token(token)
        if user_id is None:
            raise DomainError(401, "Your session is invalid or has expired.")
        user = await self.users.by_id(user_id)
        if user is None or not user.is_active:
            raise DomainError(401, "Your session is invalid or has expired.")
        return user
