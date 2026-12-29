#!/usr/bin/env python3
"""
Pure-Python district/state enrichment using DataMeet India District Boundaries GeoJSON
(CC BY 2.5 India — credit Data{Meet} Community Maps Project).

Writes a SEPARATE sidecar CSV (never mutates data/lantern_places.sqlite).
Points outside every polygon are tagged `boundary_review` rather than guessed.

Usage:
  1. Download a DataMeet India districts GeoJSON (CC BY 2.5 India) to data/india_districts.geojson
     (e.g. from https://github.com/datameet/maps)
  2. Run:
     python scripts/enrich_districts_datameet.py --geojson data/india_districts.geojson --out data/places_districts.csv
"""

from __future__ import annotations

import argparse
import csv
import json
import sqlite3
import sys
from contextlib import closing
from pathlib import Path
from typing import Any, List, Optional, Tuple

_REPO_ROOT = Path(__file__).resolve().parent.parent
_DEFAULT_DB = _REPO_ROOT / "data" / "lantern_places.sqlite"


def _point_in_ring(lon: float, lat: float, ring: List[List[float]]) -> bool:
    inside = False
    n = len(ring)
    if n < 3:
        return False
    j = n - 1
    for i in range(n):
        xi, yi = ring[i][0], ring[i][1]
        xj, yj = ring[j][0], ring[j][1]
        if ((yi > lat) != (yj > lat)) and (lon < (xj - xi) * (lat - yi) / ((yj - yi) or 1e-12) + xi):
            inside = not inside
        j = i
    return inside


def _point_in_polygon(lon: float, lat: float, coords: Any, geom_type: str) -> bool:
    polys = [coords] if geom_type == "Polygon" else (coords if geom_type == "MultiPolygon" else [])
    for poly in polys:
        if not poly:
            continue
        if _point_in_ring(lon, lat, poly[0]):
            in_hole = any(_point_in_ring(lon, lat, hole) for hole in poly[1:])
            if not in_hole:
                return True
    return False


def _load_districts(geojson_path: Path):
    data = json.loads(geojson_path.read_text(encoding="utf-8"))
    features = []
    for feat in data.get("features") or []:
        geom = feat.get("geometry") or {}
        gtype = geom.get("type") or ""
        coords = geom.get("coordinates")
        if gtype not in ("Polygon", "MultiPolygon") or not coords:
            continue
        props = feat.get("properties") or {}
        district = str(props.get("DISTRICT") or props.get("district") or props.get("dtname") or "").strip()
        state = str(props.get("ST_NM") or props.get("state") or props.get("stname") or "").strip()
        if not district and not state:
            continue
        # Compute outer bbox for fast reject before ray-casting.
        polys = [coords] if gtype == "Polygon" else coords
        xs: List[float] = []
        ys: List[float] = []
        for poly in polys:
            if poly and poly[0]:
                xs.extend(pt[0] for pt in poly[0])
                ys.extend(pt[1] for pt in poly[0])
        if not xs or not ys:
            continue
        features.append((min(xs), max(xs), min(ys), max(ys), gtype, coords, district, state))
    return features


def enrich(db_path: Path, geojson_path: Path, out_csv: Path) -> int:
    if not db_path.is_file():
        print(f"Places DB not found: {db_path}", file=sys.stderr)
        return 1
    if not geojson_path.is_file():
        print(f"DataMeet GeoJSON not found: {geojson_path}", file=sys.stderr)
        return 1

    districts = _load_districts(geojson_path)
    print(f"[enrich_districts] Loaded {len(districts)} district polygons (CC BY 2.5 India).")

    uri = f"file:{db_path.as_posix()}?mode=ro"
    matched = 0
    review = 0
    out_csv.parent.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(uri, uri=True, timeout=5.0)) as conn, out_csv.open("w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(["place_id", "district", "state", "match_status", "boundary_source"])
        rows = conn.execute(
            """
            SELECT p.id, p.lat, p.lon
            FROM places p
            JOIN sources s ON s.source = p.source
            WHERE p.in_production = 1 AND s.licence_cleared = 1
              AND (p.district IS NULL OR TRIM(p.district) = '' OR p.state IS NULL OR TRIM(p.state) = '')
            """
        )
        for pid, lat, lon in rows:
            found: Optional[Tuple[str, str]] = None
            for minx, maxx, miny, maxy, gtype, coords, dist, st in districts:
                if minx <= lon <= maxx and miny <= lat <= maxy:
                    if _point_in_polygon(lon, lat, coords, gtype):
                        found = (dist, st)
                        break
            if found:
                writer.writerow([pid, found[0], found[1], "matched", "DataMeet CC-BY-2.5-IN"])
                matched += 1
            else:
                writer.writerow([pid, "", "", "boundary_review", "DataMeet CC-BY-2.5-IN"])
                review += 1
    print(f"[enrich_districts] DONE: matched={matched}, boundary_review={review} -> {out_csv}")
    return 0


def main() -> int:
    p = argparse.ArgumentParser(description="Assign district/state to places missing them using DataMeet GeoJSON.")
    p.add_argument("--db", default=str(_DEFAULT_DB))
    p.add_argument("--geojson", required=True)
    p.add_argument("--out", default="data/places_districts.csv")
    args = p.parse_args()
    return enrich(Path(args.db), Path(args.geojson), Path(args.out))


if __name__ == "__main__":
    raise SystemExit(main())
