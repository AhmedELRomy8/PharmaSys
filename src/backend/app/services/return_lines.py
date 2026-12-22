from dataclasses import dataclass
from decimal import Decimal

from app.commands.returns import Kind
from app.core.clock import pharmacy_today
from app.core.errors import DomainError
from app.operations_models import (
    InvoiceReturnLine,
)
from app.services.package_units import available_pieces, pack_size, sale_unit
from app.services.sale_service import allocation, money


@dataclass
class ReturnAmounts:
    total: Decimal
    net: Decimal
    cost_recovered: Decimal | None
    manual_reversal: Decimal | None
    records: list[InvoiceReturnLine]


def describe_lines(kind: Kind, rows, previously, moved):
    lines = []
    for item, med in rows:
        returned, from_counter = previously.get(item.id, (0, 0))
        remaining = item.quantity - returned
        eligible_counter = 0
        if kind == "purchases" and med.expiry_date == item.expires:
            eligible_counter = min(med.stock_quantity, max(0, moved.get(item.id, 0) - from_counter))
        lines.append(
            (
                item,
                med,
                {
                    "id": item.id,
                    "name": item.medicine_name if kind == "sales" else item.invoice_name or med.name,
                    "medicine_id": item.medicine_id,
                    "counter_stock": med.stock_quantity if kind == "purchases" else 0,
                    "unit_label": item.unit_label if kind == "sales" else med.package_unit,
                    "unit_price": item.unit_price if kind == "sales" else item.cost,
                    "quantity": item.quantity,
                    "returned": returned,
                    "remaining": remaining,
                    "counter": eligible_counter,
                    "warehouse": item.remaining if kind == "purchases" else 0,
                    "batch": item.batch if kind == "purchases" else None,
                    "expires": item.sold_expiry if kind == "sales" else item.expires,
                },
            )
        )
    return lines


def _restock(item, med, r, expiry, posting):
    expiry = expiry or r.expires
    if (
        not med.is_active
        or not expiry
        or expiry <= pharmacy_today()
        or (available_pieces(med) and med.expiry_date != expiry)
    ):
        raise DomainError(409, "Check the pack expiry and counter batch, or quarantine the return.")
    size = pack_size(med)
    returned_pieces, remainder = divmod(r.counter_quantity * item.unit_factor * size, item.pack_factor)
    if item.sale_unit != "pack":
        factor, current_label = sale_unit(med, item.sale_unit)
        if (size, factor, current_label) != (item.pack_factor, item.unit_factor, item.unit_label):
            raise DomainError(409, "Pack configuration changed. Review the return before restocking.")
    if remainder:
        raise DomainError(409, "Returned quantity cannot be represented in the current pack.")
    if posting:
        old = available_pieces(med)
        med.unit_cost = (
            money(
                ((med.unit_cost or 0) * old + item.unit_cost * r.counter_quantity * size)
                / (old + returned_pieces)
            )
            if item.unit_cost is not None and (not old or med.unit_cost is not None)
            else None
        )
        med.stock_quantity, med.loose_units = divmod(old + returned_pieces, size)
        med.expiry_date = expiry
    return expiry


def _withdraw(item, med, r, line, planned_counter, posting):
    reserve = r.quantity - r.counter_quantity
    available = planned_counter.get(med.id, med.stock_quantity)
    if reserve > item.remaining or r.counter_quantity > min(line["counter"], available):
        raise DomainError(409, "Insufficient stock in the original warehouse lot or matching counter batch.")
    # Also account for several lots sharing the same counter product during preview.
    planned_counter[med.id] = available - r.counter_quantity
    if posting:
        med.stock_quantity -= r.counter_quantity
        item.remaining -= reserve


def calculate(kind: Kind, invoice, lines, selections, *, posting: bool) -> ReturnAmounts:
    total = net = offset = recovered = Decimal(0)
    cost_known = True
    records = []
    planned_counter: dict[int, int] = {}

    # When the invoice lacked a stock cost, only its manual lines contributed to profit.
    manual_only = (
        kind == "sales"
        and any(item.sale_unit == "cash" for item, _, _ in lines)
        and any(item.unit_cost is None for item, _, _ in lines)
    )
    manual_credit = Decimal(0)
    for item, med, line in lines:
        r = selections.pop(item.id, None)
        unit = line["unit_price"]
        start = offset + unit * line["returned"]
        offset += unit * item.quantity
        if not r:
            continue
        if r.quantity > line["remaining"] or r.counter_quantity > r.quantity:
            raise DomainError(409, "Quantity exceeds the unreturned invoice quantity.")
        amt = credit = unit * r.quantity
        expiry = line["expires"]
        if kind == "sales":
            if med is None and (r.counter_quantity or r.expires):
                raise DomainError(422, "This line can only be refunded without restocking.")
            end = start + unit * r.quantity
            # A product return does not reverse a separately paid delivery service.
            amt = allocation(invoice.total - invoice.delivery_fee, invoice.subtotal, start, end)
            credit = allocation(invoice.subtotal - invoice.discount, invoice.subtotal, start, end)
            if item.sale_unit == "cash":
                manual_credit += credit
            if r.counter_quantity:
                expiry = _restock(item, med, r, expiry, posting)
                if item.unit_cost is None:
                    cost_known = False
                else:
                    recovered += item.unit_cost * r.counter_quantity

        else:
            _withdraw(item, med, r, line, planned_counter, posting)
        total += amt
        net += credit
        records.append(
            InvoiceReturnLine(
                sale_item_id=item.id if kind == "sales" else None,
                lot_id=item.id if kind == "purchases" else None,
                quantity=r.quantity,
                counter_quantity=r.counter_quantity,
                amount=amt,
                expires=expiry,
            )
        )
    if selections:
        raise DomainError(422, "Choose only lines from this invoice.")
    return ReturnAmounts(
        total, net, recovered if cost_known else None, manual_credit if manual_only else None, records
    )
