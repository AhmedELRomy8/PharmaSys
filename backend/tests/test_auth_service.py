import pytest

from app.core.errors import DomainError
from app.core.security import hash_password
from app.models import User
from app.services.auth_service import AuthService


class FakeUsers:
    def __init__(self, user: User) -> None:
        self.user = user

    async def by_email(self, email: str) -> User | None:
        return self.user if self.user.email.lower() == email.lower() else None

    async def by_id(self, user_id: int) -> User | None:
        return self.user if self.user.id == user_id else None


@pytest.fixture
def active_user() -> User:
    return User(
        id=7,
        pharmacy_id="demo-pharmacy",
        email="cashier@pharmasys.app",
        full_name="Omar Khaled",
        password_hash=hash_password("Pharmacy123!"),
        role="STAFF",
        is_active=True,
    )


@pytest.mark.asyncio
async def test_login_returns_token_and_me_resolves_user(active_user: User) -> None:
    service = AuthService(FakeUsers(active_user))

    token, user = await service.login("CASHIER@pharmasys.app", "Pharmacy123!")
    resolved_user = await service.current_user(token)

    assert user.id == active_user.id
    assert resolved_user.email == active_user.email


@pytest.mark.asyncio
async def test_login_rejects_wrong_password(active_user: User) -> None:
    service = AuthService(FakeUsers(active_user))

    with pytest.raises(DomainError) as error:
        await service.login(active_user.email, "incorrect")

    assert error.value.status_code == 401


@pytest.mark.asyncio
async def test_deactivated_account_cannot_sign_in(active_user: User) -> None:
    active_user.is_active = False
    service = AuthService(FakeUsers(active_user))

    with pytest.raises(DomainError) as error:
        await service.login(active_user.email, "Pharmacy123!")

    assert error.value.status_code == 403
