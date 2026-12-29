#!/usr/bin/env python3
"""
Download & verify the read-only pan-India places database (lantern_places.sqlite)
for fresh cloud deployments (Render, Railway, Fly.io, VPS, Supabase Storage).

Environment variables:
  LANTERN_PLACES_DB_URL     HTTPS URL to lantern_places.sqlite (required unless --url passed)
  LANTERN_PLACES_DB         Destination file path (default: data/lantern_places.sqlite)
  LANTERN_PLACES_DB_SHA256  Optional expected lowercase hex SHA-256 checksum

Safety rules:
  - Enforces HTTPS (blocks http:// except localhost when --allow-http-localhost is passed for tests).
  - Streams to a temporary file in the destination directory and validates SHA-256 + SQLite schema
    (`places` and `sources` tables) BEFORE atomically replacing the destination.
  - Never deletes or overwrites a valid existing DB when a download or verification fails.
  - Never logs secrets or query strings from signed URLs.
"""

from __future__ import annotations

import argparse
import hashlib
import os
import sqlite3
import sys
import tempfile
import urllib.parse
import urllib.request
from contextlib import closing
from pathlib import Path
from typing import Optional

_REPO_ROOT = Path(__file__).resolve().parent.parent
_DEFAULT_DEST = _REPO_ROOT / "data" / "lantern_places.sqlite"
_CHUNK_SIZE = 1024 * 1024  # 1 MiB


def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        while True:
            chunk = f.read(_CHUNK_SIZE)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest()


def _validate_url(url: str, allow_http_localhost: bool = False) -> None:
    parsed = urllib.parse.urlparse(url)
    scheme = (parsed.scheme or "").lower()
    host = (parsed.hostname or "").lower()
    if scheme == "https" and host:
        return
    if allow_http_localhost and scheme == "http" and host in ("127.0.0.1", "localhost"):
        return
    raise ValueError("LANTERN_PLACES_DB_URL must use https://")


def _validate_places_sqlite(path: Path) -> int:
    """Confirms file is a readable SQLite DB with `places` & `sources` tables; returns cleared row count."""
    uri = f"file:{path.as_posix()}?mode=ro"
    with closing(sqlite3.connect(uri, uri=True, timeout=5.0)) as conn:
        tables = {
            row[0]
            for row in conn.execute(
                "SELECT name FROM sqlite_master WHERE type='table'"
            ).fetchall()
        }
        missing = {"places", "sources"} - tables
        if missing:
            raise ValueError(f"SQLite file missing required tables: {sorted(missing)}")
        row = conn.execute(
            """
            SELECT COUNT(*) FROM places p
            JOIN sources s ON s.source = p.source
            WHERE p.in_production = 1 AND s.licence_cleared = 1
            """
        ).fetchone()
        return int(row[0]) if row else 0


def fetch_places_db(
    url: str,
    dest: Path,
    expected_sha256: Optional[str] = None,
    timeout_sec: int = 120,
    allow_http_localhost: bool = False,
    force: bool = False,
) -> int:
    _validate_url(url, allow_http_localhost=allow_http_localhost)
    expected = (expected_sha256 or "").strip().lower() or None

    if dest.is_file() and not force:
        try:
            if expected and _sha256_file(dest) != expected:
                print("[fetch_places_db] Existing file checksum mismatch; re-downloading.")
            else:
                count = _validate_places_sqlite(dest)
                print(f"[fetch_places_db] Existing DB valid ({count} production places). Skipping download.")
                return count
        except Exception as exc:
            print(f"[fetch_places_db] Existing file invalid ({type(exc).__name__}); re-downloading.")

    dest.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=".places_dl_", suffix=".tmp", dir=str(dest.parent))
    tmp_path = Path(tmp_name)
    hasher = hashlib.sha256()
    total_bytes = 0

    try:
        req = urllib.request.Request(url, headers={"User-Agent": "LanternPlacesFetcher/1.0"})
        with os.fdopen(fd, "wb") as out, urllib.request.urlopen(req, timeout=timeout_sec) as resp:
            while True:
                chunk = resp.read(_CHUNK_SIZE)
                if not chunk:
                    break
                out.write(chunk)
                hasher.update(chunk)
                total_bytes += len(chunk)

        actual = hasher.hexdigest()
        if expected and actual != expected:
            raise ValueError(f"SHA-256 mismatch (expected {expected[:12]}..., got {actual[:12]}...)")

        count = _validate_places_sqlite(tmp_path)
        os.replace(tmp_path, dest)
        mb = total_bytes / (1024 * 1024)
        print(f"[fetch_places_db] Ready: {dest.name} ({mb:.2f} MiB, {count} production places, sha256={actual[:12]}...)")
        return count
    except Exception:
        try:
            tmp_path.unlink(missing_ok=True)
        except OSError:
            pass
        raise


def main(argv: Optional[list[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="Fetch and verify lantern_places.sqlite for cloud deploys.")
    parser.add_argument("--url", default=os.getenv("LANTERN_PLACES_DB_URL", "").strip())
    parser.add_argument("--dest", default=os.getenv("LANTERN_PLACES_DB", "").strip() or str(_DEFAULT_DEST))
    parser.add_argument("--sha256", default=os.getenv("LANTERN_PLACES_DB_SHA256", "").strip())
    parser.add_argument("--timeout", type=int, default=120)
    parser.add_argument("--force", action="store_true")
    parser.add_argument("--allow-http-localhost", action="store_true")
    args = parser.parse_args(argv)

    if not args.url:
        print("[fetch_places_db] LANTERN_PLACES_DB_URL not set; skipping.", file=sys.stderr)
        return 0

    try:
        fetch_places_db(
            url=args.url,
            dest=Path(args.dest),
            expected_sha256=args.sha256 or None,
            timeout_sec=args.timeout,
            allow_http_localhost=args.allow_http_localhost,
            force=args.force,
        )
        return 0
    except Exception as exc:
        print(f"[fetch_places_db] FAILED: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
