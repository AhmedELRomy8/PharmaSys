from datetime import date, timedelta

from app.services.composition import composition_key
from app.services.demand import forecast


def test_matches_complete_composition_without_discarding_salt_or_strength():
    assert composition_key(" A  10 mg + B ") == composition_key("b+a 10 mg")
    assert composition_key("A+B") != composition_key("A")
    assert composition_key("A 5 mg") != composition_key("A 50 mg")
    assert composition_key("unknown") == ""


def test_constant_demand_and_unreliable_histories():
    today = date(2026, 11, 1)
    continuous = forecast([2]*28, 11, today)
    assert (continuous["daily_rate"], continuous["depletion"]) == (2, today+timedelta(days=6))
    assert forecast([9]*3, 40, today)["status"] == "insufficient"
    assert forecast([3]*20+[0]*14, 40, today)["status"] == "inactive"
    assert forecast([], 0, today)["status"] == "empty"
    assert forecast([1]*15, 200, today)["status"] == "beyond"
    assert forecast([1]*28+[5]*21, 100, today)["daily_rate"] > 4
