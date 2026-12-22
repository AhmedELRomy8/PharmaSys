from app.operations_models import ReceiptLayout


async def layout_for(db, pharmacy):
    return await db.get(ReceiptLayout, pharmacy)


async def upsert(db, pharmacy, config):
    from sqlalchemy.dialects.postgresql import insert as postgres_insert
    from sqlalchemy.dialects.sqlite import insert as sqlite_insert

    insert = sqlite_insert if db.bind.dialect.name == "sqlite" else postgres_insert
    statement = insert(ReceiptLayout).values(pharmacy_id=pharmacy, config=config)
    await db.execute(
        statement.on_conflict_do_update(
            index_elements=["pharmacy_id"], set_={"config": statement.excluded.config}
        )
    )
