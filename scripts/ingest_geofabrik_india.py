"""
Ingests safety POIs (police, hospital, pharmacy, shelter, 24/7 fuel) from an
OpenStreetMap extract (.osm XML with nodes/ways/relations, or .osm.pbf via
pyosmium) into the SQLite spatial_pois table (api/surakshit_local.db).

Usage:
  python scripts/ingest_geofabrik_india.py --fetch-pune-pcmc
  python scripts/ingest_geofabrik_india.py data/pune_pcmc_osm.osm
  python scripts/ingest_geofabrik_india.py path/to/india-latest.osm.pbf
"""

import os
import sys
import sqlite3
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, REPO)
from api.database import init_database, LOCAL_DB_PATH

DEFAULT_PUNE_OSM_PATH = os.path.join(REPO, "data", "pune_pcmc_osm.osm")
# Covers Pune Municipal Corporation & Pimpri-Chinchwad (PCMC): Katraj to Nigdi/Bhosari, Hinjawadi to Hadapsar/Magarpatta
PUNE_PCMC_BBOX = (18.35, 73.65, 18.75, 74.05)


def ensure_spatial_pois_table(conn: sqlite3.Connection) -> None:
    """Guarantees spatial_pois exists in whatever SQLite db_path the caller opened."""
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
        source TEXT NOT NULL DEFAULT 'OpenStreetMap'
    );
    """)
    conn.execute("CREATE INDEX IF NOT EXISTS idx_spatial_pois_lat_lon ON spatial_pois (lat, lon);")
    conn.commit()


def classify_tags(tags: dict):
    amenity = (tags.get("amenity") or "").lower()
    social = (tags.get("social_facility") or "").lower()
    healthcare = (tags.get("healthcare") or "").lower()
    shelter_type = (tags.get("shelter_type") or "").lower()

    if amenity == "police":
        poi_type = "police"
    elif amenity in ("hospital", "clinic", "doctors") or healthcare in ("hospital", "clinic"):
        poi_type = "hospital"
    elif amenity == "pharmacy":
        poi_type = "pharmacy"
    elif social in ("shelter", "women_shelter", "crisis_centre", "group_home", "homeless_shelter"):
        poi_type = "women_shelter"
    elif amenity == "shelter" and shelter_type != "public_transport":
        poi_type = "crisis_shelter"
    elif amenity == "fuel" and "24/7" in (tags.get("opening_hours") or ""):
        poi_type = "supermart_247"
    else:
        return None

    raw_hours = (tags.get("opening_hours") or "").strip()
    if raw_hours:
        timing = raw_hours
        confidence = "verified_24_7" if "24/7" in raw_hours.lower() else "unknown"
    elif poi_type in ("police", "hospital", "women_shelter", "crisis_shelter"):
        timing = "Hours unverified (likely open)"
        confidence = "likely"
    else:
        timing = "Operating hours unknown"
        confidence = "unknown"

    name = (tags.get("name") or tags.get("name:en") or "").strip()
    if not name:
        # Skip unnamed roadside bus/rain sheds (`amenity=shelter` without name) and unnamed clinics/pharmacies;
        # keep explicit social_facility shelters and police stations even if unnamed.
        if poi_type not in ("police", "women_shelter"):
            return None
        name = f"{poi_type.replace('_', ' ').title()} (OSM)"

    addr_parts = [
        tags.get("addr:street"),
        tags.get("addr:suburb") or tags.get("addr:neighbourhood"),
        tags.get("addr:city") or tags.get("addr:district"),
        tags.get("addr:state"),
    ]
    address = ", ".join([p for p in addr_parts if p]) or "Pune & PCMC (OpenStreetMap)"
    contact = tags.get("phone") or tags.get("contact:phone") or tags.get("contact:mobile")
    return poi_type, name, address, timing, confidence, contact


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
                    poi_type, name, address, timing, confidence, contact = parsed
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
                    ))
            elem.clear()
            if len(batch) >= 1000:
                cur.executemany(
                    "INSERT OR REPLACE INTO spatial_pois (id, name, type, address, timing, hours_confidence, contact, lat, lon, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                    batch,
                )
                batch.clear()

    if batch:
        cur.executemany(
            "INSERT OR REPLACE INTO spatial_pois (id, name, type, address, timing, hours_confidence, contact, lat, lon, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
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
                poi_type, name, address, timing, confidence, contact = parsed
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
                ))
                if len(batch) >= 2000:
                    cur.executemany(
                        "INSERT OR REPLACE INTO spatial_pois (id, name, type, address, timing, hours_confidence, contact, lat, lon, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                        batch,
                    )
                    conn.commit()
                    batch.clear()

    PoiHandler().apply_file(pbf_path)
    if batch:
        cur.executemany(
            "INSERT OR REPLACE INTO spatial_pois (id, name, type, address, timing, hours_confidence, contact, lat, lon, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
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
      nwr["amenity"~"hospital|clinic"]({s},{w},{n},{e});
      nwr["amenity"="shelter"]({s},{w},{n},{e});
      nwr["social_facility"~"shelter|women_shelter|crisis_centre|group_home|homeless_shelter"]({s},{w},{n},{e});
      node["amenity"="pharmacy"]({s},{w},{n},{e});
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
