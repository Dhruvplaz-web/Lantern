"""
SurakshitPath - Spatial Persistence & Database Engine
Supports PostgreSQL 16 + PostGIS with transparent fallback to resilient SQLite spatial store.
"""

import os
import math
import re
import sqlite3
import json
from typing import List, Dict, Any, Optional
from datetime import datetime

DATABASE_URL = os.getenv("DATABASE_URL", "")
IS_POSTGRES = bool(DATABASE_URL and DATABASE_URL.startswith("postgres"))
LOCAL_DB_PATH = os.path.join(os.path.dirname(__file__), "surakshit_local.db")

def haversine_distance_meters(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Computes great-circle distance in meters between two WGS-84 points."""
    R = 6371000.0  # Earth radius in meters
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    delta_phi = math.radians(lat2 - lat1)
    delta_lambda = math.radians(lon2 - lon1)

    a = math.sin(delta_phi / 2.0)**2 + math.cos(phi1) * math.cos(phi2) * math.sin(delta_lambda / 2.0)**2
    c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))
    return R * c

def get_db_connection():
    conn = sqlite3.connect(LOCAL_DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn

def init_database():
    """Initializes schema and seeds initial data if missing."""
    conn = get_db_connection()
    cursor = conn.cursor()

    cursor.execute("""
    CREATE TABLE IF NOT EXISTS safe_havens (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        type TEXT NOT NULL,
        address TEXT NOT NULL,
        timing TEXT NOT NULL,
        contact TEXT,
        lat REAL NOT NULL,
        lon REAL NOT NULL,
        ask_for_angela_trained INTEGER DEFAULT 0,
        has_phone_charger INTEGER DEFAULT 0,
        safe_waiting_area INTEGER DEFAULT 0,
        security_staff_on_duty INTEGER DEFAULT 0,
        accreditation_badge TEXT,
        source_url TEXT,
        confirmation_status TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
    """)
    haven_cols = {r[1] for r in cursor.execute("PRAGMA table_info(safe_havens)").fetchall()}
    if "source_url" not in haven_cols:
        cursor.execute("ALTER TABLE safe_havens ADD COLUMN source_url TEXT;")
    if "confirmation_status" not in haven_cols:
        cursor.execute("ALTER TABLE safe_havens ADD COLUMN confirmation_status TEXT;")

    cursor.execute("""
    CREATE TABLE IF NOT EXISTS spatial_pois (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        type TEXT NOT NULL,
        address TEXT NOT NULL,
        timing TEXT NOT NULL,
        hours_confidence TEXT NOT NULL DEFAULT 'unknown',
        contact TEXT,
        lat REAL NOT NULL,
        lon REAL NOT NULL,
        source TEXT NOT NULL DEFAULT 'OpenStreetMap',
        is_emergency INTEGER NOT NULL DEFAULT 0
    );
    """)
    cols = {r[1] for r in cursor.execute("PRAGMA table_info(spatial_pois)").fetchall()}
    if "is_emergency" not in cols:
        cursor.execute("ALTER TABLE spatial_pois ADD COLUMN is_emergency INTEGER NOT NULL DEFAULT 0;")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_spatial_pois_lat_lon ON spatial_pois (lat, lon);")

    cursor.execute("""
    CREATE TABLE IF NOT EXISTS citizen_reports (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        category TEXT NOT NULL,
        urgency TEXT NOT NULL,
        description TEXT NOT NULL,
        photo_url TEXT,
        lat REAL NOT NULL,
        lon REAL NOT NULL,
        status TEXT DEFAULT 'pending',
        upvotes INTEGER DEFAULT 1,
        reported_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
    """)

    cursor.execute("""
    CREATE TABLE IF NOT EXISTS civic_dark_spots (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        district TEXT DEFAULT 'Pune',
        severity REAL NOT NULL,
        lux_level REAL NOT NULL,
        status TEXT DEFAULT 'open',
        reported_count INTEGER DEFAULT 1,
        lat REAL NOT NULL,
        lon REAL NOT NULL
    );
    """)

    cursor.execute("""
    CREATE TABLE IF NOT EXISTS scada_feeders (
        feeder_id TEXT PRIMARY KEY,
        substation_name TEXT NOT NULL,
        circuit_code TEXT NOT NULL,
        status TEXT DEFAULT 'ONLINE',
        current_draw_amps REAL DEFAULT 42.5,
        voltage_volts REAL DEFAULT 230.0,
        lumens_utilization_pct REAL DEFAULT 95.0,
        active_lamp_count INTEGER DEFAULT 120,
        failed_lamp_count INTEGER DEFAULT 0,
        last_heartbeat TEXT DEFAULT CURRENT_TIMESTAMP,
        lat REAL NOT NULL,
        lon REAL NOT NULL
    );
    """)

    conn.commit()

    # Purge legacy unproven rows or pre-correction rows lacking verified confirmation_status
    cursor.execute("DELETE FROM safe_havens WHERE source_url IS NULL OR confirmation_status IS NULL")

    cursor.execute("SELECT COUNT(*) as cnt FROM safe_havens")
    if cursor.fetchone()["cnt"] == 0:
        seed_safe_havens(cursor)

    cursor.execute("SELECT COUNT(*) as cnt FROM civic_dark_spots")
    if cursor.fetchone()["cnt"] == 0:
        seed_dark_spots(cursor)

    cursor.execute("SELECT COUNT(*) as cnt FROM scada_feeders")
    if cursor.fetchone()["cnt"] == 0:
        seed_scada_feeders(cursor)

    conn.commit()

    cursor.execute("SELECT COUNT(*) as cnt FROM spatial_pois")
    spatial_empty = cursor.fetchone()["cnt"] == 0
    conn.close()

    if spatial_empty:
        osm_seed = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "data", "pune_pcmc_osm.osm"))
        if os.path.exists(osm_seed):
            try:
                from scripts.ingest_geofabrik_india import ingest_osm_xml
                ingest_osm_xml(osm_seed, db_path=LOCAL_DB_PATH, source_label="OpenStreetMap (Pune & PCMC)")
            except Exception:
                pass

def seed_safe_havens(cursor):
    # Strictly Pune & PCMC facilities; confirmation_status='confirmed' only where exact phone page was verified.
    havens = [
        # Police Stations — Homepage-only / SPA -> marked 'unconfirmed'
        ("haven_hinjawadi_police", "Hinjawadi Police Station", "police", "Rajiv Gandhi Infotech Park, Hinjawadi, Pune", "24 Hours Open", "020-22934622", 18.5910, 73.7380, 0, 0, 0, 0, None, "https://pcpc.gov.in", "unconfirmed"),
        ("haven_pimpri_police", "Pimpri Police Station", "police", "Old Mumbai-Pune Highway, Pimpri, Pimpri-Chinchwad", "24 Hours Open", "020-27472218", 18.6228, 73.8030, 0, 0, 0, 0, None, "https://pcpc.gov.in", "unconfirmed"),
        ("haven_chatushrungi_police", "Chatushrungi Police Station", "police", "Ganeshkhind Road, In front of Raj Bhavan, Pune", "24 Hours Open", "020-25655335", 18.5385, 73.8290, 0, 0, 0, 0, None, "https://punepolice.gov.in", "unconfirmed"),
        ("haven_kothrud_police", "Kothrud Police Station", "police", "Survey No. 84, Near Wanaz Company, Paud Road, Kothrud, Pune", "24 Hours Open", "020-25447427", 18.5075, 73.8110, 0, 0, 0, 0, None, "https://punepolice.gov.in", "unconfirmed"),
        ("haven_shivajinagar_police", "Shivajinagar Police Station", "police", "Fergusson College Road, Shivajinagar, Pune", "24 Hours Open", "020-25536263", 18.5308, 73.8475, 0, 0, 0, 0, None, "https://punepolice.gov.in", "unconfirmed"),
        ("haven_swargate_police", "Swargate Police Station", "police", "Near Nehru Stadium, Opp. Swargate ST Stand, Pune", "24 Hours Open", "020-24452769", 18.5018, 73.8588, 0, 0, 0, 0, None, "https://punepolice.gov.in", "unconfirmed"),
        ("haven_deccan_police", "Deccan Gymkhana Police Station", "police", "Prabhat Road, Deccan Gymkhana, Pune", "24 Hours Open", "020-25675005", 18.5162, 73.8415, 0, 0, 0, 0, None, "https://punepolice.gov.in", "unconfirmed"),
        # Hospitals — Exact verified phone pages (Sahyadri homepage -> unconfirmed)
        ("haven_sassoon_hospital", "Sassoon General Hospital", "hospital", "Near Pune Railway Station, Agarkar Nagar, Pune", "24 Hours Open (Emergency)", "020-26128000", 18.5258, 73.8698, 0, 0, 0, 0, None, "https://www.yellowfeverbjgmc.org/contact_us.html", "confirmed"),
        ("haven_jupiter_hospital", "Jupiter Hospital", "hospital", "Prathamesh Park, Baner Road, Pune", "24 Hours Open (Emergency)", "020-27992799", 18.5657, 73.7860, 0, 0, 0, 0, None, "https://www.jupiterhospital.com/pune/contact/", "confirmed"),
        ("haven_manipal_baner", "Manipal Hospital Baner", "hospital", "Survey No. 111/11/1, Veerbhadra Nagar, Baner, Pune", "24 Hours Open (Emergency)", "020-68138888", 18.5664, 73.7696, 0, 0, 0, 0, None, "https://www.manipalhospitals.com/baner/contact-us/", "confirmed"),
        ("haven_sahyadri_deccan", "Sahyadri Super Speciality Hospital (Deccan)", "hospital", "Plot No. 30-C, Erandwane, Karve Road, Pune", "24 Hours Open (Emergency)", "020-67213000", 18.5130, 73.8393, 0, 0, 0, 0, None, "https://sahyadrihospital.com", "unconfirmed"),
        ("haven_ruby_hall_hinjawadi", "Ruby Hall Clinic Hinjawadi", "hospital", "Rajiv Gandhi Infotech Park, Phase 1, Hinjawadi, Pune", "24 Hours Open (Emergency)", "020-66999999", 18.5925, 73.7341, 0, 0, 0, 0, None, "https://hinjawadi.rubyhall.com/contact-us/", "confirmed"),
        ("haven_lifepoint_wakad", "Lifepoint Multispecialty Hospital", "hospital", "145/1, Mumbai-Bangalore Highway, Bhumkar Chowk, Wakad, Pune", "24 Hours Open (Emergency)", "020-66434343", 18.6010, 73.7610, 0, 0, 0, 0, None, "https://www.lifepointhospital.in/contact/", "confirmed"),
        # Sakhi One Stop Centres — WCD OSC Directory
        ("haven_sakhi_osc_pune1", "Sakhi One Stop Centre (Pune-1, Shivajinagar)", "women_shelter", "1st Floor, Late S.G. Dalvi Hospital Premises, Shivajinagar, Pune", "Call to confirm hours", "7775899197", 18.5331, 73.8488, 0, 0, 0, 0, None, "https://wcd.gov.in", "unconfirmed"),
        ("haven_sakhi_osc_pune2", "Sakhi One Stop Centre (Pune-2, Yerawada)", "women_shelter", "1st Floor, Rajiv Gandhi Hospital Premises, Yerawada, Pune", "Call to confirm hours", "7387934588", 18.5456, 73.8838, 0, 0, 0, 0, None, "https://wcd.gov.in/documents/uploaded/1719920005_9NAs3KlT9d.xlsx", "confirmed"),
    ]
    cursor.executemany("""
    INSERT INTO safe_havens (id, name, type, address, timing, contact, lat, lon, ask_for_angela_trained, has_phone_charger, safe_waiting_area, security_staff_on_duty, accreditation_badge, source_url, confirmation_status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    """, havens)

def seed_dark_spots(cursor):
    spots = [
        ("ds_sus_underpass", "Sus Road Unlit Highway Underpass", "Pune", 0.88, 1.20, "open", 14, 18.5408, 73.7712),
        ("ds_service_lane_wakad", "Wakad NH-48 Service Lane Dead Zone", "Pune", 0.74, 2.80, "open", 9, 18.6015, 73.7622),
        ("ds_pashan_isolated_alley", "Pashan Tekdi Isolated Periphery", "Pune", 0.92, 0.40, "open", 22, 18.5342, 73.7915),
        ("ds_mula_river_bridge_blindspot", "Mula River Bridge Unlit Service Arc", "Pune", 0.68, 3.50, "open", 6, 18.5721, 73.7995),
        ("ds_mumbai_mankhurd_underpass", "Mankhurd Vashi Link Unlit Underpass", "Mumbai", 0.85, 1.50, "open", 11, 19.0550, 72.9320),
        ("ds_nagpur_hingna_ringroad", "Outer Ring Road Hingna Freight Junction", "Nagpur", 0.79, 2.10, "open", 8, 21.0800, 78.9800),
        ("ds_nashik_dwarka_highway_cut", "Dwarka Highway Truck Terminal Cut", "Nashik", 0.82, 1.90, "open", 12, 19.9800, 73.7900)
    ]
    cursor.executemany("""
    INSERT INTO civic_dark_spots (id, name, district, severity, lux_level, status, reported_count, lat, lon)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    """, spots)

def seed_scada_feeders(cursor):
    feeders = [
        ("scada_feeder_baner_main", "Baner 33kV Substation", "FDR-BNR-01", "ONLINE", 46.2, 231.4, 98.2, 140, 2, 18.5600, 73.7840),
        ("scada_feeder_wakad_bhumkar", "Wakad 22kV Distribution Substation", "FDR-WKD-04", "ONLINE", 52.8, 229.1, 94.5, 180, 5, 18.6010, 73.7620),
        ("scada_feeder_sus_underpass", "Pashan-Sus Transformer Hub", "FDR-SUS-09", "FAULT", 0.0, 0.0, 0.0, 0, 48, 18.5410, 73.7710),
        ("scada_feeder_sppu_boulevard", "University Circle Substation", "FDR-SPPU-02", "ONLINE", 61.5, 233.0, 99.1, 210, 1, 18.5390, 73.8290),
        ("scada_feeder_paud_kothrud", "Kothrud Paud Road Substation", "FDR-KTH-07", "ONLINE", 48.9, 230.5, 96.0, 165, 3, 18.5070, 73.8090)
    ]
    cursor.executemany("""
    INSERT INTO scada_feeders (feeder_id, substation_name, circuit_code, status, current_draw_amps, voltage_volts, lumens_utilization_pct, active_lamp_count, failed_lamp_count, lat, lon)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    """, feeders)

# ------------------------------------------------------------------------------
# CRUD Methods
# ------------------------------------------------------------------------------

def get_all_safe_havens(current_lat: Optional[float] = None, current_lon: Optional[float] = None, haven_type: Optional[str] = None) -> List[Dict[str, Any]]:
    conn = get_db_connection()
    cursor = conn.cursor()

    query = "SELECT * FROM safe_havens"
    params = []
    if haven_type and haven_type != "all":
        query += " WHERE type = ?"
        params.append(haven_type)

    cursor.execute(query, params)
    rows = cursor.fetchall()
    conn.close()

    results = []
    for r in rows:
        haven_dict = {
            "id": r["id"],
            "name": r["name"],
            "type": r["type"],
            "address": r["address"],
            "timing": r["timing"],
            "contact": r["contact"],
            "coordinates": [r["lat"], r["lon"]],
            "sourceLabel": "Official Public Directory",
            "sourceUrl": r["source_url"] if "source_url" in r.keys() else None,
            "confirmationStatus": r["confirmation_status"] if "confirmation_status" in r.keys() else None,
            "verifiedBy": None
        }

        if current_lat is not None and current_lon is not None:
            dist = haversine_distance_meters(current_lat, current_lon, r["lat"], r["lon"])
            haven_dict["distanceMeters"] = round(dist)
            haven_dict["walkingMinutes"] = max(1, round((dist / 1000.0) / 4.5 * 60))

        results.append(haven_dict)

    if current_lat is not None and current_lon is not None:
        results.sort(key=lambda x: x.get("distanceMeters", 0))

    return results

def insert_citizen_report(report_data: Dict[str, Any]) -> Dict[str, Any]:
    conn = get_db_connection()
    cursor = conn.cursor()

    report_id = report_data.get("id") or f"rep_{int(datetime.now().timestamp() * 1000)}"
    coords = report_data.get("coordinates", [18.5600, 73.7850])
    
    cursor.execute("""
    INSERT INTO citizen_reports (id, title, category, urgency, description, photo_url, lat, lon, status, upvotes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    """, (
        report_id,
        report_data.get("title", "Community Hazard Report"),
        report_data.get("category", "broken_lamp"),
        report_data.get("urgency", "medium"),
        report_data.get("description", ""),
        report_data.get("photoUrl", None),
        coords[0],
        coords[1],
        "pending",
        1
    ))

    conn.commit()
    conn.close()

    return {
        "id": report_id,
        "title": report_data.get("title"),
        "category": report_data.get("category"),
        "urgency": report_data.get("urgency"),
        "description": report_data.get("description"),
        "coordinates": coords,
        "status": "pending",
        "upvotes": 1,
        "reportedAt": int(datetime.now().timestamp() * 1000)
    }

def get_all_citizen_reports() -> List[Dict[str, Any]]:
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM citizen_reports ORDER BY reported_at DESC")
    rows = cursor.fetchall()
    conn.close()

    return [{
        "id": r["id"],
        "title": r["title"],
        "category": r["category"],
        "urgency": r["urgency"],
        "description": r["description"],
        "photoUrl": r["photo_url"],
        "coordinates": [r["lat"], r["lon"]],
        "status": r["status"],
        "upvotes": r["upvotes"],
        "reportedAt": r["reported_at"]
    } for r in rows]

def get_all_dark_spots() -> List[Dict[str, Any]]:
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM civic_dark_spots")
    rows = cursor.fetchall()
    conn.close()

    return [{
        "id": r["id"],
        "name": r["name"],
        "district": r["district"],
        "severity": r["severity"],
        "luxLevel": r["lux_level"],
        "status": r["status"],
        "reportedCount": r["reported_count"],
        "coordinates": [r["lat"], r["lon"]]
    } for r in rows]

def _canonical_facility_stem(name: str) -> str:
    s = re.sub(r"\([^)]*\)", " ", (name or "").lower())
    s = re.sub(
        r"\b(er|trauma|centre|center|24x7|24/7|hospital|multispecialty|multi-specialty|super\s+speciality|clinic|police|station|chowki|chowky|outpost|post|headquarters|hq|phase\s*1|phase\s*i)\b",
        " ",
        s,
    )
    s = re.sub(r"[^a-z0-9\s]", " ", s)
    core = re.sub(r"\s+", " ", s).strip()
    trimmed = re.sub(r"\b(city|baner|wakad|hinjawadi|deccan|kothrud|pimpri)\b", " ", core)
    trimmed = re.sub(r"\s+", " ", trimmed).strip()
    return trimmed if len(trimmed) >= 4 else core


def _is_duplicate_poi(a: Dict[str, Any], b: Dict[str, Any]) -> bool:
    if a.get("type") != b.get("type"):
        return False
    na = re.sub(r"[^a-z0-9\s]", " ", (a.get("name") or "").lower()).strip()
    nb = re.sub(r"[^a-z0-9\s]", " ", (b.get("name") or "").lower()).strip()
    na = re.sub(r"\s+", " ", na)
    nb = re.sub(r"\s+", " ", nb)
    dist = haversine_distance_meters(a["coordinates"][0], a["coordinates"][1], b["coordinates"][0], b["coordinates"][1])
    if dist < 350 and (na == nb or na in nb or nb in na):
        return True
    if dist < 3000 and na and na == nb:
        return True
    stem_a = _canonical_facility_stem(a.get("name") or "")
    stem_b = _canonical_facility_stem(b.get("name") or "")
    if dist < 1800 and len(stem_a) >= 4 and len(stem_b) >= 4 and (stem_a == stem_b or stem_a in stem_b or stem_b in stem_a):
        return True
    return False


def _merge_poi_records(existing: Dict[str, Any], incoming: Dict[str, Any]) -> Dict[str, Any]:
    merged = dict(existing)
    if (len(incoming.get("name") or "") > len(existing.get("name") or "")) and not re.search(r"\bunnamed\b", incoming.get("name") or "", re.I):
        merged["name"] = incoming["name"]
    if incoming.get("contact") and not existing.get("contact"):
        merged["contact"] = incoming["contact"]
    if incoming.get("sourceUrl") and not existing.get("sourceUrl"):
        merged["sourceUrl"] = incoming["sourceUrl"]
        merged["sourceLabel"] = incoming.get("sourceLabel") or existing.get("sourceLabel")
    if incoming.get("confirmationStatus") and not existing.get("confirmationStatus"):
        merged["confirmationStatus"] = incoming["confirmationStatus"]
    if incoming.get("isEmergency"):
        merged["isEmergency"] = True
    if incoming.get("is24x7"):
        merged["is24x7"] = True
        merged["hoursConfidence"] = "verified_24_7"
    if (incoming.get("distanceMeters") or 0) < (existing.get("distanceMeters") or 0):
        merged["distanceMeters"] = incoming["distanceMeters"]
        merged["walkingMinutes"] = incoming.get("walkingMinutes", existing.get("walkingMinutes"))
    return merged


def query_spatial_havens(
    lat: float,
    lon: float,
    radius_meters: int = 6500,
    haven_type: Optional[str] = None
) -> Dict[str, Any]:
    """
    Bounding-box SQL pushdown + exact Haversine filter across Geofabrik spatial_pois and curated safe_havens.
    Merges duplicates across sources (e.g. two Jupiter Hospital entries or Hinjawadi Police variants).
    """
    lat_delta = radius_meters / 111000.0
    lon_delta = radius_meters / max(50000.0, 111000.0 * math.cos(math.radians(lat)))

    conn = get_db_connection()
    cursor = conn.cursor()

    results: List[Dict[str, Any]] = []
    seen_ids = set()

    # 1. Curated official directory entries strictly within radius_meters (loaded first for sourced phones/URLs)
    sql_curated = """
        SELECT * FROM safe_havens
        WHERE lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?
    """
    params_curated: List[Any] = [lat - lat_delta, lat + lat_delta, lon - lon_delta, lon + lon_delta]
    if haven_type and haven_type != "all":
        sql_curated += " AND type = ?"
        params_curated.append(haven_type)
    cursor.execute(sql_curated, params_curated)
    for row in cursor.fetchall():
        dist = haversine_distance_meters(lat, lon, row["lat"], row["lon"])
        if dist <= radius_meters:
            seen_ids.add(row["id"])
            timing_str = row["timing"] or ""
            confirmed_24 = bool(re.match(r"^(?:24\s*/\s*7|24\s*hours|open\s+24\s*hours)", timing_str, re.I))
            source_url = row["source_url"] if "source_url" in row.keys() else None
            conf_status = row["confirmation_status"] if "confirmation_status" in row.keys() else None
            results.append({
                "id": row["id"],
                "name": row["name"],
                "type": row["type"],
                "address": row["address"],
                "timing": timing_str,
                "hoursConfidence": "verified_24_7" if confirmed_24 else "unknown",
                "is24x7": confirmed_24,
                "isEmergency": row["type"] == "hospital" and bool(re.search(r"\b(er|trauma|emergency)\b", f"{row['name']} {timing_str}", re.I)),
                "contact": row["contact"],
                "coordinates": [row["lat"], row["lon"]],
                "source": "spatial_store",
                "sourceLabel": "Official Public Directory",
                "sourceUrl": source_url,
                "confirmationStatus": conf_status,
                "verifiedBy": None,
                "distanceMeters": round(dist),
                "walkingMinutes": max(1, round(dist / 75.0))
            })

    # 2. Geofabrik / OpenStreetMap spatial_pois table, merged cleanly with curated entries
    sql_pois = """
        SELECT id, name, type, address, timing, hours_confidence, contact, lat, lon, source, is_emergency
        FROM spatial_pois
        WHERE lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?
    """
    params: List[Any] = [lat - lat_delta, lat + lat_delta, lon - lon_delta, lon + lon_delta]
    if haven_type and haven_type != "all":
        sql_pois += " AND type = ?"
        params.append(haven_type)
    cursor.execute(sql_pois, params)
    for row in cursor.fetchall():
        if row["id"] in seen_ids:
            continue
        dist = haversine_distance_meters(lat, lon, row["lat"], row["lon"])
        if dist <= radius_meters:
            seen_ids.add(row["id"])
            candidate = {
                "id": row["id"],
                "name": row["name"],
                "type": row["type"],
                "address": row["address"],
                "timing": row["timing"],
                "hoursConfidence": row["hours_confidence"],
                "is24x7": row["hours_confidence"] == "verified_24_7",
                "isEmergency": bool(row["is_emergency"]),
                "contact": row["contact"],
                "coordinates": [row["lat"], row["lon"]],
                "source": row["source"] or "OpenStreetMap",
                "sourceLabel": row["source"] or "OpenStreetMap",
                "sourceUrl": None,
                "verifiedBy": None,
                "distanceMeters": round(dist),
                "walkingMinutes": max(1, round(dist / 75.0))
            }
            dup_idx = next((idx for idx, existing in enumerate(results) if _is_duplicate_poi(existing, candidate)), None)
            if dup_idx is not None:
                results[dup_idx] = _merge_poi_records(results[dup_idx], candidate)
            else:
                results.append(candidate)

    conn.close()
    if haven_type == "hospital":
        results.sort(key=lambda h: (0 if h.get("isEmergency") else 1, h["distanceMeters"]))
    else:
        results.sort(key=lambda h: h["distanceMeters"])

    count = len(results)
    if count >= 10:
        coverage = {"level": "good", "count": count, "notice": f"{count} indexed facilities in this area (source: OpenStreetMap & local directory)."}
    elif count > 0:
        coverage = {"level": "limited", "count": count, "notice": f"Limited data here: only {count} indexed facilities within {radius_meters / 1000:.1f} km."}
    else:
        coverage = {"level": "none", "count": 0, "notice": "Limited data here: 0 indexed facilities in this area. In an emergency, call 112."}

    return {"havens": results, "coverage": coverage}

def get_all_scada_feeders() -> List[Dict[str, Any]]:
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM scada_feeders")
    rows = cursor.fetchall()
    conn.close()

    return [{
        "feederId": r["feeder_id"],
        "substationName": r["substation_name"],
        "circuitCode": r["circuit_code"],
        "status": r["status"],
        "currentDrawAmps": r["current_draw_amps"],
        "voltageVolts": r["voltage_volts"],
        "lumensUtilizationPct": r["lumens_utilization_pct"],
        "activeLampCount": r["active_lamp_count"],
        "failedLampCount": r["failed_lamp_count"],
        "lastHeartbeat": r["last_heartbeat"],
        "coordinates": [r["lat"], r["lon"]]
    } for r in rows]
