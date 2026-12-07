from collections.abc import AsyncIterator

from sqlalchemy import inspect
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
