#!/usr/bin/env python3
"""
Extract India essential safe-haven POIs from Overture Maps Places (GeoParquet)
using DuckDB remote S3 reads — no full global download needed.

Licence:
  - Overture Maps Places theme: CDLA-Permissive-2.0 / Apache 2.0 (NO ODbL share-alike).
  - Always record release date and confidence score for every row before promoting.

Requirements (optional ETL tool, NOT needed at runtime):
  python -m pip install duckdb

Usage:
  python scripts/fetch_overture_places.py --out data/overture_india_havens.parquet
  python scripts/fetch_overture_places.py --bbox 73.70,18.40,74.00,18.75 --out data/overture_pune_havens.parquet
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

INDIA_BBOX = (68.1, 6.5, 97.4, 35.5)  # west, south, east, north


def run(bbox: tuple[float, float, float, float], out_path: Path, min_confidence: float, release: str) -> int:
    try:
        import duckdb  # type: ignore
    except ImportError:
        print("Install DuckDB first: python -m pip install duckdb", file=sys.stderr)
        return 2

    west, south, east, north = bbox
    if not (6.0 <= south < north <= 38.0 and 68.0 <= west < east <= 98.0):
        print(f"Invalid India bbox: {bbox}", file=sys.stderr)
        return 1

    out_path.parent.mkdir(parents=True, exist_ok=True)
    con = duckdb.connect()
    try:
        con.sql("INSTALL spatial; INSTALL httpfs; LOAD spatial; LOAD httpfs;")
        con.sql("SET s3_region='us-west-2';")
        src = f"s3://overturemaps-us-west-2/release/{release}/theme=places/type=place/*"
        query = f"""
        COPY (
            SELECT
                id AS source_id,
                names.primary AS name,
                taxonomy.primary AS category,
                basic_category,
                operating_status,
                phones,
                websites,
                addresses,
                confidence,
                sources[1].dataset AS upstream_dataset,
                sources[1].license AS upstream_license,
                sources[1].update_time AS upstream_updated,
                ST_Y(geometry) AS lat,
                ST_X(geometry) AS lon,
                'overture' AS source,
                '{release}' AS source_date,
                'CDLA-Permissive-2.0 / ODbL-check' AS licence
            FROM read_parquet('{src}', filename=true, hive_partitioning=1)
            WHERE bbox.xmin BETWEEN {west} AND {east}
              AND bbox.ymin BETWEEN {south} AND {north}
              AND (operating_status IS NULL OR operating_status != 'permanently_closed')
              AND confidence >= {float(min_confidence)}
              AND (
                  taxonomy.primary IN (
                      'hospital', 'emergency_room', 'pharmacy', 'drugstore',
                      'police_department', 'police_station', 'police',
                      'gas_station', 'fuel_station', 'petrol_station',
                      'bus_station', 'train_station', 'subway_station', 'metro_station',
                      'public_toilet', 'restroom', 'fire_station'
                  )
                  OR basic_category IN ('hospital', 'pharmacy', 'police_station', 'fire_station', 'gas_station')
              )
        ) TO '{out_path.as_posix()}' WITH (FORMAT PARQUET);
        """
        print(f"[fetch_overture_places] Querying Overture release={release} bbox={bbox} min_confidence={min_confidence}...")
        con.sql(query)
        cnt = con.execute(f"SELECT COUNT(*) FROM read_parquet('{out_path.as_posix()}')").fetchone()[0]
        print(f"[fetch_overture_places] DONE: {cnt} rows written to {out_path}")
        print("[fetch_overture_places] Next: spot-check 30 stratified rows before setting in_production=1.")
        return 0
    finally:
        con.close()


def main() -> int:
    p = argparse.ArgumentParser(description="Fetch Overture Maps Places essential services for India.")
    p.add_argument("--bbox", default=",".join(str(x) for x in INDIA_BBOX), help="west,south,east,north")
    p.add_argument("--out", default="data/overture_india_havens.parquet")
    p.add_argument("--min-confidence", type=float, default=0.70)
    p.add_argument("--release", default="latest")
    args = p.parse_args()
    parts = [float(x.strip()) for x in args.bbox.split(",")]
    if len(parts) != 4:
        print("--bbox must be 4 comma-separated numbers: west,south,east,north", file=sys.stderr)
        return 1
    return run((parts[0], parts[1], parts[2], parts[3]), Path(args.out), args.min_confidence, args.release)


if __name__ == "__main__":
    raise SystemExit(main())
