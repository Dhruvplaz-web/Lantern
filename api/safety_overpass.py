"""
Backend Overpass proxy for route safety scoring (/api/safety/osm-context).

Queries Overpass ONCE around all candidate routes for:
  - OSM ways (highway + lit tag normalized to 'yes' | 'no' | 'unknown')
  - OSM places (police, hospital, pharmacy, fuel with opening_hours)

Caches normalized responses by quantized bounding box, respects per-IP and upstream
rate limits, and fails explicitly (HTTP 503 with available=false) when Overpass is down.
"""
from __future__ import annotations

import math
import time
from collections import OrderedDict
from typing import Any, Dict, List, Optional, Tuple

import httpx
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, model_validator

from api import state_store

router = APIRouter(prefix="/api/safety", tags=["safety-osm"])

OVERPASS_MIRRORS = (
    "https://overpass-api.de/api/interpreter",
    "https://lz4.overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
)
UPSTREAM_TIMEOUT_SEC = 12.0
CACHE_TTL_SEC = 15 * 60.0
MAX_CACHE_ENTRIES = 64
RATE_WINDOW_SEC = 60.0
RATE_MAX_PER_IP = 20
BACKOFF_SEC = 60.0
MAX_SPAN_DEG = 1.5

_cache: "OrderedDict[Tuple[float, float, float, float], Tuple[float, Dict[str, Any]]]" = OrderedDict()
_backoff_until: float = 0.0


def reset_for_tests() -> None:
    global _backoff_until
    _cache.clear()
    _backoff_until = 0.0
    state_store.reset_for_tests(bucket_prefix="osm_context_ip")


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


def _parse_overpass_elements(elements: List[Dict[str, Any]]) -> Dict[str, Any]:
    ways: List[Dict[str, Any]] = []
    places: List[Dict[str, Any]] = []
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
                ways.append({
                    "lit": _normalize_lit(tags.get("lit")),
                    "highway": highway,
                    "coords": coords,
                })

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
    return {"ways": ways, "places": places}


async def _post_overpass(mirror: str, query: str) -> httpx.Response:
    async with httpx.AsyncClient(timeout=UPSTREAM_TIMEOUT_SEC) as client:
        return await client.post(
            mirror,
            data={"data": query},
            headers={"Accept": "application/json", "User-Agent": "LanternNightSafety/1.3"},
        )


@router.post("/osm-context")
async def get_osm_safety_context(req: OsmContextRequest, request: Request):
    global _backoff_until
    assert req.bbox is not None
    s, w, n, e = req.bbox
    cache_key = (round(s, 3), round(w, 3), round(n, 3), round(e, 3))
    now = time.time()

    cached = _cache.get(cache_key)
    if cached and (now - cached[0]) < CACHE_TTL_SEC:
        _cache.move_to_end(cache_key)
        return cached[1]

    client_ip = request.client.host if request.client else "unknown"
    if not state_store.rate_limit_hit("osm_context_ip", client_ip, RATE_WINDOW_SEC, RATE_MAX_PER_IP):
        raise HTTPException(status_code=429, detail="Too many OSM context requests from this IP. Try again shortly.")

    if now < _backoff_until:
        return JSONResponse(
            status_code=503,
            content={"available": False, "source": "OpenStreetMap Overpass", "ways": [], "places": [], "reason": "Overpass cooling down after rate limit."},
        )

    query = (
        f"[out:json][timeout:12];\n"
        f"(\n"
        f'  way["highway"]({cache_key[0]},{cache_key[1]},{cache_key[2]},{cache_key[3]});\n'
        f'  node["amenity"~"^(police|hospital|pharmacy|fuel)$"]({cache_key[0]},{cache_key[1]},{cache_key[2]},{cache_key[3]});\n'
        f'  way["amenity"~"^(police|hospital|pharmacy|fuel)$"]({cache_key[0]},{cache_key[1]},{cache_key[2]},{cache_key[3]});\n'
        f");\n"
        f"out geom qt;"
    )

    for mirror in OVERPASS_MIRRORS:
        try:
            res = await _post_overpass(mirror, query)
            if res.status_code == 429:
                _backoff_until = time.time() + BACKOFF_SEC
                return JSONResponse(
                    status_code=503,
                    content={"available": False, "source": "OpenStreetMap Overpass", "ways": [], "places": [], "reason": "Overpass rate limited."},
                )
            if res.status_code != 200:
                continue
            payload = res.json()
            elements = payload.get("elements") if isinstance(payload, dict) else None
            if not isinstance(elements, list):
                continue
            parsed = _parse_overpass_elements(elements)
            result = {
                "available": True,
                "source": "OpenStreetMap Overpass",
                "bbox": list(cache_key),
                "ways": parsed["ways"],
                "places": parsed["places"],
            }
            if len(_cache) >= MAX_CACHE_ENTRIES:
                _cache.popitem(last=False)
            _cache[cache_key] = (time.time(), result)
            return result
        except Exception:
            continue

    return JSONResponse(
        status_code=503,
        content={"available": False, "source": "OpenStreetMap Overpass", "ways": [], "places": [], "reason": "Overpass mirrors unavailable."},
    )
