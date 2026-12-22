from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import DomainError
from app.core.security import hash_password
from app.models import User
from app.repositories.contracts import UserRepository
from app.repositories.user_repository import refresh_locked_manager
from app.schemas import StaffCreate, StaffUpdate


class StaffService:
    def __init__(self, users: UserRepository) -> None:
        self.users = users

    async def list(self, admin: User) -> list[User]:
        return await self.users.list_for_pharmacy(admin.pharmacy_id)

    async def create(self, admin: User, details: StaffCreate) -> User:
        username = details.username.strip().lower()
        if await self.users.by_login(username) is not None:
            raise DomainError(409, "An account with this username already exists.")
        return await self.users.add(
            User(
                pharmacy_id=admin.pharmacy_id,
                username=username,
                full_name=details.full_name,
                password_hash=hash_password(details.password),
                role=details.role,
                is_active=True,
            )
        )

    async def update(self, admin: User, user_id: int, changes: StaffUpdate) -> User:
        target = await self.users.by_id(user_id)
        if target is None or target.pharmacy_id != admin.pharmacy_id:
            raise DomainError(404, "Staff account was not found.")

        values = changes.model_dump(exclude_unset=True)
        if not values:
            raise DomainError(422, "Provide at least one account field to update.")
        for field in ("username", "full_name", "role", "is_active"):
            if field in values and values[field] is None:
                raise DomainError(422, f"{field.replace('_', ' ').capitalize()} cannot be empty.")

        next_role = values.get("role", target.role)
        next_active = values.get("is_active", target.is_active)
        overrides = values.get(
            "permissions", None if next_role != target.role else target.permission_overrides
        )
        if overrides is not None and "inventory_manage" in overrides and "inventory" not in overrides:
            raise DomainError(422, "Stock management requires inventory access.")
        if overrides is not None and any(
            child in overrides and parent not in overrides
            for child, parent in (("sale_returns", "pos"), ("purchase_returns", "purchasing"))
        ):
            raise DomainError(422, "Enable the corresponding invoice screen for returns.")
        if target.id == admin.id and overrides is not None and "staff" not in overrides:
            raise DomainError(409, "Keep team access on your own administrator account.")
        removes_admin_access = (
            target.role == "ADMIN" and target.is_active and (next_role != "ADMIN" or not next_active)
        )
        if removes_admin_access:
            if target.id == admin.id:
                raise DomainError(409, "You cannot deactivate or demote your own admin account.")
            if await self.users.active_admin_count(admin.pharmacy_id) <= 1:
                raise DomainError(409, "The pharmacy must keep at least one active admin account.")

        target.permission_overrides = overrides
        if values.get("username") is not None:
            target.username = values["username"].strip().lower()
        if values.get("full_name") is not None:
            target.full_name = values["full_name"]
        if values.get("role") is not None:
            target.role = values["role"]
        if values.get("is_active") is not None:
            target.is_active = values["is_active"]
        if values.get("password"):
            target.password_hash = hash_password(values["password"])
        return await self.users.save(target)


async def lock_manager(admin: User, session: AsyncSession) -> None:
    await refresh_locked_manager(admin, session)
    if not admin.is_active or admin.role != "ADMIN" or "staff" not in admin.permissions:
        raise DomainError(403, "You do not have permission for this action.")
