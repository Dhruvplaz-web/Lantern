"""
Ingests safety POIs (police, real hospitals, women's/crisis shelters, and confirmed 24/7
walk-in refuges) from an OpenStreetMap extract (.osm XML or .osm.pbf via pyosmium)
into the SQLite spatial_pois table (api/surakshit_local.db).

Usage:
  python scripts/ingest_geofabrik_india.py --fetch-pune-pcmc
  python scripts/ingest_geofabrik_india.py data/pune_pcmc_osm.osm
  python scripts/ingest_geofabrik_india.py path/to/india-latest.osm.pbf
"""

import os
import re
import sys
import sqlite3
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, REPO)
from api.database import init_database, LOCAL_DB_PATH

DEFAULT_PUNE_OSM_PATH = os.path.join(REPO, "data", "pune_pcmc_osm.osm")
# Covers Pune Municipal Corporation & Pimpri-Chinchwad (PCMC)
PUNE_PCMC_BBOX = (18.35, 73.65, 18.75, 74.05)

_DOUBTFUL_HOSPITAL_PATTERN = re.compile(
    r"\b(clinic|clinics|polyclinic|polyclinics|dent|dental|dentist|orthodont|endodont|"
    r"skin|hair|derma|dermatology|cosmetic|trichology|laser|aesthetic|beauty|"
    r"physiotherapy|physio|pathology|sonography|laboratory|optician|optical|"
    r"homeopathy|homeopathic|ayurved|ayurvedic|unani|ivf|fertility|dispensary|"
    r"chemist|medicals|nephrocare|nutrition|wellness|eye\s+care|eye\s+clinic|"
    r"eye\s+hospital|eye\s+institute|cardiac\s+clinic|kidney|joint\s+replacement|"
    r"orthopaedic|orthopedic|fracture|ent\s+hospital|ent\s+clinic|rehabilitation|"
    r"specialist\s+surgeon|liver\s+transplant)\b",
    re.IGNORECASE,
)

_NON_SHELTER_TERMS = re.compile(
    r"\b(slum|katta|gazebo|guest\s*house|guest\s*houe|hostel|pg|paying\s*guest|"
    r"vruddhashram|old[\s-]*age|senior|balsangopan|orphanage|bhavan|nivara|athashree)\b|"
    r"वसतिगृह|वृद्धाश्रम",
    re.IGNORECASE,
)


def is_valid_hospital_name(name: str, tags: dict | None = None) -> bool:
    """Rejects clinics, dentists, skin/hair/aesthetic and specialist practices even if mis-tagged amenity=hospital."""
    low = (name or "").strip().lower()
    if not low or low == "xyz hospital":
        return False

    # Keep known full multi-specialty hospitals that happen to carry "Clinic" in their historical name
    if "ruby hall clinic" in low:
        return True

    if _DOUBTFUL_HOSPITAL_PATTERN.search(low):
        # Allow multi-specialty general hospitals explicitly named General Hospital
        if not ("general hospital" in low and not any(t in low for t in ("dent", "skin", "hair", "clinic", "eye", "laser"))):
            return False

    # Reject standalone diagnostic/scan centres unless clearly a hospital
    if any(w in low for w in ("diagnostic", "diagnostics")) and "hospital" not in low:
        return False

    # Reject solo doctor names ("Dr. X") that aren't hospitals/memorials/institutes
    if re.match(r"^dr\.?\s", low) and not any(w in low for w in ("hospital", "memorial", "medical college", "institute")):
        return False

    # Reject plain "X Medical" retail shops
    if low.endswith(" medical") and "hospital" not in low:
        return False

    if tags:
        spec = (tags.get("healthcare:speciality") or "").lower()
        if any(s in spec for s in ("dental", "dermatology", "ophthalmology", "cosmetic", "ayurveda", "homeopathy")):
            if "general" not in spec and "emergency" not in spec:
                return False

    return True


def ensure_spatial_pois_table(conn: sqlite3.Connection) -> None:
    """Guarantees spatial_pois exists (including is_emergency) in the opened SQLite DB."""
    conn.execute("""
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
    cols = {r[1] for r in conn.execute("PRAGMA table_info(spatial_pois)").fetchall()}
    if "is_emergency" not in cols:
        conn.execute("ALTER TABLE spatial_pois ADD COLUMN is_emergency INTEGER NOT NULL DEFAULT 0;")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_spatial_pois_lat_lon ON spatial_pois (lat, lon);")
    conn.commit()


def classify_tags(tags: dict):
    amenity = (tags.get("amenity") or "").lower()
    social = (tags.get("social_facility") or "").lower()
    social_for = (tags.get("social_facility:for") or "").lower()
    raw_hours = (tags.get("opening_hours") or "").strip()
    is_confirmed_24_7 = "24/7" in raw_hours.lower()
    is_emergency = 1 if (tags.get("emergency") or "").lower() == "yes" else 0
    name = (tags.get("name") or tags.get("name:en") or "").strip()

    if amenity == "police":
        poi_type = "police"
        if not name:
            name = "Unnamed police point"
    elif amenity == "hospital":
        if not name or not is_valid_hospital_name(name, tags):
            return None
        poi_type = "hospital"
    elif social in ("women_shelter", "crisis_centre") or (
        social == "shelter"
        and any(k in f"{social_for} {name}".lower() for k in ("women", "girl", "victim", "domestic", "sakhi", "one stop", "crisis"))
    ):
        if _NON_SHELTER_TERMS.search(name or ""):
            return None
        poi_type = "women_shelter"
        if not name:
            name = "Women's Shelter / Crisis Centre"
    elif amenity in ("pharmacy", "fuel") and is_confirmed_24_7 and name:
        poi_type = "pharmacy_247" if amenity == "pharmacy" else "supermart_247"
    else:
        # Exclude clinics, dentists, unclassified amenity=shelter, group homes, guest houses, hostels, katta sitting spots, slums, and places without confirmed 24/7 hours
        return None

    if raw_hours:
        timing = raw_hours
        confidence = "verified_24_7" if is_confirmed_24_7 else "unknown"
    elif poi_type in ("police", "hospital", "women_shelter"):
        # Hours are not assumed 24/7 when missing in OSM
        timing = "Hours unverified (likely open)"
        confidence = "likely"
    else:
        timing = "Operating hours unknown"
        confidence = "unknown"

    addr_parts = [
        tags.get("addr:street"),
        tags.get("addr:suburb") or tags.get("addr:neighbourhood"),
        tags.get("addr:city") or tags.get("addr:district"),
        tags.get("addr:state"),
    ]
    address = ", ".join([p for p in addr_parts if p]) or "Pune & PCMC (OpenStreetMap)"
    contact = tags.get("phone") or tags.get("contact:phone") or tags.get("contact:mobile")
    return poi_type, name, address, timing, confidence, contact, is_emergency


def _extract_coords(elem: ET.Element):
    lat = elem.attrib.get("lat")
    lon = elem.attrib.get("lon")
    if lat and lon:
        return float(lat), float(lon)
    center = elem.find("center")
    if center is not None and center.attrib.get("lat") and center.attrib.get("lon"):
        return float(center.attrib["lat"]), float(center.attrib["lon"])
    return None


def ingest_osm_xml(
    xml_path: str,
    db_path: str = LOCAL_DB_PATH,
    source_label: str = "OpenStreetMap",
) -> int:
    if os.path.abspath(db_path) == os.path.abspath(LOCAL_DB_PATH):
        init_database()
    conn = sqlite3.connect(db_path)
    ensure_spatial_pois_table(conn)
    cur = conn.cursor()
    batch = []

    for _event, elem in ET.iterparse(xml_path, events=("end",)):
        if elem.tag in ("node", "way", "relation"):
            coords = _extract_coords(elem)
            eid = elem.attrib.get("id")
            if coords and eid:
                tags = {
                    t.attrib["k"]: t.attrib["v"]
                    for t in elem.findall("tag")
                    if "k" in t.attrib and "v" in t.attrib
                }
                parsed = classify_tags(tags)
                if parsed:
                    poi_type, name, address, timing, confidence, contact, is_emergency = parsed
                    poi_id = f"osm_{eid}" if elem.tag == "node" else f"osm_{elem.tag}_{eid}"
                    batch.append((
                        poi_id,
                        name,
                        poi_type,
                        address,
                        timing,
                        confidence,
                        contact,
                        coords[0],
                        coords[1],
                        source_label,
                        is_emergency,
                    ))
            elem.clear()
            if len(batch) >= 1000:
                cur.executemany(
                    "INSERT OR REPLACE INTO spatial_pois (id, name, type, address, timing, hours_confidence, contact, lat, lon, source, is_emergency) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                    batch,
                )
                batch.clear()

    if batch:
        cur.executemany(
            "INSERT OR REPLACE INTO spatial_pois (id, name, type, address, timing, hours_confidence, contact, lat, lon, source, is_emergency) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            batch,
        )
    conn.commit()
    total = cur.execute("SELECT COUNT(*) FROM spatial_pois").fetchone()[0]
    conn.close()
    return total


def ingest_pbf(pbf_path: str, db_path: str = LOCAL_DB_PATH) -> int:
    try:
        import osmium
    except ImportError as exc:
        raise RuntimeError("Install pyosmium (`pip install osmium`) to ingest .osm.pbf extracts.") from exc

    if os.path.abspath(db_path) == os.path.abspath(LOCAL_DB_PATH):
        init_database()
    conn = sqlite3.connect(db_path)
    ensure_spatial_pois_table(conn)
    cur = conn.cursor()
    batch = []

    class PoiHandler(osmium.SimpleHandler):
        def node(self, n):
            if not n.location.valid() or not n.tags:
                return
            tags = {t.k: t.v for t in n.tags}
            parsed = classify_tags(tags)
            if parsed:
                poi_type, name, address, timing, confidence, contact, is_emergency = parsed
                batch.append((
                    f"osm_{n.id}",
                    name,
                    poi_type,
                    address,
                    timing,
                    confidence,
                    contact,
                    n.location.lat,
                    n.location.lon,
                    "Geofabrik India OSM",
                    is_emergency,
                ))
                if len(batch) >= 2000:
                    cur.executemany(
                        "INSERT OR REPLACE INTO spatial_pois (id, name, type, address, timing, hours_confidence, contact, lat, lon, source, is_emergency) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                        batch,
                    )
                    conn.commit()
                    batch.clear()

    PoiHandler().apply_file(pbf_path)
    if batch:
        cur.executemany(
            "INSERT OR REPLACE INTO spatial_pois (id, name, type, address, timing, hours_confidence, contact, lat, lon, source, is_emergency) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            batch,
        )
        conn.commit()
    total = cur.execute("SELECT COUNT(*) FROM spatial_pois").fetchone()[0]
    conn.close()
    return total


def fetch_pune_pcmc_osm(out_path: str = DEFAULT_PUNE_OSM_PATH) -> str:
    """Downloads compact (<1 MB) Pune & PCMC emergency POIs XML from OpenStreetMap Overpass."""
    s, w, n, e = PUNE_PCMC_BBOX
    query = f"""
    [out:xml][timeout:30];
    (
      nwr["amenity"="police"]({s},{w},{n},{e});
      nwr["amenity"="hospital"]({s},{w},{n},{e});
      nwr["social_facility"~"women_shelter|crisis_centre|shelter"]({s},{w},{n},{e});
      node["amenity"="pharmacy"]["opening_hours"~"24/7"]({s},{w},{n},{e});
    );
    out center;
    """.strip()

    body = urllib.parse.urlencode({"data": query}).encode("utf-8")
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    last_err = None
    for ep in ("https://overpass-api.de/api/interpreter", "https://lz4.overpass-api.de/api/interpreter"):
        try:
            req = urllib.request.Request(
                ep,
                data=body,
                headers={
                    "Content-Type": "application/x-www-form-urlencoded",
                    "User-Agent": "SurakshitPath-OSM-Ingest/1.0",
                },
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=45) as resp:
                xml_bytes = resp.read()
                if b"<osm" not in xml_bytes:
                    raise RuntimeError(f"Unexpected non-OSM payload from {ep}")
                with open(out_path, "wb") as f:
                    f.write(xml_bytes)
                return out_path
        except Exception as exc:
            last_err = exc
    raise RuntimeError(f"Failed to download Pune & PCMC OSM extract: {last_err}")


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("Usage: python scripts/ingest_geofabrik_india.py [--fetch-pune-pcmc | <path-to-osm-or-pbf>]")
        sys.exit(1)
    arg = sys.argv[1]
    if arg == "--fetch-pune-pcmc":
        out = sys.argv[2] if len(sys.argv) >= 3 else DEFAULT_PUNE_OSM_PATH
        xml_file = fetch_pune_pcmc_osm(out)
        size_kb = os.path.getsize(xml_file) / 1024.0
        count = ingest_osm_xml(xml_file, source_label="OpenStreetMap (Pune & PCMC)")
        print(f"[FETCH] Saved {xml_file} ({size_kb:.1f} KB)")
        print(f"[INGEST] spatial_pois count = {count}")
    else:
        count = ingest_pbf(arg) if arg.endswith(".pbf") else ingest_osm_xml(arg)
        print(f"[INGEST] spatial_pois count = {count}")
