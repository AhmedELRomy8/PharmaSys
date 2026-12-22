from datetime import UTC
from decimal import Decimal

from app.core.clock import pharmacy_day_bounds_utc
from app.repositories.treasury import MovementQueries, opening_balances


async def movement_report(db, pharmacy, start, end):
    lo, hi = pharmacy_day_bounds_utc(start, end)
    ledger = []
    handovers = []
    zero = Decimal(0)
    opening, drawer_opening = await opening_balances(db, pharmacy, lo)
    rows = MovementQueries(db, pharmacy, lo, hi)

    def post(stamp, kind, ref, actor, safe=zero, drawer=zero, card=zero):
        # SQLite can return naive UTC while an in-session shift still has an offset.
        if stamp.tzinfo is None:
            stamp = stamp.replace(tzinfo=UTC)
        ledger.append(
            {
                "at": stamp,
                "kind": kind,
                "reference": ref,
                "actor": actor,
                "safe": safe,
                "drawer": drawer,
                "card": card,
            }
        )

    for sale, actor, in_drawer in await rows.sales():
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
    for bill, supplier, actor in await rows.purchases():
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
    for entry, supplier, actor in await rows.settlements():
        post(
            entry.created_at,
            "Supplier payment" if entry.kind == "PAY" else "Supplier collection",
            f"{supplier} · {entry.reference or entry.id}",
            actor,
            safe=entry.change if entry.method == "CASH" else zero,
            card=entry.change if entry.method == "CARD" else zero,
        )
    for credit, actor, sale_ref, purchase_ref in await rows.returns():
        if credit.method in ("CREDIT", "ACCOUNT"):
            continue
        amount = -credit.total if credit.sale_id else credit.total
        cash = credit.method == "CASH"
        post(
            credit.created_at,
            "Customer return" if credit.sale_id else "Supplier return",
            f"RET-{credit.id:06d} · {sale_ref or purchase_ref}",
            actor,
            safe=amount if cash and not credit.shift_id else zero,
            drawer=amount if cash and credit.shift_id else zero,
            card=zero if cash else amount,
        )
    for entry, actor, customer in await rows.opening_payments():
        post(
            entry.created_at,
            "Opening debt payment",
            customer,
            actor,
            safe=entry.amount if not entry.shift_id else zero,
            drawer=entry.amount if entry.shift_id else zero,
        )
    for entry, actor, invoice, customer in await rows.invoice_payments():
        post(
            entry.created_at,
            "Account refund" if entry.return_id else "Account payment",
            f"{customer} · {invoice}",
            actor,
            safe=entry.amount if not entry.shift_id else zero,
            drawer=entry.amount if entry.shift_id else zero,
        )
    for entry, actor in await rows.cash():
        post(
            entry.created_at,
            "Cash in" if entry.amount > 0 else "Cash out",
            entry.reason,
            actor,
            safe=entry.amount,
        )
    for shift, actor in await rows.floats():
        post(
            shift.started_at,
            "Drawer float",
            str(shift.id),
            actor,
            safe=-shift.opening_cash,
            drawer=shift.opening_cash,
        )
    for shift, actor, cash_sales, note, reviewed_by in await rows.handovers():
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
