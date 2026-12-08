"""
Ingests verified safety POIs (police, hospital, pharmacy, women_shelter, 24/7 fuel)
from a Geofabrik India OSM extract (.osm.pbf via pyosmium OR .osm XML) into the
SQLite spatial_pois table (api/lantern_local.db) with honest hours_confidence.

Usage:
  python scripts/ingest_geofabrik_india.py path/to/india-latest.osm.pbf
  python scripts/ingest_geofabrik_india.py path/to/sample_city.osm
"""

import os
import sys
import sqlite3
import xml.etree.ElementTree as ET

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, REPO)
from api.database import init_database, LOCAL_DB_PATH

def classify_tags(tags: dict):
    amenity = (tags.get("amenity") or "").lower()
    social = (tags.get("social_facility") or "").lower()
    if amenity == "police":
        poi_type = "police"
    elif amenity in ("hospital", "clinic"):
        poi_type = "hospital"
    elif amenity == "pharmacy":
        poi_type = "pharmacy"
    elif social in ("shelter", "women_shelter", "crisis_centre"):
        poi_type = "women_shelter"
    elif amenity == "fuel" and "24/7" in (tags.get("opening_hours") or ""):
        poi_type = "supermart_247"
    else:
        return None

    raw_hours = (tags.get("opening_hours") or "").strip()
    if raw_hours:
        timing = raw_hours
        confidence = "verified_24_7" if "24/7" in raw_hours.lower() else "unknown"
    elif poi_type in ("police", "hospital", "women_shelter"):
        timing = "Hours unverified (likely open)"
        confidence = "likely"
    else:
        timing = "Operating hours unknown"
        confidence = "unknown"

    name = tags.get("name") or tags.get("name:en") or f"{poi_type.replace('_', ' ').title()}"
    addr_parts = [tags.get("addr:street"), tags.get("addr:suburb"), tags.get("addr:city"), tags.get("addr:state")]
    address = ", ".join([p for p in addr_parts if p]) or "OpenStreetMap India"
    contact = tags.get("phone") or tags.get("contact:phone")
    return poi_type, name, address, timing, confidence, contact

def ingest_osm_xml(xml_path: str, db_path: str = LOCAL_DB_PATH) -> int:
    init_database(db_path)
    conn = sqlite3.connect(db_path)
    cur = conn.cursor()
    batch = []
    for _event, elem in ET.iterparse(xml_path, events=("end",)):
        if elem.tag == "node":
            lat = elem.attrib.get("lat")
            lon = elem.attrib.get("lon")
            nid = elem.attrib.get("id")
            if lat and lon and nid:
                tags = {t.attrib["k"]: t.attrib["v"] for t in elem.findall("tag") if "k" in t.attrib and "v" in t.attrib}
                parsed = classify_tags(tags)
                if parsed:
                    poi_type, name, address, timing, confidence, contact = parsed
                    batch.append((f"osm_{nid}", name, poi_type, address, timing, confidence, contact, float(lat), float(lon), "Geofabrik India OSM"))
            elem.clear()
            if len(batch) >= 1000:
                cur.executemany(
                    "INSERT OR REPLACE INTO spatial_pois (id, name, type, address, timing, hours_confidence, contact, lat, lon, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                    batch
                )
                batch.clear()
    if batch:
        cur.executemany(
            "INSERT OR REPLACE INTO spatial_pois (id, name, type, address, timing, hours_confidence, contact, lat, lon, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            batch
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

    init_database(db_path)
    conn = sqlite3.connect(db_path)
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
                batch.append((f"osm_{n.id}", name, poi_type, address, timing, confidence, contact, n.location.lat, n.location.lon, "Geofabrik India OSM"))
                if len(batch) >= 2000:
                    cur.executemany(
                        "INSERT OR REPLACE INTO spatial_pois (id, name, type, address, timing, hours_confidence, contact, lat, lon, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                        batch
                    )
                    conn.commit()
                    batch.clear()

    PoiHandler().apply_file(pbf_path)
    if batch:
        cur.executemany(
            "INSERT OR REPLACE INTO spatial_pois (id, name, type, address, timing, hours_confidence, contact, lat, lon, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            batch
        )
        conn.commit()
    total = cur.execute("SELECT COUNT(*) FROM spatial_pois").fetchone()[0]
    conn.close()
    return total

if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("Usage: python scripts/ingest_geofabrik_india.py <path-to-osm-or-pbf>")
        sys.exit(1)
    src = sys.argv[1]
    count = ingest_pbf(src) if src.endswith(".pbf") else ingest_osm_xml(src)
    print(f"[INGEST] spatial_pois count = {count}")
