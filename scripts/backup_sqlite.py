"""
Consistent online SQLite backup script with DPDP expired-location scrubbing and retention.

Uses Python's stdlib sqlite3.Connection.backup() so backups are safe while the server is running.
Scrubs expired/stopped live_shares coordinates and trail data inside the backup copy before
keeping it (privacy minimization).

Usage:
  python scripts/backup_sqlite.py --db api/lantern_local.db --out-dir backups --keep 7
  python scripts/backup_sqlite.py --db api/lantern_local.db --out-dir backups --verify-restore
"""
from __future__ import annotations

import argparse
import shutil
import sqlite3
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional


def scrub_expired_locations(backup_db: Path, now: Optional[float] = None) -> int:
    """Removes coordinates/trails from stopped or expired live_shares inside the backup copy."""
    ts = time.time() if now is None else now
    conn = sqlite3.connect(str(backup_db))
    try:
        tables = {
            r[0]
            for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
        }
        scrubbed = 0
        if "live_shares" in tables:
            cur = conn.execute(
                "UPDATE live_shares SET last_lat=NULL, last_lon=NULL, last_accuracy=NULL, "
                "last_at=NULL, trail='[]', battery=NULL "
                "WHERE stopped_at IS NOT NULL OR expires_at < ?",
                (ts,),
            )
            scrubbed += cur.rowcount or 0
            conn.execute("DELETE FROM live_shares WHERE expires_at < ?", (ts - 86400,))
        if "ride_sessions" in tables:
            conn.execute("DELETE FROM ride_sessions WHERE expires_at < ?", (ts,))
        if "idempotency_keys" in tables:
            conn.execute("DELETE FROM idempotency_keys WHERE expires_at < ?", (ts,))
        conn.commit()
        return scrubbed
    finally:
        conn.close()


def create_backup(db_path: Path, out_dir: Path, keep: int = 7, now: Optional[float] = None) -> Path:
    if not db_path.exists():
        raise FileNotFoundError(f"Database file not found: {db_path}")
    out_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    dest = out_dir / f"lantern_backup_{stamp}.db"
    if dest.exists():
        dest = out_dir / f"lantern_backup_{stamp}_{int(time.time() * 1000) % 1000}.db"

    src = sqlite3.connect(str(db_path))
    dst = sqlite3.connect(str(dest))
    try:
        src.backup(dst)
    finally:
        dst.close()
        src.close()

    scrub_expired_locations(dest, now=now)

    if keep > 0:
        existing = sorted(out_dir.glob("lantern_backup_*.db"), key=lambda p: p.name, reverse=True)
        for old in existing[keep:]:
            old.unlink(missing_ok=True)
    return dest


def verify_restore(backup_path: Path) -> bool:
    """Copies backup into a temp location and runs SQLite integrity_check."""
    with tempfile.TemporaryDirectory(prefix="lantern-restore-") as tmp:
        restored = Path(tmp) / "restored.db"
        shutil.copy2(backup_path, restored)
        conn = sqlite3.connect(str(restored))
        try:
            (status,) = conn.execute("PRAGMA integrity_check;").fetchone()
            return str(status).lower() == "ok"
        finally:
            conn.close()


def main() -> None:
    parser = argparse.ArgumentParser(description="Consistent SQLite backup with DPDP scrubbing and retention.")
    parser.add_argument("--db", default="api/lantern_local.db", help="Source SQLite database path")
    parser.add_argument("--out-dir", default="backups", help="Directory for rotated backups")
    parser.add_argument("--keep", type=int, default=7, help="Number of backups to retain")
    parser.add_argument("--verify-restore", action="store_true", help="Run integrity check on a temp restored copy")
    args = parser.parse_args()

    out = create_backup(Path(args.db), Path(args.out_dir), keep=max(1, args.keep))
    print(f"Backup created: {out}")
    if args.verify_restore:
        ok = verify_restore(out)
        print(f"Restore integrity_check: {'ok' if ok else 'FAILED'}")
        if not ok:
            raise SystemExit(1)


if __name__ == "__main__":
    main()
