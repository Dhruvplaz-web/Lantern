#!/usr/bin/env python3
"""
Host-side importer for Overture Maps Places (CDLA-Permissive-2.0) into Lantern's SQLite spatial_pois.

NOT run automatically in CI or sandbox because the full India GeoParquet partition is large.
Requires optional host-only packages (do NOT add to api/requirements.txt unless needed in prod):
    pip install duckdb

Usage (example — prints row count in dry-run mode without modifying the database):
    python scripts/ingest_overture_places.py --release 2026-03-18.0 --dry-run
    python scripts/ingest_overture_places.py --release 2026-03-18.0 --db api/lantern_local.db

Honesty note:
    Overture Maps Places provides place locations and categories (police, hospital, pharmacy,
    fuel, convenience, etc.), NOT verified street lighting or opening hours. Imported rows are
    tagged with source='overture_places:<release>' and hours_confidence='unknown'.
"""
from __future__ import annotations

import argparse
import sqlite3
import sys

INDIA_BBOX = (68.0, 6.0, 98.0, 38.0)  # min_lon, min_lat, max_lon, max_lat

CATEGORY_MAP = {
    "police_station": "police",
    "hospital": "hospital",
    "emergency_room": "hospital",
    "pharmacy": "pharmacy",
    "gas_station": "fuel",
    "train_station": "transit",
    "subway_station": "transit",
    "bus_station": "transit",
    "convenience_store": "shop",
}


def build_query(release: str, limit: int | None) -> str:
    min_lon, min_lat, max_lon, max_lat = INDIA_BBOX
    cats = ", ".join(f"'{k}'" for k in CATEGORY_MAP)
    limit_sql = f"LIMIT {int(limit)}" if limit else ""
    return f"""
        SELECT
            id,
            names.primary AS name,
            categories.primary AS category,
            ST_Y(geometry) AS lat,
            ST_X(geometry) AS lon
        FROM read_parquet(
            's3://overturemaps-us-west-2/release/{release}/theme=places/type=place/*',
            hive_partitioning=1
        )
        WHERE bbox.xmin >= {min_lon} AND bbox.xmax <= {max_lon}
          AND bbox.ymin >= {min_lat} AND bbox.ymax <= {max_lat}
          AND categories.primary IN ({cats})
        {limit_sql}
    """


def main() -> int:
    parser = argparse.ArgumentParser(description="Import Overture Maps Places for India into spatial_pois.")
    parser.add_argument("--release", required=True, help="Overture release version (e.g. 2026-03-18.0)")
    parser.add_argument("--db", default="api/lantern_local.db", help="Target SQLite database path")
    parser.add_argument("--limit", type=int, default=None, help="Optional max rows for test runs")
    parser.add_argument("--dry-run", action="store_true", help="Count matching rows without writing SQLite")
    args = parser.parse_args()

    try:
        import duckdb  # type: ignore
    except ImportError:
        print("Optional dependency 'duckdb' is not installed. Run: pip install duckdb", file=sys.stderr)
        return 2

    con = duckdb.connect()
    con.execute("INSTALL spatial; LOAD spatial;")
    con.execute("INSTALL httpfs; LOAD httpfs;")
    con.execute("SET s3_region='us-west-2';")

    query = build_query(args.release, args.limit)
    rows = con.execute(query).fetchall()
    print(f"Matched {len(rows)} India POIs from Overture release {args.release}")

    if args.dry_run:
        return 0

    conn = sqlite3.connect(args.db)
    try:
        conn.execute(
            """CREATE TABLE IF NOT EXISTS spatial_pois (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                type TEXT NOT NULL,
                address TEXT NOT NULL,
                timing TEXT NOT NULL,
                hours_confidence TEXT NOT NULL DEFAULT 'unknown',
                contact TEXT,
                lat REAL NOT NULL,
                lon REAL NOT NULL,
                source TEXT NOT NULL DEFAULT 'Geofabrik India OSM'
            )"""
        )
        conn.execute("CREATE INDEX IF NOT EXISTS idx_spatial_pois_lat_lon ON spatial_pois (lat, lon)")
        src = f"overture_places:{args.release}"
        conn.executemany(
            "INSERT OR IGNORE INTO spatial_pois "
            "(id, name, type, address, timing, hours_confidence, contact, lat, lon, source) "
            "VALUES (?, ?, ?, '', 'Unknown (unverified hours)', 'unknown', NULL, ?, ?, ?)",
            [
                (f"ov:{rid}", name or "Unnamed", CATEGORY_MAP[cat], float(lat), float(lon), src)
                for rid, name, cat, lat, lon in rows
                if cat in CATEGORY_MAP and lat is not None and lon is not None
            ],
        )
        conn.commit()
    finally:
        conn.close()
    print(f"Imported into {args.db} (hours_confidence='unknown').")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
