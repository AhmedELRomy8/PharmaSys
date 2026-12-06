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
        await connection.run_sync(Base.metadata.create_all)
        await connection.run_sync(_add_cost_snapshot_columns)


def _add_cost_snapshot_columns(connection: Connection) -> None:
    """Add nullable cost columns to databases created by earlier MVP versions."""
    inspector = inspect(connection)
    for table in ("medicines", "sale_items"):
        columns = {column["name"] for column in inspector.get_columns(table)}
        if "unit_cost" not in columns:
            connection.exec_driver_sql(f"ALTER TABLE {table} ADD COLUMN unit_cost NUMERIC(12, 2)")
