"""Shared cent rounding and cumulative allocation for sales, purchases and refunds."""

from decimal import ROUND_HALF_UP, Decimal

CENT = Decimal("0.01")


def money(value: Decimal) -> Decimal:
    return value.quantize(CENT, rounding=ROUND_HALF_UP)


def allocation(target: Decimal, subtotal: Decimal, start: Decimal, end: Decimal) -> Decimal:
    # Use the same cumulative rounding for sales and refunds, including partial quantities.
    return money(target * end / subtotal) - money(target * start / subtotal) if subtotal else Decimal(0)
