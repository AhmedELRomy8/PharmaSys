from typing import Annotated

from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.access import Permission
from app.core.errors import DomainError
from app.db import get_session
from app.models import User
from app.repositories.user_repository import SQLAlchemyUserRepository
from app.services.auth_service import AuthService

DB = Annotated[AsyncSession, Depends(get_session)]

bearer = HTTPBearer(auto_error=False)


async def get_current_user(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
    session: DB,
) -> User:
    if credentials is None:
        raise DomainError(401, "Sign in to continue.")
    service = AuthService(SQLAlchemyUserRepository(session))
    return await service.current_user(credentials.credentials)


CurrentUser = Annotated[User, Depends(get_current_user)]


def require_access(*permissions: Permission, admin: bool = False):
    async def check(user: CurrentUser) -> User:
        if (admin and user.role != "ADMIN") or not any(key in user.permissions for key in permissions):
            raise DomainError(403, "You do not have permission for this action.")
        return user

    return check


DashboardUser = Annotated[User, Depends(require_access("dashboard"))]
SalesUser = Annotated[User, Depends(require_access("pos"))]
InventoryUser = Annotated[User, Depends(require_access("inventory"))]
StockEditor = Annotated[User, Depends(require_access("inventory_manage"))]
CatalogUser = Annotated[User, Depends(require_access("inventory", "pos", "purchasing"))]
PurchasingUser = Annotated[User, Depends(require_access("purchasing"))]
TreasuryUser = Annotated[User, Depends(require_access("treasury"))]
ReportsUser = Annotated[User, Depends(require_access("reports"))]
ShiftUser = Annotated[User, Depends(require_access("shifts"))]
ShiftAdmin = Annotated[User, Depends(require_access("shifts", admin=True))]
TeamUser = Annotated[User, Depends(require_access("staff"))]
TeamAdmin = Annotated[User, Depends(require_access("staff", admin=True))]
SettingsAdmin = Annotated[User, Depends(require_access("settings", admin=True))]
