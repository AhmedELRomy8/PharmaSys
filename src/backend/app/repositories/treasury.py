from decimal import Decimal

from sqlalchemy import exists, func, or_, select
from sqlalchemy.orm import aliased

from app.models import Sale, Shift, User
from app.operations_models import (
    AccountCash,
    Customer,
    HandoverReview,
    InvoiceReturn,
    OpeningPayment,
    Purchase,
    Supplier,
    SupplierEntry,
    TreasuryEntry,
)


def drawer_refunds():
    return (
        select(func.coalesce(func.sum(InvoiceReturn.total), 0))
        .where(InvoiceReturn.shift_id == Shift.id)
        .correlate(Shift)
        .scalar_subquery()
    )


def drawer_account_cash():
    return sum(
        select(func.coalesce(func.sum(model.amount), 0))
        .where(model.shift_id == Shift.id)
        .correlate(Shift)
        .scalar_subquery()
        for model in (AccountCash, OpeningPayment)
    )


async def shift_by_id(db, shift_id):
    return await db.get(Shift, shift_id)


def _on_shift():
    return exists().where(
        Shift.user_id == Sale.cashier_id,
        Shift.pharmacy_id == Sale.pharmacy_id,
        Shift.started_at <= Sale.created_at,
        or_(Shift.ended_at.is_(None), Sale.created_at <= Shift.ended_at),
    )


async def opening_balances(db, pharmacy, lo):
    zero = Decimal(0)
    on_shift = _on_shift()

    async def prior(model, amount, stamp, *rules):
        return (
            await db.scalar(
                select(func.coalesce(func.sum(amount), 0))
                .select_from(model)
                .where(model.pharmacy_id == pharmacy, stamp < lo, *rules)
            )
            or zero
        )

    opening = (
        await prior(TreasuryEntry, TreasuryEntry.amount, TreasuryEntry.created_at)
        + await prior(AccountCash, AccountCash.amount, AccountCash.created_at, AccountCash.shift_id.is_(None))
        + await prior(
            OpeningPayment,
            OpeningPayment.amount,
            OpeningPayment.created_at,
            OpeningPayment.shift_id.is_(None),
        )
        + await prior(
            SupplierEntry,
            SupplierEntry.change,
            SupplierEntry.created_at,
            SupplierEntry.kind.in_(("PAY", "COLLECT")),
            SupplierEntry.method == "CASH",
        )
        - await prior(
            Purchase,
            func.coalesce(Purchase.paid, Purchase.total),
            Purchase.created_at,
            Purchase.method == "CASH",
        )
        + await prior(
            InvoiceReturn,
            InvoiceReturn.total,
            InvoiceReturn.created_at,
            InvoiceReturn.purchase_id.is_not(None),
            InvoiceReturn.method == "CASH",
        )
        - await prior(
            InvoiceReturn,
            InvoiceReturn.total,
            InvoiceReturn.created_at,
            InvoiceReturn.sale_id.is_not(None),
            InvoiceReturn.method == "CASH",
            InvoiceReturn.shift_id.is_(None),
        )
        - await prior(Shift, Shift.opening_cash, Shift.started_at)
        + await prior(Shift, Shift.closing_cash, Shift.ended_at)
        + await prior(Sale, Sale.total, Sale.created_at, Sale.payment_method == "CASH", ~on_shift)
    )

    # Only drawers still open at the start of the period carry cash into it.
    open_at_start = (
        Shift.pharmacy_id == pharmacy,
        Shift.started_at < lo,
        or_(Shift.ended_at.is_(None), Shift.ended_at >= lo),
    )
    drawer_opening = await db.scalar(select(func.sum(Shift.opening_cash)).where(*open_at_start)) or zero
    drawer_opening += (
        await db.scalar(
            select(func.sum(Sale.total))
            .select_from(Shift)
            .join(Sale, (Sale.cashier_id == Shift.user_id) & (Sale.pharmacy_id == pharmacy))
            .where(
                *open_at_start,
                Sale.created_at >= Shift.started_at,
                Sale.created_at < lo,
                Sale.payment_method == "CASH",
            )
        )
        or zero
    )
    for model, amount in [
        (AccountCash, AccountCash.amount),
        (OpeningPayment, OpeningPayment.amount),
        (InvoiceReturn, -InvoiceReturn.total),
    ]:
        drawer_opening += (
            await db.scalar(
                select(func.sum(amount))
                .select_from(Shift)
                .join(model, model.shift_id == Shift.id)
                .where(*open_at_start, model.created_at < lo, model.pharmacy_id == pharmacy)
            )
            or zero
        )
    return opening, drawer_opening


class MovementQueries:
    def __init__(self, db, pharmacy, lo, hi):
        self.db = db
        self.pharmacy = pharmacy
        self.lo = lo
        self.hi = hi

    def _within(self, model, stamp):
        return model.pharmacy_id == self.pharmacy, stamp >= self.lo, stamp < self.hi

    async def sales(self):

        return await self.db.execute(
            select(Sale, User.full_name, _on_shift().label("in_drawer"))
            .join(User, User.id == Sale.cashier_id)
            .where(*self._within(Sale, Sale.created_at))
        )

    async def purchases(self):

        return await self.db.execute(
            select(Purchase, Supplier.name, User.full_name)
            .join(Supplier, Supplier.id == Purchase.supplier_id)
            .join(User, User.id == Purchase.user_id)
            .where(*self._within(Purchase, Purchase.created_at))
        )

    async def settlements(self):

        return await self.db.execute(
            select(SupplierEntry, Supplier.name, User.full_name)
            .join(Supplier, Supplier.id == SupplierEntry.supplier_id)
            .join(User, User.id == SupplierEntry.user_id)
            .where(
                *self._within(SupplierEntry, SupplierEntry.created_at),
                SupplierEntry.kind.in_(("PAY", "COLLECT")),
            )
        )

    async def returns(self):

        return await self.db.execute(
            select(InvoiceReturn, User.full_name, Sale.invoice_number, Purchase.reference)
            .join(User, User.id == InvoiceReturn.user_id)
            .outerjoin(Sale, Sale.id == InvoiceReturn.sale_id)
            .outerjoin(Purchase, Purchase.id == InvoiceReturn.purchase_id)
            .where(*self._within(InvoiceReturn, InvoiceReturn.created_at))
        )

    async def opening_payments(self):

        return await self.db.execute(
            select(OpeningPayment, User.full_name, Customer.name)
            .join(User, User.id == OpeningPayment.user_id)
            .join(Customer, Customer.id == OpeningPayment.customer_id)
            .where(*self._within(OpeningPayment, OpeningPayment.created_at))
        )

    async def invoice_payments(self):

        return await self.db.execute(
            select(AccountCash, User.full_name, Sale.invoice_number, Sale.customer_name)
            .join(User, User.id == AccountCash.user_id)
            .join(Sale, Sale.id == AccountCash.sale_id)
            .where(*self._within(AccountCash, AccountCash.created_at))
        )

    async def cash(self):

        return await self.db.execute(
            select(TreasuryEntry, User.full_name)
            .join(User)
            .where(*self._within(TreasuryEntry, TreasuryEntry.created_at))
        )

    async def floats(self):

        return await self.db.execute(
            select(Shift, User.full_name).join(User).where(*self._within(Shift, Shift.started_at))
        )

    async def handovers(self):
        reviewer = aliased(User)
        shift_sales = (
            select(func.coalesce(func.sum(Sale.total), 0))
            .where(
                Sale.pharmacy_id == self.pharmacy,
                Sale.cashier_id == Shift.user_id,
                Sale.payment_method == "CASH",
                Sale.created_at >= Shift.started_at,
                Sale.created_at <= Shift.ended_at,
            )
            .correlate(Shift)
            .scalar_subquery()
        )
        return await self.db.execute(
            select(
                Shift,
                User.full_name,
                shift_sales - drawer_refunds() + drawer_account_cash(),
                HandoverReview.note,
                reviewer.full_name,
            )
            .join(User, User.id == Shift.user_id)
            .outerjoin(HandoverReview, HandoverReview.shift_id == Shift.id)
            .outerjoin(reviewer, reviewer.id == HandoverReview.reviewer_id)
            .where(*self._within(Shift, Shift.ended_at))
        )
