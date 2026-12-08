from typing import Literal, get_args

Permission = Literal["dashboard", "pos", "inventory", "staff", "shifts", "reports", "purchasing", "treasury", "settings", "inventory_manage", "sale_returns", "purchase_returns"]
ALL_PERMISSIONS = get_args(Permission)
STAFF_DEFAULTS = ("pos", "inventory", "shifts", "settings")


def effective_permissions(role: str, overrides: list[str] | None) -> list[str]:
    if overrides is None:
        return list(ALL_PERMISSIONS if role == "ADMIN" else STAFF_DEFAULTS)
    return [key for key in ALL_PERMISSIONS if key in overrides]
