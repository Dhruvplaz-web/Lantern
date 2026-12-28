#!/usr/bin/env python3
"""Pan-India data build for Lantern (Stage 2 extended pipeline).

Usage:
    python scripts/data/fetch_india.py --gov
    python scripts/data/fetch_india.py --osm [--pbf path/to/file.osm.pbf]
    python scripts/data/fetch_india.py --alerts
    python scripts/data/fetch_india.py --report
    python scripts/data/fetch_india.py --spot-check
    python scripts/data/fetch_india.py --verify
    python scripts/data/fetch_india.py --all

Rules enforced:
- Raw files in data/raw/ are never altered after download.
- Sources with unclear/unspecified licence stay out of production_places (in_production = 0).
- Failures in alert feeds record status='unavailable' in import_runs (never 'no alerts').
- Safe reruns: per-source replacement inside transactions; every run logged in import_runs.
"""
from __future__ import annotations

import argparse
import collections
import datetime as dt
import hashlib
import json
import math
import os
import random
import re
import sqlite3
import sys
import time
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Tuple

RAW, DB, REP = "data/raw", "data/lantern_places.sqlite", "data/COVERAGE.md"
UA = {"User-Agent": "Lantern-data-build/1.0 (+https://github.com/Dhruvplaz-web/Lantern)"}
PBF = "https://download.geofabrik.de/asia/india-latest.osm.pbf"
POLICE = "https://raw.githubusercontent.com/yashveeeeeeer/india-geodata/HEAD/data/police/stations/INDIA_POLICE_STATIONS.geojson"
NIC = "https://raw.githubusercontent.com/planemad/india_health_facilities/6c00e9b8703b11373f3d95b4fb0547a8db1b00e5/map/public_health_facilities_nic.geojson"
SACHET_INDEX = "https://sachet.ndma.gov.in/cap_public_website/rss/rss_india.xml"
SACHET_JSON = "https://sachet.ndma.gov.in/cap_public_website/FetchAllAlertDetails"
SACHET_CAP_URL = "https://sachet.ndma.gov.in/cap_public_website/FetchXMLFile?identifier={ident}"
IMD_RSS = "https://cap-sources.s3.amazonaws.com/in-imd-en/rss.xml"
MAX_XML_BYTES = 512 * 1024
_FORBIDDEN_XML_RE = re.compile(rb"<!\s*(DOCTYPE|ENTITY)", re.IGNORECASE)

CITIES = {
    "Pune": (18.5204, 73.8567), "Delhi": (28.6315, 77.2167), "Mumbai": (19.076, 72.8777),
    "Bengaluru": (12.9716, 77.5946), "Chennai": (13.0827, 80.2707), "Kolkata": (22.5726, 88.3639),
    "Guwahati": (26.1445, 91.7362), "Jaipur": (26.9124, 75.7873), "Patna": (25.5941, 85.1376),
    "Kochi": (9.9312, 76.2673), "Leh": (34.1526, 77.5771), "Gadchiroli": (20.1809, 80.003),
}

# Official ISO 3166-2:IN codes & canonical names for all 28 states + 8 UTs.
CANONICAL_STATES: Dict[str, Tuple[str, str]] = {
    "ANDAMAN AND NICOBAR ISLANDS": ("IN-AN", "Andaman and Nicobar Islands"),
    "ANDHRA PRADESH": ("IN-AP", "Andhra Pradesh"),
    "ARUNACHAL PRADESH": ("IN-AR", "Arunachal Pradesh"),
    "ASSAM": ("IN-AS", "Assam"),
    "BIHAR": ("IN-BR", "Bihar"),
    "CHANDIGARH": ("IN-CH", "Chandigarh"),
    "CHHATTISGARH": ("IN-CG", "Chhattisgarh"),
    "DADRA AND NAGAR HAVELI AND DAMAN AND DIU": ("IN-DH", "Dadra and Nagar Haveli and Daman and Diu"),
    "DELHI": ("IN-DL", "Delhi"),
    "GOA": ("IN-GA", "Goa"),
    "GUJARAT": ("IN-GJ", "Gujarat"),
    "HARYANA": ("IN-HR", "Haryana"),
    "HIMACHAL PRADESH": ("IN-HP", "Himachal Pradesh"),
    "JAMMU AND KASHMIR": ("IN-JK", "Jammu and Kashmir"),
    "JHARKHAND": ("IN-JH", "Jharkhand"),
    "KARNATAKA": ("IN-KA", "Karnataka"),
    "KERALA": ("IN-KL", "Kerala"),
    "LADAKH": ("IN-LA", "Ladakh"),
    "LAKSHADWEEP": ("IN-LD", "Lakshadweep"),
    "MADHYA PRADESH": ("IN-MP", "Madhya Pradesh"),
    "MAHARASHTRA": ("IN-MH", "Maharashtra"),
    "MANIPUR": ("IN-MN", "Manipur"),
    "MEGHALAYA": ("IN-ML", "Meghalaya"),
    "MIZORAM": ("IN-MZ", "Mizoram"),
    "NAGALAND": ("IN-NL", "Nagaland"),
    "ODISHA": ("IN-OR", "Odisha"),
    "PUDUCHERRY": ("IN-PY", "Puducherry"),
    "PUNJAB": ("IN-PB", "Punjab"),
    "RAJASTHAN": ("IN-RJ", "Rajasthan"),
    "SIKKIM": ("IN-SK", "Sikkim"),
    "TAMIL NADU": ("IN-TN", "Tamil Nadu"),
    "TELANGANA": ("IN-TS", "Telangana"),
    "TRIPURA": ("IN-TR", "Tripura"),
    "UTTAR PRADESH": ("IN-UP", "Uttar Pradesh"),
    "UTTARAKHAND": ("IN-UK", "Uttarakhand"),
    "WEST BENGAL": ("IN-WB", "West Bengal"),
}

STATE_ALIASES: Dict[str, str] = {
    "A & N ISLANDS": "ANDAMAN AND NICOBAR ISLANDS",
    "A&N ISLANDS": "ANDAMAN AND NICOBAR ISLANDS",
    "ANDAMAN & NICOBAR": "ANDAMAN AND NICOBAR ISLANDS",
    "ANDAMAN & NICOBAR ISLANDS": "ANDAMAN AND NICOBAR ISLANDS",
    "ANDAMAN AND NICOBAR": "ANDAMAN AND NICOBAR ISLANDS",
    "CHATTISGARH": "CHHATTISGARH",
    "D & N HAVELI": "DADRA AND NAGAR HAVELI AND DAMAN AND DIU",
    "D&N HAVELI": "DADRA AND NAGAR HAVELI AND DAMAN AND DIU",
    "DADRA & NAGAR HAVELI": "DADRA AND NAGAR HAVELI AND DAMAN AND DIU",
    "DADAR & NAGAR HAVELI": "DADRA AND NAGAR HAVELI AND DAMAN AND DIU",
    "DADRA AND NAGAR HAVELI": "DADRA AND NAGAR HAVELI AND DAMAN AND DIU",
    "DAMAN & DIU": "DADRA AND NAGAR HAVELI AND DAMAN AND DIU",
    "DAMAN AND DIU": "DADRA AND NAGAR HAVELI AND DAMAN AND DIU",
    "DADRA & NAGAR HAVELI & DAMAN & DIU": "DADRA AND NAGAR HAVELI AND DAMAN AND DIU",
    "DAMAN & DIU AND DADRA & NAGAR HAVELI": "DADRA AND NAGAR HAVELI AND DAMAN AND DIU",
    "NCT OF DELHI": "DELHI",
    "NEW DELHI": "DELHI",
    "DELHI (NCT)": "DELHI",
    "JAMMU & KASHMIR": "JAMMU AND KASHMIR",
    "J&K": "JAMMU AND KASHMIR",
    "J & K": "JAMMU AND KASHMIR",
    "MAHARASTRA": "MAHARASHTRA",
    "ORISSA": "ODISHA",
    "PONDICHERRY": "PUDUCHERRY",
    "TAMILNADU": "TAMIL NADU",
    "TELENGANA": "TELANGANA",
    "UTTARANCHAL": "UTTARAKHAND",
    "UTTARPRADESH": "UTTAR PRADESH",
    "WESTBENGAL": "WEST BENGAL",
}


def normalize_state(raw: Optional[str]) -> Tuple[Optional[str], Optional[str]]:
    if not raw or not str(raw).strip():
        return None, None
    key = re.sub(r"[^A-Z& ]+", " ", str(raw).upper())
    key = re.sub(r"\s+", " ", key).strip()
    key = STATE_ALIASES.get(key, key)
    if key in CANONICAL_STATES:
        return CANONICAL_STATES[key]
    key_and = key.replace("&", "AND")
    key_and = re.sub(r"\s+", " ", key_and).strip()
    key_and = STATE_ALIASES.get(key_and, key_and)
    if key_and in CANONICAL_STATES:
        return CANONICAL_STATES[key_and]
    return "UNKNOWN", str(raw).strip()


def normalize_district(raw: Optional[str]) -> Optional[str]:
    if not raw or not str(raw).strip():
        return None
    cleaned = re.sub(r"\s+", " ", str(raw).strip())
    cleaned = re.sub(r"\b(district|distt?\.?)\b", "", cleaned, flags=re.IGNORECASE).strip(" ,-")
    return cleaned.title() if cleaned else None


def normalize_name(raw: Optional[str]) -> str:
    if not raw:
        return ""
    s = re.sub(r"[^a-z0-9 ]+", " ", str(raw).lower())
    stop = {"police", "station", "ps", "hospital", "phc", "chc", "sub", "center", "centre", "the", "of"}
    toks = [t for t in s.split() if t and t not in stop]
    return " ".join(toks)


def licence_is_cleared(licence: Optional[str]) -> int:
    if not licence:
        return 0
    low = licence.strip().lower()
    if any(bad in low for bad in ("unspecified", "unknown", "ask before", "restricted", "missing", "none")):
        return 0
    return 1


def now_iso() -> str:
    return dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat()


def download(url: str, path: str, tries: int = 6) -> str:
    """Resumable download. A finished file is kept untouched; delete it to refresh."""
    if os.path.exists(path):
        return path
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    part = path + ".part"
    for n in range(tries):
        have = os.path.getsize(part) if os.path.exists(part) else 0
        head = dict(UA, **({"Range": f"bytes={have}-"} if have else {}))
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=head), timeout=120) as r:
                mode = "ab" if have and r.status == 206 else "wb"
                size = r.headers.get("Content-Length")
                got = 0
                with open(part, mode) as f:
                    while chunk := r.read(1 << 20):
                        f.write(chunk)
                        got += len(chunk)
                if size and got < int(size):
                    raise IOError(f"incomplete ({got}/{size})")
            os.replace(part, path)
            return path
        except urllib.error.HTTPError as e:
            if e.code == 416 and os.path.exists(part):
                os.remove(part)
            elif e.code in (401, 403, 404):
                raise
            print("retry", n + 1, url, e)
        except Exception as e:
            print("retry", n + 1, url, e)
        time.sleep(min(60, 5 * 2 ** n))
    raise SystemExit(f"FAILED after {tries} tries: {url}")


def connect(db_path: str = DB) -> sqlite3.Connection:
    os.makedirs(os.path.dirname(db_path) or ".", exist_ok=True)
    db = sqlite3.connect(db_path)
    db.executescript("""
    CREATE TABLE IF NOT EXISTS places(
      id INTEGER PRIMARY KEY,
      source TEXT NOT NULL,
      source_id TEXT NOT NULL,
      category TEXT NOT NULL,
      name TEXT,
      lat REAL NOT NULL,
      lon REAL NOT NULL,
      state TEXT,
      state_code TEXT,
      district TEXT,
      opening_hours TEXT,
      phone TEXT,
      tags TEXT,
      source_date TEXT,
      in_production INTEGER NOT NULL DEFAULT 0,
      coord_shared INTEGER NOT NULL DEFAULT 0,
      dedup_group_id TEXT,
      UNIQUE(source, source_id, category)
    );
    CREATE INDEX IF NOT EXISTS places_cat ON places(category, lat, lon);
    CREATE INDEX IF NOT EXISTS places_source ON places(source);
    CREATE INDEX IF NOT EXISTS places_state ON places(state_code, category);

    CREATE TABLE IF NOT EXISTS place_sources(
      dedup_group_id TEXT NOT NULL,
      source TEXT NOT NULL,
      source_id TEXT NOT NULL,
      category TEXT NOT NULL,
      raw_name TEXT,
      raw_state TEXT,
      raw_district TEXT,
      lat REAL NOT NULL,
      lon REAL NOT NULL,
      conflict_flag INTEGER NOT NULL DEFAULT 0,
      conflict_note TEXT,
      PRIMARY KEY(source, source_id, category)
    );
    CREATE INDEX IF NOT EXISTS place_sources_grp ON place_sources(dedup_group_id);

    CREATE TABLE IF NOT EXISTS sources(
      source TEXT PRIMARY KEY,
      url TEXT,
      fetched_at TEXT,
      sha256 TEXT,
      licence TEXT,
      licence_cleared INTEGER NOT NULL DEFAULT 0,
      row_count INTEGER NOT NULL DEFAULT 0,
      rejected_count INTEGER NOT NULL DEFAULT 0,
      note TEXT
    );

    CREATE TABLE IF NOT EXISTS road_cells(
      cell TEXT PRIMARY KEY,
      total_m REAL,
      lit_yes_m REAL,
      lit_no_m REAL,
      sidewalk_m REAL
    );

    CREATE TABLE IF NOT EXISTS no_walk_ways(
      osm_id INTEGER PRIMARY KEY,
      reason TEXT,
      coords TEXT
    );

    CREATE TABLE IF NOT EXISTS alerts(
      identifier TEXT PRIMARY KEY,
      feed TEXT NOT NULL,
      sender TEXT,
      disaster_type TEXT,
      severity TEXT,
      msg_type TEXT,
      status TEXT,
      area_desc TEXT,
      effective_start TEXT,
      effective_end TEXT,
      expires TEXT,
      fetched_at TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      raw_path TEXT
    );

    CREATE TABLE IF NOT EXISTS import_runs(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run_at TEXT NOT NULL,
      step TEXT NOT NULL,
      status TEXT NOT NULL,
      rows_in INTEGER NOT NULL DEFAULT 0,
      rows_out INTEGER NOT NULL DEFAULT 0,
      rejected INTEGER NOT NULL DEFAULT 0,
      message TEXT
    );

    CREATE TABLE IF NOT EXISTS rejects(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run_id INTEGER,
      source TEXT NOT NULL,
      source_id TEXT,
      reason TEXT NOT NULL,
      raw_snippet TEXT
    );

    CREATE VIEW IF NOT EXISTS production_places AS
      SELECT * FROM places WHERE in_production = 1;
    """)
    # Safe migration for existing SQLite databases created before coord_shared existed
    cols = {r[1] for r in db.execute("PRAGMA table_info(places)").fetchall()}
    if "coord_shared" not in cols:
        db.execute("ALTER TABLE places ADD COLUMN coord_shared INTEGER NOT NULL DEFAULT 0")
    return db


def log_run(db: sqlite3.Connection, step: str, status: str, rows_in: int, rows_out: int, rejected: int, message: str) -> int:
    cur = db.execute(
        "INSERT INTO import_runs(run_at, step, status, rows_in, rows_out, rejected, message) VALUES(?,?,?,?,?,?,?)",
        (now_iso(), step, status, rows_in, rows_out, rejected, message[:1000]),
    )
    return int(cur.lastrowid)


def in_india(lat: float, lon: float) -> bool:
    return math.isfinite(lat) and math.isfinite(lon) and 6.0 <= lat <= 37.6 and 68.0 <= lon <= 97.5


def file_sha256(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while c := f.read(1 << 20):
            h.update(c)
    return h.hexdigest()


def record(
    db: sqlite3.Connection,
    source: str,
    url: str,
    path: str,
    licence: str,
    row_count: int,
    rejected_count: int,
    note: str,
) -> None:
    day = time.strftime("%Y-%m-%d", time.gmtime(os.path.getmtime(path)))
    cleared = licence_is_cleared(licence)
    db.execute(
        "INSERT OR REPLACE INTO sources(source,url,fetched_at,sha256,licence,licence_cleared,row_count,rejected_count,note) "
        "VALUES(?,?,?,?,?,?,?,?,?)",
        (source, url, day, file_sha256(path), licence, cleared, row_count, rejected_count, note),
    )


def metres(a: Tuple[float, float], b: Tuple[float, float]) -> float:
    x = math.radians(b[1] - a[1]) * math.cos(math.radians((a[0] + b[0]) / 2))
    y = math.radians(b[0] - a[0])
    return 6371000.0 * math.hypot(x, y)


def _cat_group(cat: str) -> str:
    if cat in ("hospital", "health_district_hospital", "health_taluk_hospital", "health_community_health_centre", "health_primary_health_centre", "health_sub_center"):
        return "health"
    return cat


def _names_match_strongly(norm_a: str, norm_b: str) -> bool:
    if not norm_a or not norm_b:
        return False
    if norm_a == norm_b:
        return True
    ta, tb = set(norm_a.split()), set(norm_b.split())
    if not ta or not tb:
        return False
    inter = len(ta & tb)
    return inter == min(len(ta), len(tb)) and inter / max(len(ta), len(tb)) >= 0.5


def deduplicate_places(db: sqlite3.Connection) -> Dict[str, Any]:
    """Safe dedup:
    - Marks coord_shared=1 whenever 2+ rows in the SAME source share ROUND(lat,5), ROUND(lon,5).
    - Same source: NEVER merges distinct names; only merges when source_id matches OR
      (strong name match AND distance <= 100 m).
    - Cross source: merges when (strong name match AND d <= 100 m) OR (d <= 25 m AND no name conflict).
    - Reports merge counts by canonical source pair ('a+b').
    """
    db.execute("DELETE FROM place_sources")
    rows = db.execute(
        "SELECT id, source, source_id, category, name, state, district, lat, lon, phone, opening_hours FROM places ORDER BY id"
    ).fetchall()

    # Pass 1: detect shared coordinates within the same source (5 decimal places ~1.1 m)
    src_coord_counts: Dict[Tuple[str, float, float], int] = collections.Counter()
    for _, source, _, _, _, _, _, lat, lon, _, _ in rows:
        src_coord_counts[(source, round(lat, 5), round(lon, 5))] += 1

    coord_updates: List[Tuple[int, int]] = []
    buckets: Dict[Tuple[str, int, int], List[Dict[str, Any]]] = collections.defaultdict(list)
    groups_created = 0
    merged = 0
    conflicts = 0
    by_pair: Dict[str, int] = collections.Counter()
    updates: List[Tuple[str, int]] = []
    ps_rows: List[Tuple[Any, ...]] = []

    for pid, source, sid, cat, name, state, dist, lat, lon, phone, hours in rows:
        is_shared = 1 if src_coord_counts[(source, round(lat, 5), round(lon, 5))] > 1 else 0
        coord_updates.append((is_shared, pid))

        grp = _cat_group(cat)
        bi, bj = int(round(lat * 1000)), int(round(lon * 1000))
        norm = normalize_name(name)
        matched = None
        conflict_flag = 0
        conflict_note = None

        for di in (-1, 0, 1):
            for dj in (-1, 0, 1):
                for existing in buckets.get((grp, bi + di, bj + dj), ()):
                    d = metres((lat, lon), (existing["lat"], existing["lon"]))
                    if d > 100.0:
                        continue
                    same_src = source == existing["source"]
                    strong_name = _names_match_strongly(norm, existing["norm"])
                    if same_src:
                        can_merge = (sid == existing["source_id"]) or strong_name
                    else:
                        no_name_conflict = (not norm or not existing["norm"]) or strong_name
                        can_merge = strong_name or (d <= 25.0 and no_name_conflict)

                    if can_merge:
                        matched = existing
                        pair_key = "+".join(sorted([source, existing["source"]]))
                        by_pair[pair_key] += 1
                        notes = []
                        if d > 20.0:
                            notes.append(f"coord_diff_{round(d)}m")
                        if name and existing["name"] and name.strip().lower() != existing["name"].strip().lower():
                            notes.append("name_diff")
                        if cat != existing["category"]:
                            notes.append(f"cat_diff:{existing['category']}/{cat}")
                        if notes:
                            conflict_flag = 1
                            conflict_note = ";".join(notes)
                            conflicts += 1
                        break
                if matched:
                    break
            if matched:
                break

        if matched is None:
            gid = f"{grp}:{source}:{sid}"
            groups_created += 1
            buckets[(grp, bi, bj)].append({
                "gid": gid, "source": source, "source_id": sid,
                "lat": lat, "lon": lon, "norm": norm, "name": name, "category": cat,
            })
        else:
            gid = matched["gid"]
            merged += 1

        updates.append((gid, pid))
        ps_rows.append((gid, source, sid, cat, name, state, dist, lat, lon, conflict_flag, conflict_note))

    db.executemany("UPDATE places SET coord_shared = ? WHERE id = ?", coord_updates)
    db.executemany("UPDATE places SET dedup_group_id = ? WHERE id = ?", updates)
    db.executemany(
        "INSERT OR REPLACE INTO place_sources(dedup_group_id,source,source_id,category,raw_name,raw_state,raw_district,lat,lon,conflict_flag,conflict_note) "
        "VALUES(?,?,?,?,?,?,?,?,?,?,?)",
        ps_rows,
    )
    return {
        "total": len(rows),
        "groups": groups_created,
        "merged": merged,
        "conflicts": conflicts,
        "coord_shared_rows": sum(c for c, _ in coord_updates),
        "by_source_pair": dict(by_pair),
    }


def _point_in_ring(lat: float, lon: float, ring: List[List[float]]) -> bool:
    inside = False
    n = len(ring)
    j = n - 1
    for i in range(n):
        xi, yi = ring[i][0], ring[i][1]
        xj, yj = ring[j][0], ring[j][1]
        intersects = ((yi > lat) != (yj > lat)) and (lon < (xj - xi) * (lat - yi) / ((yj - yi) or 1e-12) + xi)
        if intersects:
            inside = not inside
        j = i
    return inside


def _feature_contains(lat: float, lon: float, geom: Dict[str, Any]) -> bool:
    gtype = geom.get("type")
    coords = geom.get("coordinates") or []
    if gtype == "Polygon":
        if not coords or not _point_in_ring(lat, lon, coords[0]):
            return False
        return not any(_point_in_ring(lat, lon, hole) for hole in coords[1:])
    if gtype == "MultiPolygon":
        for poly in coords:
            if poly and _point_in_ring(lat, lon, poly[0]) and not any(_point_in_ring(lat, lon, hole) for hole in poly[1:]):
                return True
    return False


def load_boundaries(path: str) -> List[Dict[str, Any]]:
    data = json.load(open(path, encoding="utf-8"))
    feats = data.get("features") or []
    prepared: List[Dict[str, Any]] = []
    for f in feats:
        geom = f.get("geometry") or {}
        if geom.get("type") not in ("Polygon", "MultiPolygon"):
            continue
        prepared.append({"properties": f.get("properties") or {}, "geometry": geom})
    return prepared


def lookup_boundary(lat: float, lon: float, features: List[Dict[str, Any]]) -> Tuple[Optional[str], Optional[str], Optional[str]]:
    for f in features:
        if _feature_contains(lat, lon, f["geometry"]):
            p = f["properties"]
            raw_state = p.get("state") or p.get("ST_NM") or p.get("state_name") or p.get("NAME_1")
            raw_dist = p.get("district") or p.get("DISTRICT") or p.get("dtname") or p.get("NAME_2")
            scode, sname = normalize_state(raw_state)
            return scode, sname, normalize_district(raw_dist)
    return None, None, None


def gov(db: sqlite3.Connection) -> None:
    specs = [
        ("bprd_police_2019", POLICE, lambda p: "police", "Unspecified - ask before publishing", "Data dated 2019"),
        ("nic_health", NIC, lambda p: "health_" + str(p.get("layer") or "unknown").strip().lower(), "GODL-India", "Source date undocumented"),
    ]
    for source, url, cat_of, licence, note in specs:
        path = download(url, f"{RAW}/{source}.geojson")
        raw_features = json.load(open(path, encoding="utf-8")).get("features", [])
        cleared = licence_is_cleared(licence)
        run_id = log_run(db, f"gov:{source}", "running", len(raw_features), 0, 0, "started")
        rows = []
        rejects = []
        for i, f in enumerate(raw_features):
            p = f.get("properties") or {}
            g = f.get("geometry") or {}
            coords = g.get("coordinates")
            try:
                lon, lat = float(coords[0]), float(coords[1])
            except Exception:
                rejects.append((run_id, source, str(i), "invalid_coordinates", json.dumps(coords)[:200]))
                continue
            if not in_india(lat, lon):
                rejects.append((run_id, source, str(i), "outside_india", f"{lat},{lon}"))
                continue
            raw_state = p.get("state") or p.get("state_name") or p.get("stname")
            raw_dist = p.get("district") or p.get("dist") or p.get("district_name")
            scode, sname = normalize_state(raw_state)
            dname = normalize_district(raw_dist)
            name = p.get("name") or p.get("ps") or p.get("fac_name")
            rows.append((
                source, str(i), cat_of(p), name, lat, lon, sname, scode, dname,
                None, None, json.dumps(p, ensure_ascii=False), note, cleared,
            ))

        db.execute("DELETE FROM places WHERE source = ?", (source,))
        db.execute("DELETE FROM rejects WHERE source = ?", (source,))
        db.executemany(
            "INSERT INTO places(source,source_id,category,name,lat,lon,state,state_code,district,opening_hours,phone,tags,source_date,in_production) "
            "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            rows,
        )
        if rejects:
            db.executemany(
                "INSERT INTO rejects(run_id,source,source_id,reason,raw_snippet) VALUES(?,?,?,?,?)",
                rejects,
            )
        record(db, source, url, path, licence, len(rows), len(rejects), f"{note}; rows {len(rows)}; rejected {len(rejects)}")
        db.execute(
            "UPDATE import_runs SET status='ok', rows_out=?, rejected=?, message=? WHERE id=?",
            (len(rows), len(rejects), f"cleared={cleared}", run_id),
        )
        db.commit()
        print(f"{source}: rows={len(rows)} rejected={len(rejects)} in_production={cleared}")

    stats = deduplicate_places(db)
    quarantined = enforce_quality_gates(db)
    db.commit()
    print(f"dedup: {stats}")
    print(f"quality_quarantined: {quarantined}")


def category(t: Dict[str, str]) -> Optional[str]:
    a = t.get("amenity")
    if a in ("police", "hospital", "clinic", "pharmacy", "fire_station", "fuel", "toilets", "atm", "bus_station"):
        return a
    if t.get("healthcare") == "pharmacy":
        return "pharmacy"
    if t.get("railway") in ("station", "halt"):
        return "railway_station"
    if t.get("station") == "subway":
        return "metro_station"
    if t.get("highway") == "street_lamp":
        return "street_lamp"
    if t.get("emergency") == "phone":
        return "emergency_phone"
    return None


def osm(db: sqlite3.Connection, path: Optional[str], boundaries_path: Optional[str] = None) -> None:
    import osmium
    if not path:
        path = download(PBF, f"{RAW}/india-latest.osm.pbf")
        want = urllib.request.urlopen(urllib.request.Request(PBF + ".md5", headers=UA), timeout=60).read().split()[0].decode()
        h = hashlib.md5()
        with open(path, "rb") as f:
            while c := f.read(1 << 20):
                h.update(c)
        if h.hexdigest() != want:
            raise SystemExit("MD5 mismatch: delete data/raw/india-latest.osm.pbf and rerun")
    boundaries = load_boundaries(boundaries_path) if boundaries_path else []
    run_id = log_run(db, "osm", "running", 0, 0, 0, f"{path} boundaries={boundaries_path or 'none'}")
    db.executescript("DELETE FROM places WHERE source='osm'; DELETE FROM rejects WHERE source='osm'; DELETE FROM no_walk_ways; DELETE FROM road_cells;")
    cells: Dict[str, List[float]] = collections.defaultdict(lambda: [0.0, 0.0, 0.0, 0.0])
    counts = {"rows": 0, "rej": 0}

    def add(kind: str, oid: int, t: Dict[str, str], lat: float, lon: float) -> None:
        c = category(t)
        if not c:
            return
        if not in_india(lat, lon):
            counts["rej"] += 1
            db.execute("INSERT INTO rejects(run_id,source,source_id,reason,raw_snippet) VALUES(?,?,?,?,?)", (run_id, "osm", f"{kind}/{oid}", "outside_india", f"{lat},{lon}"))
            return
        scode, sname, dname = lookup_boundary(lat, lon, boundaries) if boundaries else (None, None, None)
        db.execute(
            "INSERT OR IGNORE INTO places(source,source_id,category,name,lat,lon,state,state_code,district,opening_hours,phone,tags,source_date,in_production) "
            "VALUES('osm',?,?,?,?,?,?,?,?,?,?,?,?,1)",
            (f"{kind}/{oid}", c, t.get("name"), lat, lon, sname, scode, dname, t.get("opening_hours"), t.get("phone") or t.get("contact:phone"), json.dumps(t, ensure_ascii=False), time.strftime("%Y-%m-%d", time.gmtime(os.path.getmtime(path)))),
        )
        counts["rows"] += 1

    class H(osmium.SimpleHandler):
        def node(self, n):
            if len(n.tags):
                add("node", n.id, {k.k: k.v for k in n.tags}, n.location.lat, n.location.lon)

        def way(self, w):
            if not len(w.tags):
                return
            t = {k.k: k.v for k in w.tags}
            pts = [(n.location.lat, n.location.lon) for n in w.nodes if n.location.valid()]
            if not pts:
                return
            add("way", w.id, t, sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts))
            hw = t.get("highway")
            if not hw:
                return
            foot = t.get("foot")
            why = (
                "foot=no" if foot == "no" else
                f"highway={hw}" if hw in ("motorway", "motorway_link", "busway") and foot not in ("yes", "designated") else
                f"access={t['access']}" if t.get("access") in ("no", "private") and foot not in ("yes", "designated", "permissive") else None
            )
            if why:
                db.execute("INSERT OR IGNORE INTO no_walk_ways VALUES(?,?,?)", (w.id, why, json.dumps(pts)))
            for a, b in zip(pts, pts[1:]):
                d = metres(a, b)
                cell = cells[f"{(a[0] + b[0]) / 2:.2f},{(a[1] + b[1]) / 2:.2f}"]
                cell[0] += d
                if t.get("lit") in ("yes", "24/7", "automatic"):
                    cell[1] += d
                elif t.get("lit") == "no":
                    cell[2] += d
                if t.get("sidewalk") in ("both", "left", "right", "yes"):
                    cell[3] += d

    H().apply_file(path, locations=True, idx="sparse_file_array," + RAW + "/nodes.idx")
    db.executemany("INSERT INTO road_cells VALUES(?,?,?,?,?)", [(k, *v) for k, v in cells.items()])
    record(db, "osm", PBF, path, "ODbL-1.0: credit OpenStreetMap contributors", counts["rows"], counts["rej"], "Geofabrik India extract")
    db.execute("UPDATE import_runs SET status='ok', rows_in=?, rows_out=?, rejected=?, message='osm_done' WHERE id=?", (counts["rows"] + counts["rej"], counts["rows"], counts["rej"], run_id))
    stats = deduplicate_places(db)
    quarantined = enforce_quality_gates(db)
    db.commit()
    if os.path.exists(RAW + "/nodes.idx"):
        os.remove(RAW + "/nodes.idx")
    print("osm:", counts, "dedup:", stats, "quarantined:", quarantined)


def _safe_parse_xml(xml_bytes: bytes) -> ET.Element:
    if len(xml_bytes) > MAX_XML_BYTES:
        raise ValueError("XML exceeds 512 KB cap")
    if _FORBIDDEN_XML_RE.search(xml_bytes):
        raise ValueError("Rejected unsafe XML (DOCTYPE/ENTITY)")
    return ET.fromstring(xml_bytes)


def normalize_alert_id(raw: Any) -> str:
    """Unify JSON (1798442822354036) and CAP XML (IN-1798442822354036_36) into one canonical ID."""
    s = str(raw or "").strip()
    if s.startswith("sachet:"):
        s = s[len("sachet:"):]
    if s.startswith("IN-"):
        s = s[3:]
    if "_" in s:
        s = s.split("_", 1)[0]
    return f"sachet:{s}" if s else "sachet:unknown"


def is_alert_expired(raw: Optional[str]) -> bool:
    """Parse ISO-8601 and SACHET IST strings ('Mon Dec 28 21:05:00 IST 2026')."""
    if not raw or not str(raw).strip():
        return False
    text = str(raw).strip()
    exp_dt: Optional[dt.datetime] = None
    try:
        exp_dt = dt.datetime.fromisoformat(text.replace("Z", "+00:00"))
    except Exception:
        m = re.match(r"^[A-Za-z]{3}\s+([A-Za-z]{3}\s+\d{1,2}\s+\d{2}:\d{2}:\d{2})\s+IST\s+(\d{4})$", text)
        if m:
            try:
                naive = dt.datetime.strptime(f"{m.group(1)} {m.group(2)}", "%b %d %H:%M:%S %Y")
                exp_dt = naive.replace(tzinfo=dt.timezone(dt.timedelta(hours=5, minutes=30)))
            except Exception:
                return False
    if exp_dt is None:
        return False
    if exp_dt.tzinfo is None:
        exp_dt = exp_dt.replace(tzinfo=dt.timezone.utc)
    return exp_dt < dt.datetime.now(dt.timezone.utc)


def deactivate_unseen_alerts(db: sqlite3.Connection, feed: str, seen_ids: set[str]) -> int:
    """Deactivate alerts from `feed` that disappeared from the latest successful live fetch."""
    if not seen_ids:
        cur = db.execute("UPDATE alerts SET active=0 WHERE feed=? AND active=1", (feed,))
        return cur.rowcount
    placeholders = ",".join("?" for _ in seen_ids)
    cur = db.execute(
        f"UPDATE alerts SET active=0 WHERE feed=? AND active=1 AND identifier NOT IN ({placeholders})",
        [feed, *seen_ids],
    )
    return cur.rowcount


def parse_cap_xml(xml_bytes: bytes, raw_path: Optional[str] = None) -> Dict[str, Any]:
    """Parse namespaced CAP 1.2 <cap:alert> XML handling Alert/Update/Cancel & expires."""
    root = _safe_parse_xml(xml_bytes)
    ns = {"cap": "urn:oasis:names:tc:emergency:cap:1.2"}

    def find_text(parent: ET.Element, tag: str) -> Optional[str]:
        el = parent.find(f"cap:{tag}", ns)
        if el is None:
            el = parent.find(tag)
        if el is None:
            el = parent.find(f".//{{urn:oasis:names:tc:emergency:cap:1.2}}{tag}")
        return el.text.strip() if el is not None and el.text else None

    ident = find_text(root, "identifier")
    if not ident:
        raise ValueError("CAP XML missing identifier")
    msg_type = find_text(root, "msgType") or "Alert"
    info = root.find("cap:info", ns)
    if info is None:
        info = root.find("info")
    if info is None:
        info = root
    area_el = info.find("cap:area", ns)
    if area_el is None:
        area_el = info.find("area")
    expires = find_text(info, "expires")
    is_expired = is_alert_expired(expires)
    active = 0 if (msg_type.lower() == "cancel" or is_expired) else 1
    return {
        "identifier": normalize_alert_id(ident),
        "feed": "sachet_cap_xml",
        "sender": find_text(root, "sender"),
        "disaster_type": find_text(info, "event") or find_text(info, "headline"),
        "severity": find_text(info, "severity"),
        "msg_type": msg_type,
        "status": find_text(root, "status") or "Actual",
        "area_desc": find_text(area_el, "areaDesc") if area_el is not None else None,
        "effective_start": find_text(info, "effective"),
        "effective_end": expires,
        "expires": expires,
        "fetched_at": now_iso(),
        "active": active,
        "raw_path": raw_path,
    }


def _upsert_alert(db: sqlite3.Connection, row: Dict[str, Any]) -> None:
    db.execute(
        "INSERT OR REPLACE INTO alerts(identifier,feed,sender,disaster_type,severity,msg_type,status,area_desc,effective_start,effective_end,expires,fetched_at,active,raw_path) "
        "VALUES(:identifier,:feed,:sender,:disaster_type,:severity,:msg_type,:status,:area_desc,:effective_start,:effective_end,:expires,:fetched_at,:active,:raw_path)",
        row,
    )


def alerts(db: sqlite3.Connection, rate_limit_sec: float = 0.12) -> None:
    os.makedirs(f"{RAW}/alerts", exist_ok=True)
    # Remove any legacy un-normalized IDs so unified IDs stay clean
    db.execute("DELETE FROM alerts WHERE identifier LIKE 'IN-%'")
    total_saved = 0
    failures = 0

    # 1. NDMA SACHET FetchAllAlertDetails JSON (machine-readable bulk list)
    seen_sachet: set[str] = set()
    try:
        jpath = f"{RAW}/alerts/sachet_all_alerts.json"
        with urllib.request.urlopen(urllib.request.Request(SACHET_JSON, headers=dict(UA, Accept="application/json")), timeout=30) as r:
            body = r.read()
        open(jpath, "wb").write(body)
        items = json.loads(body.decode("utf-8"))
        if not isinstance(items, list):
            raise ValueError("FetchAllAlertDetails did not return JSON array")
        parsed = 0
        for it in items:
            raw_id = str(it.get("identifier") or "").strip()
            if not raw_id:
                continue
            uid = normalize_alert_id(raw_id)
            seen_sachet.add(uid)
            msg_type = str(it.get("msg_type") or "Alert")
            exp_raw = it.get("effective_end_time") or it.get("expires")
            active = 0 if (msg_type.lower() == "cancel" or is_alert_expired(exp_raw)) else 1
            _upsert_alert(db, {
                "identifier": uid,
                "feed": "sachet",
                "sender": it.get("alert_source") or "NDMA SACHET",
                "disaster_type": it.get("disaster_type") or it.get("warning_message"),
                "severity": it.get("severity"),
                "msg_type": msg_type,
                "status": it.get("status") or "Actual",
                "area_desc": it.get("area_description"),
                "effective_start": it.get("effective_start_time"),
                "effective_end": exp_raw,
                "expires": exp_raw,
                "fetched_at": now_iso(),
                "active": active,
                "raw_path": jpath,
            })
            parsed += 1
        record(db, "sachet_json", SACHET_JSON, jpath, "GoI public alert feed (NDMA SACHET)", parsed, 0, f"JSON alerts parsed: {parsed}")
        log_run(db, "alerts:sachet_json", "ok", len(items), parsed, 0, "live FetchAllAlertDetails")
        total_saved += parsed
        print(f"ALERT sachet_json: ok rows={parsed}")
    except Exception as e:
        failures += 1
        log_run(db, "alerts:sachet_json", "unavailable", 0, 0, 0, f"{type(e).__name__}: {e}")
        print(f"ALERT sachet_json: UNAVAILABLE ({e})")

    # 2. NDMA SACHET HTML index -> fetch EVERY indexed CAP 1.2 XML with polite rate limiting
    cap_ok = 0
    cap_fail = 0
    try:
        ipath = f"{RAW}/alerts/sachet_index.html"
        with urllib.request.urlopen(urllib.request.Request(SACHET_INDEX, headers=UA), timeout=30) as r:
            idx_body = r.read()
        open(ipath, "wb").write(idx_body)
        ids = list(dict.fromkeys(re.findall(r"FetchXMLFile\?identifier=([A-Za-z0-9._-]+)", idx_body.decode("utf-8", errors="ignore"))))
        for idx, ident in enumerate(ids):
            xurl = SACHET_CAP_URL.format(ident=ident)
            xpath = f"{RAW}/alerts/cap_{ident}.xml"
            try:
                if os.path.exists(xpath) and os.path.getsize(xpath) > 0:
                    xbody = open(xpath, "rb").read()
                else:
                    if idx > 0 and rate_limit_sec > 0:
                        time.sleep(rate_limit_sec)
                    with urllib.request.urlopen(urllib.request.Request(xurl, headers=dict(UA, Accept="text/xml,application/xml")), timeout=15) as xr:
                        xbody = xr.read()
                    open(xpath, "wb").write(xbody)
                rec = parse_cap_xml(xbody, raw_path=xpath)
                rec["feed"] = "sachet"
                seen_sachet.add(rec["identifier"])
                _upsert_alert(db, rec)
                cap_ok += 1
            except Exception:
                cap_fail += 1
        if seen_sachet:
            deact = deactivate_unseen_alerts(db, "sachet", seen_sachet)
        else:
            deact = 0
        record(db, "sachet_cap_xml", SACHET_INDEX, ipath, "GoI public alert feed (NDMA SACHET)", cap_ok, cap_fail, f"Index IDs={len(ids)}; CAP XML parsed={cap_ok}; failed={cap_fail}; deactivated={deact}")
        log_run(db, "alerts:sachet_cap_xml", "ok", len(ids), cap_ok, cap_fail, f"fetched {cap_ok}/{len(ids)} CAP XMLs; deactivated={deact}")
        total_saved += cap_ok
        print(f"ALERT sachet_cap_xml: ok index_ids={len(ids)} parsed={cap_ok} failed={cap_fail} deactivated={deact}")
    except Exception as e:
        failures += 1
        log_run(db, "alerts:sachet_cap_xml", "unavailable", 0, 0, 0, f"{type(e).__name__}: {e}")
        print(f"ALERT sachet_cap_xml: UNAVAILABLE ({e})")

    # 3. IMD CAP RSS 2.0 XML
    try:
        rpath = f"{RAW}/alerts/imd_rss.xml"
        with urllib.request.urlopen(urllib.request.Request(IMD_RSS, headers=dict(UA, Accept="application/rss+xml,text/xml")), timeout=30) as r:
            rbody = r.read()
        open(rpath, "wb").write(rbody)
        root = _safe_parse_xml(rbody)
        items = root.findall(".//item")
        seen_imd: set[str] = set()
        parsed = 0
        for it in items:
            guid = (it.findtext("guid") or it.findtext("link") or "").strip()
            title = (it.findtext("title") or "").strip()
            if not guid and not title:
                continue
            uid = f"imd:{guid or title[:60]}"
            seen_imd.add(uid)
            _upsert_alert(db, {
                "identifier": uid,
                "feed": "imd_rss",
                "sender": "IMD",
                "disaster_type": title,
                "severity": None,
                "msg_type": "Alert",
                "status": "Actual",
                "area_desc": (it.findtext("description") or "")[:300],
                "effective_start": it.findtext("pubDate"),
                "effective_end": None,
                "expires": None,
                "fetched_at": now_iso(),
                "active": 1,
                "raw_path": rpath,
            })
            parsed += 1
        deactivate_unseen_alerts(db, "imd_rss", seen_imd)
        record(db, "imd_rss", IMD_RSS, rpath, "GoI public alert feed (IMD)", parsed, 0, f"RSS items parsed: {parsed}")
        log_run(db, "alerts:imd_rss", "ok", len(items), parsed, 0, "live IMD RSS 2.0")
        total_saved += parsed
        print(f"ALERT imd_rss: ok items={len(items)} parsed={parsed}")
    except Exception as e:
        failures += 1
        log_run(db, "alerts:imd_rss", "unavailable", 0, 0, 0, f"{type(e).__name__}: {e}")
        print(f"ALERT imd_rss: UNAVAILABLE ({e})")

    if failures == 3:
        print("ALERT SUMMARY: unavailable (all feeds failed — never report 'no alerts')")
    else:
        print(f"ALERT SUMMARY: saved={total_saved} failed_feeds={failures}")
    db.commit()


def enforce_quality_gates(db: sqlite3.Connection, max_dup_ratio: float = 0.05) -> int:
    """Quarantine failing rows out of production_places (in_production = 0) instead of keeping them silently."""
    quarantined = 0
    # 1. Rows outside India bounds
    cur = db.execute("UPDATE places SET in_production=0 WHERE in_production=1 AND (lat < 6.0 OR lat > 37.6 OR lon < 68.0 OR lon > 97.5)")
    quarantined += cur.rowcount
    # 2. Rows whose source lacks cleared licence
    cur = db.execute(
        "UPDATE places SET in_production=0 WHERE in_production=1 AND source IN "
        "(SELECT source FROM sources WHERE licence_cleared=0)"
    )
    quarantined += cur.rowcount
    # 3. Rows with shared coordinates inside any source exceeding the duplicate-spike threshold
    for (src, total) in db.execute("SELECT source, COUNT(*) FROM places GROUP BY source").fetchall():
        shared_cnt = db.execute("SELECT COUNT(*) FROM places WHERE source=? AND coord_shared=1", (src,)).fetchone()[0]
        if total > 0 and (shared_cnt / total) > max_dup_ratio:
            cur = db.execute("UPDATE places SET in_production=0 WHERE source=? AND coord_shared=1 AND in_production=1", (src,))
            quarantined += cur.rowcount
    return quarantined


def run_quality_checks(db: sqlite3.Connection, max_dup_ratio: float = 0.05, max_drop_ratio: float = 0.20) -> List[str]:
    """Fail loudly on bad coordinates, missing licence, row drops, duplicate spikes, or states with 0 police."""
    errors: List[str] = []

    # 1. Coordinates outside India
    bad_coords = db.execute("SELECT COUNT(*) FROM places WHERE lat < 6.0 OR lat > 37.6 OR lon < 68.0 OR lon > 97.5").fetchone()[0]
    if bad_coords:
        errors.append(f"COORDS_OUTSIDE_INDIA: {bad_coords} rows")

    # 2. Missing / blank licence
    bad_lic = db.execute("SELECT source FROM sources WHERE licence IS NULL OR TRIM(licence) = ''").fetchall()
    if bad_lic:
        errors.append(f"MISSING_LICENCE: {[r[0] for r in bad_lic]}")

    # 3. Unlicensed source leaked into production_places
    leaked = db.execute(
        "SELECT DISTINCT p.source FROM production_places p LEFT JOIN sources s ON p.source = s.source "
        "WHERE COALESCE(s.licence_cleared, 0) = 0"
    ).fetchall()
    if leaked:
        errors.append(f"UNLICENSED_IN_PRODUCTION: {[r[0] for r in leaked]}")

    # 4. Large row drop vs previous 'ok' import_run for the same step
    steps = [r[0] for r in db.execute("SELECT DISTINCT step FROM import_runs WHERE status='ok' AND step LIKE 'gov:%'").fetchall()]
    for step in steps:
        hist = db.execute("SELECT rows_out FROM import_runs WHERE step=? AND status='ok' ORDER BY id DESC LIMIT 2", (step,)).fetchall()
        if len(hist) == 2 and hist[1][0] > 0:
            drop = (hist[1][0] - hist[0][0]) / hist[1][0]
            if drop > max_drop_ratio:
                errors.append(f"LARGE_ROW_DROP:{step} dropped {drop*100:.1f}% ({hist[1][0]} -> {hist[0][0]})")

    # 5. Duplicate spikes within a source (same lat, lon, category)
    for (src, total) in db.execute("SELECT source, COUNT(*) FROM places GROUP BY source").fetchall():
        distinct_loc = db.execute("SELECT COUNT(*) FROM (SELECT DISTINCT ROUND(lat,5), ROUND(lon,5), category FROM places WHERE source=?)", (src,)).fetchone()[0]
        dup_ratio = (total - distinct_loc) / max(1, total)
        if dup_ratio > max_dup_ratio:
            errors.append(f"DUPLICATE_SPIKE:{src} {total - distinct_loc}/{total} ({dup_ratio*100:.2f}% > {max_dup_ratio*100:.1f}%)")

    # 6. Major states with zero police (when police source loaded)
    has_police = db.execute("SELECT COUNT(*) FROM places WHERE category='police'").fetchone()[0]
    if has_police > 0:
        major_codes = ["IN-MH", "IN-DL", "IN-KA", "IN-TN", "IN-UP", "IN-WB", "IN-GJ", "IN-RJ", "IN-BR", "IN-KL", "IN-AS", "IN-TS"]
        present = {r[0] for r in db.execute("SELECT DISTINCT state_code FROM places WHERE category='police' AND state_code IS NOT NULL").fetchall()}
        missing = [c for c in major_codes if c not in present]
        if missing:
            errors.append(f"ZERO_POLICE_STATES: {missing}")

    return errors


def spot_check(db: sqlite3.Connection, n: int = 20, seed: int = 42) -> Dict[str, Any]:
    """Compare n random rows per downloaded gov source (spread across states) against raw GeoJSON."""
    rng = random.Random(seed)
    out: Dict[str, Any] = {}
    for source in ("bprd_police_2019", "nic_health"):
        raw_path = f"{RAW}/{source}.geojson"
        if not os.path.exists(raw_path):
            out[source] = {"status": "NOT_DOWNLOADED"}
            continue
        feats = json.load(open(raw_path, encoding="utf-8"))["features"]
        # Spread across states round-robin
        by_state: Dict[str, List[Tuple[Any, ...]]] = collections.defaultdict(list)
        for r in db.execute("SELECT source_id, name, lat, lon, state, state_code, category FROM places WHERE source=?", (source,)):
            by_state[r[5] or "UNKNOWN"].append(r)
        picked: List[Tuple[Any, ...]] = []
        keys = sorted(by_state.keys())
        rng.shuffle(keys)
        for k in keys:
            rng.shuffle(by_state[k])
        idx = 0
        while len(picked) < n and idx < 10:
            for k in keys:
                if idx < len(by_state[k]) and len(picked) < n:
                    picked.append(by_state[k][idx])
            idx += 1

        mismatches = 0
        samples = []
        for sid, name, lat, lon, state, scode, cat in picked:
            f = feats[int(sid)]
            g = f["geometry"]["coordinates"]
            raw_lon, raw_lat = float(g[0]), float(g[1])
            ok = abs(raw_lat - lat) < 1e-6 and abs(raw_lon - lon) < 1e-6
            if not ok:
                mismatches += 1
            samples.append({
                "source_id": sid, "state_code": scode, "category": cat,
                "name": name, "lat": round(lat, 5), "lon": round(lon, 5), "match_raw": ok,
            })
        out[source] = {"checked": len(picked), "mismatches": mismatches, "states_covered": len({s["state_code"] for s in samples}), "samples": samples}
    return out


def report(db: sqlite3.Connection) -> None:
    out = ["# Data coverage", "", "Counts are what was mapped, not what exists. Zero means unknown.", "", "## Sources"]
    for s, url, d, sha, l, cleared, rc, rej, n in db.execute("SELECT source,url,fetched_at,sha256,licence,licence_cleared,row_count,rejected_count,note FROM sources ORDER BY source"):
        prod_tag = "IN PROD" if cleared else "EXCLUDED FROM PROD (licence blocker)"
        out.append(f"- `{s}`: fetched {d}; rows `{rc}`; rejected `{rej}`; licence: `{l}` [{prod_tag}]; sha256: `{(sha or '')[:16]}`; {n}")

    out += ["", "## Totals", "| Source | Category | In Prod | Rows |", "|---|---|---|---|"]
    for a, b, p, c in db.execute("SELECT source, category, in_production, COUNT(*) FROM places GROUP BY 1,2,3 ORDER BY 1,4 DESC"):
        out.append(f"| {a} | {b} | {'yes' if p else 'no'} | {c} |")

    # Alerts summary
    out += ["", "## Alerts (latest fetch status)"]
    for step, status, rout, msg, run_at in db.execute(
        "SELECT step, status, rows_out, message, run_at FROM import_runs WHERE step LIKE 'alerts:%' ORDER BY id DESC LIMIT 6"
    ):
        out.append(f"- `{step}` ({run_at}): **{status}** (rows={rout}) — {msg}")
    a_tot = db.execute("SELECT COUNT(*) FROM alerts").fetchone()[0]
    a_act = db.execute("SELECT COUNT(*) FROM alerts WHERE active=1").fetchone()[0]
    out.append(f"- Unified `alerts` table: total `{a_tot}`, active `{a_act}`, inactive/expired/cancelled `{a_tot - a_act}`")

    # State counts (top + bottom)
    out += ["", "## Police & Health Counts by State Code", "| State Code | State | Police (staging) | Dist Hosp | Taluk Hosp | CHC | PHC | Sub-centre |", "|---|---|---:|---:|---:|---:|---:|---:|"]
    sc_rows = db.execute("SELECT DISTINCT state_code, state FROM places WHERE state_code IS NOT NULL ORDER BY state_code").fetchall()
    seen_codes = {}
    for code, st in sc_rows:
        if code not in seen_codes:
            seen_codes[code] = st
    for code in sorted(seen_codes):
        counts = dict(db.execute("SELECT category, COUNT(*) FROM places WHERE state_code=? GROUP BY category", (code,)).fetchall())
        out.append(
            f"| {code} | {seen_codes[code]} | {counts.get('police',0)} | {counts.get('health_district_hospital',0)} | "
            f"{counts.get('health_taluk_hospital',0)} | {counts.get('health_community_health_centre',0)} | "
            f"{counts.get('health_primary_health_centre',0)} | {counts.get('health_sub_center',0)} |"
        )

    # Deduplication & Rejects
    tot_ps = db.execute("SELECT COUNT(*) FROM place_sources").fetchone()[0]
    tot_grp = db.execute("SELECT COUNT(DISTINCT dedup_group_id) FROM place_sources").fetchone()[0]
    tot_conf = db.execute("SELECT COUNT(*) FROM place_sources WHERE conflict_flag=1").fetchone()[0]
    tot_rej = db.execute("SELECT COUNT(*) FROM rejects").fetchone()[0]
    tot_shared = db.execute("SELECT COUNT(*) FROM places WHERE coord_shared=1").fetchone()[0]
    tot_prod = db.execute("SELECT COUNT(*) FROM production_places").fetchone()[0]
    out += [
        "", "## Deduplication, Shared Coordinates & Rejects",
        f"- Total `place_sources`: `{tot_ps}` | Unique dedup groups: `{tot_grp}` | Flagged conflicts: `{tot_conf}`",
        f"- Rows with `coord_shared=1`: `{tot_shared}` | `production_places` rows: `{tot_prod}` | Total rejected rows: `{tot_rej}`",
    ]
    # Merges by source pair
    pair_counts: Dict[str, int] = collections.Counter()
    for (gid,) in db.execute("SELECT dedup_group_id FROM place_sources GROUP BY dedup_group_id HAVING COUNT(*)>1").fetchall():
        srcs = [r[0] for r in db.execute("SELECT source FROM place_sources WHERE dedup_group_id=? ORDER BY source", (gid,)).fetchall()]
        for i in range(1, len(srcs)):
            pair_counts["+".join(sorted([srcs[0], srcs[i]]))] += 1
    if pair_counts:
        out.append("- Merges by source pair: " + ", ".join(f"`{k}`={v}" for k, v in sorted(pair_counts.items())))

    # Within 3 km of test points
    cats = ["police", "hospital", "pharmacy", "health_district_hospital", "street_lamp"]
    out += ["", "## Within 3 km of test points", "| Place | " + " | ".join(cats) + " | roads with lit tag |", "|" + "---|" * (len(cats) + 2)]
    for name, (la, lo) in CITIES.items():
        dla, dlo = 0.027, 0.027 / math.cos(math.radians(la))
        row = []
        for c in cats:
            q = db.execute("SELECT lat,lon FROM places WHERE category=? AND lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?", (c, la - dla, la + dla, lo - dlo, lo + dlo))
            row.append(str(sum(metres((la, lo), p) <= 3000 for p in q)))
        tot = lit = 0.0
        for cell, t, y, n, _ in db.execute("SELECT * FROM road_cells"):
            a, b = map(float, cell.split(","))
            if abs(a - la) <= dla and abs(b - lo) <= dlo:
                tot += t
                lit += y + n
        out.append(f"| {name} | " + " | ".join(row) + f" | {f'{100 * lit / tot:.0f}%' if tot else 'not built'} |")

    # Quality check results
    qerrs = run_quality_checks(db)
    out += ["", "## Quality Gate Warnings / Failures"]
    if qerrs:
        out += [f"- **FAIL:** `{e}`" for e in qerrs]
    else:
        out.append("- All automated quality checks passed.")

    open(REP, "w", encoding="utf-8").write("\n".join(out) + "\n")
    print("wrote", REP)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    for x in ("all", "gov", "osm", "alerts", "report", "spot-check", "verify"):
        p.add_argument("--" + x, action="store_true")
    p.add_argument("--pbf", help="use a local OSM file")
    p.add_argument("--boundaries", help="licensed GeoJSON state/district boundaries for OSM assignment")
    a = p.parse_args()
    os.makedirs(RAW, exist_ok=True)
    db = connect()
    if a.all or a.gov:
        gov(db)
    if a.all or a.osm:
        osm(db, a.pbf, a.boundaries)
    if a.all or a.alerts:
        alerts(db)
    if a.all or a.report or a.gov or a.osm or a.alerts:
        report(db)
    if a.spot_check:
        print(json.dumps(spot_check(db), indent=2))
    if a.verify:
        errs = run_quality_checks(db)
        if errs:
            for e in errs:
                print("QUALITY_FAIL:", e)
            raise SystemExit(1)
        print("QUALITY_OK")
    db.commit()
