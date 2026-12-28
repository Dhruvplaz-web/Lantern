"""
Backend Overpass proxy for route safety scoring (/api/safety/osm-context).

Queries Overpass ONCE around all candidate routes for:
  - OSM ways (highway + lit tag normalized to 'yes' | 'no' | 'unknown')
  - OSM places (police, hospital, pharmacy, fuel with opening_hours)

Caches normalized responses by quantized bounding box, respects per-IP and upstream
rate limits, and fails explicitly (HTTP 503 with available=false) when Overpass is down.
"""
from __future__ import annotations

import gzip
import json
import math
import time
from collections import OrderedDict
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import httpx
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, model_validator

from api import database, state_store

router = APIRouter(prefix="/api/safety", tags=["safety-osm"])

OVERPASS_MIRRORS = (
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass-api.de/api/interpreter",
    "https://lz4.overpass-api.de/api/interpreter",
)
UPSTREAM_TIMEOUT_SEC = 6.0
CACHE_TTL_SEC = 15 * 60.0
PERSISTENT_TILE_STEP = 0.05
PERSISTENT_CACHE_TTL_SEC = 24 * 3600.0
PERSISTENT_STALE_MAX_SEC = 30 * 24 * 3600.0
MAX_CACHE_ENTRIES = 64
MAX_TILES_PER_QUERY = 16
RATE_WINDOW_SEC = 60.0
RATE_MAX_PER_IP = 20
BACKOFF_SEC = 60.0
MAX_SPAN_DEG = 1.5

PRELOAD_PATH = Path(__file__).resolve().parent / "data" / "pune_osm_context.json.gz"
_PRELOAD_GRID_STEP = 0.02

_cache: "OrderedDict[Tuple[float, float, float, float], Tuple[float, Dict[str, Any]]]" = OrderedDict()
_backoff_until: float = 0.0
_allow_preload: bool = True
_preload_index: Optional[Dict[str, Any]] = None


def reset_for_tests(use_preload: bool = False) -> None:
    """Resets in-memory caches for tests. Disables preloaded extract by default so Overpass mocks run."""
    global _backoff_until, _allow_preload
    _cache.clear()
    _backoff_until = 0.0
    _allow_preload = bool(use_preload)
    state_store.reset_for_tests(bucket_prefix="osm_context_ip")


def clear_ram_cache_for_tests() -> None:
    """Clears only RAM cache + backoff, simulating a server restart while keeping SQLite & preload."""
    global _backoff_until
    _cache.clear()
    _backoff_until = 0.0


class OsmContextRequest(BaseModel):
    bbox: Optional[List[float]] = Field(default=None, min_length=4, max_length=4)
    points: Optional[List[List[float]]] = Field(default=None, min_length=2, max_length=200)

    @model_validator(mode="after")
    def validate_bounds(self) -> "OsmContextRequest":
        if self.bbox is None and not self.points:
            raise ValueError("Provide either bbox [min_lat, min_lon, max_lat, max_lon] or points")
        if self.bbox is not None:
            s, w, n, e = self.bbox
        else:
            lats = [p[0] for p in (self.points or []) if len(p) == 2]
            lons = [p[1] for p in (self.points or []) if len(p) == 2]
            if len(lats) < 2:
                raise ValueError("points must contain at least 2 [lat, lon] pairs")
            s, w, n, e = min(lats) - 0.005, min(lons) - 0.005, max(lats) + 0.005, max(lons) + 0.005
        if not all(math.isfinite(v) for v in (s, w, n, e)):
            raise ValueError("bbox values must be finite")
        if not (6.0 <= s <= n <= 38.0 and 68.0 <= w <= e <= 98.0):
            raise ValueError("bbox must be within India bounds (lat 6..38, lon 68..98)")
        if (n - s) > MAX_SPAN_DEG or (e - w) > MAX_SPAN_DEG:
            raise ValueError(f"bbox span exceeds {MAX_SPAN_DEG} degrees")
        self.bbox = [s, w, n, e]
        return self


def _normalize_lit(raw: Any) -> str:
    if not isinstance(raw, str):
        return "unknown"
    v = raw.strip().lower()
    if v in ("yes", "automatic", "24/7", "sunset-sunrise", "dusk-dawn", "limited", "interval"):
        return "yes"
    if v in ("no", "disused", "broken"):
        return "no"
    return "unknown"


def _normalize_sidewalk(tags: Dict[str, Any]) -> Optional[str]:
    for key in ("sidewalk", "sidewalk:both", "sidewalk:left", "sidewalk:right"):
        raw = tags.get(key)
        if isinstance(raw, str) and raw.strip():
            v = raw.strip().lower()
            if v == "none":
                return "no"
            return v
    return None


BARRIER_KINDS = ("gate", "lift_gate", "swing_gate", "wicket_gate", "block", "bollard", "kissing_gate")


def _parse_overpass_elements(elements: List[Dict[str, Any]]) -> Dict[str, Any]:
    ways: List[Dict[str, Any]] = []
    places: List[Dict[str, Any]] = []
    barriers: List[Dict[str, Any]] = []
    for el in elements:
        tags = el.get("tags") or {}
        if not isinstance(tags, dict):
            continue
        el_type = el.get("type")
        highway = tags.get("highway")
        amenity = tags.get("amenity")

        if el_type == "way" and isinstance(highway, str) and highway:
            geom = el.get("geometry") or []
            coords = [
                [round(float(pt["lat"]), 6), round(float(pt["lon"]), 6)]
                for pt in geom
                if isinstance(pt, dict) and isinstance(pt.get("lat"), (int, float)) and isinstance(pt.get("lon"), (int, float))
            ]
            if len(coords) >= 2:
                way_entry: Dict[str, Any] = {
                    "lit": _normalize_lit(tags.get("lit")),
                    "highway": highway,
                    "coords": coords,
                }
                foot_raw = tags.get("foot")
                if isinstance(foot_raw, str) and foot_raw.strip():
                    way_entry["foot"] = foot_raw.strip().lower()
                sidewalk = _normalize_sidewalk(tags)
                if sidewalk:
                    way_entry["sidewalk"] = sidewalk
                bridge_raw = str(tags.get("bridge") or "").strip().lower()
                if bridge_raw in ("yes", "viaduct", "cantilever", "movable", "boardwalk"):
                    way_entry["bridge"] = True
                if str(tags.get("motorroad") or "").strip().lower() == "yes":
                    way_entry["motorroad"] = True
                access_raw = tags.get("access")
                if isinstance(access_raw, str) and access_raw.strip():
                    way_entry["access"] = access_raw.strip().lower()
                ways.append(way_entry)

        if amenity in ("police", "hospital", "pharmacy", "fuel"):
            lat = el.get("lat")
            lon = el.get("lon")
            if (lat is None or lon is None) and isinstance(el.get("center"), dict):
                lat = el["center"].get("lat")
                lon = el["center"].get("lon")
            if (lat is None or lon is None) and isinstance(el.get("geometry"), list) and el["geometry"]:
                pts = [p for p in el["geometry"] if isinstance(p, dict) and isinstance(p.get("lat"), (int, float)) and isinstance(p.get("lon"), (int, float))]
                if pts:
                    lat = sum(p["lat"] for p in pts) / len(pts)
                    lon = sum(p["lon"] for p in pts) / len(pts)
            if isinstance(lat, (int, float)) and isinstance(lon, (int, float)):
                oh = tags.get("opening_hours")
                places.append({
                    "amenity": amenity,
                    "lat": round(float(lat), 6),
                    "lon": round(float(lon), 6),
                    "opening_hours": str(oh).strip() if isinstance(oh, str) and oh.strip() else None,
                })

        barrier_raw = tags.get("barrier")
        if el_type == "node" and isinstance(barrier_raw, str):
            bkind = barrier_raw.strip().lower()
            lat = el.get("lat")
            lon = el.get("lon")
            if bkind in BARRIER_KINDS and isinstance(lat, (int, float)) and isinstance(lon, (int, float)):
                b_entry: Dict[str, Any] = {
                    "kind": bkind,
                    "lat": round(float(lat), 6),
                    "lon": round(float(lon), 6),
                }
                bf = tags.get("foot")
                if isinstance(bf, str) and bf.strip():
                    b_entry["foot"] = bf.strip().lower()
                ba = tags.get("access")
                if isinstance(ba, str) and ba.strip():
                    b_entry["access"] = ba.strip().lower()
                barriers.append(b_entry)
    return {"ways": ways, "places": places, "barriers": barriers}


async def _post_overpass(mirror: str, query: str) -> httpx.Response:
    async with httpx.AsyncClient(timeout=UPSTREAM_TIMEOUT_SEC) as client:
        return await client.post(
            mirror,
            data={"data": query},
            headers={"Accept": "application/json", "User-Agent": "LanternNightSafety/1.3"},
        )


def _load_preload_index() -> Optional[Dict[str, Any]]:
    global _preload_index
    if _preload_index is not None:
        return _preload_index
    if not PRELOAD_PATH.exists():
        return None
    try:
        with gzip.open(PRELOAD_PATH, "rt", encoding="utf-8") as f:
            raw = json.load(f)
        bbox = raw.get("bbox")
        ways = raw.get("ways") or []
        places = raw.get("places") or []
        barriers = raw.get("barriers") or []
        if not (isinstance(bbox, list) and len(bbox) == 4):
            return None
        way_buckets: Dict[Tuple[int, int], List[int]] = {}
        for idx, wy in enumerate(ways):
            coords = wy.get("coords") or []
            seen: set[Tuple[int, int]] = set()
            for i in range(len(coords) - 1):
                a, b = coords[i], coords[i + 1]
                r0 = int(math.floor(min(a[0], b[0]) / _PRELOAD_GRID_STEP))
                r1 = int(math.floor(max(a[0], b[0]) / _PRELOAD_GRID_STEP))
                c0 = int(math.floor(min(a[1], b[1]) / _PRELOAD_GRID_STEP))
                c1 = int(math.floor(max(a[1], b[1]) / _PRELOAD_GRID_STEP))
                for rr in range(r0, r1 + 1):
                    for cc in range(c0, c1 + 1):
                        key = (rr, cc)
                        if key not in seen:
                            seen.add(key)
                            way_buckets.setdefault(key, []).append(idx)
        place_buckets: Dict[Tuple[int, int], List[int]] = {}
        for idx, pl in enumerate(places):
            key = (
                int(math.floor(float(pl["lat"]) / _PRELOAD_GRID_STEP)),
                int(math.floor(float(pl["lon"]) / _PRELOAD_GRID_STEP)),
            )
            place_buckets.setdefault(key, []).append(idx)
        barrier_buckets: Dict[Tuple[int, int], List[int]] = {}
        for idx, br in enumerate(barriers):
            key = (
                int(math.floor(float(br["lat"]) / _PRELOAD_GRID_STEP)),
                int(math.floor(float(br["lon"]) / _PRELOAD_GRID_STEP)),
            )
            barrier_buckets.setdefault(key, []).append(idx)
        raw_date = raw.get("data_date") or raw.get("extracted_at") or raw.get("generated_at")
        data_date = str(raw_date).strip() if isinstance(raw_date, str) and raw_date.strip() else None
        _preload_index = {
            "bbox": [float(v) for v in bbox],
            "source": str(raw.get("source") or "OpenStreetMap (preloaded extract, ODbL)"),
            "data_date": data_date,
            "ways": ways,
            "places": places,
            "barriers": barriers,
            "way_buckets": way_buckets,
            "place_buckets": place_buckets,
            "barrier_buckets": barrier_buckets,
        }
        return _preload_index
    except Exception:
        return None


def _lookup_preload(s: float, w: float, n: float, e: float) -> Optional[Dict[str, Any]]:
    if not _allow_preload:
        return None
    index = _load_preload_index()
    if index is None:
        return None
    ps, pw, pn, pe = index["bbox"]
    if s < ps or w < pw or n > pn or e > pe:
        return None

    r0 = int(math.floor(s / _PRELOAD_GRID_STEP))
    r1 = int(math.floor(n / _PRELOAD_GRID_STEP))
    c0 = int(math.floor(w / _PRELOAD_GRID_STEP))
    c1 = int(math.floor(e / _PRELOAD_GRID_STEP))

    way_ids: set[int] = set()
    place_ids: set[int] = set()
    barrier_ids: set[int] = set()
    way_buckets = index["way_buckets"]
    place_buckets = index["place_buckets"]
    barrier_buckets = index.get("barrier_buckets") or {}
    for rr in range(r0, r1 + 1):
        for cc in range(c0, c1 + 1):
            way_ids.update(way_buckets.get((rr, cc), ()))
            place_ids.update(place_buckets.get((rr, cc), ()))
            barrier_ids.update(barrier_buckets.get((rr, cc), ()))

    all_ways = index["ways"]
    all_places = index["places"]
    all_barriers = index.get("barriers") or []
    ways = [all_ways[i] for i in sorted(way_ids)]
    places = [
        all_places[i]
        for i in sorted(place_ids)
        if s <= all_places[i]["lat"] <= n and w <= all_places[i]["lon"] <= e
    ]
    barriers = [
        all_barriers[i]
        for i in sorted(barrier_ids)
        if s <= all_barriers[i]["lat"] <= n and w <= all_barriers[i]["lon"] <= e
    ]
    out = {
        "available": True,
        "source": index["source"],
        "cached": True,
        "bbox": [round(s, 3), round(w, 3), round(n, 3), round(e, 3)],
        "ways": ways,
        "places": places,
        "barriers": barriers,
    }
    if index.get("data_date"):
        out["data_date"] = index["data_date"]
    return out


def lookup_preloaded_safe_havens(
    lat: float,
    lon: float,
    radius_meters: int = 6500,
    haven_type: Optional[str] = None,
) -> List[Dict[str, Any]]:
    """
    Returns real police/hospital/pharmacy/fuel POIs from the preloaded Pune/PCMC OSM extract
    strictly within radius_meters. Used as a zero-Overpass fallback when spatial_pois is empty
    (e.g., fresh deployment before Geofabrik import). Never fabricates 24/7 opening hours.
    """
    from api.database import haversine_distance_meters

    index = _load_preload_index()
    if index is None:
        return []
    ps, pw, pn, pe = index["bbox"]
    if not (ps <= lat <= pn and pw <= lon <= pe):
        return []

    lat_pad = radius_meters / 110540.0
    lon_pad = radius_meters / (111320.0 * max(0.2, math.cos(math.radians(lat))))
    s, w, n, e = max(ps, lat - lat_pad), max(pw, lon - lon_pad), min(pn, lat + lat_pad), min(pe, lon + lon_pad)

    r0 = int(math.floor(s / _PRELOAD_GRID_STEP))
    r1 = int(math.floor(n / _PRELOAD_GRID_STEP))
    c0 = int(math.floor(w / _PRELOAD_GRID_STEP))
    c1 = int(math.floor(e / _PRELOAD_GRID_STEP))

    place_ids: set[int] = set()
    place_buckets = index["place_buckets"]
    for rr in range(r0, r1 + 1):
        for cc in range(c0, c1 + 1):
            place_ids.update(place_buckets.get((rr, cc), ()))

    type_map = {
        "police": "police",
        "hospital": "hospital",
        "pharmacy": "pharmacy",
        "fuel": "supermart_247",
    }
    results: List[Dict[str, Any]] = []
    for idx in sorted(place_ids):
        pl = index["places"][idx]
        am = str(pl.get("amenity") or "").lower()
        mapped = type_map.get(am)
        if not mapped:
            continue
        if haven_type and mapped != haven_type:
            continue
        plat, plon = float(pl["lat"]), float(pl["lon"])
        dist = haversine_distance_meters(lat, lon, plat, plon)
        if dist > radius_meters:
            continue
        oh = pl.get("opening_hours")
        is_24_7 = isinstance(oh, str) and "24/7" in oh.lower()
        if am == "fuel" and not is_24_7:
            continue
        timing = str(oh).strip() if isinstance(oh, str) and oh.strip() else "Hours unverified"
        results.append({
            "id": f"preload_osm_{idx}",
            "name": f"{am.title()} ({round(dist)} m)",
            "type": mapped,
            "coordinates": [plat, plon],
            "address": f"Near ({plat:.4f}, {plon:.4f})",
            "timing": timing,
            "hoursConfidence": "verified_24_7" if is_24_7 else ("likely" if mapped in ("police", "hospital") else "unknown"),
            "is24x7": is_24_7,
            "distance_meters": round(dist),
            "source": index["source"],
            "verifiedBy": "OpenStreetMap (preloaded extract, ODbL)",
        })
    results.sort(key=lambda h: h["distance_meters"])
    return results[:120]


def _tile_coords_for_bbox(s: float, w: float, n: float, e: float) -> List[Tuple[float, float, float, float]]:
    step = PERSISTENT_TILE_STEP
    r0 = int(math.floor(s / step))
    r1 = int(math.floor(max(s, n - 1e-9) / step))
    c0 = int(math.floor(w / step))
    c1 = int(math.floor(max(w, e - 1e-9) / step))
    tiles: List[Tuple[float, float, float, float]] = []
    for rr in range(r0, r1 + 1):
        for cc in range(c0, c1 + 1):
            ts = round(rr * step, 4)
            tw = round(cc * step, 4)
            tiles.append((ts, tw, round(ts + step, 4), round(tw + step, 4)))
    return tiles


def _tile_key(tile: Tuple[float, float, float, float]) -> str:
    return f"tile:{tile[0]:.2f},{tile[1]:.2f}"


def _filter_to_bbox(ways: List[Dict[str, Any]], places: List[Dict[str, Any]], s: float, w: float, n: float, e: float) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
    pad = 0.002
    f_ways: List[Dict[str, Any]] = []
    seen_w: set[Tuple[Any, ...]] = set()
    for wy in ways:
        coords = wy.get("coords") or []
        if any((s - pad) <= c[0] <= (n + pad) and (w - pad) <= c[1] <= (e + pad) for c in coords):
            sig = (
                wy.get("highway"),
                wy.get("lit"),
                wy.get("foot"),
                wy.get("sidewalk"),
                wy.get("bridge"),
                wy.get("motorroad"),
                wy.get("access"),
                tuple(coords[0]),
                tuple(coords[-1]),
            )
            if sig not in seen_w:
                seen_w.add(sig)
                f_ways.append(wy)
    f_places: List[Dict[str, Any]] = []
    seen_p: set[Tuple[Any, ...]] = set()
    for pl in places:
        plat, plon = float(pl["lat"]), float(pl["lon"])
        if (s - pad) <= plat <= (n + pad) and (w - pad) <= plon <= (e + pad):
            sig = (pl.get("amenity"), plat, plon)
            if sig not in seen_p:
                seen_p.add(sig)
                f_places.append(pl)
    return f_ways, f_places


def _build_overpass_query(tb: Tuple[float, float, float, float]) -> str:
    return (
        f"[out:json][timeout:10];\n"
        f"(\n"
        f'  way["highway"]({tb[0]},{tb[1]},{tb[2]},{tb[3]});\n'
        f'  node["barrier"~"^(gate|lift_gate|swing_gate|wicket_gate|block|bollard|kissing_gate)$"]({tb[0]},{tb[1]},{tb[2]},{tb[3]});\n'
        f'  node["amenity"~"^(police|hospital|pharmacy|fuel)$"]({tb[0]},{tb[1]},{tb[2]},{tb[3]});\n'
        f'  way["amenity"~"^(police|hospital|pharmacy|fuel)$"]({tb[0]},{tb[1]},{tb[2]},{tb[3]});\n'
        f");\n"
        f"out geom qt;"
    )


async def _fetch_overpass_box(tb: Tuple[float, float, float, float]) -> Tuple[Optional[Dict[str, Any]], str]:
    global _backoff_until
    query = _build_overpass_query(tb)
    for mirror in OVERPASS_MIRRORS:
        try:
            res = await _post_overpass(mirror, query)
            if res.status_code == 429:
                _backoff_until = time.time() + BACKOFF_SEC
                return None, "rate_limited"
            if res.status_code != 200:
                continue
            payload = res.json()
            elements = payload.get("elements") if isinstance(payload, dict) else None
            if not isinstance(elements, list):
                continue
            return _parse_overpass_elements(elements), "ok"
        except Exception:
            continue
    return None, "unavailable"


def _put_ram_cache(cache_key: Tuple[float, float, float, float], result: Dict[str, Any], now: float) -> None:
    if len(_cache) >= MAX_CACHE_ENTRIES:
        _cache.popitem(last=False)
    _cache[cache_key] = (now, result)


@router.post("/osm-context")
async def get_osm_safety_context(req: OsmContextRequest, request: Request):
    assert req.bbox is not None
    s, w, n, e = req.bbox
    cache_key = (round(s, 3), round(w, 3), round(n, 3), round(e, 3))
    now = time.time()

    cached = _cache.get(cache_key)
    if cached and (now - cached[0]) < CACHE_TTL_SEC:
        _cache.move_to_end(cache_key)
        return cached[1]

    client_ip = state_store.get_client_ip(request)
    if not state_store.rate_limit_hit("osm_context_ip", client_ip, RATE_WINDOW_SEC, RATE_MAX_PER_IP):
        raise HTTPException(status_code=429, detail="Too many OSM context requests from this IP. Try again shortly.")

    # 1. Preloaded metro OSM extract (sub-50ms, no live Overpass dependency)
    preloaded = _lookup_preload(s, w, n, e)
    if preloaded is not None:
        _put_ram_cache(cache_key, preloaded, now)
        return preloaded

    tiles = _tile_coords_for_bbox(s, w, n, e)
    if len(tiles) <= MAX_TILES_PER_QUERY:
        tile_rows = {t: database.get_osm_context_tile(_tile_key(t)) for t in tiles}
        all_fresh = all(
            tile_rows[t] is not None and (now - tile_rows[t]["updated_ts"]) < PERSISTENT_CACHE_TTL_SEC
            for t in tiles
        )
        if all_fresh:
            merged_w: List[Dict[str, Any]] = []
            merged_p: List[Dict[str, Any]] = []
            for t in tiles:
                row = tile_rows[t]
                assert row is not None
                merged_w.extend(row["payload"].get("ways") or [])
                merged_p.extend(row["payload"].get("places") or [])
            ways, places = _filter_to_bbox(merged_w, merged_p, s, w, n, e)
            result = {
                "available": True,
                "source": "OpenStreetMap Overpass (cached)",
                "cached": True,
                "bbox": list(cache_key),
                "ways": ways,
                "places": places,
            }
            _put_ram_cache(cache_key, result, now)
            return result

        if now >= _backoff_until:
            merged_w = []
            merged_p = []
            fetch_ok = True
            last_err = "ok"
            any_stale_fallback = False
            for t in tiles:
                row = tile_rows[t]
                if row is not None and (now - row["updated_ts"]) < PERSISTENT_CACHE_TTL_SEC:
                    merged_w.extend(row["payload"].get("ways") or [])
                    merged_p.extend(row["payload"].get("places") or [])
                    continue
                query_box = cache_key if len(tiles) == 1 else t
                parsed, err = await _fetch_overpass_box(query_box)
                if parsed is not None:
                    database.upsert_osm_context_tile(_tile_key(t), parsed, "OpenStreetMap Overpass", now)
                    merged_w.extend(parsed["ways"])
                    merged_p.extend(parsed["places"])
                elif row is not None and (now - row["updated_ts"]) < PERSISTENT_STALE_MAX_SEC:
                    any_stale_fallback = True
                    merged_w.extend(row["payload"].get("ways") or [])
                    merged_p.extend(row["payload"].get("places") or [])
                else:
                    fetch_ok = False
                    last_err = err
                    break

            if fetch_ok:
                ways, places = _filter_to_bbox(merged_w, merged_p, s, w, n, e)
                result = {
                    "available": True,
                    "source": "OpenStreetMap Overpass (cached)" if any_stale_fallback else "OpenStreetMap Overpass",
                    "cached": any_stale_fallback,
                    "bbox": list(cache_key),
                    "ways": ways,
                    "places": places,
                }
                _put_ram_cache(cache_key, result, now)
                return result

            if last_err == "rate_limited":
                return JSONResponse(
                    status_code=503,
                    content={"available": False, "source": "OpenStreetMap Overpass", "ways": [], "places": [], "reason": "Overpass rate limited."},
                )
        else:
            all_stale = all(
                tile_rows[t] is not None and (now - tile_rows[t]["updated_ts"]) < PERSISTENT_STALE_MAX_SEC
                for t in tiles
            )
            if all_stale:
                merged_w = []
                merged_p = []
                for t in tiles:
                    row = tile_rows[t]
                    assert row is not None
                    merged_w.extend(row["payload"].get("ways") or [])
                    merged_p.extend(row["payload"].get("places") or [])
                ways, places = _filter_to_bbox(merged_w, merged_p, s, w, n, e)
                result = {
                    "available": True,
                    "source": "OpenStreetMap Overpass (cached)",
                    "cached": True,
                    "bbox": list(cache_key),
                    "ways": ways,
                    "places": places,
                }
                _put_ram_cache(cache_key, result, now)
                return result
    else:
        if now < _backoff_until:
            return JSONResponse(
                status_code=503,
                content={"available": False, "source": "OpenStreetMap Overpass", "ways": [], "places": [], "reason": "Overpass cooling down after rate limit."},
            )
        parsed, err = await _fetch_overpass_box(cache_key)
        if parsed is not None:
            result = {
                "available": True,
                "source": "OpenStreetMap Overpass",
                "cached": False,
                "bbox": list(cache_key),
                "ways": parsed["ways"],
                "places": parsed["places"],
            }
            _put_ram_cache(cache_key, result, now)
            return result
        if err == "rate_limited":
            return JSONResponse(
                status_code=503,
                content={"available": False, "source": "OpenStreetMap Overpass", "ways": [], "places": [], "reason": "Overpass rate limited."},
            )

    return JSONResponse(
        status_code=503,
        content={"available": False, "source": "OpenStreetMap Overpass", "ways": [], "places": [], "reason": "Overpass mirrors unavailable."},
    )
