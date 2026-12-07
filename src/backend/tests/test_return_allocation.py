from decimal import Decimal

from app.api.returns import allocation


def test_split_refunds_allocate_discount_and_tax_down_to_last_cent():
    subtotal = Decimal("10.03")
    # Two invoice lines. Return units out of order in several transactions.
    ranges = [("6.68", "10.03"), ("3.34", "6.68"), ("0", "3.34")]
    for original in (Decimal("8.18"), Decimal("9.33"), Decimal("0.00")):
        amounts = [allocation(original, subtotal, Decimal(a), Decimal(b)) for a, b in ranges]
        assert sum(amounts) == original
        assert all(amount >= 0 and amount.as_tuple().exponent == -2 for amount in amounts)
