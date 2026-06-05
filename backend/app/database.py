# backend/app/database.py
from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession, async_sessionmaker
from sqlalchemy.orm import declarative_base
from sqlalchemy import event, select
from sqlalchemy.pool import StaticPool
from app.config import settings
import logging

logger = logging.getLogger(__name__)

engine = create_async_engine(
    settings.database_url,
    echo=settings.debug,
    connect_args={"check_same_thread": False} if "sqlite" in settings.database_url else {},
    poolclass=StaticPool if "sqlite" in settings.database_url else None,
)

if "sqlite" in settings.database_url:
    @event.listens_for(engine.sync_engine, "connect")
    def _set_sqlite_pragma(dbapi_conn, _connection_record):
        cursor = dbapi_conn.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        # WAL mode: allows concurrent readers alongside the single writer.
        cursor.execute("PRAGMA journal_mode=WAL")
        # Wait up to 30 s before raising "database is locked" under write contention.
        # This is the cross-process safety net: asyncio locks protect within a process;
        # busy_timeout prevents hard failures when a second OS process holds the write lock.
        # NOTE: for truly safe multi-process deployment, migrate to PostgreSQL.
        cursor.execute("PRAGMA busy_timeout=30000")
        cursor.close()

AsyncSessionLocal = async_sessionmaker(
    engine,
    class_=AsyncSession,
    expire_on_commit=False,
    autocommit=False,
    autoflush=False,
)

Base = declarative_base()

async def get_db():
    """Dependency for getting async database sessions"""
    async with AsyncSessionLocal() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise
        finally:
            await session.close()

async def init_db():
    """Initialize database with WAL mode for SQLite"""
    from sqlalchemy import text

    if "sqlite" in settings.database_url:
        async with engine.begin() as conn:
            await conn.execute(text("PRAGMA journal_mode=WAL"))
            await conn.execute(text("PRAGMA synchronous=NORMAL"))
            await conn.execute(text("PRAGMA cache_size=-64000"))
            await conn.execute(text("PRAGMA foreign_keys=ON"))

    # Import all models to ensure they're registered
    from app.models import base, audit, auth
    from plugins.inventory import models as inventory_models
    from plugins.projects import models as project_models
    from plugins.sales import models as sales_models
    from plugins.production import models as production_models

    if "sqlite" in settings.database_url:
        async with engine.begin() as conn:
            # Migration: users — add security columns
            r = await conn.execute(text("SELECT name FROM sqlite_master WHERE type='table' AND name='users'"))
            if r.fetchone():
                cols = {row[1] for row in (await conn.execute(text("PRAGMA table_info(users)"))).fetchall()}
                if "token_version" not in cols:
                    await conn.execute(text("ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0"))
                if "failed_login_attempts" not in cols:
                    await conn.execute(text("ALTER TABLE users ADD COLUMN failed_login_attempts INTEGER NOT NULL DEFAULT 0"))
                if "locked_until" not in cols:
                    await conn.execute(text("ALTER TABLE users ADD COLUMN locked_until DATETIME"))

            # Migration: audit_logs — add summary and ip_address columns
            r = await conn.execute(text("SELECT name FROM sqlite_master WHERE type='table' AND name='audit_logs'"))
            if r.fetchone():
                cols = {row[1] for row in (await conn.execute(text("PRAGMA table_info(audit_logs)"))).fetchall()}
                if "summary" not in cols:
                    await conn.execute(text("ALTER TABLE audit_logs ADD COLUMN summary TEXT"))
                if "ip_address" not in cols:
                    await conn.execute(text("ALTER TABLE audit_logs ADD COLUMN ip_address VARCHAR(45)"))

            # Migration: products — add product_type column
            r = await conn.execute(text("SELECT name FROM sqlite_master WHERE type='table' AND name='products'"))
            if r.fetchone():
                cols = {row[1] for row in (await conn.execute(text("PRAGMA table_info(products)"))).fetchall()}
                if "product_type" not in cols:
                    await conn.execute(text("ALTER TABLE products ADD COLUMN product_type VARCHAR(20) NOT NULL DEFAULT 'finished'"))

            # Migration: sales_orders — add client_id column
            r = await conn.execute(text("SELECT name FROM sqlite_master WHERE type='table' AND name='sales_orders'"))
            if r.fetchone():
                cols = {row[1] for row in (await conn.execute(text("PRAGMA table_info(sales_orders)"))).fetchall()}
                if "client_id" not in cols:
                    await conn.execute(text("ALTER TABLE sales_orders ADD COLUMN client_id INTEGER REFERENCES clients(id)"))

            # Migration: products — add overhead_per_unit column
            r = await conn.execute(text("SELECT name FROM sqlite_master WHERE type='table' AND name='products'"))
            if r.fetchone():
                cols = {row[1] for row in (await conn.execute(text("PRAGMA table_info(products)"))).fetchall()}
                if "overhead_per_unit" not in cols:
                    await conn.execute(text("ALTER TABLE products ADD COLUMN overhead_per_unit NUMERIC(10,2) NOT NULL DEFAULT 0"))

            # Migration: products — seed unit_price from cost_price for existing $0 products
            r = await conn.execute(text("SELECT name FROM sqlite_master WHERE type='table' AND name='products'"))
            if r.fetchone():
                await conn.execute(text(
                    "UPDATE products SET unit_price = cost_price "
                    "WHERE unit_price = 0 AND cost_price > 0"
                ))

            # Migration: bom_lines — add component_name / component_sku columns
            r = await conn.execute(text("SELECT name FROM sqlite_master WHERE type='table' AND name='bom_lines'"))
            if r.fetchone():
                cols = {row[1] for row in (await conn.execute(text("PRAGMA table_info(bom_lines)"))).fetchall()}
                if "component_name" not in cols:
                    count = (await conn.execute(text("SELECT COUNT(*) FROM bom_lines"))).scalar()
                    if count == 0:
                        await conn.execute(text("DROP TABLE bom_lines"))
                    else:
                        await conn.execute(text("ALTER TABLE bom_lines ADD COLUMN component_name VARCHAR(200)"))
                        await conn.execute(text("ALTER TABLE bom_lines ADD COLUMN component_sku VARCHAR(50)"))

            # Migration: boms — remove UNIQUE constraint on product_id (allow multiple versions)
            r = await conn.execute(text("SELECT sql FROM sqlite_master WHERE type='table' AND name='boms'"))
            row = r.fetchone()
            if row and row[0]:
                import re
                # Constraint can be inline on the column or as a separate UNIQUE(...) clause
                has_unique = bool(re.search(
                    r"UNIQUE\s*\(\s*product_id|product_id\b[^,\n]*\bUNIQUE",
                    row[0], re.IGNORECASE
                ))
                # Also check separate unique indexes
                if not has_unique:
                    idx_rows = (await conn.execute(text(
                        "SELECT sql FROM sqlite_master WHERE type='index' AND tbl_name='boms'"
                    ))).fetchall()
                    has_unique = any(
                        r[0] and "UNIQUE" in r[0].upper() and "product_id" in r[0]
                        for r in idx_rows if r[0]
                    )
                if has_unique:
                    # SQLite keeps index names globally after rename — drop them first
                    await conn.execute(text("DROP INDEX IF EXISTS ix_boms_is_deleted"))
                    await conn.execute(text("DROP INDEX IF EXISTS ix_boms_id"))
                    await conn.execute(text("DROP INDEX IF EXISTS ix_boms_created_at"))
                    await conn.execute(text("ALTER TABLE boms RENAME TO _boms_old"))

    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    # Restore boms data after UNIQUE-constraint migration
    if "sqlite" in settings.database_url:
        async with engine.begin() as conn:
            r = await conn.execute(text("SELECT name FROM sqlite_master WHERE type='table' AND name='_boms_old'"))
            if r.fetchone():
                await conn.execute(text("INSERT INTO boms SELECT * FROM _boms_old"))
                await conn.execute(text("DROP TABLE _boms_old"))

    # ── New-feature migrations ────────────────────────────────────────────────
    if "sqlite" in settings.database_url:
        async with engine.begin() as conn:
            # Feature 7: version column on work_orders, invoices, products
            for table in ("work_orders", "invoices", "products"):
                r = await conn.execute(text(f"SELECT name FROM sqlite_master WHERE type='table' AND name='{table}'"))
                if r.fetchone():
                    cols = {row[1] for row in (await conn.execute(text(f"PRAGMA table_info({table})"))).fetchall()}
                    if "version" not in cols:
                        await conn.execute(text(f"ALTER TABLE {table} ADD COLUMN version INTEGER NOT NULL DEFAULT 0"))

            # Feature 9: review columns on invoices
            r = await conn.execute(text("SELECT name FROM sqlite_master WHERE type='table' AND name='invoices'"))
            if r.fetchone():
                cols = {row[1] for row in (await conn.execute(text("PRAGMA table_info(invoices)"))).fetchall()}
                if "reviewed_by_id" not in cols:
                    await conn.execute(text("ALTER TABLE invoices ADD COLUMN reviewed_by_id INTEGER REFERENCES users(id)"))
                if "review_notes" not in cols:
                    await conn.execute(text("ALTER TABLE invoices ADD COLUMN review_notes TEXT"))
                if "overhead_amount" not in cols:
                    await conn.execute(text("ALTER TABLE invoices ADD COLUMN overhead_amount NUMERIC(12,2) NOT NULL DEFAULT 0"))

            # Feature 6: status column on products
            r = await conn.execute(text("SELECT name FROM sqlite_master WHERE type='table' AND name='products'"))
            if r.fetchone():
                cols = {row[1] for row in (await conn.execute(text("PRAGMA table_info(products)"))).fetchall()}
                if "status" not in cols:
                    await conn.execute(text("ALTER TABLE products ADD COLUMN status VARCHAR(20) NOT NULL DEFAULT 'active'"))

            # Req #9: approved_by_id on work_orders and delivery_notes
            for _tbl in ("work_orders", "delivery_notes"):
                r = await conn.execute(text(f"SELECT name FROM sqlite_master WHERE type='table' AND name='{_tbl}'"))
                if r.fetchone():
                    _cols = {row[1] for row in (await conn.execute(text(f"PRAGMA table_info({_tbl})"))).fetchall()}
                    if "approved_by_id" not in _cols:
                        await conn.execute(text(f"ALTER TABLE {_tbl} ADD COLUMN approved_by_id INTEGER REFERENCES users(id)"))

            # Invoice linkage on sales_orders
            r = await conn.execute(text("SELECT name FROM sqlite_master WHERE type='table' AND name='sales_orders'"))
            if r.fetchone():
                _cols = {row[1] for row in (await conn.execute(text("PRAGMA table_info(sales_orders)"))).fetchall()}
                if "invoice_id" not in _cols:
                    await conn.execute(text("ALTER TABLE sales_orders ADD COLUMN invoice_id INTEGER REFERENCES invoices(id)"))

    await _seed_default_roles()
    logger.info("Database initialized")


async def _seed_default_roles():
    """Ensure the three core roles exist on every startup."""
    from sqlalchemy import text
    from app.models.auth import Role

    default_roles = [
        {"name": "TO", "description": "Technical Officer — full system access"},
        {"name": "Inventory Management", "description": "Monitors and manages stock levels and deliveries"},
        {"name": "Production", "description": "Requests and executes production orders"},
        {"name": "Accountant", "description": "Creates and submits invoices for TO approval"},
    ]

    async with AsyncSessionLocal() as session:
        for role_data in default_roles:
            existing = await session.execute(
                select(Role).where(Role.name == role_data["name"])
            )
            if not existing.scalar_one_or_none():
                session.add(Role(**role_data))
        await session.commit()