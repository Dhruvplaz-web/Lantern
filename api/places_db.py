"""
Read-only adapter for the curated pan-India SQLite places database (data/lantern_places.sqlite).

Safety & honesty rules:
- Opens strictly read-only (`?mode=ro`); never mutates the dataset.
- Returns only rows with `in_production = 1` AND `sources.licence_cleared = 1`.
  (Automatically excludes unverified-licence sources like `bprd_police_2019`.)
- Never presents `health_sub_center` as an emergency hospital.
- Never fabricates "24/7" opening hours when `opening_hours` is missing.
- Gracefully returns empty results if the SQLite file is absent (e.g. fresh cloud deploy).
"""

from __future__ import annotations

from contextlib import closing
from difflib import SequenceMatcher
import json
import math
import os
import re
import sqlite3
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Tuple

_REPO_ROOT = Path(__file__).resolve().parent.parent
_DEFAULT_DB_PATH = _REPO_ROOT / "data" / "lantern_places.sqlite"
_ENRICHED_DB_PATH = _REPO_ROOT / "data" / "enriched_havens.sqlite"

# Map curated DB categories -> SafeHavenType (strictly excluding health_sub_center and street_lamp)
_CATEGORY_MAP: Dict[str, Tuple[str, str]] = {
    "police": ("police", "Police Station"),
    "hospital": ("hospital", "Hospital"),
    "health_district_hospital": ("hospital", "District Hospital"),
    "health_community_health_centre": ("hospital", "Community Health Centre"),
    "health_taluk_hospital": ("hospital", "Taluk Hospital"),
    "pharmacy": ("pharmacy", "Pharmacy"),
    "bus_station": ("transit_hub", "Bus Station"),
    "railway_station": ("transit_hub", "Railway Station"),
    "metro_station": ("transit_hub", "Metro Station"),
    "fuel": ("commercial_refuge", "Fuel Station"),
}

_SOURCE_LABELS: Dict[str, str] = {
    "osm": "OpenStreetMap (ODbL)",
    "nic_health": "NIC Health Directory (GODL-India)",
    "overture": "Overture Maps 2026-12-16 (CDLA-Permissive-2.0)",
    "india_urban_rail_2026": "OpenStreetMap Urban Rail (ODbL)",
    "sbm_toilets_2026": "Swachh Bharat Mission (CC0 compilation)",
}

# Per-haven-type fetch quotas so police and hospitals are never crowded out by pharmacies/fuel
_TYPE_QUOTAS: Dict[str, int] = {
    "police": 20,
    "hospital": 20,
    "pharmacy": 15,
    "transit_hub": 10,
    "commercial_refuge": 10,
}


def resolve_places_db_path() -> Optional[Path]:
    raw = os.getenv("LANTERN_PLACES_DB", "").strip()
    if raw:
        candidate = Path(raw)
        return candidate if candidate.is_file() else None
    if _ENRICHED_DB_PATH.is_file():
        return _ENRICHED_DB_PATH
    if _DEFAULT_DB_PATH.is_file():
        return _DEFAULT_DB_PATH
    return None


def _is_enriched_schema(conn: sqlite3.Connection) -> bool:
    cols = {r[1] for r in conn.execute("PRAGMA table_info(places)").fetchall()}
    return "is_doubtful_hospital" in cols


def _connect_ro(path: Path) -> sqlite3.Connection:
    uri = f"file:{path.as_posix()}?mode=ro"
    conn = sqlite3.connect(uri, uri=True, timeout=3.0)
    conn.row_factory = sqlite3.Row
    return conn


def _haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6_371_000.0
    p1 = math.radians(lat1)
    p2 = math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def _supabase_rest_config() -> Optional[Tuple[str, str]]:
    url = os.getenv("SUPABASE_URL", "").strip().rstrip("/")
    key = os.getenv("SUPABASE_PUBLISHABLE_KEY", "").strip()
    if url.startswith("https://") and key:
        return url, key
    return None


def places_db_status() -> Dict[str, Any]:
    path = resolve_places_db_path()
    if path:
        try:
            with closing(_connect_ro(path)) as conn:
                if _is_enriched_schema(conn):
                    total = conn.execute(
                        "SELECT COUNT(*) FROM places WHERE is_doubtful_hospital = 0 AND COALESCE(licence, '') != ''"
                    ).fetchone()[0]
                else:
                    total = conn.execute(
                        """
                        SELECT COUNT(*) FROM places p
                        JOIN sources s ON s.source = p.source
                        WHERE p.in_production = 1 AND s.licence_cleared = 1
                        """
                    ).fetchone()[0]
            return {"connected": True, "backend": "sqlite", "path": str(path.name), "production_places": int(total)}
        except Exception as exc:
            return {"connected": False, "backend": "sqlite", "error": type(exc).__name__, "production_places": 0}

    sb = _supabase_rest_config()
    if sb:
        url, key = sb
        try:
            req = urllib.request.Request(
                f"{url}/rest/v1/places?select=id&limit=1",
                headers={"apikey": key, "Authorization": f"Bearer {key}", "Prefer": "count=exact"},
            )
            with urllib.request.urlopen(req, timeout=4.0) as resp:
                cr = resp.headers.get("Content-Range", "")
                total_str = cr.split("/")[-1] if "/" in cr else "0"
                total = int(total_str) if total_str.isdigit() else 0
            return {"connected": True, "backend": "supabase_rest", "path": None, "production_places": total}
        except Exception as exc:
            return {"connected": False, "backend": "supabase_rest", "error": type(exc).__name__, "production_places": 0}

    return {"connected": False, "backend": None, "path": None, "production_places": 0}


def _parse_tags(raw: Any) -> Dict[str, Any]:
    if not raw:
        return {}
    if isinstance(raw, dict):
        return raw
    try:
        parsed = json.loads(raw)
        return parsed if isinstance(parsed, dict) else {}
    except Exception:
        return {}


def _build_address(row: Any, tags: Dict[str, Any]) -> str:
    district = (row["district"] or "").strip()
    state = (row["state"] or "").strip()
    if district or state:
        return ", ".join(x for x in (district, state) if x)
    parts: List[str] = []
    for k in ("addr:street", "addr:suburb", "addr:city", "addr:district", "addr:state"):
        val = str(tags.get(k) or "").strip()
        if val and val.lower() not in {p.lower() for p in parts}:
            parts.append(val)
    return ", ".join(parts) if parts else "India"


# Word-boundary filters for noisy Overture Maps emergency POIs (never substring LIKE, so "Peth" stays safe)
_NON_EMERGENCY_POLICE_RE = re.compile(
    r"\b(?:stores?|shops?|uniforms?|tailors?|academy|ground|mess|museum|quarters?|colony|club|barracks?)\b",
    re.IGNORECASE,
)
_NON_EMERGENCY_HOSP_RE = re.compile(
    r"(?:[\u3000-\u9fff]|"
    r"\b(?:ayurved\w*|panchakarma|homeo\w*|homoeo\w*|unani|dental|tooth|teeth|optical|optician|"
    r"skin|hair|derma\w*|cosmetic|aesthetic|laser|physio\w*|endoscop\w*|patholog\w*|sonograph\w*|"
    r"diagnostic|ivf|fertility|piles|yoga|rehab|vet\w*|veterinary|animal|pet\s+clinic|pharmacy|"
    r"nature\s+health\w*|ailcare)\b)",
    re.IGNORECASE,
)


def _row_get(row: Any, key: str, default: Any = None) -> Any:
    if isinstance(row, dict):
        return row.get(key, default)
    try:
        return row[key]
    except (KeyError, IndexError):
        return default


_GENERIC_NAME_TOKENS = frozenset({
    "pmc", "pcmc", "bmc", "mcd", "govt", "government", "municipal", "district",
    "shri", "sri", "smt", "dr", "late", "the", "of", "and", "pune", "mumbai",
    "delhi", "police", "station", "chowki", "chowky", "hospital", "pharmacy",
    "medical", "store", "stores", "fuel", "petrol", "pump", "bus", "stop",
    "metro", "railway", "junction",
})


def _canonical_core_tokens(name: str) -> str:
    """Strips generic civic/category boilerplate so cross-source variants compare cleanly.
    Example: 'PMC Kamala Nehru Hospital' and 'KAMLA NEHRU HOSPITAL' -> 'kamalanehru' / 'kamlanehru'."""
    tokens = [t for t in re.sub(r"[^a-z0-9]+", " ", name.lower()).split() if t and t not in _GENERIC_NAME_TOKENS]
    return "".join(sorted(tokens)) if tokens else re.sub(r"[^a-z0-9]+", "", name.lower())


def _is_fuzzy_same_name(norm_a: str, core_a: str, norm_b: str, core_b: str) -> bool:
    if norm_a and norm_a == norm_b:
        return True
    if not core_a or not core_b:
        return False
    if core_a == core_b:
        return True
    if min(len(core_a), len(core_b)) >= 6:
        if SequenceMatcher(None, core_a, core_b).ratio() >= 0.88:
            return True
    return False


def _format_and_dedupe_rows(
    rows: Iterable[Any],
    lat: float,
    lon: float,
    radius_meters: int,
    haven_type: Optional[str],
    max_total: int,
) -> List[Dict[str, Any]]:
    buckets: Dict[str, List[Tuple[float, Dict[str, Any]]]] = {}
    # Per mapped_type: list of (lat, lon, norm_name, core_name, richness, bucket_idx)
    # Catches both exact duplicates and cross-source spelling/prefix variants within 150 m.
    seen_by_type: Dict[str, List[Tuple[float, float, str, str, Tuple[int, int, int, int, float], int]]] = {}
    for row in rows:
        rlat = float(row["lat"])
        rlon = float(row["lon"])
        dist = _haversine_m(lat, lon, rlat, rlon)
        if dist > radius_meters:
            continue
        mapped_info = _CATEGORY_MAP.get(row["category"])
        if not mapped_info:
            continue
        mapped_type, default_label = mapped_info
        tags = _parse_tags(_row_get(row, "tags"))
        raw_name = (row["name"] or "").strip()
        if row["source"] == "overture" and raw_name:
            if mapped_type == "police" and _NON_EMERGENCY_POLICE_RE.search(raw_name):
                continue
            if mapped_type == "hospital" and _NON_EMERGENCY_HOSP_RE.search(raw_name):
                continue
        if raw_name:
            name = raw_name
        else:
            fallback_hint = (
                str(tags.get("brand") or "").strip()
                or str(tags.get("operator") or "").strip()
                or str(tags.get("addr:street") or "").strip()
                or (row["district"] or "").strip()
                or str(tags.get("addr:city") or "").strip()
                or (row["state"] or "").strip()
                or "Nearby"
            )
            name = f"{fallback_hint} {default_label}" if fallback_hint in (str(tags.get("brand") or "").strip(),) else f"{default_label} ({fallback_hint})"

        hours = (row["opening_hours"] or "").strip() or str(tags.get("opening_hours") or "").strip()
        is_247 = hours == "24/7"
        raw_phone = (
            (row["phone"] or "").strip()
            or str(tags.get("contact:phone") or "").strip()
            or str(tags.get("contact:mobile") or "").strip()
            or str(tags.get("phone") or "").strip()
        )
        phone = raw_phone or ("112" if mapped_type == "police" else "")
        area = _build_address(row, tags)
        src_label = _SOURCE_LABELS.get(row["source"], row["source"])
        src_date = _row_get(row, "source_date")
        if src_date:
            src_label = f"{src_label} · {src_date}"

        facilities: List[str] = []
        if str(tags.get("emergency") or "").strip().lower() == "yes":
            facilities.append("Emergency dept (OSM)")
        wc = str(tags.get("wheelchair") or "").strip().lower()
        if wc == "yes":
            facilities.append("Wheelchair accessible")
        elif wc == "limited":
            facilities.append("Partial wheelchair access")
        coord_shared = bool(_row_get(row, "coord_shared", 0))
        if coord_shared:
            facilities.append("Approximate pin (shared coord)")
        if row["source"] == "overture" and raw_phone:
            facilities.append("Phone unverified (Overture)")
        if _row_get(row, "emergency_flag", 0) and "Emergency dept (OSM)" not in facilities:
            facilities.append("Emergency dept (OSM)")

        haven: Dict[str, Any] = {
            "id": f"places_{row['id']}",
            "name": name,
            "type": mapped_type,
            "coordinates": [rlat, rlon],
            "address": area,
            "timing": "24/7 (OpenStreetMap)" if is_247 else (hours if hours else "Hours unknown"),
            "hoursConfidence": "verified_24_7" if is_247 else "unknown",
            "contact": phone,
            "verifiedBy": src_label,
            "source": "places_db",
            "distanceMeters": round(dist),
        }
        if facilities:
            haven["facilities"] = facilities
        if coord_shared:
            haven["coordShared"] = True

        richness = (
            1 if raw_phone else 0,
            1 if hours else 0,
            1 if area != "India" else 0,
            1 if row["source"] == "osm" else 0,
            -dist,
        )
        norm_name = re.sub(r"[^a-z0-9]+", "", name.lower())
        core_name = _canonical_core_tokens(name)
        bucket = buckets.setdefault(mapped_type, [])
        if norm_name:
            candidates = seen_by_type.setdefault(mapped_type, [])
            dup_pos = -1
            for ci, (slat, slon, snorm, score_key, srich, bidx) in enumerate(candidates):
                if _haversine_m(slat, slon, rlat, rlon) <= 150.0 and _is_fuzzy_same_name(snorm, score_key, norm_name, core_name):
                    dup_pos = ci
                    if richness > srich:
                        bucket[bidx] = (dist, haven)
                        candidates[ci] = (rlat, rlon, norm_name, core_name, richness, bidx)
                    break
            if dup_pos >= 0:
                continue
            candidates.append((rlat, rlon, norm_name, core_name, richness, len(bucket)))
        bucket.append((dist, haven))

    results: List[Dict[str, Any]] = []
    for htype, items in buckets.items():
        items.sort(key=lambda pair: pair[0])
        quota = max_total if haven_type else _TYPE_QUOTAS.get(htype, 10)
        results.extend(item for _, item in items[:quota])

    results.sort(key=lambda h: h["distanceMeters"])
    return results[:max_total]


def query_area_road_stats(lat: float, lon: float, radius_meters: int = 5000) -> Dict[str, Any]:
    """Reads real OSM road lighting & sidewalk coverage from `road_cells` (strictly read-only)."""
    raw = os.getenv("LANTERN_PLACES_DB", "").strip()
    candidates = [Path(raw)] if raw else [_DEFAULT_DB_PATH, _ENRICHED_DB_PATH]
    path = next((p for p in candidates if p.is_file()), None)
    if not path:
        return {"available": False, "source": None}

    lat_delta = radius_meters / 111_000.0
    lon_scale = max(0.2, math.cos(math.radians(lat)))
    lon_delta = radius_meters / (111_000.0 * lon_scale)
    min_lat, max_lat = lat - lat_delta, lat + lat_delta
    min_lon, max_lon = lon - lon_delta, lon + lon_delta

    # `cell` keys are formatted "lat.xx,lon.yy" (0.01 deg grid ~1.1 km).
    lo_key = f"{min_lat:.2f},"
    hi_key = f"{max_lat + 0.01:.2f},"
    try:
        with closing(_connect_ro(path)) as conn:
            has_tbl = conn.execute(
                "SELECT 1 FROM sqlite_master WHERE type='table' AND name='road_cells'"
            ).fetchone()
            if not has_tbl:
                return {"available": False, "source": None}
            rows = conn.execute(
                "SELECT cell, total_m, lit_yes_m, lit_no_m, sidewalk_m FROM road_cells WHERE cell >= ? AND cell <= ?",
                (lo_key, hi_key),
            ).fetchall()
    except Exception:
        return {"available": False, "source": None}

    total_m = lit_yes_m = lit_no_m = sidewalk_m = 0.0
    cells = 0
    for r in rows:
        try:
            clat_s, clon_s = str(r["cell"]).split(",", 1)
            clat, clon = float(clat_s), float(clon_s)
        except Exception:
            continue
        if min_lat <= clat <= max_lat and min_lon <= clon <= max_lon:
            if _haversine_m(lat, lon, clat, clon) <= radius_meters + 800.0:
                total_m += float(r["total_m"] or 0.0)
                lit_yes_m += float(r["lit_yes_m"] or 0.0)
                lit_no_m += float(r["lit_no_m"] or 0.0)
                sidewalk_m += float(r["sidewalk_m"] or 0.0)
                cells += 1

    lit_known_m = lit_yes_m + lit_no_m
    return {
        "available": cells > 0 and total_m > 0,
        "source": "OpenStreetMap (ODbL) via Lantern Places DB",
        "cells_sampled": cells,
        "radius_meters": int(radius_meters),
        "total_km": round(total_m / 1000.0, 2),
        "lit_yes_km": round(lit_yes_m / 1000.0, 2),
        "lit_no_km": round(lit_no_m / 1000.0, 2),
        "sidewalk_km": round(sidewalk_m / 1000.0, 2),
        "lit_known_pct": round((lit_known_m * 100.0) / total_m, 2) if total_m > 0 else 0.0,
        "sidewalk_pct": round((sidewalk_m * 100.0) / total_m, 2) if total_m > 0 else 0.0,
    }


def _query_supabase_rest(
    categories: List[str],
    min_lat: float,
    max_lat: float,
    min_lon: float,
    max_lon: float,
) -> List[Dict[str, Any]]:
    sb = _supabase_rest_config()
    if not sb:
        return []
    url, key = sb
    cat_list = ",".join(categories)
    params = [
        ("select", "id,source,category,name,lat,lon,district,state,opening_hours,phone,source_date"),
        ("category", f"in.({cat_list})"),
        ("lat", f"gte.{min_lat}"),
        ("lat", f"lte.{max_lat}"),
        ("lon", f"gte.{min_lon}"),
        ("lon", f"lte.{max_lon}"),
        ("limit", "800"),
    ]
    qs = urllib.parse.urlencode(params)
    req = urllib.request.Request(
        f"{url}/rest/v1/places?{qs}",
        headers={"apikey": key, "Authorization": f"Bearer {key}"},
    )
    try:
        with urllib.request.urlopen(req, timeout=5.0) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            return data if isinstance(data, list) else []
    except Exception:
        return []


def query_places_db_havens(
    lat: float,
    lon: float,
    radius_meters: int = 6500,
    haven_type: Optional[str] = None,
    max_total: int = 75,
) -> List[Dict[str, Any]]:
    categories = [
        cat for cat, (mapped_type, _) in _CATEGORY_MAP.items()
        if not haven_type or mapped_type == haven_type
    ]
    if not categories:
        return []

    lat_delta = radius_meters / 111_000.0
    lon_scale = max(0.2, math.cos(math.radians(lat)))
    lon_delta = radius_meters / (111_000.0 * lon_scale)
    min_lat, max_lat = lat - lat_delta, lat + lat_delta
    min_lon, max_lon = lon - lon_delta, lon + lon_delta

    path = resolve_places_db_path()
    if path:
        placeholders = ",".join("?" for _ in categories)
        params: List[Any] = [*categories, min_lat, max_lat, min_lon, max_lon]
        try:
            with closing(_connect_ro(path)) as conn:
                if _is_enriched_schema(conn):
                    sql = f"""
                        SELECT p.id, p.source, p.category, p.name, p.lat, p.lon,
                               p.district, p.state, p.opening_hours, p.phone, p.source_date,
                               p.tags_json AS tags, p.coord_shared, p.emergency_flag
                        FROM places p
                        WHERE p.is_doubtful_hospital = 0
                          AND COALESCE(p.licence, '') != ''
                          AND p.category IN ({placeholders})
                          AND p.lat BETWEEN ? AND ?
                          AND p.lon BETWEEN ? AND ?
                        ORDER BY CASE p.category
                          WHEN 'police' THEN 0
                          WHEN 'fire_station' THEN 1
                          WHEN 'hospital' THEN 2
                          WHEN 'health_district_hospital' THEN 2
                          WHEN 'health_taluk_hospital' THEN 2
                          WHEN 'pharmacy' THEN 3
                          WHEN 'fuel' THEN 4
                          ELSE 5
                        END
                        LIMIT 2500
                    """
                else:
                    sql = f"""
                        SELECT p.id, p.source, p.category, p.name, p.lat, p.lon,
                               p.district, p.state, p.opening_hours, p.phone, p.source_date,
                               p.tags, p.coord_shared
                        FROM places p
                        JOIN sources s ON s.source = p.source
                        WHERE p.in_production = 1
                          AND s.licence_cleared = 1
                          AND p.category IN ({placeholders})
                          AND p.lat BETWEEN ? AND ?
                          AND p.lon BETWEEN ? AND ?
                        LIMIT 800
                    """
                rows = conn.execute(sql, params).fetchall()
        except Exception:
            return []
        return _format_and_dedupe_rows(rows, lat, lon, radius_meters, haven_type, max_total)

    sb_rows = _query_supabase_rest(categories, min_lat, max_lat, min_lon, max_lon)
    return _format_and_dedupe_rows(sb_rows, lat, lon, radius_meters, haven_type, max_total)
