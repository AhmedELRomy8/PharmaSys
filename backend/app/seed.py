from datetime import timedelta
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.clock import pharmacy_today
from app.core.security import hash_password
from app.models import Medicine, User


async def seed_demo_data(session: AsyncSession) -> None:
    pharmacy_id = settings.default_pharmacy_id
    user_query = await session.execute(select(User.id).limit(1))
    if user_query.scalar_one_or_none() is None:
        session.add_all(
            [
                User(
                    pharmacy_id=pharmacy_id,
                    email="admin@pharmasys.app",
                    full_name="Mariam Hassan",
                    password_hash=hash_password("Pharmacy123!"),
                    role="ADMIN",
                ),
                User(
                    pharmacy_id=pharmacy_id,
                    email="cashier@pharmasys.app",
                    full_name="Omar Khaled",
                    password_hash=hash_password("Pharmacy123!"),
                    role="STAFF",
                ),
            ]
        )

    medicine_query = await session.execute(select(Medicine.id).limit(1))
    if medicine_query.scalar_one_or_none() is None:
        today = pharmacy_today()
        medicines = [
            ("6229988776655", "Cataflam", "Diclofenac potassium", "50 mg", "Tablet", "Box of 20", "Novartis", "42.00", 64, 12, 730),
            ("6221122334456", "Amoclan", "Amoxicillin + clavulanic acid", "1 g", "Tablet", "Box of 14", "Hikma", "118.50", 28, 10, 400),
            ("6225544332212", "Panadol Extra", "Paracetamol + caffeine", "500 mg", "Tablet", "Box of 24", "GSK", "45.00", 86, 20, 620),
            ("6223334445556", "Augmentin", "Amoxicillin + clavulanic acid", "625 mg", "Tablet", "Box of 14", "GSK", "95.00", 7, 10, 500),
            ("6227778889991", "Brufen", "Ibuprofen", "400 mg", "Tablet", "Box of 30", "Abbott", "53.00", 42, 12, 680),
            ("6223456789012", "Concor", "Bisoprolol", "5 mg", "Tablet", "Box of 30", "Merck", "76.25", 31, 8, 850),
            ("6224567890123", "Nexium", "Esomeprazole", "40 mg", "Capsule", "Box of 14", "AstraZeneca", "112.00", 24, 8, 470),
            ("6225678901234", "Zyrtec", "Cetirizine", "10 mg", "Tablet", "Box of 20", "UCB", "38.00", 53, 15, 560),
            ("6226789012345", "Voltaren Emulgel", "Diclofenac sodium", "1%", "Gel", "Tube 50 g", "Haleon", "88.00", 16, 8, 380),
            ("6227890123456", "Otrivin Adult", "Xylometazoline", "0.1%", "Nasal spray", "Bottle 10 ml", "Haleon", "48.00", 4, 10, 90),
            ("6228901234567", "Panadol Syrup", "Paracetamol", "120 mg / 5 ml", "Syrup", "Bottle 100 ml", "GSK", "31.50", 35, 12, 500),
            ("6229012345678", "Amoclan Expired Demo", "Amoxicillin + clavulanic acid", "625 mg", "Tablet", "Box of 14", "Hikma", "72.00", 8, 8, -45),
        ]
        for barcode, name, generic, dosage, form, unit, maker, price, stock, minimum, days in medicines:
            session.add(
                Medicine(
                    pharmacy_id=pharmacy_id,
                    barcode=barcode,
                    name=name,
                    generic_name=generic,
                    dosage=dosage,
                    dosage_form=form,
                    package_unit=unit,
                    manufacturer=maker,
                    unit_price=Decimal(price),
                    stock_quantity=stock,
                    min_stock=minimum,
                    expiry_date=today + timedelta(days=days),
                )
            )

    await session.commit()
