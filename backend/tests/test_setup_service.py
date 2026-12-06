import pytest

from app.core.errors import DomainError
from app.core.security import verify_password
from app.models import User
from app.services.setup_service import SetupService


class MemoryUserRepository:
    def __init__(self) -> None:
        self.users: list[User] = []

    async def by_email(self, email: str) -> User | None:
        return next((user for user in self.users if user.email.lower() == email.lower()), None)

    async def by_id(self, user_id: int) -> User | None:
        return next((user for user in self.users if user.id == user_id), None)

    async def count(self) -> int:
        return len(self.users)

    async def add(self, user: User) -> User:
        user.id = len(self.users) + 1
        self.users.append(user)
        return user


@pytest.mark.asyncio
async def test_setup_is_required_only_for_an_empty_database(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("app.services.setup_service.settings.allow_initial_admin_setup", True)
    repository = MemoryUserRepository()
    service = SetupService(repository)

    assert await service.required() is True
    await service.create_initial_admin("Admin@Example.test", "Pharmacy Admin", "VeryStrongPassword12")
    assert await service.required() is False


@pytest.mark.asyncio
async def test_initial_setup_creates_one_admin_and_hashes_password(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("app.services.setup_service.settings.allow_initial_admin_setup", True)
    repository = MemoryUserRepository()

    admin = await SetupService(repository).create_initial_admin(
        "  Admin@Example.test ",
        "  Pharmacy Admin  ",
        "VeryStrongPassword12",
    )

    assert admin.email == "admin@example.test"
    assert admin.full_name == "Pharmacy Admin"
    assert admin.role == "ADMIN"
    assert admin.password_hash != "VeryStrongPassword12"
    assert verify_password("VeryStrongPassword12", admin.password_hash)


@pytest.mark.asyncio
async def test_initial_setup_rejects_a_second_account(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("app.services.setup_service.settings.allow_initial_admin_setup", True)
    repository = MemoryUserRepository()
    service = SetupService(repository)
    await service.create_initial_admin("admin@example.test", "Pharmacy Admin", "VeryStrongPassword12")

    with pytest.raises(DomainError) as error:
        await service.create_initial_admin("second@example.test", "Second Admin", "AnotherStrongPassword12")

    assert error.value.status_code == 409
    assert len(repository.users) == 1


@pytest.mark.asyncio
async def test_initial_setup_can_be_disabled(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("app.services.setup_service.settings.allow_initial_admin_setup", False)
    service = SetupService(MemoryUserRepository())

    assert await service.required() is False
    with pytest.raises(DomainError) as error:
        await service.create_initial_admin("admin@example.test", "Pharmacy Admin", "VeryStrongPassword12")

    assert error.value.status_code == 403
