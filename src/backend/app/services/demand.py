"""Fit simple exponential smoothing to completed local trading days."""
from datetime import timedelta
from math import ceil


def forecast(daily, stock, today):
    demand_days = sum(n > 0 for n in daily)
    result = dict(history_days=len(daily), selling_days=demand_days, daily_rate=None, days_left=None, depletion=None)
    if not stock:
        return dict(result, status="empty", days_left=0, depletion=today)
    if len(daily) < 14 or demand_days < 3:
        return dict(result, status="insufficient")
    if max(daily[-14:]) <= 0:
        return dict(result, status="inactive")
    scores = []
    for alpha in (.05, .15, .35):
        level = sum(daily[:7]) / 7
        squared_error = 0.0
        for observed in daily[7:]:
            squared_error += (observed - level) ** 2
            level += alpha * (observed - level)
        scores.append((squared_error, alpha, level))
    rate = min(scores)[2]
    if rate <= 0:
        return dict(result, status="inactive")
    days = ceil(stock / rate)
    result["daily_rate"] = round(rate, 3)
    if days > 180:
        return dict(result, status="beyond")
    return dict(result, status="estimated", days_left=days, depletion=today + timedelta(days=days))
