from datetime import UTC
from decimal import Decimal

from sqlalchemy import exists, func, or_, select
from sqlalchemy.orm import aliased

from app.core.clock import pharmacy_day_bounds_utc
from app.models import Sale, Shift, User
from app.operations_models import (
    AccountCash,
    Customer,
    OpeningPayment,
    HandoverReview,
    InvoiceReturn,
    Purchase,
    Supplier,
    SupplierEntry,
    TreasuryEntry,
)


def drawer_refunds():
    return (select(func.coalesce(func.sum(InvoiceReturn.total), 0))
            .where(InvoiceReturn.shift_id == Shift.id).correlate(Shift).scalar_subquery())


def drawer_account_cash():
    return sum(select(func.coalesce(func.sum(model.amount), 0))
               .where(model.shift_id == Shift.id).correlate(Shift).scalar_subquery()
               for model in (AccountCash, OpeningPayment))


async def movement_report(db, pharmacy, start, end):
    lo, hi = pharmacy_day_bounds_utc(start, end)
    ledger = []
    handovers = []
    zero = Decimal(0)
    on_shift = exists().where(
        Shift.user_id == Sale.cashier_id,
        Shift.pharmacy_id == Sale.pharmacy_id,
        Shift.started_at <= Sale.created_at,
        or_(Shift.ended_at.is_(None), Sale.created_at <= Shift.ended_at),
    )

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
        + await prior(OpeningPayment, OpeningPayment.amount, OpeningPayment.created_at, OpeningPayment.shift_id.is_(None))
        + await prior(SupplierEntry, SupplierEntry.change, SupplierEntry.created_at,
                      SupplierEntry.kind.in_(("PAY", "COLLECT")), SupplierEntry.method == "CASH")
        - await prior(Purchase, func.coalesce(Purchase.paid, Purchase.total), Purchase.created_at, Purchase.method == "CASH")
        + await prior(InvoiceReturn, InvoiceReturn.total, InvoiceReturn.created_at, InvoiceReturn.purchase_id.is_not(None), InvoiceReturn.method == "CASH")
        - await prior(InvoiceReturn, InvoiceReturn.total, InvoiceReturn.created_at, InvoiceReturn.sale_id.is_not(None), InvoiceReturn.method == "CASH", InvoiceReturn.shift_id.is_(None))
        - await prior(Shift, Shift.opening_cash, Shift.started_at)
        + await prior(Shift, Shift.closing_cash, Shift.ended_at)
        + await prior(Sale, Sale.total, Sale.created_at, Sale.payment_method == "CASH", ~on_shift)
    )

    # Only drawers still open at the start of the period carry cash into it.
    open_at_start = (
        Shift.pharmacy_id == pharmacy, Shift.started_at < lo,
        or_(Shift.ended_at.is_(None), Shift.ended_at >= lo),
    )
    drawer_opening = await db.scalar(
        select(func.sum(Shift.opening_cash)).where(*open_at_start)
    ) or zero
    drawer_opening += await db.scalar(
        select(func.sum(Sale.total)).select_from(Shift)
        .join(Sale, (Sale.cashier_id == Shift.user_id) & (Sale.pharmacy_id == pharmacy))
        .where(*open_at_start, Sale.created_at >= Shift.started_at, Sale.created_at < lo,
               Sale.payment_method == "CASH")
    ) or zero
    for model, amount in [(AccountCash, AccountCash.amount), (OpeningPayment, OpeningPayment.amount),
                          (InvoiceReturn, -InvoiceReturn.total)]:
        drawer_opening += await db.scalar(
            select(func.sum(amount)).select_from(Shift).join(model, model.shift_id == Shift.id)
            .where(*open_at_start, model.created_at < lo, model.pharmacy_id == pharmacy)
        ) or zero

    def post(stamp, kind, ref, actor, safe=zero, drawer=zero, card=zero):
        # SQLite can return naive UTC while an in-session shift still has an offset.
        if stamp.tzinfo is None:
            stamp = stamp.replace(tzinfo=UTC)
        ledger.append(
            {
                "at": stamp, "kind": kind, "reference": ref, "actor": actor, "safe": safe, "drawer": drawer, "card": card
            }
        )

    def within(model, stamp):
        return (model.pharmacy_id == pharmacy, stamp >= lo, stamp < hi)

    for sale, actor, in_drawer in await db.execute(
        select(Sale, User.full_name, on_shift.label("in_drawer"))
        .join(User, User.id == Sale.cashier_id)
        .where(*within(Sale, Sale.created_at))
    ):
        if sale.payment_method == "CREDIT":
            continue
        is_cash = sale.payment_method == "CASH"
        post(
            sale.created_at,
            "Sale",
            sale.invoice_number,
            actor,
            safe=sale.total if is_cash and not in_drawer else zero,
            drawer=sale.total if is_cash and in_drawer else zero,
            card=zero if is_cash else sale.total,
        )
    for bill, supplier, actor in await db.execute(
        select(Purchase, Supplier.name, User.full_name)
        .join(Supplier, Supplier.id == Purchase.supplier_id)
        .join(User, User.id == Purchase.user_id)
        .where(*within(Purchase, Purchase.created_at))
    ):
        paid = bill.total if bill.paid is None else bill.paid
        if not paid:
            continue
        post(
            bill.created_at,
            "Purchase",
            f"{bill.supplier_name or supplier} · {bill.reference}",
            actor,
            safe=-paid if bill.method == "CASH" else zero,
            card=-paid if bill.method == "CARD" else zero,
        )
    for entry, supplier, actor in await db.execute(
        select(SupplierEntry, Supplier.name, User.full_name)
        .join(Supplier, Supplier.id == SupplierEntry.supplier_id)
        .join(User, User.id == SupplierEntry.user_id)
        .where(*within(SupplierEntry, SupplierEntry.created_at), SupplierEntry.kind.in_(("PAY", "COLLECT")))
    ):
        post(entry.created_at, "Supplier payment" if entry.kind == "PAY" else "Supplier collection",
             f"{supplier} · {entry.reference or entry.id}", actor,
             safe=entry.change if entry.method == "CASH" else zero,
             card=entry.change if entry.method == "CARD" else zero)
    for credit, actor, sale_ref, purchase_ref in await db.execute(
        select(InvoiceReturn, User.full_name, Sale.invoice_number, Purchase.reference)
        .join(User, User.id == InvoiceReturn.user_id).outerjoin(Sale, Sale.id == InvoiceReturn.sale_id)
        .outerjoin(Purchase, Purchase.id == InvoiceReturn.purchase_id).where(*within(InvoiceReturn, InvoiceReturn.created_at))
    ):
        if credit.method in ("CREDIT", "ACCOUNT"):
            continue
        amount = -credit.total if credit.sale_id else credit.total
        cash = credit.method == "CASH"
        post(credit.created_at, "Customer return" if credit.sale_id else "Supplier return",
             f"RET-{credit.id:06d} · {sale_ref or purchase_ref}", actor,
             safe=amount if cash and not credit.shift_id else zero,
             drawer=amount if cash and credit.shift_id else zero, card=zero if cash else amount)
    for entry, actor, customer in await db.execute(
        select(OpeningPayment, User.full_name, Customer.name)
        .join(User, User.id == OpeningPayment.user_id).join(Customer, Customer.id == OpeningPayment.customer_id)
        .where(*within(OpeningPayment, OpeningPayment.created_at))
    ):
        post(entry.created_at, "Opening debt payment", customer, actor,
             safe=entry.amount if not entry.shift_id else zero, drawer=entry.amount if entry.shift_id else zero)
    for entry, actor, invoice, customer in await db.execute(
        select(AccountCash, User.full_name, Sale.invoice_number, Sale.customer_name)
        .join(User, User.id == AccountCash.user_id).join(Sale, Sale.id == AccountCash.sale_id)
        .where(*within(AccountCash, AccountCash.created_at))
    ):
        post(entry.created_at, "Account refund" if entry.return_id else "Account payment", f"{customer} · {invoice}", actor,
             safe=entry.amount if not entry.shift_id else zero, drawer=entry.amount if entry.shift_id else zero)
    for entry, actor in await db.execute(
        select(TreasuryEntry, User.full_name)
        .join(User)
        .where(*within(TreasuryEntry, TreasuryEntry.created_at))
    ):
        post(
            entry.created_at,
            "Cash in" if entry.amount > 0 else "Cash out",
            entry.reason,
            actor,
            safe=entry.amount,
        )
    for shift, actor in await db.execute(
        select(Shift, User.full_name).join(User).where(*within(Shift, Shift.started_at))
    ):
        post(
            shift.started_at,
            "Drawer float",
            str(shift.id),
            actor,
            safe=-shift.opening_cash,
            drawer=shift.opening_cash,
        )
    reviewer = aliased(User)
    shift_sales = (
        select(func.coalesce(func.sum(Sale.total), 0))
        .where(
            Sale.pharmacy_id == pharmacy,
            Sale.cashier_id == Shift.user_id,
            Sale.payment_method == "CASH",
            Sale.created_at >= Shift.started_at,
            Sale.created_at <= Shift.ended_at,
        )
        .correlate(Shift)
        .scalar_subquery()
    )
    for shift, actor, cash_sales, note, reviewed_by in await db.execute(
        select(Shift, User.full_name, shift_sales - drawer_refunds() + drawer_account_cash(), HandoverReview.note, reviewer.full_name)
        .join(User, User.id == Shift.user_id)
        .outerjoin(HandoverReview, HandoverReview.shift_id == Shift.id)
        .outerjoin(reviewer, reviewer.id == HandoverReview.reviewer_id)
        .where(*within(Shift, Shift.ended_at))
    ):
        expected = shift.opening_cash + cash_sales
        variance = shift.closing_cash - expected
        if variance:
            post(shift.ended_at, "Drawer variance", str(shift.id), actor, drawer=variance)
        post(
            shift.ended_at,
            "Drawer handover",
            str(shift.id),
            actor,
            safe=shift.closing_cash,
            drawer=-shift.closing_cash,
        )
        handovers.append(
            {
                "id": shift.id,
                "actor": actor,
                "ended_at": shift.ended_at,
                "opening": shift.opening_cash,
                "cash_sales": cash_sales,
                "expected": expected,
                "counted": shift.closing_cash,
                "variance": variance,
                "note": note,
                "reviewer": reviewed_by,
            }
        )
    ledger.sort(key=lambda row: row["at"])
    return {
        "opening": opening,
        "drawer_opening": drawer_opening,
        "closing": opening + sum(row["safe"] for row in ledger),
        "rows": ledger,
        "handovers": handovers,
    }
