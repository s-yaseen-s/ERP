# create_admin.py
import asyncio
from app.database import AsyncSessionLocal
from app.models.auth import User

async def create_admin():
    async with AsyncSessionLocal() as db:
        admin = User(
            username="admin",
            email="admin@example.com",
            hashed_password=User.get_password_hash("admin123"),
            full_name="Administrator",
            is_active=True,
            is_superuser=True
        )
        db.add(admin)
        await db.commit()
        print("Admin user created!")

asyncio.run(create_admin())