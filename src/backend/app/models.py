from datetime import date, datetime, timezone
from decimal import Decimal

from app.core.access import effective_permissions

from sqlalchemy import JSON, Boolean, Date, DateTime, ForeignKey, Index, Integer, Numeric, String, UniqueConstraint, text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    pass


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    pharmacy_id: Mapped[str] = mapped_column(String(80), index=True)
    permission_overrides: Mapped[list[str] | None] = mapped_column(JSON(none_as_null=True))

    @property
    def permissions(self) -> list[str]:
        return effective_permissions(self.role, self.permission_overrides)

    @property
    def default_permissions(self) -> list[str]:
        return effective_permissions(self.role, None)

    legacy_email: Mapped[str | None] = mapped_column(String(255))
    username: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    full_name: Mapped[str] = mapped_column(String(160))
    password_hash: Mapped[str] = mapped_column(String(255))
    role: Mapped[str] = mapped_column(String(20), default="STAFF")
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)


class Medicine(Base):
    __tablename__ = "medicines"
    __table_args__ = (UniqueConstraint("pharmacy_id", "barcode", name="uq_medicine_pharmacy_barcode"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    pharmacy_id: Mapped[str] = mapped_column(String(80), index=True)
    barcode: Mapped[str] = mapped_column(String(80), index=True)
    name: Mapped[str] = mapped_column(String(180), index=True)
    generic_name: Mapped[str] = mapped_column(String(180), default="")
    composition: Mapped[str] = mapped_column(String(250), default="", server_default="", index=True)
    dosage: Mapped[str] = mapped_column(String(80), default="")
    dosage_form: Mapped[str] = mapped_column(String(40), default="Tablet")
    package_unit: Mapped[str] = mapped_column(String(60), default="Box")
    manufacturer: Mapped[str] = mapped_column(String(120), default="")
    unit_price: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    unit_cost: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)
    strips_per_pack: Mapped[int] = mapped_column(default=1, server_default="1")
    pieces_per_strip: Mapped[int] = mapped_column(default=1, server_default="1")
    loose_units: Mapped[int] = mapped_column(default=0, server_default="0")
    stock_quantity: Mapped[int] = mapped_column(Integer, default=0)
    min_stock: Mapped[int] = mapped_column(Integer, default=10)
    expiry_date: Mapped[date | None] = mapped_column(Date)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)


class Sale(Base):
    __tablename__ = "sales"

    id: Mapped[int] = mapped_column(primary_key=True)
    pharmacy_id: Mapped[str] = mapped_column(String(80), index=True)
    invoice_number: Mapped[str] = mapped_column(String(40), unique=True, index=True)
    cashier_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    customer_name: Mapped[str | None] = mapped_column(String(160), nullable=True)
    checkout_key: Mapped[str | None] = mapped_column(String(36), unique=True)
    checkout_hash: Mapped[str | None] = mapped_column(String(64))
    customer_id: Mapped[int | None] = mapped_column(ForeignKey("customers.id"), index=True)
    balance_due: Mapped[Decimal] = mapped_column(Numeric(12, 2), server_default="0")
    customer_phone: Mapped[str | None] = mapped_column(String(40), nullable=True)
    delivery_address: Mapped[str | None] = mapped_column(String(300))
    delivery_fee: Mapped[Decimal] = mapped_column(Numeric(12, 2), server_default="0")
    payment_method: Mapped[str] = mapped_column(String(20))
    subtotal: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    tax: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    discount: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    total: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    amount_received: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    change_due: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        index=True,
    )
    items: Mapped[list["SaleItem"]] = relationship(
        back_populates="sale",
        cascade="all, delete-orphan",
        lazy="selectin",
    )


class Shift(Base):
    __tablename__ = "shifts"
    __table_args__ = (
        Index(
            "uq_active_shift_per_user",
            "pharmacy_id",
            "user_id",
            unique=True,
            sqlite_where=text("ended_at IS NULL"),
            postgresql_where=text("ended_at IS NULL"),
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    pharmacy_id: Mapped[str] = mapped_column(String(80), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    opening_cash: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=Decimal("0.00"))
    closing_cash: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)


class SaleItem(Base):
    __tablename__ = "sale_items"

    sale_unit: Mapped[str] = mapped_column(String(12), default="pack", server_default="pack")
    unit_label: Mapped[str] = mapped_column(String(60), default="", server_default="")
    unit_factor: Mapped[int] = mapped_column(default=1, server_default="1")
    pack_factor: Mapped[int] = mapped_column(default=1, server_default="1")
    sold_expiry: Mapped[date | None] = mapped_column(Date)

    id: Mapped[int] = mapped_column(primary_key=True)
    sale_id: Mapped[int] = mapped_column(ForeignKey("sales.id", ondelete="CASCADE"), index=True)
    medicine_id: Mapped[int | None] = mapped_column(ForeignKey("medicines.id"))
    medicine_name: Mapped[str] = mapped_column(String(180))
    barcode: Mapped[str] = mapped_column(String(80))
    unit_price: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    unit_cost: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)
    quantity: Mapped[int] = mapped_column(Integer)
    line_total: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    sale: Mapped[Sale] = relationship(back_populates="items")
