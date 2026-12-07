from datetime import datetime
from decimal import Decimal

from sqlalchemy import and_, func, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import DomainError
from app.models import Sale, Shift, User
from app.services.treasury import drawer_account_cash, drawer_refunds


class SQLAlchemyShiftRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def active_for_user(self, pharmacy_id: str, user_id: int) -> Shift | None:
        result = await self.session.execute(
            select(Shift).where(
                Shift.pharmacy_id == pharmacy_id,
                Shift.user_id == user_id,
                Shift.ended_at.is_(None),
            )
        )
        return result.scalar_one_or_none()

    async def by_id(self, shift_id: int) -> Shift | None:
        return await self.session.get(Shift, shift_id)

    async def add(self, shift: Shift) -> Shift:
        self.session.add(shift)
        return await self._commit(shift)

    async def close_open(self, shift: Shift, ended_at: datetime, closing_cash: Decimal) -> Shift:
        try:
            result = await self.session.execute(
                update(Shift)
                .where(Shift.id == shift.id, Shift.ended_at.is_(None))
                .values(ended_at=ended_at, closing_cash=closing_cash)
            )
            if result.rowcount != 1:
                await self.session.rollback()
                raise DomainError(409, "This shift has already ended.")
            await self.session.commit()
        except Exception:
            await self.session.rollback()
            raise
        await self.session.refresh(shift)
        return shift

    async def detail_for_shift(self, shift_id: int, pharmacy_id: str) -> tuple[Shift, str, object, int] | None:
        result = await self.session.execute(
            self._report_query().where(Shift.id == shift_id, Shift.pharmacy_id == pharmacy_id)
        )
        row = result.one_or_none()
        return self._unpack(row) if row is not None else None

    async def list_for_pharmacy(self, pharmacy_id: str, limit: int = 100) -> list[tuple[Shift, str, object, int]]:
        result = await self.session.execute(
            self._report_query()
            .where(Shift.pharmacy_id == pharmacy_id)
            .order_by(Shift.started_at.desc())
            .limit(limit)
        )
        return [self._unpack(row) for row in result.all()]

    def _report_query(self):
        cash_sales = and_(
            Sale.pharmacy_id == Shift.pharmacy_id,
            Sale.cashier_id == Shift.user_id,
            Sale.payment_method == "CASH",
            Sale.created_at >= Shift.started_at,
            or_(Shift.ended_at.is_(None), Sale.created_at <= Shift.ended_at),
        )
        return (
            select(
                Shift,
                User.full_name,
                func.coalesce(func.sum(Sale.total), 0) - drawer_refunds() + drawer_account_cash(),
                func.count(Sale.id),
            )
            .join(User, User.id == Shift.user_id)
            .outerjoin(Sale, cash_sales)
            .group_by(Shift.id, User.full_name)
        )

    @staticmethod
    def _unpack(row) -> tuple[Shift, str, object, int]:
        shift, full_name, cash_sales_total, invoice_count = row
        return shift, full_name, cash_sales_total, int(invoice_count)

    async def _commit(self, shift: Shift) -> Shift:
        try:
            await self.session.commit()
        except IntegrityError as error:
            await self.session.rollback()
            raise DomainError(409, "This team member already has an open shift.") from error
        await self.session.refresh(shift)
        return shift
