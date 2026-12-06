import pytest
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.core.errors import DomainError
from app.core.security import verify_password
from app.models import Base, User
from app.repositories.user_repository import SQLAlchemyUserRepository
from app.schemas import StaffCreate, StaffUpdate
from app.services.staff_service import StaffService


class MemoryUsers:
    def __init__(self, users: list[User]) -> None:
        self.users = users

    async def by_email(self, email: str) -> User | None:
        return next((user for user in self.users if user.email.lower() == email.lower()), None)

    async def by_id(self, user_id: int) -> User | None:
        return next((user for user in self.users if user.id == user_id), None)

    async def list_for_pharmacy(self, pharmacy_id: str) -> list[User]:
        return [user for user in self.users if user.pharmacy_id == pharmacy_id]

    async def add(self, user: User) -> User:
        user.id = max((item.id for item in self.users), default=0) + 1
        self.users.append(user)
        return user

    async def save(self, user: User) -> User:
        return user

    async def active_admin_count(self, pharmacy_id: str) -> int:
        return sum(user.role == "ADMIN" and user.is_active and user.pharmacy_id == pharmacy_id for user in self.users)


def sample_user(
    user_id: int,
    *,
    email: str,
    pharmacy_id: str = "demo-pharmacy",
    role: str = "STAFF",
    active: bool = True,
) -> User:
    return User(
        id=user_id,
        pharmacy_id=pharmacy_id,
        email=email,
        full_name=email.split("@")[0].title(),
        password_hash="unused",
        role=role,
        is_active=active,
    )


def new_account(email: str = "tech@example.com") -> StaffCreate:
    return StaffCreate(email=email, full_name="New Technician", password="LongPass123!", role="STAFF")


@pytest.mark.asyncio
async def test_create_staff_normalizes_email_and_hashes_password() -> None:
    admin = sample_user(1, email="admin@example.com", role="ADMIN")
    repository = MemoryUsers([admin])

    created = await StaffService(repository).create(admin, new_account("  Tech@Example.com "))

    assert created.email == "tech@example.com"
    assert created.pharmacy_id == admin.pharmacy_id
    assert created.role == "STAFF" and created.is_active
    assert verify_password("LongPass123!", created.password_hash)
    assert created.password_hash != "LongPass123!"


@pytest.mark.asyncio
async def test_duplicate_staff_email_is_rejected() -> None:
    admin = sample_user(1, email="admin@example.com", role="ADMIN")
    repository = MemoryUsers([admin, sample_user(2, email="tech@example.com")])

    with pytest.raises(DomainError) as error:
        await StaffService(repository).create(admin, new_account("TECH@example.com"))

    assert error.value.status_code == 409


@pytest.mark.asyncio
async def test_staff_update_changes_name_role_and_active_state() -> None:
    admin = sample_user(1, email="admin@example.com", role="ADMIN")
    staff = sample_user(2, email="tech@example.com")
    repository = MemoryUsers([admin, staff])

    updated = await StaffService(repository).update(
        admin,
        staff.id,
        StaffUpdate(full_name="  Updated   Name ", role="ADMIN", is_active=False),
    )

    assert updated.full_name == "Updated Name"
    assert updated.role == "ADMIN"
    assert updated.is_active is False


@pytest.mark.asyncio
async def test_last_active_admin_cannot_be_deactivated_or_demoted() -> None:
    admin = sample_user(1, email="admin@example.com", role="ADMIN")
    repository = MemoryUsers([admin])

    with pytest.raises(DomainError) as error:
        await StaffService(repository).update(admin, admin.id, StaffUpdate(is_active=False))

    assert error.value.status_code == 409
    assert admin.is_active is True


@pytest.mark.asyncio
async def test_account_updates_are_scoped_to_the_admin_pharmacy() -> None:
    admin = sample_user(1, email="admin@example.com", role="ADMIN")
    other = sample_user(2, email="other@example.com", pharmacy_id="other-pharmacy")
    service = StaffService(MemoryUsers([admin, other]))

    with pytest.raises(DomainError) as error:
        await service.update(admin, other.id, StaffUpdate(full_name="Changed Name"))

    assert error.value.status_code == 404


@pytest.mark.asyncio
async def test_user_repository_enforces_unique_email_and_pharmacy_list() -> None:
    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    sessions = async_sessionmaker(engine, expire_on_commit=False)

    async with sessions() as session:
        repository = SQLAlchemyUserRepository(session)
        first = sample_user(1, email="one@example.com", role="ADMIN")
        second = sample_user(2, email="two@example.com")
        outside = sample_user(3, email="outside@example.com", pharmacy_id="other-pharmacy")
        await repository.add(first)
        await repository.add(second)
        await repository.add(outside)
        duplicate = sample_user(4, email="one@example.com")

        with pytest.raises(DomainError) as error:
            await repository.add(duplicate)
        listed = await repository.list_for_pharmacy("demo-pharmacy")

    await engine.dispose()
    assert error.value.status_code == 409
    assert {user.email for user in listed} == {"one@example.com", "two@example.com"}
