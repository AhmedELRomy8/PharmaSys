from sqlalchemy.ext.asyncio import AsyncSession

from app.commands.receipts import Layout
from app.models import User
from app.repositories import receipt_repository as layouts


async def read_layout(user: User, db: AsyncSession):
    layout = await layouts.layout_for(db, user.pharmacy_id)
    return layout.config if layout else Layout()


async def label_header(user: User, db: AsyncSession):
    layout = await layouts.layout_for(db, user.pharmacy_id)
    return {"name": layout.config.get("name", "") if layout else Layout().name}


async def save_layout(data: Layout, user: User, db: AsyncSession):
    await layouts.upsert(db, user.pharmacy_id, data.model_dump())
    await db.commit()
    return data
