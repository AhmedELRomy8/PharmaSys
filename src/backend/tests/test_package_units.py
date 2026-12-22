from decimal import Decimal

import pytest
from app.core.errors import DomainError
from app.services.package_units import price_for, validate_pack


@pytest.mark.parametrize("loose", [0, 10, 19])
def test_accepts_fewer_than_one_pack(loose):
    # Arrange
    strips, pieces = 2, 10
    # Act
    result = validate_pack("tablet", strips, pieces, loose)
    # Assert
    assert result is None


@pytest.mark.parametrize("loose", [20, 21])
def test_rejects_a_whole_pack_as_loose(loose):
    with pytest.raises(DomainError) as error:
        validate_pack("tablet", 2, 10, loose)
    assert error.value.status_code == 422
    assert "whole packs" in error.value.detail


def test_rejects_strips_for_liquid():
    with pytest.raises(DomainError) as error:
        validate_pack("syrup", 2, 1, 0)
    assert error.value.status_code == 422
    assert "strip" in error.value.detail


@pytest.mark.parametrize("factor,expected", [(20, "100.00"), (10, "50.00"), (1, "5.00")])
def test_pack_strip_and_piece_price(factor, expected):
    price = price_for(Decimal("100.00"), factor, 20)
    assert price == Decimal(expected)


def test_price_rounds_half_up_to_one_cent():
    price = price_for(Decimal("1.00"), 1, 8)
    assert price == Decimal("0.13")
