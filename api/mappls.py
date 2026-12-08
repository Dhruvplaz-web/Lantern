"""
Mappls (MapmyIndia) Server-Side Auth & Proxy Router
- Reads credentials strictly from server-side .env / environment (never exposed to clients).
- Supports Static Key (MAPPLS_API_KEY via ?access_token=) and OAuth2 (MAPPLS_CLIENT_ID + MAPPLS_CLIENT_SECRET).
- Enforces India coordinate bounds, per-IP rate limiting, 80% global daily quota cutoff,
  6s upstream timeout, 2MB response cap, and distinct explicit error statuses.
"""

from __future__ import annotations

import asyncio
from collections import OrderedDict
import datetime
import math
import os
import re
import time
import urllib.parse
from typing import Any, Awaitable, Callable, Dict, List, Literal, Optional, Tuple

import httpx
from fastapi import APIRouter, HTTPException, Query, Request

# Load root .env once on import using setdefault so explicit process env / test patches win
_ENV_PATH = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".env"))
if os.path.exists(_ENV_PATH):
    try:
        with open(_ENV_PATH, "r", encoding="utf-8") as _f:
            for _line in _f:
                _s = _line.strip()
                if not _s or _s.startswith("#") or "=" not in _s:
                    continue
                _k, _v = _s.split("=", 1)
                os.environ.setdefault(_k.strip(), _v.strip())
    except OSError:
        pass

router = APIRouter(prefix="/api/mappls", tags=["mappls"])

# Official Mappls production base domains (verified Step 0)
MAPPLS_ROUTE_BASE = "https://route.mappls.com/route/direction"
MAPPLS_SEARCH_BASE = "https://search.mappls.com/search"
MAPPLS_OAUTH_TOKEN_URL = "https://outpost.mappls.com/api/security/oauth/token"

# Abuse & cost control limits
UPSTREAM_TIMEOUT_SEC = 6.0
MAX_RESPONSE_BYTES = 2 * 1024 * 1024  # 2 MB cap
PER_IP_WINDOW_SEC = 60.0
PER_IP_MAX_REQUESTS = 30
STATUS_CACHE_TTL_SEC = 60.0
ROUTE_CACHE_TTL_SEC = 90.0
NEARBY_CACHE_TTL_SEC = 120.0
AUTOSUGGEST_CACHE_TTL_SEC = 90.0
MAX_RAM_CACHE_ENTRIES = 256

CATEGORY_KEYWORDS = {
    "police": "police",
    "hospital": "hospital",
    "pharmacy": "pharmacy",
    "fuel": "petrol pump",
    "all": "police,hospital,pharmacy",
}

_ELOC_RE = re.compile(r"^[A-Za-z0-9]{6}$")

# Runtime in-memory state (strictly RAM-only, never persisted to disk; ToS-safe)
_ip_hits: Dict[str, List[float]] = {}
_quota_day: str = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d")
_quota_used: int = 0
_oauth_token: Optional[str] = None
_oauth_expires_at: float = 0.0
_status_cache: Optional[Dict[str, Any]] = None
_ram_cache: "OrderedDict[str, Tuple[float, Dict[str, Any]]]" = OrderedDict()
_inflight_tasks: Dict[str, asyncio.Task] = {}


def reset_state_for_tests() -> None:
    global _quota_used, _oauth_token, _oauth_expires_at, _status_cache, _quota_day
    _ip_hits.clear()
    _quota_day = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d")
    _quota_used = 0
    _oauth_token = None
    _oauth_expires_at = 0.0
    _status_cache = None
    _ram_cache.clear()
    _inflight_tasks.clear()


def _cache_key_locations(clean_locs: str) -> str:
    parts = []
    for p in clean_locs.split(";"):
        if _ELOC_RE.match(p):
            parts.append(p.upper())
        else:
            lon_s, lat_s = p.split(",")
            parts.append(f"{float(lon_s):.4f},{float(lat_s):.4f}")
    return ";".join(parts)


async def _cached_or_dedup(
    cache_key: str,
    ttl_sec: float,
    fetcher: Callable[[], Awaitable[Dict[str, Any]]],
    before_upstream: Optional[Callable[[], None]] = None,
) -> Dict[str, Any]:
    """
    ToS-safe RAM-only short-TTL cache + in-flight request coalescing.
    - Identical concurrent requests share a single upstream asyncio.Task (1 upstream call).
    - Subsequent sequential requests within ttl_sec hit RAM cache (0 upstream calls, 0 quota).
    - before_upstream (e.g. the per-IP rate limit) runs ONLY when a new upstream call is about to
      start, so cache hits and coalesced requests never count against a client's limit.
    - Never persisted to disk or database.
    """
    now = time.time()
    cached = _ram_cache.get(cache_key)
    if cached is not None:
        ts, payload = cached
        if (now - ts) < ttl_sec:
            _ram_cache.move_to_end(cache_key)
            return payload
        _ram_cache.pop(cache_key, None)

    existing = _inflight_tasks.get(cache_key)
    if existing is not None and not existing.done():
        return await asyncio.shield(existing)

    if before_upstream is not None:
        before_upstream()

    task: asyncio.Task = asyncio.create_task(fetcher())
    _inflight_tasks[cache_key] = task
    try:
        result = await asyncio.shield(task)
        _ram_cache[cache_key] = (time.time(), result)
        _ram_cache.move_to_end(cache_key)
        while len(_ram_cache) > MAX_RAM_CACHE_ENTRIES:
            _ram_cache.popitem(last=False)
        return result
    finally:
        if _inflight_tasks.get(cache_key) is task:
            _inflight_tasks.pop(cache_key, None)


def _set_quota_used_for_tests(count: int) -> None:
    global _quota_used, _quota_day
    _quota_day = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d")
    _quota_used = count


def _daily_quota_limit() -> int:
    try:
        val = int(os.getenv("MAPPLS_DAILY_QUOTA", "1000"))
        return max(10, val)
    except ValueError:
        return 1000


def _daily_quota_cutoff() -> int:
    return max(1, int(math.floor(_daily_quota_limit() * 0.80)))


def _roll_quota_day() -> None:
    global _quota_day, _quota_used
    today = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d")
    if today != _quota_day:
        _quota_day = today
        _quota_used = 0


def _check_per_ip_rate_limit(request: Request) -> None:
    now = time.time()
    ip = request.client.host if request.client else "unknown"
    hits = [t for t in _ip_hits.get(ip, []) if now - t < PER_IP_WINDOW_SEC]
    if len(hits) >= PER_IP_MAX_REQUESTS:
        raise HTTPException(
            status_code=429,
            detail="MAPPLS_CLIENT_RATE_LIMITED: Too many requests from this IP. Please retry shortly.",
        )
    hits.append(now)
    _ip_hits[ip] = hits


def _consume_daily_quota() -> None:
    global _quota_used
    _roll_quota_day()
    cutoff = _daily_quota_cutoff()
    if _quota_used >= cutoff:
        raise HTTPException(
            status_code=429,
            detail=f"MAPPLS_DAILY_QUOTA_CUTOFF: Daily safety cap reached ({_quota_used}/{_daily_quota_limit()}, 80% cutoff={cutoff}). Using OSRM fallback.",
        )
    _quota_used += 1


def _get_credentials_mode() -> Tuple[Optional[str], Optional[str], Optional[str]]:
    static_key = os.getenv("MAPPLS_API_KEY", "").strip()
    cid = os.getenv("MAPPLS_CLIENT_ID", "").strip()
    csec = os.getenv("MAPPLS_CLIENT_SECRET", "").strip()
    if static_key:
        return ("static", static_key, None)
    if cid and csec:
        return ("oauth", cid, csec)
    return (None, None, None)


async def _http_get(url: str, headers: Optional[Dict[str, str]] = None) -> httpx.Response:
    async with httpx.AsyncClient(timeout=UPSTREAM_TIMEOUT_SEC) as client:
        return await client.get(url, headers=headers or {"Accept": "application/json"})


async def _http_post(url: str, data: Dict[str, str]) -> httpx.Response:
    async with httpx.AsyncClient(timeout=UPSTREAM_TIMEOUT_SEC) as client:
        return await client.post(url, data=data, headers={"Accept": "application/json"})


async def _fetch_oauth_token(client_id: str, client_secret: str, force_refresh: bool = False) -> str:
    global _oauth_token, _oauth_expires_at
    now = time.time()
    if not force_refresh and _oauth_token and now < (_oauth_expires_at - 60.0):
        return _oauth_token
    try:
        resp = await _http_post(
            MAPPLS_OAUTH_TOKEN_URL,
            {
                "grant_type": "client_credentials",
                "client_id": client_id,
                "client_secret": client_secret,
            },
        )
    except httpx.TimeoutException:
        raise HTTPException(status_code=504, detail="MAPPLS_UPSTREAM_TIMEOUT: OAuth token request timed out.")
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail=f"MAPPLS_UPSTREAM_ERROR: OAuth transport error ({exc.__class__.__name__}).")

    if resp.status_code == 401:
        raise HTTPException(status_code=502, detail="MAPPLS_AUTH_REJECTED: Mappls OAuth credentials rejected (HTTP 401).")
    if resp.status_code == 403:
        raise HTTPException(status_code=502, detail="MAPPLS_ACCESS_FORBIDDEN: Mappls OAuth access forbidden (HTTP 403).")
    if resp.status_code == 429:
        raise HTTPException(status_code=429, detail="MAPPLS_UPSTREAM_RATE_LIMITED: Mappls OAuth rate-limited (HTTP 429).")
    if resp.status_code >= 500 or resp.status_code != 200:
        raise HTTPException(status_code=502, detail=f"MAPPLS_UPSTREAM_ERROR: OAuth returned HTTP {resp.status_code}.")

    payload = resp.json()
    tok = payload.get("access_token")
    if not tok:
        raise HTTPException(status_code=502, detail="MAPPLS_UPSTREAM_ERROR: OAuth response missing access_token.")
    expires_in = float(payload.get("expires_in", 3600))
    _oauth_token = tok
    _oauth_expires_at = now + max(120.0, expires_in)
    return tok


async def _mappls_get_json(base_url: str, params: Dict[str, str]) -> Dict[str, Any]:
    mode, cred_a, cred_b = _get_credentials_mode()
    if not mode or not cred_a:
        raise HTTPException(
            status_code=503,
            detail="MAPPLS_CREDENTIALS_MISSING: Server-side MAPPLS_API_KEY (or OAuth client credentials) not configured in .env.",
        )

    _consume_daily_quota()

    async def _attempt(force_oauth_refresh: bool = False) -> httpx.Response:
        q = dict(params)
        headers = {"Accept": "application/json", "User-Agent": "SurakshitPath-Backend/1.3"}
        if mode == "static":
            q["access_token"] = cred_a
        else:
            token = await _fetch_oauth_token(cred_a, cred_b or "", force_refresh=force_oauth_refresh)
            headers["Authorization"] = f"Bearer {token}"
        full_url = f"{base_url}?{urllib.parse.urlencode(q)}"
        return await _http_get(full_url, headers=headers)

    try:
        resp = await _attempt(force_oauth_refresh=False)
        if resp.status_code == 401 and mode == "oauth":
            # Refresh OAuth token once on 401
            resp = await _attempt(force_oauth_refresh=True)
    except httpx.TimeoutException:
        raise HTTPException(status_code=504, detail="MAPPLS_UPSTREAM_TIMEOUT: Mappls API request timed out.")
    except HTTPException:
        raise
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail=f"MAPPLS_UPSTREAM_ERROR: Network error contacting Mappls ({exc.__class__.__name__}).")

    if resp.status_code == 401:
        raise HTTPException(status_code=502, detail="MAPPLS_AUTH_REJECTED: Upstream rejected Mappls credentials (HTTP 401).")
    if resp.status_code == 403:
        raise HTTPException(status_code=502, detail="MAPPLS_ACCESS_FORBIDDEN: Mappls API access forbidden for this asset (HTTP 403).")
    if resp.status_code == 429:
        raise HTTPException(status_code=429, detail="MAPPLS_UPSTREAM_RATE_LIMITED: Mappls upstream rate limit exceeded (HTTP 429).")
    if resp.status_code >= 500:
        raise HTTPException(status_code=502, detail=f"MAPPLS_UPSTREAM_ERROR: Mappls upstream server error (HTTP {resp.status_code}).")
    if resp.status_code != 200:
        raise HTTPException(status_code=502, detail=f"MAPPLS_UPSTREAM_ERROR: Unexpected upstream status HTTP {resp.status_code}.")

    content = resp.content
    if len(content) > MAX_RESPONSE_BYTES:
        raise HTTPException(status_code=502, detail="MAPPLS_RESPONSE_TOO_LARGE: Upstream response exceeded 2MB safety cap.")

    try:
        return resp.json()
    except ValueError:
        raise HTTPException(status_code=502, detail="MAPPLS_UPSTREAM_ERROR: Upstream returned invalid JSON.")


def _validate_locations_param(locations: str) -> str:
    parts = [p.strip() for p in locations.split(";") if p.strip()]
    if len(parts) < 2 or len(parts) > 5:
        raise HTTPException(status_code=422, detail="locations must contain between 2 and 5 semicolon-separated waypoints.")
    cleaned: List[str] = []
    for part in parts:
        if _ELOC_RE.match(part):
            cleaned.append(part.upper())
            continue
        coords = part.split(",")
        if len(coords) != 2:
            raise HTTPException(status_code=422, detail=f"Invalid waypoint format '{part}'; expected 'lon,lat' or 6-char eLoc.")
        try:
            lon = float(coords[0])
            lat = float(coords[1])
        except ValueError:
            raise HTTPException(status_code=422, detail=f"Non-numeric waypoint coordinates '{part}'.")
        if not (math.isfinite(lat) and math.isfinite(lon)):
            raise HTTPException(status_code=422, detail="Waypoint coordinates must be finite numbers.")
        if not (6.0 <= lat <= 38.0 and 68.0 <= lon <= 98.0):
            raise HTTPException(status_code=422, detail=f"Waypoint [{lat}, {lon}] outside India bounds (lat 6..38, lon 68..98).")
        cleaned.append(f"{lon:.5f},{lat:.5f}")
    return ";".join(cleaned)


def _parse_mappls_steps(route: Dict[str, Any]) -> List[Dict[str, Any]]:
    legs = route.get("legs") or []
    if not legs:
        return []
    maneuvers: List[Dict[str, Any]] = []
    total_legs = len(legs)
    for leg_idx, leg in enumerate(legs):
        steps = leg.get("steps") if isinstance(leg, dict) else None
        if not isinstance(steps, list):
            continue
        is_final_leg = leg_idx == total_legs - 1
        for step in steps:
            man = step.get("maneuver") or {}
            loc = man.get("location")
            coords = [round(float(loc[1]), 5), round(float(loc[0]), 5)] if (isinstance(loc, list) and len(loc) >= 2) else [0.0, 0.0]
            road_name = (step.get("name") or "").strip() or "Unnamed Road"
            raw_type = man.get("type") or "turn"
            dist_m = round(float(step.get("distance") or 0))

            if raw_type == "arrive" and not is_final_leg:
                continue
            if raw_type == "depart" and leg_idx > 0 and dist_m == 0:
                continue

            m_type = "continue" if (raw_type == "depart" and leg_idx > 0) else raw_type
            maneuvers.append({
                "id": f"mappls_step_{len(maneuvers)}",
                "type": "depart" if m_type == "depart" else "arrive" if m_type == "arrive" else "turn",
                "modifier": man.get("modifier"),
                "instruction": man.get("instruction") or f"Proceed onto {road_name}",
                "roadName": road_name,
                "coordinates": coords,
                "distanceMeters": dist_m,
                "durationSeconds": round(float(step.get("duration") or 0)),
            })
    return maneuvers


@router.get("/status")
async def mappls_status() -> Dict[str, Any]:
    """
    Runs a cheap live Mappls verification call (cached 60s in RAM) so the frontend knows
    whether Mappls is genuinely available right now.
    """
    global _status_cache
    now = time.time()
    _roll_quota_day()
    limit = _daily_quota_limit()
    cutoff = _daily_quota_cutoff()

    if _status_cache and (now - _status_cache["checked_at"]) < STATUS_CACHE_TTL_SEC:
        return {
            **_status_cache,
            "quota_used_estimate": _quota_used,
            "quota_daily_limit": limit,
            "quota_cutoff": cutoff,
            "cache_entries": len(_ram_cache),
        }

    mode, cred_a, _ = _get_credentials_mode()
    if not mode or not cred_a:
        res = {
            "available": False,
            "reason": "MAPPLS_CREDENTIALS_MISSING",
            "quota_used_estimate": _quota_used,
            "quota_daily_limit": limit,
            "quota_cutoff": cutoff,
            "checked_at": now,
        }
        _status_cache = res
        return res

    if _quota_used >= cutoff:
        res = {
            "available": False,
            "reason": "MAPPLS_DAILY_QUOTA_CUTOFF",
            "quota_used_estimate": _quota_used,
            "quota_daily_limit": limit,
            "quota_cutoff": cutoff,
            "checked_at": now,
        }
        _status_cache = res
        return res

    try:
        data = await _mappls_get_json(f"{MAPPLS_SEARCH_BASE}/address/rev-geocode", {"lat": "28.6315", "lng": "77.2167"})
        ok = bool(data.get("results"))
        res = {
            "available": ok,
            "reason": "ok" if ok else "MAPPLS_EMPTY_STATUS_RESPONSE",
            "quota_used_estimate": _quota_used,
            "quota_daily_limit": limit,
            "quota_cutoff": cutoff,
            "checked_at": time.time(),
        }
    except HTTPException as exc:
        res = {
            "available": False,
            "reason": str(exc.detail),
            "quota_used_estimate": _quota_used,
            "quota_daily_limit": limit,
            "quota_cutoff": cutoff,
            "checked_at": time.time(),
        }

    _status_cache = res
    return res


@router.get("/route")
async def mappls_route(
    request: Request,
    locations: str = Query(..., min_length=5, max_length=250, description="Semicolon-separated lon,lat pairs or eLocs"),
    profile: Literal["driving", "walking", "biking"] = Query("driving"),
    resource: Literal["route_adv", "route_eta"] = Query("route_adv"),
    alternatives: bool = Query(True),
) -> Dict[str, Any]:
    """Proxies Mappls route_adv / route_eta with GeoJSON decoding, RAM-only short TTL cache, and in-flight dedup."""
    clean_locs = _validate_locations_param(locations)
    cache_key = f"route:{resource}:{profile}:{int(alternatives)}:{_cache_key_locations(clean_locs)}"

    async def _fetch_route() -> Dict[str, Any]:
        url = f"{MAPPLS_ROUTE_BASE}/{resource}/{profile}/{clean_locs}"
        data = await _mappls_get_json(
            url,
            {
                "steps": "true",
                "geometries": "geojson",
                "overview": "full",
                "alternatives": "true" if alternatives else "false",
            },
        )

        raw_routes = data.get("routes") or []
        if not raw_routes:
            raise HTTPException(status_code=502, detail="MAPPLS_NO_ROUTE_RETURNED: Upstream returned zero routes.")

        normalized: List[Dict[str, Any]] = []
        for r in raw_routes:
            geom = r.get("geometry") or {}
            raw_coords = geom.get("coordinates") if isinstance(geom, dict) else None
            if not isinstance(raw_coords, list) or len(raw_coords) < 2:
                continue
            # Mappls GeoJSON coordinates are [lon, lat]; convert strictly to [lat, lng]
            coords_lat_lng = [[round(float(c[1]), 5), round(float(c[0]), 5)] for c in raw_coords if len(c) >= 2]
            if len(coords_lat_lng) < 2:
                continue
            normalized.append({
                "coordinates": coords_lat_lng,
                "distanceMeters": round(float(r.get("distance") or 0)),
                "durationMinutes": max(1, round(float(r.get("duration") or 60) / 60.0)),
                "maneuvers": _parse_mappls_steps(r),
                "source": "mappls",
            })

        if not normalized:
            raise HTTPException(status_code=502, detail="MAPPLS_INVALID_GEOMETRY: Could not decode GeoJSON route coordinates.")

        primary = normalized[0]
        return {
            "source": "mappls",
            "attribution": "Powered by Mappls (MapmyIndia)",
            "coordinates": primary["coordinates"],
            "distanceMeters": primary["distanceMeters"],
            "durationMinutes": primary["durationMinutes"],
            "maneuvers": primary["maneuvers"],
            "routes": normalized,
        }

    return await _cached_or_dedup(cache_key, ROUTE_CACHE_TTL_SEC, _fetch_route, lambda: _check_per_ip_rate_limit(request))


@router.get("/nearby")
async def mappls_nearby(
    request: Request,
    lat: float = Query(..., ge=6.0, le=38.0, allow_inf_nan=False),
    lon: float = Query(..., ge=68.0, le=98.0, allow_inf_nan=False),
    category: Literal["police", "hospital", "pharmacy", "fuel", "all"] = Query("police"),
    radius: int = Query(2500, ge=100, le=10000),
) -> Dict[str, Any]:
    """
    Proxies Mappls Nearby Search.
    Honest hoursConfidence: Mappls Nearby does not return opening_hours on static-key plans, so
    police/hospital are marked 'likely' (Indian statutory 24h emergency services, unverified) and
    all others are marked 'unknown'. NEVER sets 'verified_24_7'. Never fabricates coordinates.
    """
    if not (math.isfinite(lat) and math.isfinite(lon)):
        raise HTTPException(status_code=422, detail="lat and lon must be finite numbers.")

    keywords = CATEGORY_KEYWORDS[category]
    cache_key = f"nearby:{category}:{round(radius, -2)}:{lat:.4f},{lon:.4f}"

    async def _fetch_nearby() -> Dict[str, Any]:
        data = await _mappls_get_json(
            f"{MAPPLS_SEARCH_BASE}/places/nearby/json",
            {
                "keywords": keywords,
                "refLocation": f"{lat:.5f},{lon:.5f}",
                "radius": str(radius),
            },
        )

        locs = data.get("suggestedLocations")
        if not isinstance(locs, list):
            raise HTTPException(status_code=502, detail="MAPPLS_INVALID_NEARBY_PAYLOAD: Missing suggestedLocations.")

        havens: List[Dict[str, Any]] = []
        for item in locs:
            eloc = item.get("eLoc")
            name = (item.get("placeName") or "").strip()
            if not name or not eloc:
                continue

            kws = [str(k).upper() for k in (item.get("keywords") or [])]
            low_name = name.lower()
            if category == "police" or any(k.startswith("POL") for k in kws) or "police" in low_name:
                h_type = "police"
            elif category == "hospital" or any(k.startswith("HSP") or k.startswith("MED") for k in kws) or "hospital" in low_name:
                h_type = "hospital"
            elif category == "pharmacy" or "pharm" in low_name or "chemist" in low_name or "medical" in low_name:
                h_type = "pharmacy"
            else:
                h_type = "supermart_247" if category == "fuel" else "commercial_refuge"

            # Coordinates ONLY if Mappls upstream actually supplied finite India coordinates
            raw_lat = item.get("latitude")
            raw_lon = item.get("longitude")
            coords: Optional[List[float]] = None
            if raw_lat is not None and raw_lon is not None:
                try:
                    f_lat, f_lon = float(raw_lat), float(raw_lon)
                    if math.isfinite(f_lat) and math.isfinite(f_lon) and 6.0 <= f_lat <= 38.0 and 68.0 <= f_lon <= 98.0:
                        coords = [round(f_lat, 5), round(f_lon, 5)]
                except (TypeError, ValueError):
                    coords = None

            # Never set verified_24_7 from Mappls Nearby alone
            hours_confidence = "likely" if h_type in ("police", "hospital") else "unknown"
            timing = "Hours unverified by Mappls (likely open)" if hours_confidence == "likely" else "Operating hours unknown"

            havens.append({
                "id": f"mappls_{eloc}",
                "eLoc": eloc,
                "name": name,
                "type": h_type,
                "address": (item.get("placeAddress") or "").strip() or "India",
                "distanceMeters": round(float(item.get("distance") or 0)),
                "coordinates": coords,
                "timing": timing,
                "hoursConfidence": hours_confidence,
                "is24x7": False,
                "source": "mappls",
                "verifiedBy": "Mappls (MapmyIndia) Nearby",
            })

        return {
            "source": "mappls",
            "attribution": "Powered by Mappls (MapmyIndia)",
            "count": len(havens),
            "havens": havens,
        }

    return await _cached_or_dedup(cache_key, NEARBY_CACHE_TTL_SEC, _fetch_nearby, lambda: _check_per_ip_rate_limit(request))


@router.get("/autosuggest")
async def mappls_autosuggest(
    request: Request,
    query: str = Query(..., min_length=2, max_length=120),
    lat: Optional[float] = Query(None, ge=6.0, le=38.0, allow_inf_nan=False),
    lon: Optional[float] = Query(None, ge=68.0, le=98.0, allow_inf_nan=False),
) -> Dict[str, Any]:
    """Proxies Mappls India Autosuggest with RAM-only short TTL cache and in-flight dedup."""
    clean_q = query.strip()
    params: Dict[str, str] = {"query": clean_q}
    loc_bucket = "none"
    if lat is not None and lon is not None:
        if not (math.isfinite(lat) and math.isfinite(lon)):
            raise HTTPException(status_code=422, detail="lat and lon must be finite numbers.")
        params["location"] = f"{lat:.5f},{lon:.5f}"
        loc_bucket = f"{lat:.2f},{lon:.2f}"

    cache_key = f"autosuggest:{clean_q.lower()}:{loc_bucket}"

    async def _fetch_autosuggest() -> Dict[str, Any]:
        data = await _mappls_get_json(f"{MAPPLS_SEARCH_BASE}/places/autosuggest/json", params)
        locs = data.get("suggestedLocations")
        if not isinstance(locs, list):
            raise HTTPException(status_code=502, detail="MAPPLS_INVALID_AUTOSUGGEST_PAYLOAD: Missing suggestedLocations.")

        suggestions: List[Dict[str, Any]] = []
        for item in locs[:10]:
            eloc = item.get("eLoc")
            name = (item.get("placeName") or "").strip()
            if not name or not eloc:
                continue
            coords = None
            if item.get("latitude") is not None and item.get("longitude") is not None:
                try:
                    f_lat, f_lon = float(item["latitude"]), float(item["longitude"])
                    if math.isfinite(f_lat) and math.isfinite(f_lon) and 6.0 <= f_lat <= 38.0 and 68.0 <= f_lon <= 98.0:
                        coords = [round(f_lat, 5), round(f_lon, 5)]
                except (TypeError, ValueError):
                    coords = None
            suggestions.append({
                "id": f"mappls_{eloc}",
                "eLoc": eloc,
                "name": name,
                "subtitle": (item.get("placeAddress") or "").strip() or "India",
                "coordinates": coords,
                "source": "mappls",
            })

        return {
            "source": "mappls",
            "attribution": "Powered by Mappls (MapmyIndia)",
            "count": len(suggestions),
            "suggestions": suggestions,
        }

    return await _cached_or_dedup(cache_key, AUTOSUGGEST_CACHE_TTL_SEC, _fetch_autosuggest, lambda: _check_per_ip_rate_limit(request))
