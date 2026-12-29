"""
Accuracy-first pedestrian no-walk checker (/api/walk/check).

Checks a walking polyline against all 356k+ pan-India OSM `no_walk_ways`
(`foot=no`, `access=private`, `access=no`, `highway=motorway`, `highway=motorway_link`,
`highway=busway`) indexed in the separate read-only sidecar `data/no_walk_rtree.sqlite`.

Accuracy rules:
  - Resamples route every 15 m on a local equirectangular tangent plane (meters).
  - Queries R-Tree candidates padded by 25 m.
  - Flags a sample ONLY when BOTH:
      1. point-to-segment distance <= 12 m, AND
      2. segment bearing alignment <= 45 deg (in either direction).
    This avoids false "walking on motorway" alerts when a footpath crosses
    perpendicularly over or under a bridge/flyover.
  - Gracefully reports available=false if the sidecar index is missing.
"""

from __future__ import annotations

import json
import math
import os
import sqlite3
from contextlib import closing
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from fastapi import APIRouter
from pydantic import BaseModel, Field, model_validator

router = APIRouter(prefix="/api/walk", tags=["walk-check"])

_REPO_ROOT = Path(__file__).resolve().parent.parent
_DEFAULT_NO_WALK_DB = _REPO_ROOT / "data" / "no_walk_rtree.sqlite"

_SAMPLE_STEP_M = 15.0
_MATCH_DIST_M = 12.0
_MAX_ANGLE_COS = math.cos(math.radians(45.0))  # ~0.7071
_BBOX_PAD_DEG = 0.00025  # ~28 m


class WalkCheckRequest(BaseModel):
    points: List[List[float]] = Field(..., min_length=2, max_length=2000)

    @model_validator(mode="after")
    def validate_points(self) -> "WalkCheckRequest":
        for p in self.points:
            if len(p) != 2:
                raise ValueError("Each point must be [lat, lon]")
            lat, lon = p[0], p[1]
            if not (math.isfinite(lat) and math.isfinite(lon)):
                raise ValueError("Coordinates must be finite numbers")
            if not (6.0 <= lat <= 38.0 and 68.0 <= lon <= 98.0):
                raise ValueError("Coordinates must be within India bounds")
        return self


def _resolve_db() -> Optional[Path]:
    raw = os.getenv("LANTERN_NO_WALK_DB", "").strip()
    p = Path(raw) if raw else _DEFAULT_NO_WALK_DB
    return p if p.is_file() else None


def _connect_ro(path: Path) -> sqlite3.Connection:
    uri = f"file:{path.as_posix()}?mode=ro"
    conn = sqlite3.connect(uri, uri=True, timeout=5.0)
    conn.row_factory = sqlite3.Row
    return conn


def _project_fn(ref_lat: float, ref_lon: float):
    m_per_deg_lat = 111_132.92
    m_per_deg_lon = 111_412.84 * max(0.2, math.cos(math.radians(ref_lat)))

    def proj(lat: float, lon: float) -> Tuple[float, float]:
        return ((lon - ref_lon) * m_per_deg_lon, (lat - ref_lat) * m_per_deg_lat)

    return proj


def _resample_with_dir(points: List[Tuple[float, float]], proj, step_m: float = _SAMPLE_STEP_M):
    """Returns list of (lat, lon, x, y, dx_unit, dy_unit, step_weight_m) and total_length_m."""
    samples = []
    total_len = 0.0
    for i in range(len(points) - 1):
        lat1, lon1 = points[i]
        lat2, lon2 = points[i + 1]
        x1, y1 = proj(lat1, lon1)
        x2, y2 = proj(lat2, lon2)
        seg_len = math.hypot(x2 - x1, y2 - y1)
        if seg_len < 1e-6:
            continue
        ux = (x2 - x1) / seg_len
        uy = (y2 - y1) / seg_len
        total_len += seg_len
        n_steps = max(1, int(math.ceil(seg_len / step_m)))
        w = seg_len / n_steps
        for s in range(n_steps):
            t = (s + 0.5) / n_steps
            samples.append((
                lat1 + (lat2 - lat1) * t,
                lon1 + (lon2 - lon1) * t,
                x1 + (x2 - x1) * t,
                y1 + (y2 - y1) * t,
                ux,
                uy,
                w,
            ))
    return samples, total_len


def _point_to_seg_dist_and_dir(px: float, py: float, ax: float, ay: float, bx: float, by: float) -> Tuple[float, float, float]:
    vx, vy = bx - ax, by - ay
    seg_len_sq = vx * vx + vy * vy
    if seg_len_sq < 1e-9:
        return math.hypot(px - ax, py - ay), 0.0, 0.0
    t = ((px - ax) * vx + (py - ay) * vy) / seg_len_sq
    if t < 0.0:
        t = 0.0
    elif t > 1.0:
        t = 1.0
    cx = ax + t * vx
    cy = ay + t * vy
    seg_len = math.sqrt(seg_len_sq)
    return math.hypot(px - cx, py - cy), vx / seg_len, vy / seg_len


def check_walking_polyline(points: List[Tuple[float, float]]) -> Dict[str, Any]:
    db_path = _resolve_db()
    if not db_path:
        return {
            "available": False,
            "reason": "no_walk_rtree index is not built on this server (run scripts/index_no_walk_rtree.py).",
            "source": None,
        }

    lats = [p[0] for p in points]
    lons = [p[1] for p in points]
    ref_lat = sum(lats) / len(lats)
    ref_lon = sum(lons) / len(lons)
    proj = _project_fn(ref_lat, ref_lon)
    samples, total_len = _resample_with_dir(points, proj, _SAMPLE_STEP_M)

    min_lat, max_lat = min(lats) - _BBOX_PAD_DEG, max(lats) + _BBOX_PAD_DEG
    min_lon, max_lon = min(lons) - _BBOX_PAD_DEG, max(lons) + _BBOX_PAD_DEG

    try:
        with closing(_connect_ro(db_path)) as conn:
            rows = conn.execute(
                """
                SELECT w.osm_id, w.reason, w.coords_json
                FROM ways_rtree r
                JOIN ways w ON w.id = r.id
                WHERE r.max_lon >= ? AND r.min_lon <= ?
                  AND r.max_lat >= ? AND r.min_lat <= ?
                """,
                (min_lon, max_lon, min_lat, max_lat),
            ).fetchall()
    except Exception as exc:
        return {"available": False, "reason": f"Index query failed: {type(exc).__name__}", "source": None}

    # Pre-project candidate segments + bounding boxes for accurate, fast matching.
    # Priority: hard legal bans outrank private access when a sample touches multiple ways.
    _priority = {
        "foot=no": 5,
        "access=no": 4,
        "highway=motorway": 4,
        "highway=motorway_link": 4,
        "highway=busway": 3,
        "access=private": 2,
    }
    segs: List[Tuple[float, float, float, float, float, float, float, float, str, int]] = []
    coords_by_osm: Dict[int, Tuple[str, List[List[float]]]] = {}
    for row in rows:
        reason = str(row["reason"])
        osm_id = int(row["osm_id"])
        try:
            coords = json.loads(row["coords_json"])
        except Exception:
            continue
        if isinstance(coords, list) and len(coords) >= 2 and osm_id not in coords_by_osm:
            coords_by_osm[osm_id] = (reason, coords)
        for i in range(len(coords) - 1):
            ax, ay = proj(float(coords[i][0]), float(coords[i][1]))
            bx, by = proj(float(coords[i + 1][0]), float(coords[i + 1][1]))
            segs.append((
                min(ax, bx) - _MATCH_DIST_M,
                max(ax, bx) + _MATCH_DIST_M,
                min(ay, by) - _MATCH_DIST_M,
                max(ay, by) + _MATCH_DIST_M,
                ax, ay, bx, by, reason, osm_id,
            ))

    reasons_m: Dict[str, float] = {}
    flagged_m = 0.0
    flagged_examples: List[Dict[str, Any]] = []
    seen_osm: set[int] = set()

    for slat, slon, sx, sy, ux, uy, weight_m in samples:
        best_reason: Optional[str] = None
        best_pri = -1
        best_osm = -1
        best_dist = 999.0
        for sminx, smaxx, sminy, smaxy, ax, ay, bx, by, reason, osm_id in segs:
            if not (sminx <= sx <= smaxx and sminy <= sy <= smaxy):
                continue
            dist, wx, wy = _point_to_seg_dist_and_dir(sx, sy, ax, ay, bx, by)
            if dist > _MATCH_DIST_M:
                continue
            # Perpendicular bridge/underpass crossings are excluded from false motorway flags.
            cos_a = abs(ux * wx + uy * wy)
            if cos_a < _MAX_ANGLE_COS:
                continue
            pri = _priority.get(reason, 1)
            if pri > best_pri or (pri == best_pri and dist < best_dist):
                best_pri = pri
                best_reason = reason
                best_osm = osm_id
                best_dist = dist
        if best_reason is not None:
            flagged_m += weight_m
            reasons_m[best_reason] = reasons_m.get(best_reason, 0.0) + weight_m
            if best_osm not in seen_osm and len(flagged_examples) < 20:
                seen_osm.add(best_osm)
                flagged_examples.append({
                    "osm_id": best_osm,
                    "reason": best_reason,
                    "lat": round(slat, 6),
                    "lon": round(slon, 6),
                    "distance_m": round(best_dist, 1),
                })

    # Additive field for map dashed overlays (capped at <=15 ways, <=40 pts each).
    flagged_polylines: List[Dict[str, Any]] = []
    for ex in flagged_examples[:15]:
        info = coords_by_osm.get(ex["osm_id"])
        if not info:
            continue
        wreason, raw_pts = info
        if len(raw_pts) > 40:
            step = (len(raw_pts) - 1) / 39.0
            pts_out = [raw_pts[int(round(i * step))] for i in range(40)]
        else:
            pts_out = raw_pts
        flagged_polylines.append({
            "osm_id": ex["osm_id"],
            "reason": ex["reason"] or wreason,
            "coordinates": [[round(float(p[0]), 6), round(float(p[1]), 6)] for p in pts_out],
        })

    return {
        "available": True,
        "source": "OpenStreetMap (ODbL-1.0) via Lantern no_walk_rtree",
        "candidate_ways_checked": len(rows),
        "checked_length_m": round(total_len),
        "flagged_length_m": round(flagged_m),
        "flagged_pct": round((flagged_m * 100.0) / total_len, 2) if total_len > 0 else 0.0,
        "reasons_m": {k: round(v) for k, v in sorted(reasons_m.items(), key=lambda kv: -kv[1])},
        "flagged_segments": flagged_examples,
        "flagged_polylines": flagged_polylines,
        "match_params": {
            "sample_step_m": _SAMPLE_STEP_M,
            "max_distance_m": _MATCH_DIST_M,
            "max_angle_deg": 45,
        },
        "note": "Flags segments overlapping mapped OSM no-walk ways within 12 m and 45 deg bearing. Unmapped gates/barriers are not detected.",
    }


@router.post("/check")
async def walk_check_endpoint(req: WalkCheckRequest):
    pts = [(p[0], p[1]) for p in req.points]
    return check_walking_polyline(pts)
