#!/usr/bin/env python3
"""
Sync licence-cleared pan-India safe-haven rows from local data/lantern_places.sqlite
into Supabase Postgres (`public.sources` and `public.places`).

Why only safe-haven categories (~108k rows instead of all 296k)?
  - Automatically excludes `health_sub_center` (never presented as emergency care)
    and uncleared sources like `bprd_police_2019`.
  - Fits comfortably (~25-35 MB with indexes) inside Supabase's 500 MB free tier.

Usage (requires DATABASE_URL in environment or .env — never pass passwords on CLI):
  python scripts/sync_places_to_supabase.py
"""

from __future__ import annotations

import os
import sqlite3
import sys
from contextlib import closing
from pathlib import Path
from typing import List, Tuple

_REPO_ROOT = Path(__file__).resolve().parent.parent
_DEFAULT_SQLITE = _REPO_ROOT / "data" / "lantern_places.sqlite"
_ENV_PATH = _REPO_ROOT / ".env"

HAVEN_CATEGORIES: Tuple[str, ...] = (
    "police",
    "hospital",
    "health_district_hospital",
    "health_community_health_centre",
    "health_taluk_hospital",
    "pharmacy",
    "bus_station",
    "railway_station",
    "metro_station",
    "fuel",
)


def _load_dotenv_defaults() -> None:
    if not _ENV_PATH.is_file():
        return
    for raw in _ENV_PATH.read_text(encoding="utf-8", errors="ignore").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip())


def sync(sqlite_path: Path, database_url: str, batch_size: int = 2000) -> int:
    try:
        import psycopg2  # type: ignore
        import psycopg2.extras  # type: ignore
    except ImportError:
        print("Install Postgres driver first: python -m pip install psycopg2-binary", file=sys.stderr)
        return 2

    if not sqlite_path.is_file():
        print(f"SQLite file not found: {sqlite_path}", file=sys.stderr)
        return 1

    uri = f"file:{sqlite_path.as_posix()}?mode=ro"
    with closing(sqlite3.connect(uri, uri=True, timeout=5.0)) as sq:
        sq.row_factory = sqlite3.Row
        sources = sq.execute(
            "SELECT source, licence, licence_cleared FROM sources WHERE licence_cleared = 1"
        ).fetchall()
        placeholders = ",".join("?" for _ in HAVEN_CATEGORIES)
        rows = sq.execute(
            f"""
            SELECT p.id, p.source, p.category, p.name, p.lat, p.lon,
                   p.district, p.state, p.opening_hours, p.phone, p.source_date
            FROM places p
            JOIN sources s ON s.source = p.source
            WHERE p.in_production = 1
              AND s.licence_cleared = 1
              AND p.category IN ({placeholders})
              AND p.lat BETWEEN 6.0 AND 38.0
              AND p.lon BETWEEN 68.0 AND 98.0
            """,
            HAVEN_CATEGORIES,
        ).fetchall()

    print(f"[sync] Read {len(sources)} cleared sources and {len(rows)} haven rows from {sqlite_path.name}.")

    conn = psycopg2.connect(database_url, connect_timeout=15)
    try:
        with conn.cursor() as cur:
            psycopg2.extras.execute_batch(
                cur,
                """
                INSERT INTO public.sources (source, licence, licence_cleared)
                VALUES (%s, %s, %s)
                ON CONFLICT (source) DO UPDATE
                  SET licence = EXCLUDED.licence,
                      licence_cleared = EXCLUDED.licence_cleared,
                      updated_at = NOW()
                """,
                [(r["source"], r["licence"], bool(r["licence_cleared"])) for r in sources],
                page_size=100,
            )

            total = 0
            buf: List[Tuple] = []
            insert_sql = """
                INSERT INTO public.places (
                    id, source, category, name, lat, lon,
                    district, state, opening_hours, phone, source_date, in_production
                ) VALUES %s
                ON CONFLICT (id) DO UPDATE SET
                    source = EXCLUDED.source,
                    category = EXCLUDED.category,
                    name = EXCLUDED.name,
                    lat = EXCLUDED.lat,
                    lon = EXCLUDED.lon,
                    district = EXCLUDED.district,
                    state = EXCLUDED.state,
                    opening_hours = EXCLUDED.opening_hours,
                    phone = EXCLUDED.phone,
                    source_date = EXCLUDED.source_date,
                    in_production = TRUE
            """
            for r in rows:
                buf.append((
                    int(r["id"]),
                    r["source"],
                    r["category"],
                    r["name"],
                    float(r["lat"]),
                    float(r["lon"]),
                    r["district"],
                    r["state"],
                    r["opening_hours"],
                    r["phone"],
                    r["source_date"],
                ))
                if len(buf) >= batch_size:
                    psycopg2.extras.execute_values(
                        cur,
                        insert_sql,
                        buf,
                        template="(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,TRUE)",
                        page_size=batch_size,
                    )
                    total += len(buf)
                    buf.clear()
                    print(f"[sync] Uploaded {total}/{len(rows)}...")
            if buf:
                psycopg2.extras.execute_values(
                    cur,
                    insert_sql,
                    buf,
                    template="(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,TRUE)",
                    page_size=batch_size,
                )
                total += len(buf)
        conn.commit()
        print(f"[sync] DONE: {total} cleared safe-haven rows synced to Supabase Postgres.")
        return 0
    finally:
        conn.close()


def main() -> int:
    _load_dotenv_defaults()
    db_url = os.getenv("DATABASE_URL", "").strip()
    if not db_url:
        print("DATABASE_URL not set in environment or .env (never pass it on CLI).", file=sys.stderr)
        return 1
    raw_sqlite = os.getenv("LANTERN_PLACES_DB", "").strip()
    sqlite_path = Path(raw_sqlite) if raw_sqlite else _DEFAULT_SQLITE
    return sync(sqlite_path, db_url)


if __name__ == "__main__":
    raise SystemExit(main())
