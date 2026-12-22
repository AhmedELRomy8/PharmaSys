from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query

from app.api.dependencies import DB, CurrentUser
from app.commands.returns import Kind, ReturnRequest
from app.commands.returns import Selection as Selection
from app.core.errors import DomainError
from app.models import User
from app.services import returns
from app.services.sale_service import allocation as allocation

router = APIRouter(prefix="/returns", tags=["Invoice returns"])


async def return_operator(kind: Kind, user: CurrentUser):
    required = ("pos", "sale_returns") if kind == "sales" else ("purchasing", "purchase_returns")
    if not all(key in user.permissions for key in required):
        raise DomainError(403, "You do not have permission for this action.")
    return user


Operator = Annotated[User, Depends(return_operator)]


@router.get("/{kind}")
async def search(
    kind: Kind,
    user: Operator,
    db: DB,
    q: Annotated[str, Query(max_length=120)] = "",
    before: Annotated[int | None, Query(gt=0)] = None,
):
    return await returns.search(kind, user, db, q, before)


@router.get("/{kind}/{invoice_id}")
async def detail(kind: Kind, invoice_id: int, user: Operator, db: DB):
    return await returns.detail(kind, invoice_id, user, db)


@router.post("/{kind}/{invoice_id}/{action}")
async def process(
    kind: Kind,
    invoice_id: int,
    action: Literal["preview", "post"],
    data: ReturnRequest,
    user: Operator,
    db: DB,
):
    return await returns.process(kind, invoice_id, action, data, user, db)
