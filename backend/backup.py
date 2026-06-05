#!/usr/bin/env python3
"""
SQLite backup — copies the live database file with a timestamp.
Run manually or schedule via Windows Task Scheduler.

  python backup.py

Keeps the last 30 backups; older ones are deleted automatically.
"""
import shutil
import sys
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from app.config import settings

KEEP_BACKUPS = 30


def backup():
    db_path = Path(str(settings.database_url).replace("sqlite+aiosqlite:///", ""))

    if not db_path.exists():
        print(f"ERROR: database not found at {db_path}", file=sys.stderr)
        sys.exit(1)

    backup_dir = db_path.parent / "backups"
    backup_dir.mkdir(exist_ok=True)

    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    dest = backup_dir / f"erp_{stamp}.db"
    shutil.copy2(db_path, dest)
    print(f"Backup created: {dest}  ({dest.stat().st_size / 1024:.1f} KB)")

    # Prune old backups — keep newest KEEP_BACKUPS files
    backups = sorted(backup_dir.glob("erp_*.db"))
    for old in backups[:-KEEP_BACKUPS]:
        old.unlink()
        print(f"Pruned old backup: {old.name}")


if __name__ == "__main__":
    backup()
