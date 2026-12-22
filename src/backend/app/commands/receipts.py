from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

Section = Literal["heading", "details", "items", "totals", "footer"]
Label = Literal[
    "sale",
    "customer_return",
    "supplier_return",
    "invoice",
    "reference",
    "date",
    "operator",
    "customer",
    "phone",
    "payment",
    "cash",
    "card",
    "item",
    "quantity",
    "price",
    "amount",
    "subtotal",
    "discount",
    "tax",
    "total",
    "received",
    "change",
    "reason",
    "restocked",
    "quarantined",
    "counter",
    "warehouse",
]


class Layout(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(default="PharmaSys", max_length=100)
    address: str = Field(default="", max_length=300)
    phone: str = Field(default="", max_length=100)
    registration: str = Field(default="", max_length=150)
    header: str = Field(default="", max_length=1000)
    footer: str | None = Field(default=None, max_length=1500)
    font_size: int = Field(default=11, ge=8, le=15)
    alignment: Literal["start", "center", "end"] = "center"
    order: list[Section] = Field(default_factory=lambda: ["heading", "details", "items", "totals", "footer"])
    hidden: list[
        Literal[
            "address",
            "phone",
            "registration",
            "header",
            "footer",
            "operator",
            "customer",
            "barcode",
            "discount",
            "tax",
            "received",
            "change",
        ]
    ] = Field(default_factory=list)
    labels: dict[Label, Annotated[str, Field(min_length=1, max_length=64)]] = Field(default_factory=dict)

    @field_validator("order")
    @classmethod
    def all_sections(cls, value):
        if len(value) != 5 or len(set(value)) != 5:
            raise ValueError("Include each receipt section once.")
        return value
