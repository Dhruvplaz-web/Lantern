#!/usr/bin/env python3
"""
Builds a separate, licence-clean, cross-source deduplicated staging database
`data/enriched_havens.sqlite` WITHOUT mutating `data/lantern_places.sqlite`.

Sources merged (all licence-cleared & attributed):
  1. `data/lantern_places.sqlite` (osm ODbL + nic_health GODL-India, in_production=1)
  2. `data/places_districts.csv` (datta07/INDIAN-SHAPEFILES, MIT — backfills blank district/state)
  3. `data/overture_pune_havens.parquet` (Overture 2026-12-16.0, CDLA-Permissive-2.0 / ODbL-check)
     - Enriches missing phone/website on existing matching OSM rows (<=150m & same category family)
     - Adds non-duplicate police, pharmacy, fuel, fire, transit, and filtered hospital rows
     - Flags dubious hospital names (individual doctors, dental/skin/laser clinics) as `is_doubtful_hospital=1`
  4. `data/india_public_toilets.parquet` (india-public-toilets-2026-12, CC0 compilation; excludes urinals)
  5. `data/india_urban_rail_stations.parquet` (india-urban-rail-2026-12, OSM 2026-11-17)

Usage:
  python scripts/build_enriched_havens.py
"""

from __future__ import annotations

import csv
import json
import math
import re
import sqlite3
import sys
import time
from collections import Counter
from contextlib import closing
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import duckdb

REPO_ROOT = Path(__file__).resolve().parent.parent
BASE_DB = REPO_ROOT / "data" / "lantern_places.sqlite"
DISTRICTS_CSV = REPO_ROOT / "data" / "places_districts.csv"
OVERTURE_PARQUET = REPO_ROOT / "data" / "overture_pune_havens.parquet"
TOILETS_PARQUET = REPO_ROOT / "data" / "india_public_toilets.parquet"
RAIL_PARQUET = REPO_ROOT / "data" / "india_urban_rail_stations.parquet"
OUT_DB = REPO_ROOT / "data" / "enriched_havens.sqlite"

OVERTURE_CAT_MAP = {
    "police_station": "police",
    "police_department": "police",
    "police": "police",
    "hospital": "hospital",
    "emergency_room": "hospital",
    "pharmacy": "pharmacy",
    "drugstore": "pharmacy",
    "gas_station": "fuel",
    "fuel_station": "fuel",
    "petrol_station": "fuel",
    "fire_station": "fire_station",
    "bus_station": "bus_station",
    "train_station": "railway_station",
    "subway_station": "metro_station",
    "metro_station": "metro_station",
}

DOUBTFUL_HOSPITAL_RE = re.compile(
    r"\b(clinic|clinics|polyclinic|dent|dental|dentist|orthodont|endodont|skin|hair|derma|dermatology|"
    r"cosmetic|trichology|laser|aesthetic|beauty|physiotherapy|physio|pathology|sonography|laboratory|"
    r"optician|optical|homeopathy|homeopathic|ayurved|ayurvedic|unani|ivf|fertility|dispensary|chemist|"
    r"medicals|nephrocare|nutrition|wellness|eye\s+care|eye\s+clinic|eye\s+hospital|eye\s+institute|"
    r"cardiac\s+clinic|kidney|joint\s+replacement|orthopaedic|orthopedic|fracture|ent\s+hospital|"
    r"ent\s+clinic|rehabilitation|specialist\s+surgeon|liver\s+transplant|piles)\b",
    re.I,
)
DR_ONLY_RE = re.compile(r"^dr\.?\s", re.I)


def is_doubtful_hospital(name: str) -> bool:
    low = (name or "").strip().lower()
    if not low:
        return True
    if "ruby hall clinic" in low:
        return False
    if DOUBTFUL_HOSPITAL_RE.search(low):
        if "general hospital" in low and not re.search(r"(dent|skin|hair|clinic|eye|laser)", low):
            return False
        return True
    if DR_ONLY_RE.search(low) and not re.search(r"(hospital|memorial|medical college|institute)", low):
        return True
    return False


def norm_name(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", (s or "").lower()).strip()


def token_set(s: str) -> set[str]:
    stop = {"the", "of", "and", "pune", "pcmc", "hospital", "police", "station", "chowki", "pharmacy", "medical", "clinic", "near", "road"}
    toks = {t for t in norm_name(s).split() if len(t) > 1 and t not in stop}
    return toks or set(norm_name(s).split())


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6_371_000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(min(1.0, math.sqrt(a)))


def valid_india_coord(lat: float, lon: float) -> bool:
    return math.isfinite(lat) and math.isfinite(lon) and 6.0 <= lat <= 38.0 and 68.0 <= lon <= 98.0


def sanitize_indian_phone(raw: str) -> str:
    """Rejects clearly corrupt non-Indian prefixes (e.g. Meta '+102026331150')."""
    s = (raw or "").strip()
    if not s:
        return ""
    digits = re.sub(r"\D", "", s)
    if s.startswith("+") and not s.startswith("+91"):
        return ""
    if len(digits) < 8 or len(digits) > 13:
        return ""
    return s


def names_match(a: str, b: str) -> bool:
    na, nb = norm_name(a), norm_name(b)
    if not na or not nb:
        return False
    if na == nb or na in nb or nb in na:
        return True
    ta, tb = token_set(a), token_set(b)
    if not ta or not tb:
        return False
    inter = len(ta & tb)
    union = len(ta | tb)
    return inter >= 1 and (inter / union) >= 0.5


def build() -> int:
    t0 = time.time()
    if not BASE_DB.is_file():
        print(f"Missing base DB: {BASE_DB}", file=sys.stderr)
        return 1

    # Load district backfill map
    district_map: Dict[str, Tuple[str, str]] = {}
    if DISTRICTS_CSV.is_file():
        with DISTRICTS_CSV.open("r", encoding="utf-8") as f:
            for row in csv.DictReader(f):
                if row.get("match_status") == "matched":
                    district_map[row["place_id"]] = (row.get("district", ""), row.get("state", ""))
    print(f"[build] Loaded {len(district_map)} district backfill mappings.")

    # Prepare staging output DB atomically via .tmp
    tmp_db = OUT_DB.with_suffix(".sqlite.tmp")
    if tmp_db.exists():
        tmp_db.unlink()

    stats = Counter()
    with closing(sqlite3.connect(str(tmp_db))) as out:
        out.execute("PRAGMA journal_mode=WAL;")
        out.execute(
            """
            CREATE TABLE places (
                id TEXT PRIMARY KEY,
                source TEXT NOT NULL,
                source_ids TEXT NOT NULL,
                licence TEXT NOT NULL,
                source_date TEXT,
                category TEXT NOT NULL,
                name TEXT,
                name_hi TEXT,
                phone TEXT,
                website TEXT,
                opening_hours TEXT,
                hours_confidence TEXT NOT NULL DEFAULT 'unknown',
                lat REAL NOT NULL,
                lon REAL NOT NULL,
                district TEXT,
                state TEXT,
                coord_shared INTEGER NOT NULL DEFAULT 0,
                confidence REAL,
                is_doubtful_hospital INTEGER NOT NULL DEFAULT 0,
                emergency_flag INTEGER NOT NULL DEFAULT 0,
                tags_json TEXT
            )
            """
        )

        # 1. Load cleared base rows from read-only lantern_places.sqlite
        grid: Dict[Tuple[str, int, int], List[dict]] = {}
        base_rows: List[dict] = []
        base_uri = f"file:{BASE_DB.as_posix()}?mode=ro"
        with closing(sqlite3.connect(base_uri, uri=True)) as src:
            src.row_factory = sqlite3.Row
            q = """
                SELECT p.id, p.source, s.licence, p.source_date, p.category, p.name, p.phone,
                       p.opening_hours, p.lat, p.lon, p.district, p.state, p.coord_shared, p.tags
                FROM places p
                JOIN sources s ON s.source = p.source
                WHERE p.in_production = 1 AND s.licence_cleared = 1
            """
            for r in src.execute(q):
                lat, lon = float(r["lat"]), float(r["lon"])
                if not valid_india_coord(lat, lon):
                    stats["rejected_bounds_base"] += 1
                    continue
                pid = str(r["id"])
                district = (r["district"] or "").strip()
                state = (r["state"] or "").strip()
                if (not district or not state) and pid in district_map:
                    md, ms = district_map[pid]
                    district = district or md
                    state = state or ms
                    stats["districts_backfilled"] += 1
                tags_raw = r["tags"] or ""
                phone = (r["phone"] or "").strip()
                hours = (r["opening_hours"] or "").strip()
                emergency_flag = 0
                website = ""
                if tags_raw.startswith("{"):
                    try:
                        tdict = json.loads(tags_raw)
                        if not phone:
                            phone = str(tdict.get("contact:phone") or tdict.get("contact:mobile") or "").strip()
                        if not website:
                            website = str(tdict.get("website") or tdict.get("contact:website") or "").strip()
                        if str(tdict.get("emergency") or "").lower() == "yes":
                            emergency_flag = 1
                    except Exception:
                        pass
                cat = str(r["category"])
                name = (r["name"] or "").strip()
                hours_conf = "verified_24_7" if ("24/7" in hours.lower() or "24 hours" in hours.lower()) else "unknown"
                rec = {
                    "id": pid,
                    "source": str(r["source"]),
                    "source_ids": [pid],
                    "licence": str(r["licence"] or ""),
                    "source_date": str(r["source_date"] or ""),
                    "category": cat,
                    "name": name,
                    "name_hi": "",
                    "phone": phone,
                    "website": website,
                    "opening_hours": hours,
                    "hours_confidence": hours_conf,
                    "lat": lat,
                    "lon": lon,
                    "district": district,
                    "state": state,
                    "coord_shared": int(r["coord_shared"] or 0),
                    "confidence": None,
                    "is_doubtful_hospital": 1 if (cat == "hospital" and is_doubtful_hospital(name)) else 0,
                    "emergency_flag": emergency_flag,
                    "tags_json": tags_raw,
                }
                base_rows.append(rec)
                key = (cat, int(lat * 500), int(lon * 500))
                grid.setdefault(key, []).append(rec)
                stats["base_kept"] += 1

        def find_match(cat: str, name: str, lat: float, lon: float, max_m: float = 150.0, ignore_name: bool = False) -> Optional[dict]:
            gy, gx = int(lat * 500), int(lon * 500)
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    for cand in grid.get((cat, gy + dy, gx + dx), ()):
                        if haversine_m(lat, lon, cand["lat"], cand["lon"]) <= max_m:
                            if ignore_name or names_match(name, cand["name"]):
                                return cand
            return None

        # 2. Merge Overture 2026-12-16.0 Pune sample (enriching phones/websites + adding non-duplicates)
        con = duckdb.connect()
        if OVERTURE_PARQUET.is_file():
            ov_rows = con.execute(
                f"""
                SELECT source_id, name, category, phones, websites, confidence,
                       upstream_dataset, upstream_license, upstream_updated,
                       lat, lon, source_date
                FROM read_parquet('{OVERTURE_PARQUET.as_posix()}')
                """
            ).fetchall()
            for (sid, name, raw_cat, phones, websites, conf, u_ds, u_lic, u_upd, lat, lon, sdate) in ov_rows:
                lat, lon = float(lat), float(lon)
                if not valid_india_coord(lat, lon):
                    stats["rejected_bounds_overture"] += 1
                    continue
                cat = OVERTURE_CAT_MAP.get(raw_cat)
                if not cat:
                    continue
                name = (name or "").strip()
                raw_phone = phones[0].strip() if phones else ""
                phone = sanitize_indian_phone(raw_phone)
                if raw_phone and not phone:
                    stats["overture_bad_phone_rejected"] += 1
                website = websites[0].strip() if websites else ""
                m = find_match(cat, name, lat, lon, 150.0)
                if m is not None:
                    # Enrich missing fields without overwriting curated data
                    if sid not in m["source_ids"]:
                        m["source_ids"].append(f"overture:{sid}")
                    if phone and not m["phone"]:
                        m["phone"] = phone
                        stats["overture_phone_enriched"] += 1
                    if website and not m["website"]:
                        m["website"] = website
                        stats["overture_website_enriched"] += 1
                    if name and not m["name"]:
                        m["name"] = name
                        stats["overture_name_enriched"] += 1
                    stats["overture_dedup_merged"] += 1
                else:
                    doubtful = 1 if (cat == "hospital" and is_doubtful_hospital(name)) else 0
                    rec = {
                        "id": f"overture:{sid}",
                        "source": "overture",
                        "source_ids": [f"overture:{sid}"],
                        "licence": f"{u_lic or 'CDLA-Permissive-2.0'} ({u_ds or 'Overture'})",
                        "source_date": str(sdate or "2026-12-16.0"),
                        "category": cat,
                        "name": name,
                        "name_hi": "",
                        "phone": phone,
                        "website": website,
                        "opening_hours": "",
                        "hours_confidence": "unknown",
                        "lat": lat,
                        "lon": lon,
                        "district": "Pune",
                        "state": "MAHARASHTRA",
                        "coord_shared": 0,
                        "confidence": float(conf) if conf is not None else None,
                        "is_doubtful_hospital": doubtful,
                        "emergency_flag": 0,
                        "tags_json": json.dumps({"upstream_dataset": u_ds, "upstream_updated": u_upd}),
                    }
                    base_rows.append(rec)
                    grid.setdefault((cat, int(lat * 500), int(lon * 500)), []).append(rec)
                    stats["overture_added_new"] += 1
                    if doubtful:
                        stats["overture_flagged_doubtful_hosp"] += 1

        # 3. Merge CC0 Public & Community Toilets (exclude urinals)
        con.execute("INSTALL spatial; LOAD spatial;")
        if TOILETS_PARQUET.is_file():
            t_rows = con.execute(
                f"""
                SELECT objectid, type, ulbnm, wardnm, distnm, map_state,
                       ST_Y(geometry) AS lat, ST_X(geometry) AS lon
                FROM read_parquet('{TOILETS_PARQUET.as_posix()}')
                WHERE type IN ('Public Toilet', 'Community Toilet')
                """
            ).fetchall()
            for oid, ttype, ulb, ward, dist, st, lat, lon in t_rows:
                if lat is None or lon is None:
                    continue
                lat, lon = float(lat), float(lon)
                if not valid_india_coord(lat, lon):
                    stats["rejected_bounds_toilets"] += 1
                    continue
                nm = f"{ttype} ({(ward or ulb or '').strip()})".strip() if (ward or ulb) else ttype
                if find_match("toilets", nm, lat, lon, 75.0) is not None:
                    stats["toilets_dedup_merged"] += 1
                    continue
                rec = {
                    "id": f"sbm_toilet:{oid}",
                    "source": "sbm_toilets_2026",
                    "source_ids": [f"sbm_toilet:{oid}"],
                    "licence": "CC0 compilation (Indian Open Maps / DataMeet)",
                    "source_date": "2026-12-16",
                    "category": "toilets",
                    "name": nm,
                    "name_hi": "",
                    "phone": "",
                    "website": "",
                    "opening_hours": "",
                    "hours_confidence": "unknown",
                    "lat": lat,
                    "lon": lon,
                    "district": str(dist or "").strip(),
                    "state": str(st or "").strip(),
                    "coord_shared": 0,
                    "confidence": None,
                    "is_doubtful_hospital": 0,
                    "emergency_flag": 0,
                    "tags_json": json.dumps({"toilet_type": ttype, "ulb": ulb, "ward": ward}),
                }
                base_rows.append(rec)
                grid.setdefault(("toilets", int(lat * 500), int(lon * 500)), []).append(rec)
                stats["toilets_added_new"] += 1

        # 4. Merge Urban Rail / Metro Stations (OSM 2026-11-17)
        if RAIL_PARQUET.is_file():
            r_rows = con.execute(
                f"""
                SELECT station_key, name, name_hi, systems, wikidata, as_of,
                       ST_Y(geometry) AS lat, ST_X(geometry) AS lon
                FROM read_parquet('{RAIL_PARQUET.as_posix()}')
                """
            ).fetchall()
            for skey, nm, nm_hi, systems, wd, as_of, lat, lon in r_rows:
                if lat is None or lon is None:
                    continue
                lat, lon = float(lat), float(lon)
                if not valid_india_coord(lat, lon):
                    continue
                nm = str(nm or "").strip()
                # Metro station names frequently mix English and Devanagari across sources; dedup by 250 m proximity.
                m = find_match("metro_station", nm, lat, lon, 250.0, ignore_name=True)
                if m is not None:
                    if nm_hi and not m["name_hi"]:
                        m["name_hi"] = str(nm_hi)
                    stats["rail_dedup_merged"] += 1
                    continue
                rec = {
                    "id": f"urban_rail:{skey}",
                    "source": "india_urban_rail_2026",
                    "source_ids": [f"urban_rail:{skey}"],
                    "licence": "ODbL (OSM 2026-11-17 via india-geodata)",
                    "source_date": str(as_of or "2026-11-17"),
                    "category": "metro_station",
                    "name": nm,
                    "name_hi": str(nm_hi or ""),
                    "phone": "",
                    "website": "",
                    "opening_hours": "",
                    "hours_confidence": "unknown",
                    "lat": lat,
                    "lon": lon,
                    "district": "",
                    "state": "",
                    "coord_shared": 0,
                    "confidence": None,
                    "is_doubtful_hospital": 0,
                    "emergency_flag": 0,
                    "tags_json": json.dumps({"systems": systems, "wikidata": wd}),
                }
                base_rows.append(rec)
                grid.setdefault(("metro_station", int(lat * 500), int(lon * 500)), []).append(rec)
                stats["rail_added_new"] += 1
        con.close()

        # Write all rows & spatial index
        out.executemany(
            """
            INSERT INTO places (
                id, source, source_ids, licence, source_date, category, name, name_hi,
                phone, website, opening_hours, hours_confidence, lat, lon, district, state,
                coord_shared, confidence, is_doubtful_hospital, emergency_flag, tags_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            [
                (
                    r["id"], r["source"], json.dumps(r["source_ids"]), r["licence"], r["source_date"],
                    r["category"], r["name"], r["name_hi"], r["phone"], r["website"],
                    r["opening_hours"], r["hours_confidence"], r["lat"], r["lon"],
                    r["district"], r["state"], r["coord_shared"], r["confidence"],
                    r["is_doubtful_hospital"], r["emergency_flag"], r["tags_json"],
                )
                for r in base_rows
            ],
        )
        out.execute("CREATE INDEX idx_places_cat_lat_lon ON places (category, lat, lon);")
        out.execute("CREATE INDEX idx_places_lat_lon ON places (lat, lon);")
        out.execute("CREATE INDEX idx_places_district_state ON places (state, district);")
        out.commit()

        total_out = out.execute("SELECT COUNT(*) FROM places").fetchone()[0]
        pune_phones = out.execute(
            """
            SELECT category, COUNT(*),
                   SUM(CASE WHEN COALESCE(phone,'') != '' THEN 1 ELSE 0 END)
            FROM places
            WHERE lat BETWEEN 18.40 AND 18.75 AND lon BETWEEN 73.70 AND 74.00
            GROUP BY 1 ORDER BY 2 DESC LIMIT 12
            """
        ).fetchall()

    if OUT_DB.exists():
        OUT_DB.unlink()
    tmp_db.replace(OUT_DB)
    size_mb = OUT_DB.stat().st_size / (1024 * 1024)
    print(f"[build] DONE in {time.time()-t0:.1f}s -> {OUT_DB} ({size_mb:.1f} MB, {total_out} rows)")
    print("[build] Stats:", dict(stats))
    print("[build] Pune bbox (category, count, with_phone):")
    for row in pune_phones:
        print(" ", row)
    return 0


if __name__ == "__main__":
    raise SystemExit(build())
