#!/usr/bin/env python3
"""
Reset the database: wipe all business data and all users except the TO admin.
Keeps: admin user (superuser), TO role, TO's role_permissions, TO's user_roles entry.
"""
import shutil
import sqlite3
import sys
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from app.config import settings

DB_PATH = Path(str(settings.database_url).replace("sqlite+aiosqlite:///", ""))

if not DB_PATH.exists():
    print(f"ERROR: database not found at {DB_PATH}", file=sys.stderr)
    sys.exit(1)

# Backup first
backup_path = DB_PATH.with_name(f"erp_pre_reset_{datetime.now().strftime('%Y%m%d_%H%M%S')}.db")
shutil.copy2(DB_PATH, backup_path)
print(f"Backup saved to: {backup_path}")

con = sqlite3.connect(DB_PATH)
cur = con.cursor()

# Disable FK enforcement so we can delete in any order
cur.execute("PRAGMA foreign_keys = OFF")

# ── Wipe all business data ────────────────────────────────────────────────────
BUSINESS_TABLES = [
    "delivery_note_lines",
    "delivery_notes",
    "invoice_lines",
    "invoices",
    "work_order_lines",
    "work_orders",
    "projects",
    "clients",
    "sales_order_lines",
    "sales_orders",
    "production_order_lines",
    "production_orders",
    "stock_adjustment_requests",
    "stock_movements",
    "stock",
    "serial_numbers",
    "lots",
    "bom_lines",
    "boms",
    "bins",
    "warehouses",
    "categories",
    "products",
    "exchange_rates",
    "audit_logs",
    "login_attempts",
]

for table in BUSINESS_TABLES:
    cur.execute(f"DELETE FROM {table}")
    print(f"Cleared: {table} ({cur.rowcount} rows)")

# ── Keep only admin user ───────────────────────────────────────────────────────
cur.execute("SELECT id FROM users WHERE username = 'admin'")
row = cur.fetchone()
if not row:
    print("ERROR: admin user not found — aborting user cleanup", file=sys.stderr)
    con.close()
    sys.exit(1)

admin_id = row[0]

# Remove non-admin users' role assignments
cur.execute("DELETE FROM user_roles WHERE user_id != ?", (admin_id,))
print(f"Removed user_roles for non-admin users: {cur.rowcount} rows")

# Soft-delete non-admin users (is_deleted=1) so FK refs stay consistent
cur.execute("DELETE FROM users WHERE id != ?", (admin_id,))
print(f"Deleted non-admin users: {cur.rowcount} rows")

# ── Ensure all core roles exist (re-seed if missing) ─────────────────────────
CORE_ROLES = [
    ("TO", "Technical Officer — full system access"),
    ("Inventory Management", "Monitors and manages stock levels and deliveries"),
    ("Production", "Requests and executes production orders"),
    ("Accountant", "Creates and submits invoices for TO approval"),
]
for role_name, role_desc in CORE_ROLES:
    cur.execute("SELECT id FROM roles WHERE name = ?", (role_name,))
    if not cur.fetchone():
        cur.execute("INSERT INTO roles (name, description, is_deleted, created_at) VALUES (?, ?, 0, datetime('now'))",
                    (role_name, role_desc))
        print(f"Re-seeded role: {role_name}")
    else:
        print(f"Role exists: {role_name}")

cur.execute("PRAGMA foreign_keys = ON")
con.commit()
con.close()

print("\nDatabase reset complete. Only the admin (TO) account remains.")