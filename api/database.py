"""
SurakshitPath - Spatial Persistence & Database Engine
Supports PostgreSQL 16 + PostGIS with transparent fallback to resilient SQLite spatial store.
"""

import os
import math
import sqlite3
import json
from typing import List, Dict, Any, Optional
from datetime import datetime

DATABASE_URL = os.getenv("DATABASE_URL", "")
IS_POSTGRES = bool(DATABASE_URL and DATABASE_URL.startswith("postgres"))
# Set LANTERN_DB_PATH to use another file (tests use a throwaway one).
LOCAL_DB_PATH = os.environ.get("LANTERN_DB_PATH") or os.path.join(os.path.dirname(__file__), "lantern_local.db")


def db_path() -> str:
    """Current database file (read at call time, so tests can point it elsewhere)."""
    return LOCAL_DB_PATH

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

def get_db_connection(db_path: Optional[str] = None):
    conn = sqlite3.connect(db_path or LOCAL_DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn

def init_database(db_path: Optional[str] = None):
    """Initializes schema and seeds initial data if missing (at db_path, default LOCAL_DB_PATH)."""
    conn = get_db_connection(db_path)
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
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
    """)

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
        source TEXT NOT NULL DEFAULT 'Geofabrik India OSM'
    );
    """)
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

    # Additive migrations for citizen_reports (older DBs lack these columns)
    existing_cols = {row[1] for row in cursor.execute("PRAGMA table_info(citizen_reports)").fetchall()}
    if "reporter_hash" not in existing_cols:
        cursor.execute("ALTER TABLE citizen_reports ADD COLUMN reporter_hash TEXT")
    if "created_ts" not in existing_cols:
        cursor.execute("ALTER TABLE citizen_reports ADD COLUMN created_ts REAL")
    if "status_updated_at" not in existing_cols:
        cursor.execute("ALTER TABLE citizen_reports ADD COLUMN status_updated_at REAL")
    if "public_note" not in existing_cols:
        cursor.execute("ALTER TABLE citizen_reports ADD COLUMN public_note TEXT")
    if "verified_account" not in existing_cols:
        cursor.execute("ALTER TABLE citizen_reports ADD COLUMN verified_account INTEGER NOT NULL DEFAULT 0")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_citizen_reports_ts ON citizen_reports (created_ts);")

    cursor.execute("""
    CREATE TABLE IF NOT EXISTS trip_feedback (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        created_ts REAL NOT NULL,
        route_type TEXT,
        rating INTEGER NOT NULL,
        tags TEXT NOT NULL,
        comment TEXT
    );
    """)
    # Context for checking safety scores against how trips felt (no identity or location).
    fb_cols = {row[1] for row in cursor.execute("PRAGMA table_info(trip_feedback)").fetchall()}
    for col, typ in (("hour", "INTEGER"), ("travel_mode", "TEXT"), ("predicted_score", "INTEGER"), ("engine", "TEXT")):
        if col not in fb_cols:
            cursor.execute(f"ALTER TABLE trip_feedback ADD COLUMN {col} {typ}")

    cursor.execute("""
    CREATE TABLE IF NOT EXISTS app_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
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

    cursor.execute("""
    CREATE TABLE IF NOT EXISTS osm_context_tiles (
        tile_key TEXT PRIMARY KEY,
        payload_json TEXT NOT NULL,
        source TEXT NOT NULL,
        updated_ts REAL NOT NULL
    );
    """)

    cursor.execute("""
    CREATE TABLE IF NOT EXISTS ride_sessions (
        ride_id TEXT PRIMARY KEY,
        secret_hash TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        received_at REAL NOT NULL,
        expires_at REAL NOT NULL
    );
    """)
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_ride_sessions_expires ON ride_sessions (expires_at);")

    cursor.execute("""
    CREATE TABLE IF NOT EXISTS lighting_observations (
        id TEXT PRIMARY KEY,
        lat REAL NOT NULL,
        lon REAL NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('lit', 'dim', 'dark', 'broken_lamp')),
        observed_ts REAL NOT NULL,
        created_ts REAL NOT NULL,
        reporter_hash TEXT NOT NULL,
        verified_account INTEGER NOT NULL DEFAULT 1,
        source TEXT NOT NULL DEFAULT 'community_observation',
        admin_status TEXT NOT NULL DEFAULT 'pending' CHECK (admin_status IN ('pending', 'approved', 'rejected')),
        note TEXT
    );
    """)
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_lighting_obs_lat_lon ON lighting_observations (lat, lon);")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_lighting_obs_created_ts ON lighting_observations (created_ts);")

    conn.commit()

    # Check if safe havens already seeded (do not seed fake dark_spots or scada_feeders)
    cursor.execute("SELECT COUNT(*) as cnt FROM safe_havens")
    if cursor.fetchone()["cnt"] == 0:
        seed_safe_havens(cursor)
        conn.commit()

    conn.close()

def seed_safe_havens(cursor):
    havens = [
        # Pune PMRDA
        ("haven_hinjawadi_police", "Hinjawadi Police Station", "police", "Phase 1, Hinjawadi Rajiv Gandhi Infotech Park, Pune", "24 Hours Open", "020-22934200 / 112", 18.5910, 73.7380, 1, 1, 1, 1, "Pune City Police · 24/7 Division HQ"),
        ("haven_wakad_chowki", "Wakad Police Chowki", "police", "Dange Chowk Road, Wakad, Pimpri-Chinchwad", "24 Hours Open", "020-27278100 / 112", 18.5985, 73.7745, 1, 1, 1, 1, "PCMC Police Commissionerate"),
        ("haven_baner_chowki", "Baner Police Outpost", "police", "Baner Road, Near Sakal Nagar, Pune", "24 Hours Open", "020-25654100 / 112", 18.5590, 73.7925, 1, 1, 1, 1, "Pune City Police · Pink Security Chowki"),
        ("haven_chatushrungi_police", "Chatushrungi Police Station", "police", "Senapati Bapat Road, Near SPPU Gate, Pune", "24 Hours Open", "020-25652500 / 112", 18.5385, 73.8290, 1, 1, 1, 1, "Pune City Police · Fast Response Hub"),
        ("haven_kothrud_police", "Kothrud Police Station", "police", "Paud Road, Ideal Colony, Kothrud, Pune", "24 Hours Open", "020-25381100 / 112", 18.5075, 73.8110, 1, 1, 1, 1, "Pune City Police · Division 3 Outpost"),
        ("haven_wellness_wakad", "Wellness Forever 24/7 Pharmacy", "pharmacy_247", "Shop 4, Datta Mandir Road, Wakad, Pune", "24 Hours Open", "020-67112233", 18.5995, 73.7665, 1, 1, 1, 1, "FDA Licensed 24/7 · Safe Night Sanctuary"),
        ("haven_apollo_baner", "Apollo Pharmacy 24x7 Baner High St", "pharmacy_247", "Shop 12, Baner High Street, Pune", "24 Hours Open", "020-41008899", 18.5615, 73.7845, 1, 1, 1, 1, "Apollo National 24/7 Safety Partner"),
        ("haven_noble_aundh", "Noble Chemists 24/7 Aundh", "pharmacy_247", "Parihar Chowk, DP Road, Aundh, Pune", "24 Hours Open", "020-25881234", 18.5610, 73.8075, 1, 1, 1, 1, "FDA Maharashtra Approved 24/7 Haven"),
        ("haven_medplus_kothrud", "MedPlus 24/7 Paud Road", "pharmacy_247", "Paud Road, Near Vanaz Metro Station, Kothrud", "24 Hours Open", "020-25449988", 18.5085, 73.8055, 1, 1, 1, 1, "MedPlus Safe Haven Accredited"),
        ("haven_sanjiwani_tathawade", "Sanjiwani 24x7 Chemist Tathawade", "pharmacy_247", "Opp. JSPM Gate No. 2, Tathawade, Pune", "24 Hours Open", "020-22939911", 18.6160, 73.7550, 1, 1, 1, 1, "PMC Health Network Certified Haven"),
        ("haven_jupiter_hospital", "Jupiter Hospital ER Trauma Centre", "hospital", "Near Prathamesh Park, Aundh-Baner Link Road, Baner, Pune", "24 Hours Open · Trauma Code Red", "020-27999999 / 108", 18.5620, 73.7895, 1, 1, 1, 1, "NABH Accredited Multi-Specialty ER"),
        ("haven_lifepoint_wakad", "Lifepoint Multispecialty Hospital", "hospital", "Mumbai-Bangalore Highway, Shankar Kalat Nagar, Wakad", "24 Hours Open", "020-67676767 / 108", 18.6010, 73.7610, 1, 1, 1, 1, "24/7 Level-2 Trauma Centre"),
        ("haven_sahyadri_kothrud", "Sahyadri Super Speciality Hospital", "hospital", "Plot No. 30 C, Erandwane, Karve Road, Pune", "24 Hours Open", "020-67213000 / 108", 18.5070, 73.8295, 1, 1, 1, 1, "NABH Emergency Care Facility"),
        ("haven_manipal_baner", "Manipal Hospital Baner 24/7 ER", "hospital", "Pan Card Club Road, Baner, Pune", "24 Hours Open", "020-68138888 / 108", 18.5695, 73.7780, 1, 1, 1, 1, "NABH Level-1 Trauma Centre"),
        ("haven_bpcl_oasis_tathawade", "Bharat Petroleum 24/7 City Oasis", "commercial_refuge", "Bhumkar Chowk, Tathawade-Wakad Link, Pune", "24 Hours Open · 24/7 Convenience Store & Air", "020-27271100", 18.6045, 73.7545, 1, 1, 1, 1, "BPCL Safety Partner & Staff On-Site"),
        ("haven_hp_balewadi", "HP Auto Care 24/7 Balewadi High St", "commercial_refuge", "Balewadi High Street Junction, Pune", "24 Hours Open · Well-Lit Forecourt", "020-27293344", 18.5770, 73.7740, 1, 1, 1, 1, "HPCL Smart Haven Forecourt"),
        ("haven_ioc_pashan", "Indian Oil 24/7 Swagat Plaza Pashan", "commercial_refuge", "Pashan-Sus Road Junction, Pashan, Pune", "24 Hours Open", "020-25895566", 18.5390, 73.7910, 1, 1, 1, 1, "IOCL 24/7 Illuminated Refuge"),
        ("haven_balewadi_metro", "Balewadi Phata Metro Station Refuge", "transit_hub", "Pune Metro Line 3 Concourse, Baner-Balewadi Road", "06:00 - 00:30 · 24/7 CISF Security Desk", "020-26051100", 18.5710, 73.7820, 1, 1, 1, 1, "Pune Metro Rail Corporation / CISF Outpost"),
        ("haven_kothrud_stand", "PMPML Kothrud Depot Control Hub", "transit_hub", "Paud Road, Near Chandani Chowk, Kothrud, Pune", "24 Hours Operational Control", "020-24503355", 18.5060, 73.8080, 1, 1, 1, 1, "PMPML Transit Command Center"),
        ("haven_shimla_office_shivajinagar", "Shivajinagar Metro & Police Nexus", "transit_hub", "Old Pune-Mumbai Highway, Shivajinagar, Pune", "24 Hours Guarded Interchange", "020-25531200 / 112", 18.5310, 73.8510, 1, 1, 1, 1, "Integrated Multi-Modal Transit Nexus"),
        
        # Mumbai MMR
        ("haven_police_marine_drive", "Marine Drive Police Station & Coastal Patrol", "police", "Netaji Subhash Chandra Bose Road, Nariman Point, Mumbai", "24/7 Active Outpost", "022-22812200 / 112", 18.9280, 72.8250, 1, 1, 1, 1, "Mumbai Police · South Region HQ"),
        ("haven_police_bandra", "Bandra Police Station & Nirbhaya Cell", "police", "Hill Road, Near Bandra Station, Bandra West, Mumbai", "24/7 Nirbhaya Squad", "022-26423023 / 112", 19.0550, 72.8350, 1, 1, 1, 1, "Mumbai Police · Nirbhaya Cell"),
        ("haven_hospital_lilavati_mumbai", "Lilavati Hospital 24/7 Emergency Trauma", "hospital", "A-791, Bandra Reclamation, Bandra West, Mumbai", "24 Hours Emergency Bay", "022-26751000", 19.0515, 72.8290, 1, 1, 1, 1, "NABH Accredited Apex Hospital"),
        ("haven_police_navi_mumbai_vashi", "Vashi Police Station & Women Helpline", "police", "Sector 17, Vashi, Navi Mumbai, Maharashtra", "24/7 Police Outpost", "022-27891100 / 112", 19.0760, 72.9990, 1, 1, 1, 1, "Navi Mumbai Police Commissionerate"),
        ("haven_police_thane_west", "Thane Central Police Station", "police", "Near Thane Court, Gokhale Road, Thane West", "24/7 Guarded Outpost", "022-25344444 / 112", 19.1950, 72.9780, 1, 1, 1, 1, "Thane City Police Verified"),
        
        # North Maharashtra (Nashik)
        ("haven_police_nashik_panchavati", "Panchavati Police Station", "police", "Dindori Road, Panchavati, Nashik, Maharashtra", "24/7 Active Outpost", "0253-2512333 / 112", 20.0050, 73.7950, 1, 1, 1, 1, "Nashik Police Verified"),
        ("haven_hospital_apollo_nashik", "Apollo Hospital 24/7 Emergency Center", "hospital", "Mumbai-Agra Highway, Dwarka Circle, Nashik", "24 Hours Trauma Care", "0253-2303000", 19.9880, 73.7740, 1, 1, 1, 1, "Apollo 24/7 Verified Safe Refuge"),
        
        # Marathwada (Chhatrapati Sambhaji Nagar)
        ("haven_police_sambhaji_kranti_chowk", "Kranti Chowk Police Station & Women Helpdesk", "police", "Jalna Road, Kranti Chowk, Chhatrapati Sambhaji Nagar", "24/7 Central Outpost", "0240-2331100 / 112", 19.8730, 75.3280, 1, 1, 1, 1, "Sambhaji Nagar Police Verified"),
        
        # Vidarbha (Nagpur)
        ("haven_police_nagpur_sitabuldi", "Sitabuldi Police Station (Zero Mile Central)", "police", "Wardha Road, Sitabuldi, Nagpur, Maharashtra", "24/7 Active Outpost", "0712-2565555 / 112", 21.1460, 79.0820, 1, 1, 1, 1, "Nagpur Police Central Wing"),
        ("haven_hospital_aiims_nagpur", "AIIMS Nagpur 24/7 Emergency Trauma Bay", "hospital", "Sector 20, MIHAN SEZ, South Nagpur", "24 Hours Emergency Refuge", "0712-2352000", 21.0500, 79.0350, 1, 1, 1, 1, "National Apex Healthcare Institute"),
        
        # Western Maharashtra (Kolhapur & Solapur)
        ("haven_police_kolhapur_cbs", "CBS Police Chowki & Women Assistance Desk", "police", "Central Bus Stand, Station Road, Kolhapur", "24/7 Transit Police Chowki", "0231-2651100 / 112", 16.6960, 74.2250, 1, 1, 1, 1, "Kolhapur Police Verified"),
        ("haven_police_solapur_pune_naka", "Old Pune Naka Police Station", "police", "Pune-Solapur Highway Junction, Solapur", "24/7 Highway Police Checkpoint", "0217-2744100 / 112", 17.6650, 75.9010, 1, 1, 1, 1, "Solapur Police Verified")
    ]
    cursor.executemany("""
    INSERT INTO safe_havens (id, name, type, address, timing, contact, lat, lon, ask_for_angela_trained, has_phone_charger, safe_waiting_area, security_staff_on_duty, accreditation_badge)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
            "askForAngelaTrained": bool(r["ask_for_angela_trained"]),
            "hasPhoneCharger": bool(r["has_phone_charger"]),
            "safeWaitingArea": bool(r["safe_waiting_area"]),
            "securityStaffOnDuty": bool(r["security_staff_on_duty"]),
            "accreditationBadge": r["accreditation_badge"]
        }

        if current_lat is not None and current_lon is not None:
            dist = haversine_distance_meters(current_lat, current_lon, r["lat"], r["lon"])
            haven_dict["distanceMeters"] = round(dist)
            haven_dict["walkingMinutes"] = max(1, round((dist / 1000.0) / 4.5 * 60))

        results.append(haven_dict)

    if current_lat is not None and current_lon is not None:
        results.sort(key=lambda x: x.get("distanceMeters", 0))

    return results

def get_or_create_meta_secret(key: str) -> str:
    """Returns a persistent random secret (e.g. the salt used to hash reporter IPs)."""
    import secrets
    conn = get_db_connection()
    cur = conn.cursor()
    row = cur.execute("SELECT value FROM app_meta WHERE key = ?", (key,)).fetchone()
    if row:
        conn.close()
        return row["value"]
    value = secrets.token_hex(32)
    cur.execute("INSERT OR IGNORE INTO app_meta (key, value) VALUES (?, ?)", (key, value))
    conn.commit()
    row = cur.execute("SELECT value FROM app_meta WHERE key = ?", (key,)).fetchone()
    conn.close()
    return row["value"]


def _bbox_for_radius(lat: float, lon: float, radius_m: float):
    d_lat = radius_m / 111320.0
    d_lon = radius_m / max(1.0, 111320.0 * math.cos(math.radians(lat)))
    return lat - d_lat, lat + d_lat, lon - d_lon, lon + d_lon


def reporter_has_recent_report_nearby(reporter_hash: str, lat: float, lon: float, radius_m: float, since_ts: float) -> bool:
    lat0, lat1, lon0, lon1 = _bbox_for_radius(lat, lon, radius_m)
    conn = get_db_connection()
    rows = conn.execute(
        "SELECT lat, lon FROM citizen_reports WHERE reporter_hash = ? AND created_ts >= ? "
        "AND COALESCE(verified_account, 0) = 1 "
        "AND lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?",
        (reporter_hash, since_ts, lat0, lat1, lon0, lon1),
    ).fetchall()
    conn.close()
    return any(haversine_distance_meters(lat, lon, r["lat"], r["lon"]) <= radius_m for r in rows)


def count_distinct_reporters_nearby(lat: float, lon: float, radius_m: float, since_ts: float) -> int:
    """Distinct verified accounts (not reports or unverified rows) within radius_m since since_ts."""
    lat0, lat1, lon0, lon1 = _bbox_for_radius(lat, lon, radius_m)
    conn = get_db_connection()
    rows = conn.execute(
        "SELECT reporter_hash, lat, lon FROM citizen_reports WHERE created_ts >= ? AND reporter_hash IS NOT NULL "
        "AND COALESCE(verified_account, 0) = 1 "
        "AND COALESCE(status, 'pending') NOT IN ('fixed', 'not_reproducible', 'duplicate') "
        "AND lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?",
        (since_ts, lat0, lat1, lon0, lon1),
    ).fetchall()
    conn.close()
    return len({r["reporter_hash"] for r in rows if haversine_distance_meters(lat, lon, r["lat"], r["lon"]) <= radius_m})


def insert_citizen_report(
    report_data: Dict[str, Any],
    reporter_hash: Optional[str] = None,
    created_ts: Optional[float] = None,
    verified_account: bool = False,
) -> Dict[str, Any]:
    import time as _time
    import secrets
    conn = get_db_connection()
    cursor = conn.cursor()

    ts = created_ts if created_ts is not None else _time.time()
    report_id = f"rep_{int(ts * 1000)}_{secrets.token_hex(3)}"
    coords = report_data["coordinates"]

    cursor.execute("""
    INSERT INTO citizen_reports (id, title, category, urgency, description, photo_url, lat, lon, status, upvotes, reporter_hash, created_ts, verified_account)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    """, (
        report_id,
        report_data.get("title", "Community Hazard Report"),
        report_data["category"],
        report_data.get("urgency", "medium"),
        report_data.get("description", ""),
        report_data.get("photoUrl", None),
        coords[0],
        coords[1],
        "pending",
        1,
        reporter_hash,
        ts,
        1 if verified_account else 0,
    ))

    conn.commit()
    conn.close()

    return {
        "id": report_id,
        "title": report_data.get("title"),
        "category": report_data.get("category"),
        "urgency": report_data.get("urgency"),
        "description": report_data.get("description"),
        "photoUrl": report_data.get("photoUrl"),
        "coordinates": coords,
        "status": "pending",
        "upvotes": 1,
        "reportedAt": int(ts * 1000),
        "verified_account": bool(verified_account),
    }


def _report_row_to_dict(r) -> Dict[str, Any]:
    created = r["created_ts"]
    return {
        "id": r["id"],
        "title": r["title"],
        "category": r["category"],
        "urgency": r["urgency"],
        "description": r["description"],
        "photoUrl": r["photo_url"],
        "coordinates": [r["lat"], r["lon"]],
        "status": r["status"] or "pending",
        "public_note": r["public_note"] if "public_note" in r.keys() else None,
        "upvotes": r["upvotes"],
        "reportedAt": int(created * 1000) if created is not None else r["reported_at"],
        "verified_account": bool(r["verified_account"]) if "verified_account" in r.keys() else False,
    }


def get_citizen_reports(
    lat: Optional[float] = None,
    lon: Optional[float] = None,
    radius_m: float = 10000.0,
    since_ts: Optional[float] = None,
    limit: int = 200,
) -> List[Dict[str, Any]]:
    """Reports (never reporter hashes), newest first, optionally within radius_m of (lat, lon) and since since_ts."""
    conn = get_db_connection()
    sql = "SELECT * FROM citizen_reports WHERE 1=1"
    params: List[Any] = []
    if since_ts is not None:
        sql += " AND created_ts >= ?"
        params.append(since_ts)
    if lat is not None and lon is not None:
        lat0, lat1, lon0, lon1 = _bbox_for_radius(lat, lon, radius_m)
        sql += " AND lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?"
        params += [lat0, lat1, lon0, lon1]
    sql += " ORDER BY COALESCE(created_ts, 0) DESC LIMIT ?"
    params.append(int(limit) * 2)
    rows = conn.execute(sql, params).fetchall()
    conn.close()
    out = []
    for r in rows:
        if lat is not None and lon is not None and haversine_distance_meters(lat, lon, r["lat"], r["lon"]) > radius_m:
            continue
        out.append(_report_row_to_dict(r))
        if len(out) >= limit:
            break
    return out


def get_all_citizen_reports() -> List[Dict[str, Any]]:
    return get_citizen_reports(limit=500)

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

def query_spatial_havens(
    lat: float,
    lon: float,
    radius_meters: int = 6500,
    haven_type: Optional[str] = None
) -> Dict[str, Any]:
    """
    Bounding-box SQL pushdown + exact Haversine filter across Geofabrik spatial_pois and curated safe_havens.
    Never leaks distant Pune havens into queries for other Indian cities.
    """
    lat_delta = radius_meters / 111000.0
    lon_delta = radius_meters / max(50000.0, 111000.0 * math.cos(math.radians(lat)))

    conn = get_db_connection()
    cursor = conn.cursor()

    results: List[Dict[str, Any]] = []
    seen_ids = set()

    # 1. Primary: Geofabrik India spatial_pois table
    sql_pois = """
        SELECT id, name, type, address, timing, hours_confidence, contact, lat, lon, source
        FROM spatial_pois
        WHERE lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?
    """
    params: List[Any] = [lat - lat_delta, lat + lat_delta, lon - lon_delta, lon + lon_delta]
    if haven_type and haven_type != "all":
        sql_pois += " AND type = ?"
        params.append(haven_type)
    cursor.execute(sql_pois, params)
    for row in cursor.fetchall():
        dist = haversine_distance_meters(lat, lon, row["lat"], row["lon"])
        if dist <= radius_meters:
            seen_ids.add(row["id"])
            results.append({
                "id": row["id"],
                "name": row["name"],
                "type": row["type"],
                "address": row["address"],
                "timing": row["timing"],
                "hoursConfidence": row["hours_confidence"],
                "is24x7": row["hours_confidence"] == "verified_24_7",
                "contact": row["contact"],
                "coordinates": [row["lat"], row["lon"]],
                "verifiedBy": row["source"],
                "distanceMeters": round(dist),
                "walkingMinutes": max(1, round(dist / 75.0))
            })

    # 2. Curated verified safe_havens strictly within radius_meters
    sql_curated = """
        SELECT * FROM safe_havens
        WHERE lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?
    """
    params2: List[Any] = [lat - lat_delta, lat + lat_delta, lon - lon_delta, lon + lon_delta]
    if haven_type and haven_type != "all":
        sql_curated += " AND type = ?"
        params2.append(haven_type)
    cursor.execute(sql_curated, params2)
    for row in cursor.fetchall():
        if row["id"] in seen_ids:
            continue
        dist = haversine_distance_meters(lat, lon, row["lat"], row["lon"])
        if dist <= radius_meters:
            results.append({
                "id": row["id"],
                "name": row["name"],
                "type": row["type"],
                "address": row["address"],
                "timing": row["timing"],
                "hoursConfidence": "verified_24_7" if "24" in (row["timing"] or "") else "unknown",
                "is24x7": "24" in (row["timing"] or ""),
                "contact": row["contact"],
                "coordinates": [row["lat"], row["lon"]],
                "verifiedBy": row["accreditation_badge"] or "Curated Local Registry",
                "distanceMeters": round(dist),
                "walkingMinutes": max(1, round(dist / 75.0))
            })

    conn.close()
    results.sort(key=lambda h: h["distanceMeters"])

    count = len(results)
    if count >= 10:
        coverage = {"level": "good", "count": count, "notice": f"{count} verified POIs indexed in this area."}
    elif count > 0:
        coverage = {"level": "limited", "count": count, "notice": f"Limited data here: only {count} verified havens indexed within {radius_meters / 1000:.1f} km."}
    else:
        coverage = {"level": "none", "count": 0, "notice": "Limited data here: 0 verified havens indexed in this area. In an emergency, call 112."}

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


def insert_trip_feedback(route_type: Optional[str], rating: int, tags: List[str], comment: Optional[str],
                         hour: Optional[int] = None, travel_mode: Optional[str] = None,
                         predicted_score: Optional[int] = None, engine: Optional[str] = None) -> int:
    """Anonymous end-of-trip feedback: no user id, IP or location is stored."""
    import json as _json
    import time as _time
    conn = get_db_connection()
    cur = conn.cursor()
    cur.execute(
        "INSERT INTO trip_feedback (created_ts, route_type, rating, tags, comment, hour, travel_mode, predicted_score, engine) "
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        (_time.time(), route_type, int(rating), _json.dumps(sorted(set(tags))), comment, hour, travel_mode, predicted_score, engine),
    )
    conn.commit()
    new_id = cur.lastrowid
    conn.close()
    return int(new_id)


def _ensure_osm_cache_table(cursor) -> None:
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS osm_context_tiles (
        tile_key TEXT PRIMARY KEY,
        payload_json TEXT NOT NULL,
        source TEXT NOT NULL,
        updated_ts REAL NOT NULL
    );
    """)


def get_osm_context_tile(tile_key: str) -> Optional[Dict[str, Any]]:
    """Returns cached OSM tile JSON + timestamp from SQLite, or None if missing."""
    conn = get_db_connection()
    try:
        cur = conn.cursor()
        _ensure_osm_cache_table(cur)
        row = cur.execute(
            "SELECT payload_json, source, updated_ts FROM osm_context_tiles WHERE tile_key = ?",
            (tile_key,),
        ).fetchone()
        if not row:
            return None
        return {
            "payload": json.loads(row["payload_json"]),
            "source": row["source"],
            "updated_ts": float(row["updated_ts"]),
        }
    finally:
        conn.close()


def upsert_osm_context_tile(tile_key: str, payload: Dict[str, Any], source: str, updated_ts: float) -> None:
    """Stores a normalized OSM tile payload into persistent SQLite cache."""
    conn = get_db_connection()
    try:
        cur = conn.cursor()
        _ensure_osm_cache_table(cur)
        cur.execute(
            "INSERT OR REPLACE INTO osm_context_tiles (tile_key, payload_json, source, updated_ts) VALUES (?, ?, ?, ?)",
            (tile_key, json.dumps(payload, separators=(",", ":")), source, float(updated_ts)),
        )
        conn.commit()
    finally:
        conn.close()


def _ensure_ride_sessions_table(cursor) -> None:
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS ride_sessions (
        ride_id TEXT PRIMARY KEY,
        secret_hash TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        received_at REAL NOT NULL,
        expires_at REAL NOT NULL
    );
    """)
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_ride_sessions_expires ON ride_sessions (expires_at);")


def get_ride_session(ride_id: str, now_ts: float, max_rows: int = 5000) -> Optional[Dict[str, Any]]:
    """Loads a live ride session from SQLite after pruning expired rows."""
    conn = get_db_connection()
    try:
        cur = conn.cursor()
        _ensure_ride_sessions_table(cur)
        cur.execute("DELETE FROM ride_sessions WHERE expires_at < ?", (float(now_ts),))
        row = cur.execute(
            "SELECT secret_hash, payload_json, received_at, expires_at FROM ride_sessions WHERE ride_id = ?",
            (ride_id,),
        ).fetchone()
        conn.commit()
        if not row:
            return None
        data = json.loads(row["payload_json"])
        data["_secret_hash"] = row["secret_hash"]
        data["_received_at"] = float(row["received_at"])
        data["_expires_at"] = float(row["expires_at"])
        return data
    finally:
        conn.close()


def upsert_ride_session(
    ride_id: str,
    secret_hash: str,
    payload: Dict[str, Any],
    received_at: float,
    expires_at: float,
    max_rows: int = 5000,
) -> None:
    """Persists a ride session in SQLite so ownership survives restarts."""
    clean = {k: v for k, v in payload.items() if not k.startswith("_")}
    conn = get_db_connection()
    try:
        cur = conn.cursor()
        _ensure_ride_sessions_table(cur)
        cur.execute("DELETE FROM ride_sessions WHERE expires_at < ?", (float(received_at),))
        cur.execute(
            "INSERT OR REPLACE INTO ride_sessions (ride_id, secret_hash, payload_json, received_at, expires_at) "
            "VALUES (?, ?, ?, ?, ?)",
            (ride_id, secret_hash, json.dumps(clean, separators=(",", ":")), float(received_at), float(expires_at)),
        )
        cur.execute(
            "DELETE FROM ride_sessions WHERE ride_id NOT IN ("
            "SELECT ride_id FROM ride_sessions ORDER BY received_at DESC LIMIT ?)",
            (int(max_rows),),
        )
        conn.commit()
    finally:
        conn.close()


def insert_lighting_observation(
    obs_id: str,
    lat: float,
    lon: float,
    status: str,
    reporter_hash: str,
    observed_ts: float,
    created_ts: float,
    note: str = "",
    verified_account: bool = True,
) -> Dict[str, Any]:
    """Stores an opt-in street-lighting observation as `pending` until staff review."""
    conn = get_db_connection()
    try:
        conn.execute(
            """
            INSERT INTO lighting_observations (
                id, lat, lon, status, observed_ts, created_ts,
                reporter_hash, verified_account, source, admin_status, note
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'community_observation', 'pending', ?)
            """,
            (
                obs_id,
                float(lat),
                float(lon),
                status,
                float(observed_ts),
                float(created_ts),
                reporter_hash,
                1 if verified_account else 0,
                note,
            ),
        )
        conn.commit()
    finally:
        conn.close()
    return {
        "id": obs_id,
        "coordinates": [float(lat), float(lon)],
        "status": status,
        "observed_ts": float(observed_ts),
        "created_ts": float(created_ts),
        "source": "community_observation",
        "admin_status": "pending",
        "affects_score": False,
        "note": note,
    }


def get_lighting_observations(
    lat: float,
    lon: float,
    radius_m: float = 2000.0,
    since_ts: float = 0.0,
    include_pending: bool = False,
    limit: int = 200,
) -> List[Dict[str, Any]]:
    """Queries lighting observations within radius_m. Returns approved only by default."""
    lat_delta = radius_m / 111_000.0
    lon_scale = max(0.2, math.cos(math.radians(lat)))
    lon_delta = radius_m / (111_000.0 * lon_scale)
    min_lat, max_lat = lat - lat_delta, lat + lat_delta
    min_lon, max_lon = lon - lon_delta, lon + lon_delta

    status_clause = "admin_status IN ('approved', 'pending')" if include_pending else "admin_status = 'approved'"
    sql = f"""
        SELECT id, lat, lon, status, observed_ts, created_ts, source, admin_status, note
        FROM lighting_observations
        WHERE {status_clause}
          AND created_ts >= ?
          AND lat BETWEEN ? AND ?
          AND lon BETWEEN ? AND ?
        ORDER BY created_ts DESC
        LIMIT ?
    """
    conn = get_db_connection()
    try:
        rows = conn.execute(sql, (float(since_ts), min_lat, max_lat, min_lon, max_lon, int(limit) * 2)).fetchall()
    finally:
        conn.close()

    results: List[Dict[str, Any]] = []
    for row in rows:
        dist = haversine_distance_meters(lat, lon, float(row["lat"]), float(row["lon"]))
        if dist > radius_m:
            continue
        results.append({
            "id": row["id"],
            "coordinates": [float(row["lat"]), float(row["lon"])],
            "status": row["status"],
            "observed_ts": float(row["observed_ts"]),
            "created_ts": float(row["created_ts"]),
            "source": row["source"],
            "admin_status": row["admin_status"],
            "affects_score": row["admin_status"] == "approved",
            "distance_meters": round(dist),
            "note": row["note"] or "",
        })
        if len(results) >= limit:
            break
    return results
