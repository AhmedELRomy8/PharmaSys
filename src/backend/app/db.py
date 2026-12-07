from collections.abc import AsyncIterator

import re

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
        await connection.run_sync(Base.metadata.create_all)
        await connection.run_sync(_add_cost_snapshot_columns)
        await connection.run_sync(_allow_unreceived_products)
        await connection.run_sync(_add_lot_retail_price)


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
    for table in ("medicines", "sale_items"):
        columns = {column["name"] for column in inspector.get_columns(table)}
        if "unit_cost" not in columns:
            connection.exec_driver_sql(f"ALTER TABLE {table} ADD COLUMN unit_cost NUMERIC(12, 2)")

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
