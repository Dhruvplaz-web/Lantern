#!/usr/bin/env python3
"""
Build a separate read-only SQLite R-Tree sidecar index (data/no_walk_rtree.sqlite)
from the `no_walk_ways` table inside data/lantern_places.sqlite.

Never mutates data/lantern_places.sqlite (opens it strictly with `?mode=ro`).
Uses Python's built-in SQLite R-Tree virtual table — zero extra dependencies.

Usage:
  python scripts/index_no_walk_rtree.py
"""

from __future__ import annotations

import json
import os
import sqlite3
import sys
import time
from contextlib import closing
from pathlib import Path
from typing import List, Optional, Tuple

_REPO_ROOT = Path(__file__).resolve().parent.parent
_DEFAULT_SRC = _REPO_ROOT / "data" / "lantern_places.sqlite"
_DEFAULT_DST = _REPO_ROOT / "data" / "no_walk_rtree.sqlite"


def build_index(src_path: Path, dst_path: Path, batch_size: int = 5000) -> int:
    if not src_path.is_file():
        print(f"[index_no_walk_rtree] Source DB not found: {src_path}", file=sys.stderr)
        return 1

    t0 = time.perf_counter()
    dst_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = dst_path.with_suffix(".sqlite.tmp")
    if tmp_path.exists():
        tmp_path.unlink()

    src_uri = f"file:{src_path.as_posix()}?mode=ro"
    indexed = 0
    skipped = 0

    with closing(sqlite3.connect(src_uri, uri=True, timeout=10.0)) as src, closing(
        sqlite3.connect(str(tmp_path), timeout=10.0)
    ) as dst:
        dst.execute("PRAGMA journal_mode = OFF;")
        dst.execute("PRAGMA synchronous = OFF;")
        dst.execute("PRAGMA temp_store = MEMORY;")
        dst.executescript(
            """
            CREATE TABLE ways (
                id INTEGER PRIMARY KEY,
                osm_id INTEGER NOT NULL,
                reason TEXT NOT NULL,
                coords_json TEXT NOT NULL
            );
            CREATE VIRTUAL TABLE ways_rtree USING rtree(
                id,
                min_lon, max_lon,
                min_lat, max_lat
            );
            CREATE TABLE meta (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            """
        )

        cur_src = src.execute("SELECT osm_id, reason, coords FROM no_walk_ways")
        ways_buf: List[Tuple[int, int, str, str]] = []
        rtree_buf: List[Tuple[int, float, float, float, float]] = []
        row_id = 0

        for osm_id, reason, coords_raw in cur_src:
            try:
                pts = json.loads(coords_raw)
                if not isinstance(pts, list) or len(pts) < 2:
                    skipped += 1
                    continue
                lats = [float(p[0]) for p in pts]
                lons = [float(p[1]) for p in pts]
                min_lat, max_lat = min(lats), max(lats)
                min_lon, max_lon = min(lons), max(lons)
                if not (6.0 <= min_lat <= 38.0 and 6.0 <= max_lat <= 38.0 and 68.0 <= min_lon <= 98.0 and 68.0 <= max_lon <= 98.0):
                    skipped += 1
                    continue
            except Exception:
                skipped += 1
                continue

            row_id += 1
            ways_buf.append((row_id, int(osm_id), str(reason), coords_raw))
            rtree_buf.append((row_id, min_lon, max_lon, min_lat, max_lat))

            if len(ways_buf) >= batch_size:
                dst.executemany("INSERT INTO ways (id, osm_id, reason, coords_json) VALUES (?, ?, ?, ?)", ways_buf)
                dst.executemany("INSERT INTO ways_rtree (id, min_lon, max_lon, min_lat, max_lat) VALUES (?, ?, ?, ?, ?)", rtree_buf)
                dst.commit()
                indexed += len(ways_buf)
                ways_buf.clear()
                rtree_buf.clear()

        if ways_buf:
            dst.executemany("INSERT INTO ways (id, osm_id, reason, coords_json) VALUES (?, ?, ?, ?)", ways_buf)
            dst.executemany("INSERT INTO ways_rtree (id, min_lon, max_lon, min_lat, max_lat) VALUES (?, ?, ?, ?, ?)", rtree_buf)
            dst.commit()
            indexed += len(ways_buf)

        dst.executemany(
            "INSERT INTO meta (key, value) VALUES (?, ?)",
            [
                ("indexed_count", str(indexed)),
                ("skipped_count", str(skipped)),
                ("source_db", src_path.name),
                ("source_licence", "OpenStreetMap (ODbL-1.0)"),
                ("built_at", time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())),
            ],
        )
        dst.commit()

    os.replace(tmp_path, dst_path)
    elapsed = time.perf_counter() - t0
    mb = dst_path.stat().st_size / (1024 * 1024)
    print(f"[index_no_walk_rtree] DONE: {indexed} ways indexed ({skipped} skipped) -> {dst_path.name} ({mb:.1f} MiB) in {elapsed:.1f}s")
    return 0


def main() -> int:
    src = Path(os.getenv("LANTERN_PLACES_DB", "").strip() or _DEFAULT_SRC)
    dst = Path(os.getenv("LANTERN_NO_WALK_DB", "").strip() or _DEFAULT_DST)
    return build_index(src, dst)


if __name__ == "__main__":
    raise SystemExit(main())
