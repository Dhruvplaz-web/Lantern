"""
Builds a Lantern city road file (.lsg) from an OpenStreetMap extract.

The file holds every road and path in the area, split at junctions, with what Lantern needs
to judge how safe a stretch feels at a given hour:
  - mapped lighting (lit=yes/no) and street lamps next to the road,
  - road type, footpaths, underpasses, steps, unpaved paths,
  - places along the road (shops, eateries, fuel, pharmacies, hotels, stations) with their
    opening hours as a week map, so the app can tell which are open at the time of travel,
  - distance to the nearest police station, hospital and public transport stop.

Nothing is invented: when OSM has no opening hours for a place, a typical day is assumed and
marked as assumed (lower weight); when lighting is not mapped the app estimates it and says so.

Usage:
  python scripts/build_safety_graph.py INPUT.osm.pbf OUTPUT.lsg --city pune --name "Pune" \
      [--bbox minLon,minLat,maxLon,maxLat]
INPUT may also be an .osm XML file (used by the tests).
"""
import argparse
import datetime as dt
import json
import math
import os
import struct
import sys
from array import array
from collections import defaultdict
from typing import Dict, List, Optional, Tuple

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from opening_hours import parse_opening_hours, week_to_bytes, hours_between  # noqa: E402

FORMAT_VERSION = 2  # 2 adds OSM node ids (node_osm_lo/hi) so tiles can be joined

# Road classes (index = value stored in the file). *_link roads use their parent class.
CLASSES = [
    "motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "residential",
    "living_street", "service", "pedestrian", "footway", "path", "track", "steps", "cycleway",
]
CLASS_INDEX = {c: i for i, c in enumerate(CLASSES)}
HIGHWAY_ALIASES = {
    "motorway_link": "motorway", "trunk_link": "trunk", "primary_link": "primary",
    "secondary_link": "secondary", "tertiary_link": "tertiary", "road": "unclassified",
    "bridleway": "path", "corridor": None, "platform": None, "construction": None,
    "proposed": None, "abandoned": None, "raceway": None, "bus_guideway": None,
}

FLAG_LIT_YES = 1 << 0
FLAG_LIT_NO = 1 << 1
FLAG_FOOT = 1 << 2
FLAG_TWO_WHEELER = 1 << 3
FLAG_CAR = 1 << 4
FLAG_ONEWAY_FWD = 1 << 5
FLAG_ONEWAY_REV = 1 << 6
FLAG_TUNNEL = 1 << 7
FLAG_BRIDGE = 1 << 8
FLAG_SIDEWALK_YES = 1 << 9
FLAG_SIDEWALK_NO = 1 << 10
FLAG_UNPAVED = 1 << 11
FLAG_LINK = 1 << 12

PLACE_KINDS = ["food", "shop", "fuel", "pharmacy", "hospital", "police", "lodging", "transit", "entertainment"]
KIND_INDEX = {k: i for i, k in enumerate(PLACE_KINDS)}

# Typical hours assumed when a place has no opening_hours tag: (kind, start, end, weight)
# Weight 0-100 says how much to trust that the place is really open then.
VERIFIED_WEIGHT = 100
ASSUMED_WEIGHT = 50

LIT_YES_VALUES = {"yes", "24/7", "automatic", "limited", "interval", "sunset-sunrise", "dusk-dawn"}
LIT_NO_VALUES = {"no", "disused"}
UNPAVED = {"unpaved", "dirt", "earth", "ground", "gravel", "grass", "mud", "sand", "fine_gravel", "compacted", "pebblestone", "woodchips"}

BUILT_UP_MIN_SHARE = 0.02  # a raster cell at least 2% covered by buildings counts as built-up
NO_DATA = 255

PLACE_RADIUS_M = 45.0
LAMP_RADIUS_M = 20.0
DIST_CAP_M = 5000.0
NO_FACILITY = 65535


# --------------------------------------------------------------------------- classification

def road_class(tags) -> Optional[str]:
    hw = tags.get("highway")
    if not hw:
        return None
    if hw in HIGHWAY_ALIASES:
        return HIGHWAY_ALIASES[hw]
    return hw if hw in CLASS_INDEX else None


def access_flags(cls: str, tags) -> int:
    access = tags.get("access", "")
    blocked = access in ("private", "no")
    foot_tag = tags.get("foot", "")
    flags = 0
    foot_default = cls not in ("motorway",)
    foot_ok = foot_default and not blocked
    if foot_tag in ("yes", "designated", "permissive"):
        foot_ok = True
    elif foot_tag in ("no", "private"):
        foot_ok = False
    if tags.get("sidewalk") == "separate" and cls in ("trunk", "primary"):
        foot_ok = foot_ok  # footpath mapped separately; road still walkable in India
    if foot_ok:
        flags |= FLAG_FOOT

    vehicle_road = cls not in ("pedestrian", "footway", "path", "steps", "cycleway")
    if cls == "track":
        vehicle_road = True
    veh_ok = vehicle_road and not blocked
    if tags.get("motor_vehicle") in ("no", "private") or tags.get("vehicle") in ("no", "private"):
        veh_ok = False
    two = veh_ok and tags.get("motorcycle", "") not in ("no", "private")
    car = veh_ok and tags.get("motorcar", "") not in ("no", "private")
    if cls == "motorway":
        # Indian expressways generally bar two-wheelers.
        two = tags.get("motorcycle") in ("yes", "designated")
    if cls in ("track",):
        car = car and tags.get("motorcar") in ("yes", "designated", "")
    if two:
        flags |= FLAG_TWO_WHEELER
    if car:
        flags |= FLAG_CAR

    oneway = tags.get("oneway", "")
    if oneway in ("yes", "true", "1") or tags.get("junction") in ("roundabout", "circular") or (cls == "motorway" and oneway != "no"):
        flags |= FLAG_ONEWAY_FWD
    elif oneway == "-1":
        flags |= FLAG_ONEWAY_REV

    lit = tags.get("lit", "").lower()
    if lit in LIT_YES_VALUES:
        flags |= FLAG_LIT_YES
    elif lit in LIT_NO_VALUES:
        flags |= FLAG_LIT_NO
    if tags.get("tunnel") in ("yes", "building_passage", "culvert") or tags.get("covered") == "yes" and cls in ("footway", "path"):
        flags |= FLAG_TUNNEL
    if tags.get("bridge") not in (None, "", "no"):
        flags |= FLAG_BRIDGE
    sidewalk = tags.get("sidewalk", "")
    if sidewalk in ("both", "left", "right", "yes", "separate"):
        flags |= FLAG_SIDEWALK_YES
    elif sidewalk in ("no", "none"):
        flags |= FLAG_SIDEWALK_NO
    if tags.get("surface", "") in UNPAVED or cls == "track":
        flags |= FLAG_UNPAVED
    if tags.get("highway", "").endswith("_link"):
        flags |= FLAG_LINK
    return flags


def classify_place(tags) -> Optional[Tuple[str, Optional[Tuple[int, int]], int]]:
    """Return (kind, assumed_hours or None for always, weight_if_assumed) or None."""
    amenity = tags.get("amenity", "")
    shop = tags.get("shop", "")
    tourism = tags.get("tourism", "")
    railway = tags.get("railway", "")
    if amenity == "police":
        return ("police", None, 80)
    if amenity == "hospital" or (amenity == "clinic" and tags.get("emergency") == "yes"):
        return ("hospital", None, 80)
    if amenity == "pharmacy" or shop == "chemist":
        return ("pharmacy", (9, 22), ASSUMED_WEIGHT)
    if amenity == "fuel":
        return ("fuel", (6, 23), ASSUMED_WEIGHT)
    if amenity in ("restaurant", "fast_food", "cafe", "food_court", "ice_cream", "bar", "pub", "biergarten"):
        return ("food", (11, 23), ASSUMED_WEIGHT)
    if amenity in ("cinema", "theatre", "nightclub", "marketplace", "events_venue"):
        return ("entertainment", (11, 23), ASSUMED_WEIGHT)
    if amenity == "bus_station" or railway in ("station", "halt") or tags.get("public_transport") == "station":
        return ("transit", (5, 24), ASSUMED_WEIGHT)
    if tourism in ("hotel", "hostel", "guest_house", "motel"):
        return ("lodging", None, 70)
    if shop and shop not in ("vacant", "no"):
        if shop in ("convenience", "supermarket", "general", "kiosk", "bakery", "dairy"):
            return ("shop", (8, 22), ASSUMED_WEIGHT)
        return ("shop", (10, 21), ASSUMED_WEIGHT)
    return None


def is_transit_stop(tags) -> bool:
    return (
        tags.get("highway") == "bus_stop"
        or tags.get("public_transport") in ("platform", "stop_position", "station")
        or tags.get("railway") in ("station", "halt", "subway_entrance", "tram_stop")
        or tags.get("amenity") == "bus_station"
    )


# --------------------------------------------------------------------------- geometry

class Projector:
    def __init__(self, lat0: float, lon0: float):
        self.lat0 = lat0
        self.kx = 111320.0 * math.cos(math.radians(lat0))
        self.ky = 110540.0
        self.lon0 = lon0

    def xy(self, lat: float, lon: float) -> Tuple[float, float]:
        return ((lon - self.lon0) * self.kx, (lat - self.lat0) * self.ky)


def seg_dist(px, py, ax, ay, bx, by) -> float:
    dx, dy = bx - ax, by - ay
    L = dx * dx + dy * dy
    t = 0.0 if L == 0 else max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / L))
    cx, cy = ax + t * dx, ay + t * dy
    return math.hypot(px - cx, py - cy)


def haversine(lat1, lon1, lat2, lon2) -> float:
    R = 6371008.8
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * R * math.asin(math.sqrt(h))


class Grid:
    def __init__(self, cell: float):
        self.cell = cell
        self.cells: Dict[Tuple[int, int], List[int]] = defaultdict(list)

    def key(self, x, y):
        return (int(math.floor(x / self.cell)), int(math.floor(y / self.cell)))

    def add(self, x, y, item):
        self.cells[self.key(x, y)].append(item)

    def near(self, x, y, rings=1):
        cx, cy = self.key(x, y)
        for i in range(cx - rings, cx + rings + 1):
            for j in range(cy - rings, cy + rings + 1):
                yield from self.cells.get((i, j), ())


# --------------------------------------------------------------------------- reading OSM

def read_osm(path: str, bbox: Optional[Tuple[float, float, float, float]], classes: Optional[set] = None,
             place_margin: float = 0.0):
    """classes: keep only these road classes (None = all). place_margin: also read places, lamps
    and help points up to this many degrees outside bbox (so roads near a tile edge see them)."""
    import osmium

    ways = []        # (class, flags, name, [(ref, lat, lon), ...])
    places = []      # (lat, lon, kind, week_bytes, weight)
    lamps = []       # (lat, lon)
    police, hospitals, transit = [], [], []

    def inside(lat, lon):
        if not bbox:
            return True
        return bbox[1] <= lat <= bbox[3] and bbox[0] <= lon <= bbox[2]

    def inside_margin(lat, lon):
        if not bbox:
            return True
        m = place_margin
        return bbox[1] - m <= lat <= bbox[3] + m and bbox[0] - m <= lon <= bbox[2] + m

    def add_place(lat, lon, tags):
        if not inside_margin(lat, lon):
            return
        if tags.get("amenity") == "police":
            police.append((lat, lon))
        if tags.get("amenity") == "hospital" or (tags.get("amenity") == "clinic" and tags.get("emergency") == "yes"):
            hospitals.append((lat, lon))
        if is_transit_stop(tags):
            transit.append((lat, lon))
        info = classify_place(tags)
        if not info:
            return
        kind, assumed, assumed_weight = info
        week = parse_opening_hours(tags.get("opening_hours"))
        if week is not None:
            weight = VERIFIED_WEIGHT
        elif assumed is None:
            week = [True] * 168
            weight = assumed_weight
        else:
            week = hours_between(*assumed)
            weight = assumed_weight
        places.append((lat, lon, KIND_INDEX[kind], week_to_bytes(week), weight))

    for obj in osmium.FileProcessor(path).with_locations():
        if obj.is_node():
            tags = obj.tags
            if not len(tags):
                continue
            lat, lon = obj.location.lat, obj.location.lon
            if tags.get("highway") == "street_lamp":
                if inside_margin(lat, lon):
                    lamps.append((lat, lon))
                continue
            add_place(lat, lon, tags)
        elif obj.is_way():
            tags = obj.tags
            cls = road_class(tags)
            if cls is not None and classes is not None and cls not in classes:
                cls = None
            if cls is None and not (classify_place(tags) or is_transit_stop(tags)):
                continue  # buildings, land use, etc. that are not places Lantern uses
            try:
                pts = [(n.ref, n.location.lat, n.location.lon) for n in obj.nodes]
            except osmium.InvalidLocationError:
                continue
            if cls is not None and tags.get("area") != "yes":
                if len(pts) < 2:
                    continue
                if bbox and not any(inside(p[1], p[2]) for p in pts):
                    continue
                ways.append((cls, access_flags(cls, tags), tags.get("name") or tags.get("ref") or "", pts))
            elif len(pts) >= 4 and pts[0][0] == pts[-1][0]:
                # Building outline or area: use its centre as the place location.
                lat = sum(p[1] for p in pts[:-1]) / (len(pts) - 1)
                lon = sum(p[2] for p in pts[:-1]) / (len(pts) - 1)
                add_place(lat, lon, tags)

    osm_timestamp = None
    try:
        header = osmium.io.Reader(path, osmium.osm.osm_entity_bits.NOTHING).header()
        osm_timestamp = header.get("osmosis_replication_timestamp") or None
    except Exception:
        pass
    return ways, places, lamps, police, hospitals, transit, osm_timestamp


# --------------------------------------------------------------------------- building

def build(ways, places, lamps, police, hospitals, transit, keep_islands: bool = False,
          night=None, built=None, extra_lamps=None):
    """night / built: lantern_raster.Raster or None. extra_lamps: [(lat, lon)] from other sources."""
    if not ways:
        raise SystemExit("No roads found in the input (check the file and --bbox).")

    # 1. Junctions: nodes shared by ways, plus way ends.
    use = defaultdict(int)
    for _, _, _, pts in ways:
        for i, (ref, _, _) in enumerate(pts):
            use[ref] += 2 if i in (0, len(pts) - 1) else 1

    node_index: Dict[int, int] = {}
    node_lat: List[float] = []
    node_lon: List[float] = []
    node_osm: List[int] = []

    def node_id(ref, lat, lon):
        idx = node_index.get(ref)
        if idx is None:
            idx = len(node_lat)
            node_index[ref] = idx
            node_lat.append(lat)
            node_lon.append(lon)
            node_osm.append(ref)
        return idx

    names: List[str] = [""]
    name_idx = {"": 0}
    edges = []  # dict per edge
    for cls, flags, name, pts in ways:
        ni = name_idx.get(name)
        if ni is None:
            ni = len(names)
            names.append(name)
            name_idx[name] = ni
        start = 0
        for i in range(1, len(pts)):
            if use[pts[i][0]] >= 2 or i == len(pts) - 1:
                piece = pts[start:i + 1]
                length = sum(haversine(piece[k][1], piece[k][2], piece[k + 1][1], piece[k + 1][2]) for k in range(len(piece) - 1))
                if length > 0.5 and piece[0][0] != piece[-1][0]:
                    edges.append({
                        "u": node_id(*piece[0]), "v": node_id(*piece[-1]), "len": length,
                        "cls": CLASS_INDEX[cls], "flags": flags, "name": ni,
                        "geom": [(p[1], p[2]) for p in piece[1:-1]],
                        "lamps": 0, "places": defaultdict(int),
                    })
                start = i

    # 2. Drop small disconnected islands (mapping fragments the router could get stuck in).
    parent = list(range(len(node_lat)))

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    for e in edges:
        ra, rb = find(e["u"]), find(e["v"])
        if ra != rb:
            parent[ra] = rb
    comp_edges = defaultdict(int)
    for e in edges:
        comp_edges[find(e["u"])] += 1
    biggest = max(comp_edges.values())
    # Tiles keep everything: a piece cut off inside one tile usually connects in the next.
    keep_min = 1 if keep_islands else min(200, max(1, biggest // 100))
    edges = [e for e in edges if comp_edges[find(e["u"])] >= keep_min]
    if not edges:
        raise SystemExit("No connected roads left.")

    # Re-number nodes that are still used.
    used_nodes = sorted({e["u"] for e in edges} | {e["v"] for e in edges})
    remap = {old: new for new, old in enumerate(used_nodes)}
    node_lat = [node_lat[i] for i in used_nodes]
    node_lon = [node_lon[i] for i in used_nodes]
    node_osm = [node_osm[i] for i in used_nodes]
    for e in edges:
        e["u"], e["v"] = remap[e["u"]], remap[e["v"]]

    lat0 = sum(node_lat) / len(node_lat)
    lon0 = sum(node_lon) / len(node_lon)
    proj = Projector(lat0, lon0)

    # 3. Index road geometry for nearby-place matching.
    grid = Grid(60.0)
    edge_xy: List[List[Tuple[float, float]]] = []
    for ei, e in enumerate(edges):
        coords = [(node_lat[e["u"]], node_lon[e["u"]])] + e["geom"] + [(node_lat[e["v"]], node_lon[e["v"]])]
        xy = [proj.xy(a, b) for a, b in coords]
        edge_xy.append(xy)
        seen = set()
        for k in range(len(xy) - 1):
            ax, ay = xy[k]
            bx, by = xy[k + 1]
            steps = max(1, int(math.hypot(bx - ax, by - ay) // 30))
            for s in range(steps + 1):
                x = ax + (bx - ax) * s / steps
                y = ay + (by - ay) * s / steps
                key = grid.key(x, y)
                if key not in seen:
                    seen.add(key)
                    grid.cells[key].append(ei)

    def dist_to_edge(px, py, ei):
        xy = edge_xy[ei]
        return min(seg_dist(px, py, *xy[k], *xy[k + 1]) for k in range(len(xy) - 1))

    # 4. Week-hour profiles shared by places.
    profiles: Dict[Tuple[bytes, int, int], int] = {}
    profile_list: List[Tuple[bytes, int, int]] = []
    for lat, lon, kind, week, weight in places:
        key = (week, weight, kind)
        pi = profiles.get(key)
        if pi is None:
            pi = len(profile_list)
            profiles[key] = pi
            profile_list.append(key)
        px, py = proj.xy(lat, lon)
        for ei in set(grid.near(px, py)):
            if dist_to_edge(px, py, ei) <= PLACE_RADIUS_M:
                edges[ei]["places"][pi] += 1

    # Extra streetlights (e.g. detected in Mapillary street photos): skip ones that duplicate an
    # OSM lamp within 10 m.
    lamp_stats = {"osm": len(lamps), "extra": 0}
    if extra_lamps:
        lg = Grid(20.0)
        for lat, lon in lamps:
            x, y = proj.xy(lat, lon)
            lg.add(x, y, (x, y))
        merged = list(lamps)
        for lat, lon in extra_lamps:
            x, y = proj.xy(lat, lon)
            if any(math.hypot(x - ax, y - ay) < 10 for ax, ay in lg.near(x, y)):
                continue
            lg.add(x, y, (x, y))
            merged.append((lat, lon))
            lamp_stats["extra"] += 1
        lamps = merged

    for lat, lon in lamps:
        px, py = proj.xy(lat, lon)
        best, best_d = None, LAMP_RADIUS_M
        for ei in set(grid.near(px, py)):
            d = dist_to_edge(px, py, ei)
            if d <= best_d:
                best, best_d = ei, d
        if best is not None:
            edges[best]["lamps"] = min(255, edges[best]["lamps"] + 1)

    # 5. Distance from each road's middle to help.
    def nearest_index(points):
        g = Grid(500.0)
        for lat, lon in points:
            x, y = proj.xy(lat, lon)
            g.add(x, y, (x, y))
        return g

    def nearest_dist(g: Grid, x, y):
        if not g.cells:
            return NO_FACILITY
        best = DIST_CAP_M + 1
        max_rings = int(DIST_CAP_M // g.cell) + 1
        for r in range(0, max_rings + 1):
            cx, cy = g.key(x, y)
            for i in range(cx - r, cx + r + 1):
                for j in range(cy - r, cy + r + 1):
                    if max(abs(i - cx), abs(j - cy)) != r:
                        continue
                    for px, py in g.cells.get((i, j), ()):
                        best = min(best, math.hypot(px - x, py - y))
            if best <= r * g.cell:
                break
        return NO_FACILITY if best > DIST_CAP_M else int(round(best))

    # Satellite night light and built-up area, sampled every ~100 m along each road.
    inv_kx, inv_ky = 1.0 / proj.kx, 1.0 / proj.ky
    for ei, e in enumerate(edges):
        e["night"] = NO_DATA
        e["built"] = NO_DATA
        if night is None and built is None:
            continue
        pts = []
        xy = edge_xy[ei]
        for k in range(len(xy) - 1):
            ax, ay = xy[k]
            bx, by = xy[k + 1]
            n = max(1, int(math.hypot(bx - ax, by - ay) // 100))
            pts += [(ax + (bx - ax) * (s + 0.5) / n, ay + (by - ay) * (s + 0.5) / n) for s in range(n)]
        latlon = [(lat0 + y * inv_ky, lon0 + x * inv_kx) for x, y in pts]
        if night is not None:
            vals = [v for v in (night.value(a, b) for a, b in latlon) if v is not None]
            if vals:
                e["night"] = min(254, int(round(sum(vals) / len(vals))))
        if built is not None:
            vals = [v for v in (built.value(a, b) for a, b in latlon) if v is not None]
            if vals:
                e["built"] = int(round(100 * sum(1 for v in vals if v >= BUILT_UP_MIN_SHARE) / len(vals)))

    gp, gh, gt = nearest_index(police), nearest_index(hospitals), nearest_index(transit)
    def samples(xy, step=50.0):
        pts = [xy[0]]
        for k in range(len(xy) - 1):
            ax, ay = xy[k]
            bx, by = xy[k + 1]
            n = max(1, int(math.hypot(bx - ax, by - ay) // step))
            pts += [(ax + (bx - ax) * s / n, ay + (by - ay) * s / n) for s in range(1, n + 1)]
        return pts

    for ei, e in enumerate(edges):
        pts = samples(edge_xy[ei])
        # Closest point of the road to help (what someone walking it could reach).
        e["police"] = min(nearest_dist(gp, x, y) for x, y in pts)
        e["hospital"] = min(nearest_dist(gh, x, y) for x, y in pts)
        e["transit"] = min(nearest_dist(gt, x, y) for x, y in pts)

    return node_lat, node_lon, node_osm, edges, names, profile_list, lamp_stats


# --------------------------------------------------------------------------- writing

def write_lsg(out_path, meta, node_lat, node_lon, node_osm, edges, names, profile_list):
    E = len(edges)
    sections = []

    def sec(name, typecode, values):
        sections.append((name, typecode, array(typecode, values)))

    sec("node_lat", "i", [round(v * 1e6) for v in node_lat])
    sec("node_lon", "i", [round(v * 1e6) for v in node_lon])
    sec("node_osm_lo", "I", [v & 0xFFFFFFFF for v in node_osm])
    sec("node_osm_hi", "I", [(v >> 32) & 0xFFFFFFFF for v in node_osm])
    sec("edge_u", "I", [e["u"] for e in edges])
    sec("edge_v", "I", [e["v"] for e in edges])
    sec("edge_len", "f", [e["len"] for e in edges])
    sec("edge_name", "I", [e["name"] for e in edges])
    geom_off, geom_lat, geom_lon = [0], [], []
    place_off, place_profile, place_count = [0], [], []
    for e in edges:
        for lat, lon in e["geom"]:
            geom_lat.append(round(lat * 1e6))
            geom_lon.append(round(lon * 1e6))
        geom_off.append(len(geom_lat))
        for pi, c in sorted(e["places"].items()):
            place_profile.append(pi)
            place_count.append(min(255, c))
        place_off.append(len(place_profile))
    sec("edge_geom_off", "I", geom_off)
    sec("geom_lat", "i", geom_lat)
    sec("geom_lon", "i", geom_lon)
    sec("edge_place_off", "I", place_off)
    sec("edge_flags", "H", [e["flags"] for e in edges])
    sec("edge_police_m", "H", [e["police"] for e in edges])
    sec("edge_hospital_m", "H", [e["hospital"] for e in edges])
    sec("edge_transit_m", "H", [e["transit"] for e in edges])
    sec("place_profile", "H", place_profile)
    sec("edge_class", "B", [e["cls"] for e in edges])
    sec("edge_lamps", "B", [e["lamps"] for e in edges])
    sec("edge_night", "B", [e.get("night", NO_DATA) for e in edges])
    sec("edge_built", "B", [e.get("built", NO_DATA) for e in edges])
    sec("place_count", "B", place_count)
    sec("profile_bits", "B", [b for week, _, _ in profile_list for b in week])
    sec("profile_weight", "B", [w for _, w, _ in profile_list])
    sec("profile_kind", "B", [k for _, _, k in profile_list])

    if sys.byteorder != "little":
        for _, _, arr in sections:
            arr.byteswap()

    header = dict(meta)
    header.update({
        "format": "lantern-safety-graph",
        "version": FORMAT_VERSION,
        "nodes": len(node_lat),
        "edges": E,
        "classes": CLASSES,
        "placeKinds": PLACE_KINDS,
        "names": names,
        "sections": [],
    })
    # Offsets are relative to the start of the data block (after the header).
    offset = 0
    for name, typecode, arr in sections:
        size = arr.itemsize
        offset = (offset + 3) & ~3
        header["sections"].append({"name": name, "type": typecode, "offset": offset, "count": len(arr)})
        offset += len(arr) * size

    header_bytes = json.dumps(header, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    header_bytes += b" " * ((4 - len(header_bytes) % 4) % 4)
    with open(out_path, "wb") as f:
        f.write(b"LSG1")
        f.write(struct.pack("<I", len(header_bytes)))
        f.write(header_bytes)
        pos = 0
        for (name, typecode, arr), info in zip(sections, header["sections"]):
            pad = info["offset"] - pos
            if pad:
                f.write(b"\0" * pad)
            data = arr.tobytes()
            f.write(data)
            pos = info["offset"] + len(data)
    return header


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("input")
    ap.add_argument("output")
    ap.add_argument("--city", required=True, help="short id, e.g. pune")
    ap.add_argument("--name", required=True, help="display name, e.g. Pune")
    ap.add_argument("--bbox", help="minLon,minLat,maxLon,maxLat")
    ap.add_argument("--classes", help="comma-separated road classes to keep (default: all)")
    ap.add_argument("--place-margin", type=float, default=0.0, help="degrees around bbox to read places/lamps/help from")
    ap.add_argument("--keep-islands", action="store_true", help="keep small unconnected pieces (for tiles)")
    ap.add_argument("--kind", default="city", choices=["city", "tile", "main"], help="what this file is")
    ap.add_argument("--tile", help="tile id, for --kind tile")
    ap.add_argument("--night-lights", help="Lantern raster of night radiance (nW/cm²/sr), from fetch_night_lights.py")
    ap.add_argument("--built-up", help="Lantern raster of built-up share of each cell (0-1), from fetch_built_up.py")
    ap.add_argument("--extra-lamps", help="JSON-lines file of extra streetlights {lat, lon}, from fetch_mapillary_lamps.py")
    args = ap.parse_args(argv)

    bbox = tuple(float(v) for v in args.bbox.split(",")) if args.bbox else None
    classes = set(args.classes.split(",")) if args.classes else None
    if classes and not classes <= set(CLASSES):
        ap.error(f"unknown classes: {sorted(classes - set(CLASSES))}")
    ways, places, lamps, police, hospitals, transit, osm_ts = read_osm(args.input, bbox, classes, args.place_margin)
    from lantern_raster import Raster
    night = Raster(args.night_lights) if args.night_lights else None
    built = Raster(args.built_up) if args.built_up else None
    extra = None
    if args.extra_lamps:
        extra = []
        with open(args.extra_lamps) as f:
            for line in f:
                line = line.strip()
                if line:
                    d = json.loads(line)
                    lat, lon = float(d["lat"]), float(d["lon"])
                    if bbox is None or (bbox[1] - args.place_margin <= lat <= bbox[3] + args.place_margin and
                                        bbox[0] - args.place_margin <= lon <= bbox[2] + args.place_margin):
                        extra.append((lat, lon))
    node_lat, node_lon, node_osm, edges, names, profiles, lamp_stats = build(
        ways, places, lamps, police, hospitals, transit, args.keep_islands, night, built, extra)
    if bbox is None:
        bbox = (min(node_lon), min(node_lat), max(node_lon), max(node_lat))
    meta = {
        "city": args.city,
        "name": args.name,
        "kind": args.kind,
        "tile": args.tile,
        "bbox": list(bbox),
        "builtAt": dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat(),
        "osmDataAt": osm_ts,
        "source": os.path.basename(args.input),
        "attribution": "; ".join(
            ["© OpenStreetMap contributors (ODbL)"]
            + ([night.meta.get("attribution", "NASA Black Marble")] if night else [])
            + ([built.meta.get("attribution", "GHSL, European Commission JRC")] if built else [])
            + (["Streetlights detected in Mapillary imagery (CC BY-SA)"] if extra else [])
        ),
        "enrichment": {
            "nightLights": {"source": night.meta.get("source"), "date": night.meta.get("date")} if night else None,
            "builtUp": {"source": built.meta.get("source"), "date": built.meta.get("date")} if built else None,
            "extraLamps": {"source": "mapillary", "added": lamp_stats["extra"]} if extra is not None else None,
        },
        "stats": {
            "places": len(places), "streetLamps": lamp_stats["osm"] + lamp_stats["extra"], "police": len(police),
            "hospitals": len(hospitals), "transitStops": len(transit),
            "litMappedEdges": sum(1 for e in edges if e["flags"] & (FLAG_LIT_YES | FLAG_LIT_NO)),
        },
    }
    header = write_lsg(args.output, meta, node_lat, node_lon, node_osm, edges, names, profiles)
    for r in (night, built):
        if r is not None:
            r.close()
    size_kb = os.path.getsize(args.output) / 1024
    print(f"Wrote {args.output}: {header['nodes']} junctions, {header['edges']} road pieces, "
          f"{len(places)} places, {len(lamps)} lamps, {size_kb:.0f} KB")
    return 0


if __name__ == "__main__":
    sys.exit(main())
