from datetime import UTC, date, datetime
from decimal import Decimal

from sqlalchemy import (
    JSON,
    CheckConstraint,
    ForeignKey,
    Numeric,
    String,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.models import Base


def utcnow():
    return datetime.now(UTC)


class Warehouse(Base):
    __tablename__ = "warehouses"
    active: Mapped[bool] = mapped_column(default=True, server_default="1")
    __table_args__ = (UniqueConstraint("pharmacy_id", "name"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    pharmacy_id: Mapped[str] = mapped_column(index=True)
    name: Mapped[str] = mapped_column(String(100))
    contact: Mapped[str | None] = mapped_column(String(100))
    address: Mapped[str | None] = mapped_column(String(200))


class Supplier(Base):
    __tablename__ = "suppliers"
    active: Mapped[bool] = mapped_column(default=True, server_default="1")
    __table_args__ = (UniqueConstraint("pharmacy_id", "name"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    pharmacy_id: Mapped[str] = mapped_column(index=True)
    name: Mapped[str] = mapped_column(String(100))
    contact: Mapped[str | None] = mapped_column(String(100))
    address: Mapped[str | None] = mapped_column(String(200))


class Purchase(Base):
    __tablename__ = "purchases"
    __table_args__ = (UniqueConstraint("supplier_id", "reference"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    pharmacy_id: Mapped[str] = mapped_column(index=True)
    supplier_id: Mapped[int] = mapped_column(ForeignKey("suppliers.id"))
    warehouse_id: Mapped[int] = mapped_column(ForeignKey("warehouses.id"))
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    reference: Mapped[str]
    invoice_date: Mapped[date | None]
    paid: Mapped[Decimal | None] = mapped_column(Numeric(14, 2))
    prior_balance: Mapped[Decimal | None] = mapped_column(Numeric(18, 2))
    supplier_name: Mapped[str | None] = mapped_column(String(100))
    supplier_contact: Mapped[str | None] = mapped_column(String(100))
    warehouse_name: Mapped[str | None] = mapped_column(String(100))
    method: Mapped[str]
    total: Mapped[Decimal] = mapped_column(Numeric(14, 2))
    created_at: Mapped[datetime] = mapped_column(default=utcnow, index=True)


class SupplierEntry(Base):
    """Positive changes increase what the pharmacy owes the supplier."""
    __tablename__ = "supplier_entries"
    id: Mapped[int] = mapped_column(primary_key=True)
    pharmacy_id: Mapped[str] = mapped_column(index=True)
    supplier_id: Mapped[int] = mapped_column(ForeignKey("suppliers.id"), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    purchase_id: Mapped[int | None] = mapped_column(ForeignKey("purchases.id"), index=True)
    request_id: Mapped[str | None] = mapped_column(String(36), unique=True)
    kind: Mapped[str] = mapped_column(String(16))
    method: Mapped[str] = mapped_column(String(16))
    reference: Mapped[str] = mapped_column(String(160))
    return_total: Mapped[Decimal | None] = mapped_column(Numeric(14, 2))
    change: Mapped[Decimal] = mapped_column(Numeric(14, 2))
    created_at: Mapped[datetime] = mapped_column(default=utcnow, index=True)


class PurchaseLot(Base):
    __tablename__ = "purchase_lots"
    __table_args__ = (
        CheckConstraint("(purchase_id IS NULL) <> (opening_warehouse_id IS NULL)", name="ck_lot_source"),
        UniqueConstraint("opening_warehouse_id", "medicine_id", "batch", "expires"),
    )
    id: Mapped[int] = mapped_column(primary_key=True)
    opening_warehouse_id: Mapped[int | None] = mapped_column(ForeignKey("warehouses.id"))
    purchase_id: Mapped[int | None] = mapped_column(ForeignKey("purchases.id"), index=True)
    medicine_id: Mapped[int] = mapped_column(ForeignKey("medicines.id"))
    invoice_name: Mapped[str | None] = mapped_column(String(500))
    invoice_barcode: Mapped[str | None] = mapped_column(String(120))
    batch: Mapped[str]
    expires: Mapped[date]
    quantity: Mapped[int]
    remaining: Mapped[int]
    cost: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))
    retail_price: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))
    pharmacy_price: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))
    discount_percent: Mapped[Decimal | None] = mapped_column(Numeric(5, 2))
    vat_percent: Mapped[Decimal | None] = mapped_column(Numeric(5, 2))
    vat_amount: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))


class CounterTransfer(Base):
    __tablename__ = "counter_transfers"
    id: Mapped[int] = mapped_column(primary_key=True)
    request_id: Mapped[str] = mapped_column(unique=True)
    lot_id: Mapped[int] = mapped_column(ForeignKey("purchase_lots.id"))
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    quantity: Mapped[int]
    created_at: Mapped[datetime] = mapped_column(default=utcnow)


class TreasuryEntry(Base):
    __tablename__ = "treasury_entries"
    id: Mapped[int] = mapped_column(primary_key=True)
    request_id: Mapped[str] = mapped_column(unique=True)
    pharmacy_id: Mapped[str] = mapped_column(index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    amount: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    reason: Mapped[str]
    created_at: Mapped[datetime] = mapped_column(default=utcnow, index=True)


class HandoverReview(Base):
    __tablename__ = "handover_reviews"
    shift_id: Mapped[int] = mapped_column(ForeignKey("shifts.id"), primary_key=True)
    reviewer_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    note: Mapped[str]
    created_at: Mapped[datetime] = mapped_column(default=utcnow)


class SupplierPack(Base):
    __tablename__ = "supplier_packs"
    pharmacy_id: Mapped[str] = mapped_column(primary_key=True)
    barcode: Mapped[str] = mapped_column(primary_key=True)
    name: Mapped[str]
    manufacturer: Mapped[str]


class StocktakeEntry(Base):
    __tablename__ = "stocktakes"
    id: Mapped[int] = mapped_column(primary_key=True)
    request_id: Mapped[str] = mapped_column(unique=True)
    fingerprint: Mapped[str] = mapped_column(String(64))
    pharmacy_id: Mapped[str] = mapped_column(index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    medicine_id: Mapped[int] = mapped_column(ForeignKey("medicines.id"))
    warehouse_id: Mapped[int | None] = mapped_column(ForeignKey("warehouses.id"))
    lot_id: Mapped[int | None] = mapped_column(ForeignKey("purchase_lots.id"))
    expires: Mapped[date | None]
    before: Mapped[int]
    loose_before: Mapped[int] = mapped_column(default=0, server_default="0")
    loose_counted: Mapped[int] = mapped_column(default=0, server_default="0")
    loose_label: Mapped[str] = mapped_column(String(40), default="", server_default="")
    counted: Mapped[int]
    note: Mapped[str] = mapped_column(String(200), default="")
    created_at: Mapped[datetime] = mapped_column(default=utcnow)


class InvoiceReturn(Base):
    __tablename__ = "invoice_returns"
    __table_args__ = (CheckConstraint("(sale_id IS NULL) <> (purchase_id IS NULL)"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    request_id: Mapped[str] = mapped_column(unique=True)
    fingerprint: Mapped[str] = mapped_column(String(64))
    pharmacy_id: Mapped[str] = mapped_column(index=True)
    sale_id: Mapped[int | None] = mapped_column(ForeignKey("sales.id"), index=True)
    purchase_id: Mapped[int | None] = mapped_column(ForeignKey("purchases.id"), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    shift_id: Mapped[int | None] = mapped_column(ForeignKey("shifts.id"), index=True)
    method: Mapped[str]
    total: Mapped[Decimal] = mapped_column(Numeric(14, 2))
    net: Mapped[Decimal] = mapped_column(Numeric(14, 2))
    cost_recovered: Mapped[Decimal | None] = mapped_column(Numeric(14, 2))
    manual_profit_reversal: Mapped[Decimal | None] = mapped_column(Numeric(14, 2))
    reason: Mapped[str] = mapped_column(String(200))
    created_at: Mapped[datetime] = mapped_column(default=utcnow, index=True)


class InvoiceReturnLine(Base):
    __tablename__ = "invoice_return_lines"
    __table_args__ = (CheckConstraint("(sale_item_id IS NULL) <> (lot_id IS NULL)"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    return_id: Mapped[int] = mapped_column(ForeignKey("invoice_returns.id"), index=True)
    sale_item_id: Mapped[int | None] = mapped_column(ForeignKey("sale_items.id"), index=True)
    lot_id: Mapped[int | None] = mapped_column(ForeignKey("purchase_lots.id"), index=True)
    quantity: Mapped[int]
    counter_quantity: Mapped[int]
    expires: Mapped[date | None]
    amount: Mapped[Decimal] = mapped_column(Numeric(14, 2))


class ReceiptLayout(Base):
    __tablename__ = "receipt_layouts"
    pharmacy_id: Mapped[str] = mapped_column(primary_key=True)
    config: Mapped[dict] = mapped_column(JSON)


class Customer(Base):
    __tablename__ = "customers"
    active: Mapped[bool] = mapped_column(default=True, server_default="1")
    __table_args__ = (UniqueConstraint("pharmacy_id", "name", "phone"), {"sqlite_autoincrement": True})
    id: Mapped[int] = mapped_column(primary_key=True)
    pharmacy_id: Mapped[str] = mapped_column(index=True)
    name: Mapped[str] = mapped_column(String(160))
    phone: Mapped[str] = mapped_column(String(40), default="")
    opening_balance: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=0, server_default="0")
    opening_due: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=0, server_default="0")


class OpeningPayment(Base):
    """Cash received against a balance that predates the recorded sales."""
    __tablename__ = "customer_opening_payments"
    id: Mapped[int] = mapped_column(primary_key=True)
    pharmacy_id: Mapped[str] = mapped_column(index=True)
    customer_id: Mapped[int] = mapped_column(ForeignKey("customers.id"), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    shift_id: Mapped[int | None] = mapped_column(ForeignKey("shifts.id"), index=True)
    request_id: Mapped[str] = mapped_column(String(36), unique=True)
    amount: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    created_at: Mapped[datetime] = mapped_column(default=utcnow, index=True)


class AccountCash(Base):
    """Actual cash received or refunded on an on-account invoice."""
    __tablename__ = "account_cash"
    id: Mapped[int] = mapped_column(primary_key=True)
    pharmacy_id: Mapped[str] = mapped_column(index=True)
    sale_id: Mapped[int] = mapped_column(ForeignKey("sales.id"), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    shift_id: Mapped[int | None] = mapped_column(ForeignKey("shifts.id"), index=True)
    return_id: Mapped[int | None] = mapped_column(ForeignKey("invoice_returns.id"), unique=True)
    request_id: Mapped[str | None] = mapped_column(String(36), unique=True)
    amount: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    created_at: Mapped[datetime] = mapped_column(default=utcnow, index=True)
