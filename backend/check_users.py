# check_users.py
import asyncio
from app.database import AsyncSessionLocal
from app.models.auth import User
from sqlalchemy import select

async def check():
    async with AsyncSessionLocal() as db:
        result = await db.execute(select(User))
        users = result.scalars().all()
        print(f'Found {len(users)} users:')
        for u in users:
            print(f'  Username: {u.username}')
            print(f'  Email: {u.email}')
            print(f'  Active: {u.is_active}')
            print(f'  Superuser: {u.is_superuser}')
            print()

asyncio.run(check())