from datetime import timedelta

import pytest
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.core.clock import pharmacy_today
from app.core.errors import DomainError
from app.models import Medicine
from app.repositories.medicine_repository import SQLAlchemyMedicineRepository
from app.services.composition import composition_key


@pytest.mark.asyncio
async def test_counter_alternatives_respect_composition_availability_and_pharmacy():
    today = pharmacy_today()
    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    async with engine.begin() as connection:
        await connection.run_sync(Medicine.__table__.create)

    def product(name, ingredients="Alpha + Beta", **overrides):
        fields = dict(pharmacy_id="local", name=name, barcode=name, dosage="5 mg", dosage_form="Tablet",
                      generic_name=ingredients, composition=composition_key(ingredients),
                      unit_price=17, stock_quantity=2, expiry_date=today + timedelta(days=5))
        return Medicine(**(fields | overrides))

    async with async_sessionmaker(engine, expire_on_commit=False)() as session:
        source = product("Original", stock_quantity=0)
        other = product("Other pharmacy", pharmacy_id="elsewhere")
        unknown = product("Unrecorded", "unknown")
        inactive = product("Inactive", is_active=False)
        session.add_all([
            source, other, unknown, inactive,
            product("A compatible", " beta + ALPHA ", dosage_form=" TABLET "),
            product("B review on pack", dosage="", dosage_form=""),
            product("Extra ingredient", "Alpha + Beta + Gamma"), product("Single ingredient", "Alpha"),
            product("Different strength", dosage="50 mg"), product("Different form", dosage_form="Gel"),
            product("Different salt", "Alpha salt + Beta"), product("Sold out", stock_quantity=0),
            product("Expired today", expiry_date=today), product("No expiry", expiry_date=None),
            product("No selling price", unit_price=0),
        ])
        await session.commit()
        repo = SQLAlchemyMedicineRepository(session)
        rows = await repo.pos_alternatives("local", source.id, 0, 20)
        assert [m.name for m in rows] == ["A compatible", "B review on pack"]
        assert [m.name for m in await repo.pos_alternatives("local", source.id, 1, 1)] == ["B review on pack"]
        source.stock_quantity = 1
        await session.flush()
        assert source not in await repo.pos_alternatives("local", source.id, 0, 20)
        assert await repo.pos_alternatives("local", unknown.id, 0, 20) is None
        for hidden_source in (other, inactive):
            with pytest.raises(DomainError) as error:
                await repo.pos_alternatives("local", hidden_source.id, 0, 20)
            assert error.value.status_code == 404
    await engine.dispose()
