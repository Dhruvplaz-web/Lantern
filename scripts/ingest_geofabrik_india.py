"""
Imports safe-haven places (police, hospitals, pharmacies, shelters, 24/7 fuel) from an
OpenStreetMap extract (Geofabrik India .osm.pbf, or .osm XML for small tests) into the SQLite
spatial_pois table, with honest opening-hours confidence.

Handles all three ways places are mapped in OSM:
  - points (nodes),
  - building outlines (closed ways)  -> centroid of the outline,
  - multipolygons (relations)        -> centroid of the outer ways.
Each run REPLACES the previous OSM snapshot in a single transaction (places deleted from OSM
disappear; readers never see a half-imported table) and records the import time and file date
in app_meta ("osm_pois_imported_at", "osm_pois_source_file").

Usage:
  python scripts/ingest_geofabrik_india.py path/to/india-latest.osm.pbf   (needs: pip install osmium)
  python scripts/ingest_geofabrik_india.py path/to/sample.osm
"""
import os
import sqlite3
import sys
import time
import xml.etree.ElementTree as ET
from typing import Dict, Iterable, List, Optional, Set, Tuple

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, REPO)

from api.database import init_database, LOCAL_DB_PATH  # noqa: E402

SOURCE = "Geofabrik India OSM"
Row = Tuple[str, str, str, str, str, str, Optional[str], float, float, str]


def classify_tags(tags: Dict[str, str]):
    amenity = (tags.get("amenity") or "").lower()
    social = (tags.get("social_facility") or "").lower()
    emergency = (tags.get("emergency") or "").lower()
    if amenity == "police":
        poi_type = "police"
    elif amenity == "hospital":
        poi_type = "hospital"
    elif amenity == "clinic" and emergency == "yes":
        # Ordinary clinics usually close at night; only those tagged with an emergency department count.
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

    name = tags.get("name:en") or tags.get("name") or poi_type.replace("_", " ").title()
    addr_parts = [tags.get("addr:housename"), tags.get("addr:street"), tags.get("addr:suburb"), tags.get("addr:city"), tags.get("addr:state")]
    address = ", ".join([p for p in addr_parts if p]) or "Address not in OpenStreetMap"
    contact = tags.get("phone") or tags.get("contact:phone") or tags.get("emergency:phone")
    return poi_type, name[:200], address[:300], timing[:200], confidence, (contact[:60] if contact else None)


def _row(osm_kind: str, osm_id: int, parsed, lat: float, lon: float) -> Row:
    poi_type, name, address, timing, confidence, contact = parsed
    return (f"osm_{osm_kind}{osm_id}", name, poi_type, address, timing, confidence, contact, float(lat), float(lon), SOURCE)


class _Collector:
    """Accumulates the three passes' state independent of file format."""

    def __init__(self) -> None:
        self.rows: List[Row] = []
        self.way_tags: Dict[int, tuple] = {}            # matching ways -> parsed tags
        self.rel_tags: Dict[int, tuple] = {}            # matching relations -> parsed tags
        self.rel_outer_ways: Dict[int, List[int]] = {}  # relation -> outer member way ids
        self.way_nodes: Dict[int, List[int]] = {}       # needed way -> node refs
        self.node_loc: Dict[int, Tuple[float, float]] = {}

    def needed_ways(self) -> Set[int]:
        needed = set(self.way_tags)
        for ways in self.rel_outer_ways.values():
            needed.update(ways)
        return needed

    def needed_nodes(self) -> Set[int]:
        out: Set[int] = set()
        for refs in self.way_nodes.values():
            out.update(refs)
        return out

    @staticmethod
    def _centroid(points: Iterable[Tuple[float, float]]) -> Optional[Tuple[float, float]]:
        pts = list(dict.fromkeys(points))  # unique, order kept (closed rings repeat the first node)
        if not pts:
            return None
        return sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)

    def finish(self) -> List[Row]:
        for wid, parsed in self.way_tags.items():
            c = self._centroid(self.node_loc[n] for n in self.way_nodes.get(wid, []) if n in self.node_loc)
            if c:
                self.rows.append(_row("w", wid, parsed, c[0], c[1]))
        for rid, parsed in self.rel_tags.items():
            pts = (self.node_loc[n] for w in self.rel_outer_ways.get(rid, []) for n in self.way_nodes.get(w, []) if n in self.node_loc)
            c = self._centroid(pts)
            if c:
                self.rows.append(_row("r", rid, parsed, c[0], c[1]))
        return self.rows


def _collect_xml(path: str) -> List[Row]:
    col = _Collector()

    def tags_of(elem) -> Dict[str, str]:
        return {t.attrib["k"]: t.attrib["v"] for t in elem.findall("tag") if "k" in t.attrib and "v" in t.attrib}

    # Pass 1: matching nodes, ways and relations
    for _e, elem in ET.iterparse(path, events=("end",)):
        if elem.tag == "node":
            parsed = classify_tags(tags_of(elem))
            if parsed and elem.attrib.get("lat") and elem.attrib.get("lon"):
                col.rows.append(_row("", int(elem.attrib["id"]), parsed, float(elem.attrib["lat"]), float(elem.attrib["lon"])))
            elem.clear()
        elif elem.tag == "way":
            parsed = classify_tags(tags_of(elem))
            if parsed:
                col.way_tags[int(elem.attrib["id"])] = parsed
            elem.clear()
        elif elem.tag == "relation":
            tags = tags_of(elem)
            parsed = classify_tags(tags) if tags.get("type") == "multipolygon" else None
            if parsed:
                rid = int(elem.attrib["id"])
                col.rel_tags[rid] = parsed
                col.rel_outer_ways[rid] = [int(m.attrib["ref"]) for m in elem.findall("member")
                                           if m.attrib.get("type") == "way" and m.attrib.get("role", "outer") in ("outer", "")]
            elem.clear()

    # Pass 2: node refs of needed ways
    needed_ways = col.needed_ways()
    for _e, elem in ET.iterparse(path, events=("end",)):
        if elem.tag == "way":
            wid = int(elem.attrib["id"])
            if wid in needed_ways:
                col.way_nodes[wid] = [int(nd.attrib["ref"]) for nd in elem.findall("nd")]
            elem.clear()
        elif elem.tag in ("node", "relation"):
            elem.clear()

    # Pass 3: locations of needed nodes
    needed_nodes = col.needed_nodes()
    for _e, elem in ET.iterparse(path, events=("end",)):
        if elem.tag == "node":
            nid = int(elem.attrib["id"])
            if nid in needed_nodes:
                col.node_loc[nid] = (float(elem.attrib["lat"]), float(elem.attrib["lon"]))
            elem.clear()
        elif elem.tag in ("way", "relation"):
            elem.clear()

    return col.finish()


def _collect_pbf(path: str) -> List[Row]:
    try:
        import osmium
    except ImportError as exc:
        raise RuntimeError("Install pyosmium (`pip install osmium`) to import .osm.pbf extracts.") from exc

    col = _Collector()

    class Pass1(osmium.SimpleHandler):
        def node(self, n):
            if n.tags and n.location.valid():
                parsed = classify_tags({t.k: t.v for t in n.tags})
                if parsed:
                    col.rows.append(_row("", n.id, parsed, n.location.lat, n.location.lon))

        def way(self, w):
            if w.tags:
                parsed = classify_tags({t.k: t.v for t in w.tags})
                if parsed:
                    col.way_tags[w.id] = parsed

        def relation(self, r):
            if r.tags and r.tags.get("type") == "multipolygon":
                parsed = classify_tags({t.k: t.v for t in r.tags})
                if parsed:
                    col.rel_tags[r.id] = parsed
                    col.rel_outer_ways[r.id] = [m.ref for m in r.members if m.type == "w" and m.role in ("outer", "")]

    class Pass2(osmium.SimpleHandler):
        def __init__(self, needed: Set[int]):
            super().__init__()
            self.needed = needed

        def way(self, w):
            if w.id in self.needed:
                col.way_nodes[w.id] = [nd.ref for nd in w.nodes]

    class Pass3(osmium.SimpleHandler):
        def __init__(self, needed: Set[int]):
            super().__init__()
            self.needed = needed

        def node(self, n):
            if n.id in self.needed and n.location.valid():
                col.node_loc[n.id] = (n.location.lat, n.location.lon)

    Pass1().apply_file(path)
    Pass2(col.needed_ways()).apply_file(path)
    Pass3(col.needed_nodes()).apply_file(path)
    return col.finish()


def write_snapshot(rows: List[Row], source_file: str, db_path: str = LOCAL_DB_PATH) -> int:
    """Atomically replaces all previous OSM-imported rows with `rows`. Returns the new OSM row count."""
    init_database(db_path)
    conn = sqlite3.connect(db_path, timeout=30, isolation_level=None)
    try:
        return _write_rows(conn, rows, source_file)
    finally:
        conn.close()  # also on errors, so the file is never left locked (matters on Windows)


def _write_rows(conn: sqlite3.Connection, rows: List[Row], source_file: str) -> int:
    try:
        conn.execute("BEGIN IMMEDIATE")
        conn.execute("DELETE FROM spatial_pois WHERE source = ?", (SOURCE,))
        conn.executemany(
            "INSERT OR REPLACE INTO spatial_pois (id, name, type, address, timing, hours_confidence, contact, lat, lon, source) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            rows,
        )
        now = str(time.time())
        conn.execute("INSERT OR REPLACE INTO app_meta (key, value) VALUES ('osm_pois_imported_at', ?)", (now,))
        conn.execute("INSERT OR REPLACE INTO app_meta (key, value) VALUES ('osm_pois_source_file', ?)", (os.path.basename(source_file),))
        conn.execute("COMMIT")
    except Exception:
        conn.execute("ROLLBACK")
        raise
    (count,) = conn.execute("SELECT COUNT(*) FROM spatial_pois WHERE source = ?", (SOURCE,)).fetchone()
    return int(count)


def ingest(path: str, db_path: str = LOCAL_DB_PATH) -> int:
    rows = _collect_pbf(path) if path.endswith(".pbf") else _collect_xml(path)
    return write_snapshot(rows, path, db_path)


# Backwards-compatible names used by existing tests
def ingest_osm_xml(xml_path: str, db_path: str = LOCAL_DB_PATH) -> int:
    return write_snapshot(_collect_xml(xml_path), xml_path, db_path)


def ingest_pbf(pbf_path: str, db_path: str = LOCAL_DB_PATH) -> int:
    return write_snapshot(_collect_pbf(pbf_path), pbf_path, db_path)


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("Usage: python scripts/ingest_geofabrik_india.py <path-to-osm-or-pbf>")
        sys.exit(1)
    started = time.time()
    count = ingest(sys.argv[1])
    print(f"[INGEST] {count} OSM safe-haven places in spatial_pois ({time.time() - started:.0f}s)")
