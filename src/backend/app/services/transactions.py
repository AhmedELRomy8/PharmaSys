"""Commit the existing request transaction, including locks acquired during validation."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import DomainError


@asynccontextmanager
async def posting(db: AsyncSession, conflict: str) -> AsyncIterator[None]:
    """One commit for the entire posting. Authentication may already have begun the session."""
    try:
        yield
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise DomainError(409, conflict) from exc
    except BaseException:
        await db.rollback()
        raise


async def save(db: AsyncSession, conflict: str, *entries: object) -> None:
    """Finish a workflow that needs no intermediate database-generated IDs."""
    async with posting(db, conflict):
        db.add_all(entries)
