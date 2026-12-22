from decimal import ROUND_HALF_UP, Decimal

from app.core.errors import DomainError

PIECES = {
    "tablet": "Tablet",
    "capsule": "Capsule",
    "injection": "Ampoule",
    "ampoule": "Ampoule",
    "sachet": "Sachet",
    "suppository": "Suppository",
    "vial": "Vial",
}


def pack_size(medicine):
    return (medicine.strips_per_pack or 1) * (medicine.pieces_per_strip or 1)


def available_pieces(medicine):
    return medicine.stock_quantity * pack_size(medicine) + (medicine.loose_units or 0)


def validate_pack(form, strips, pieces, loose):
    form = form.strip().lower()
    if strips > 1 and form not in {"tablet", "capsule"}:
        raise DomainError(422, "Only tablets or capsules can be sold by strip.")
    if pieces > 1 and form not in PIECES:
        raise DomainError(422, "Choose a countable dosage form to sell individual units.")
    if loose >= strips * pieces:
        raise DomainError(422, "Enter whole packs separately from loose units.")


def sale_unit(medicine, kind):
    size = pack_size(medicine)
    if kind == "pack":
        return size, medicine.package_unit or "Pack"
    if kind == "strip" and (medicine.strips_per_pack or 1) > 1:
        return medicine.pieces_per_strip or 1, "Strip"
    if kind == "piece" and (medicine.pieces_per_strip or 1) > 1:
        label = PIECES.get(medicine.dosage_form.strip().lower())
        if label:
            return 1, label
    raise DomainError(422, "This selling unit is not configured for this product.")


def price_for(pack_price, factor, size):
    return (pack_price * Decimal(factor) / size).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
