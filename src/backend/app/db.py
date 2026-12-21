import re
from collections.abc import AsyncIterator

from sqlalchemy import inspect, text
from sqlalchemy.engine import Connection
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import settings

connect_args = {"check_same_thread": False} if settings.database_url.startswith("sqlite") else {}
engine = create_async_engine(settings.database_url, connect_args=connect_args)
SessionFactory = async_sessionmaker(engine, expire_on_commit=False)


async def get_session() -> AsyncIterator[AsyncSession]:
    async with SessionFactory() as session:
        yield session


async def create_schema() -> None:
    from app.models import Base

    async with engine.begin() as connection:
        if connection.dialect.name == "sqlite":
            # sqlite3 legacy transaction mode otherwise commits DDL before the copy.
            await connection.exec_driver_sql("BEGIN IMMEDIATE")
        await connection.run_sync(_migrate_usernames)
        await connection.run_sync(_add_permission_overrides)
        await connection.run_sync(Base.metadata.create_all)
        await connection.run_sync(_add_customer_accounts)
        await connection.run_sync(_add_delivery_fields)
        await connection.run_sync(_index_compositions)
        await connection.run_sync(_add_cost_snapshot_columns)
        await connection.run_sync(_allow_unreceived_products)
        await connection.run_sync(_add_lot_retail_price)
        await connection.run_sync(_add_purchase_details)
        await connection.run_sync(_supplier_accounts)
        await connection.run_sync(_reserve_customer_numbers)
        await connection.run_sync(_allow_opening_lots)
        await connection.run_sync(_add_pack_units)
        await connection.run_sync(_allow_non_stock_sales)


def _allow_non_stock_sales(connection: Connection) -> None:
    from sqlalchemy.schema import CreateTable

    from app.models import SaleItem

    table = SaleItem.__table__
    inspector = inspect(connection)
    if inspector.has_table("invoice_returns") and "manual_profit_reversal" not in {
        c["name"] for c in inspector.get_columns("invoice_returns")
    }:
        connection.exec_driver_sql("ALTER TABLE invoice_returns ADD COLUMN manual_profit_reversal NUMERIC(14, 2)")
    columns = inspector.get_columns(table.name)
    if next(c for c in columns if c["name"] == "medicine_id")["nullable"]:
        return
    if connection.dialect.name != "sqlite":
        connection.exec_driver_sql("ALTER TABLE sale_items ALTER COLUMN medicine_id DROP NOT NULL")
        return
    # Keep sale item IDs stable for existing returns, inside create_schema's transaction.
    ddl = str(CreateTable(table).compile(connection)).replace("CREATE TABLE sale_items", "CREATE TABLE migrated_sale_items", 1)
    connection.exec_driver_sql(ddl)
    fields = ", ".join(c.name for c in table.columns)
    connection.exec_driver_sql(f"INSERT INTO migrated_sale_items ({fields}) SELECT {fields} FROM sale_items")
    connection.exec_driver_sql("DROP TABLE sale_items")
    connection.exec_driver_sql("ALTER TABLE migrated_sale_items RENAME TO sale_items")
    for index in table.indexes:
        index.create(connection)


def _add_purchase_details(connection: Connection) -> None:
    active = {"active": "BOOLEAN NOT NULL DEFAULT TRUE"}
    directory = {**active, "contact": "VARCHAR(100)", "address": "VARCHAR(200)"}
    for table, fields in {
        "suppliers": directory,
        "warehouses": directory,
        "purchases": {"invoice_date": "DATE", "paid": "NUMERIC(14,2)", "prior_balance": "NUMERIC(18,2)",
                      "supplier_name": "VARCHAR(100)", "supplier_contact": "VARCHAR(100)", "warehouse_name": "VARCHAR(100)"},
        "purchase_lots": {"invoice_name": "VARCHAR(500)", "invoice_barcode": "VARCHAR(120)",
                          "pharmacy_price": "NUMERIC(12,2)", "discount_percent": "NUMERIC(5,2)",
                          "vat_percent": "NUMERIC(5,2)", "vat_amount": "NUMERIC(12,2)"},
    }.items():
        existing = {c["name"] for c in inspect(connection).get_columns(table)}
        for name, definition in fields.items():
            if name not in existing:
                connection.exec_driver_sql(f"ALTER TABLE {table} ADD COLUMN {name} {definition}")


def _supplier_accounts(connection: Connection) -> None:
    if "active" not in {c["name"] for c in inspect(connection).get_columns("customers")}:
        connection.exec_driver_sql("ALTER TABLE customers ADD COLUMN active BOOLEAN NOT NULL DEFAULT TRUE")
    # Before credit was supported, purchases and their refunds were always settled
    # in full. Preserve both in chronological order without posting any new cash.
    # The same transaction marks these rows migrated by populating paid below.
    connection.exec_driver_sql("""
        INSERT INTO supplier_entries
           (pharmacy_id, supplier_id, user_id, purchase_id, kind, method, reference,
            change, return_total, created_at)
        SELECT p.pharmacy_id, p.supplier_id, p.user_id, p.id, 'INVOICE', p.method,
               p.reference, 0, NULL, p.created_at
        FROM purchases p WHERE p.paid IS NULL
        UNION ALL
        SELECT p.pharmacy_id, p.supplier_id, r.user_id, p.id, 'RETURN', r.method,
               'RET-' || CAST(r.id AS VARCHAR(20)) || ' · ' || p.reference, 0, r.total, r.created_at
        FROM purchases p JOIN invoice_returns r ON r.purchase_id=p.id AND r.pharmacy_id=p.pharmacy_id
        WHERE p.paid IS NULL
        ORDER BY 10, 4, 5
    """)
    connection.exec_driver_sql("""
        UPDATE purchases SET paid=total, prior_balance=0,
            supplier_name=(SELECT name FROM suppliers WHERE id=purchases.supplier_id),
            supplier_contact=(SELECT contact FROM suppliers WHERE id=purchases.supplier_id),
            warehouse_name=(SELECT name FROM warehouses WHERE id=purchases.warehouse_id)
        WHERE paid IS NULL
    """)


def _add_pack_units(connection: Connection) -> None:
    for table, fields in {
        "stocktakes": {"loose_before": "INTEGER DEFAULT 0", "loose_counted": "INTEGER DEFAULT 0",
                      "loose_label": "VARCHAR(40) DEFAULT ''"},
        "medicines": {"strips_per_pack": "INTEGER DEFAULT 1", "pieces_per_strip": "INTEGER DEFAULT 1",
                      "loose_units": "INTEGER DEFAULT 0"},
        "sale_items": {"sale_unit": "VARCHAR(12) DEFAULT 'pack'", "unit_label": "VARCHAR(60) DEFAULT ''",
                       "unit_factor": "INTEGER DEFAULT 1", "pack_factor": "INTEGER DEFAULT 1"},
    }.items():
        known = {c["name"] for c in inspect(connection).get_columns(table)}
        for name, definition in fields.items():
            if name not in known:
                connection.exec_driver_sql(f"ALTER TABLE {table} ADD COLUMN {name} {definition} NOT NULL")


def _index_compositions(connection: Connection) -> None:
    from app.services.composition import composition_key
    if "composition" in {c["name"] for c in inspect(connection).get_columns("medicines")}:
        return
    connection.exec_driver_sql("ALTER TABLE medicines ADD COLUMN composition VARCHAR(250) NOT NULL DEFAULT ''")
    rows = connection.execute(text("SELECT id, generic_name FROM medicines WHERE generic_name <> ''")).all()
    if rows:
        connection.execute(text("UPDATE medicines SET composition=:key WHERE id=:id"),
                           [{"key": composition_key(name), "id": mid} for mid, name in rows])
    connection.exec_driver_sql("CREATE INDEX ix_medicines_composition ON medicines (composition)")


def _add_delivery_fields(connection: Connection) -> None:
    columns = {c["name"] for c in inspect(connection).get_columns("sales")}
    if "delivery_address" not in columns:
        connection.exec_driver_sql("ALTER TABLE sales ADD COLUMN delivery_address VARCHAR(300)")
    if "delivery_fee" not in columns:
        connection.exec_driver_sql("ALTER TABLE sales ADD COLUMN delivery_fee NUMERIC(12, 2) NOT NULL DEFAULT 0")


def _add_customer_accounts(connection: Connection) -> None:
    known = {c["name"] for c in inspect(connection).get_columns("customers")}
    for column in ("opening_balance", "opening_due"):
        if column not in known:
            connection.exec_driver_sql(f"ALTER TABLE customers ADD COLUMN {column} NUMERIC(12, 2) NOT NULL DEFAULT 0")
    columns = {c["name"] for c in inspect(connection).get_columns("sales")}
    if "checkout_key" not in columns:
        connection.exec_driver_sql("ALTER TABLE sales ADD COLUMN checkout_key VARCHAR(36)")
        connection.exec_driver_sql("ALTER TABLE sales ADD COLUMN checkout_hash VARCHAR(64)")
        connection.exec_driver_sql("CREATE UNIQUE INDEX ux_sales_checkout_key ON sales (checkout_key)")
    if "customer_id" not in columns:
        connection.exec_driver_sql("ALTER TABLE sales ADD COLUMN customer_id INTEGER REFERENCES customers(id)")
        connection.exec_driver_sql("CREATE INDEX ix_sales_customer_id ON sales (customer_id)")
    if "balance_due" not in columns:
        connection.exec_driver_sql("ALTER TABLE sales ADD COLUMN balance_due NUMERIC(12, 2) NOT NULL DEFAULT 0")


def _reserve_customer_numbers(connection: Connection) -> None:
    """Never reissue a printed customer number, even after deleting an unused account."""
    if connection.dialect.name != "sqlite":
        return
    ddl = connection.exec_driver_sql("SELECT sql FROM sqlite_master WHERE type='table' AND name='customers'").scalar_one()
    if "AUTOINCREMENT" in ddl.upper():
        return

    from sqlalchemy.schema import CreateTable
    from app.operations_models import Customer

    # SQLite only allows adding AUTOINCREMENT at creation. Preserve every ID
    # used by sales and collections inside create_schema's single transaction.
    table = Customer.__table__
    if {c["name"] for c in inspect(connection).get_columns("customers")} != set(table.columns.keys()):
        raise RuntimeError("Unexpected customer schema. No data was changed.")
    new_ddl = str(CreateTable(table).compile(connection)).replace("CREATE TABLE customers", "CREATE TABLE numbered_customers", 1)
    connection.exec_driver_sql(new_ddl)
    fields = ", ".join(c.name for c in table.columns)
    connection.exec_driver_sql(f"INSERT INTO numbered_customers ({fields}) SELECT {fields} FROM customers")
    connection.exec_driver_sql("DROP TABLE customers")
    connection.exec_driver_sql("ALTER TABLE numbered_customers RENAME TO customers")
    for index in table.indexes:
        index.create(connection)


def _add_lot_retail_price(connection: Connection) -> None:
    if "retail_price" not in {c["name"] for c in inspect(connection).get_columns("purchase_lots")}:
        connection.exec_driver_sql("ALTER TABLE purchase_lots ADD COLUMN retail_price NUMERIC(12, 2)")


def _allow_unreceived_products(connection: Connection) -> None:
    columns = inspect(connection).get_columns("medicines")
    if next(column for column in columns if column["name"] == "expiry_date")["nullable"]:
        return
    if connection.dialect.name == "sqlite":
        connection.exec_driver_sql("ALTER TABLE medicines ADD COLUMN received_expiry DATE")
        connection.exec_driver_sql("UPDATE medicines SET received_expiry = expiry_date")
        connection.exec_driver_sql("ALTER TABLE medicines DROP COLUMN expiry_date")
        connection.exec_driver_sql("ALTER TABLE medicines RENAME COLUMN received_expiry TO expiry_date")
    else:
        connection.exec_driver_sql("ALTER TABLE medicines ALTER COLUMN expiry_date DROP NOT NULL")


def _add_cost_snapshot_columns(connection: Connection) -> None:
    """Add nullable cost columns to databases created by earlier MVP versions."""
    inspector = inspect(connection)
    if "sold_expiry" not in {c["name"] for c in inspector.get_columns("sale_items")}:
        connection.exec_driver_sql("ALTER TABLE sale_items ADD COLUMN sold_expiry DATE")
    for table in ("medicines", "sale_items"):
        columns = {column["name"] for column in inspector.get_columns(table)}
        if "unit_cost" not in columns:
            connection.exec_driver_sql(f"ALTER TABLE {table} ADD COLUMN unit_cost NUMERIC(12, 2)")


def _add_permission_overrides(connection: Connection) -> None:
    inspector = inspect(connection)
    if inspector.has_table("users") and "permission_overrides" not in {c["name"] for c in inspector.get_columns("users")}:
        connection.exec_driver_sql("ALTER TABLE users ADD COLUMN permission_overrides JSON")


def _migrate_usernames(connection: Connection) -> None:
    inspector = inspect(connection)
    if not inspector.has_table("users") or "email" not in {c["name"] for c in inspector.get_columns("users")}:
        return
    connection.exec_driver_sql("ALTER TABLE users RENAME COLUMN email TO username")
    connection.exec_driver_sql("ALTER TABLE users ADD COLUMN legacy_email VARCHAR(255)")
    rows = connection.execute(text("SELECT id, username FROM users ORDER BY id")).all()
    used = {name.lower() for _, name in rows}
    for user_id, old in rows:
        if "@" not in old:
            continue
        stem = re.sub(r"[^\w.-]", "_", old.partition("@")[0].strip().lower())[:64] or "user"
        candidate = stem
        suffix = 1
        while candidate in used:
            suffix += 1
            candidate = f"{stem}-{suffix}"
        used.add(candidate)
        connection.execute(text("UPDATE users SET username=:name, legacy_email=:old WHERE id=:id"),
                           {"name": candidate, "old": old, "id": user_id})


def _allow_opening_lots(connection: Connection) -> None:
    from sqlalchemy.schema import CreateTable

    from app.operations_models import PurchaseLot

    table = PurchaseLot.__table__
    if "opening_warehouse_id" in {c["name"] for c in inspect(connection).get_columns(table.name)}:
        return
    if connection.dialect.name == "sqlite":
        # Rebuild inside create_schema's immediate transaction and keep all historic lot IDs.
        ddl = str(CreateTable(table).compile(connection)).replace("CREATE TABLE purchase_lots", "CREATE TABLE migrated_lots", 1)
        connection.exec_driver_sql(ddl)
        fields = ", ".join(c.name for c in table.columns if c.name != "opening_warehouse_id")
        connection.exec_driver_sql(f"INSERT INTO migrated_lots ({fields}) SELECT {fields} FROM purchase_lots")
        connection.exec_driver_sql("DROP TABLE purchase_lots")
        connection.exec_driver_sql("ALTER TABLE migrated_lots RENAME TO purchase_lots")
        for index in table.indexes:
            index.create(connection)
        if connection.exec_driver_sql("PRAGMA foreign_key_check(counter_transfers)").first():
            raise RuntimeError("Invalid historic transfer reference during lot migration.")
    else:
        connection.exec_driver_sql("ALTER TABLE purchase_lots ALTER COLUMN purchase_id DROP NOT NULL")
        connection.exec_driver_sql("ALTER TABLE purchase_lots ALTER COLUMN cost DROP NOT NULL")
        connection.exec_driver_sql("ALTER TABLE purchase_lots ADD COLUMN opening_warehouse_id INTEGER REFERENCES warehouses(id)")
        connection.exec_driver_sql("ALTER TABLE purchase_lots ADD CONSTRAINT ck_lot_source CHECK ((purchase_id IS NULL) <> (opening_warehouse_id IS NULL))")
        connection.exec_driver_sql("ALTER TABLE purchase_lots ADD UNIQUE (opening_warehouse_id, medicine_id, batch, expires)")
