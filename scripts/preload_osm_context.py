"""
Builds a preloaded OpenStreetMap road & amenity extract (api/data/pune_osm_context.json.gz)
for fast local `/api/safety/osm-context` lookups without hitting live Overpass timeouts.

Uses only the Python standard library to parse `.osm.pbf` extracts (ODbL).
Usage:
  python scripts/preload_osm_context.py --pbf path/to/maharashtra-latest.osm.pbf
"""
from __future__ import annotations

import argparse
import gzip
import json
import struct
import zlib
from pathlib import Path
from typing import Dict, List, Tuple

DEFAULT_BBOX = (18.43, 73.70, 18.70, 73.96)
DEFAULT_OUT = Path(__file__).resolve().parents[1] / "api" / "data" / "pune_osm_context.json.gz"
AMENITIES = {"police", "hospital", "pharmacy", "fuel"}
BARRIER_KINDS = {"gate", "lift_gate", "swing_gate", "wicket_gate", "block", "bollard", "kissing_gate"}


def _read_varint(buf: bytes, pos: int) -> Tuple[int, int]:
    res = 0
    shift = 0
    while True:
        b = buf[pos]
        pos += 1
        res |= (b & 0x7F) << shift
        if not (b & 0x80):
            return res, pos
        shift += 7


def _zigzag(v: int) -> int:
    return (v >> 1) ^ -(v & 1)


def _iter_fields(buf: bytes):
    pos = 0
    n = len(buf)
    while pos < n:
        tag, pos = _read_varint(buf, pos)
        field = tag >> 3
        wire = tag & 7
        if wire == 0:
            val, pos = _read_varint(buf, pos)
        elif wire == 2:
            ln, pos = _read_varint(buf, pos)
            val = buf[pos : pos + ln]
            pos += ln
        elif wire == 1:
            val = buf[pos : pos + 8]
            pos += 8
        elif wire == 5:
            val = buf[pos : pos + 4]
            pos += 4
        else:
            raise ValueError(f"Unsupported protobuf wire type: {wire}")
        yield field, wire, val


def _packed_svarints(buf: bytes) -> List[int]:
    pos = 0
    n = len(buf)
    out: List[int] = []
    while pos < n:
        v, pos = _read_varint(buf, pos)
        out.append(_zigzag(v))
    return out


def _packed_uvarints(buf: bytes) -> List[int]:
    pos = 0
    n = len(buf)
    out: List[int] = []
    while pos < n:
        v, pos = _read_varint(buf, pos)
        out.append(v)
    return out


def _decode_blob(raw_header: bytes, fh) -> Tuple[str, bytes]:
    btype = ""
    datasize = 0
    for field, _, val in _iter_fields(raw_header):
        if field == 1:
            btype = val.decode("utf-8")
        elif field == 3:
            datasize = val
    blob = fh.read(datasize)
    raw = None
    zdata = None
    for field, _, val in _iter_fields(blob):
        if field == 1:
            raw = val
        elif field == 3:
            zdata = val
    return btype, raw if raw is not None else zlib.decompress(zdata)


def _normalize_lit(raw: str) -> str:
    v = (raw or "").strip().lower()
    if v in ("yes", "automatic", "24/7", "sunset-sunrise", "dusk-dawn", "limited", "interval"):
        return "yes"
    if v in ("no", "disused", "broken"):
        return "no"
    return "unknown"


def extract_osm_context(pbf_path: Path, bbox: Tuple[float, float, float, float]) -> Dict[str, object]:
    min_lat, min_lon, max_lat, max_lon = bbox
    node_coords: Dict[int, Tuple[float, float]] = {}
    places: List[Dict[str, object]] = []
    barriers: List[Dict[str, object]] = []
    ways: List[Dict[str, object]] = []

    with open(pbf_path, "rb") as fh:
        while True:
            hdr_len_bytes = fh.read(4)
            if not hdr_len_bytes:
                break
            hdr_len = struct.unpack(">I", hdr_len_bytes)[0]
            btype, payload = _decode_blob(fh.read(hdr_len), fh)
            if btype != "OSMData":
                continue
            strings: List[str] = []
            gran = 100
            lat_off = 0
            lon_off = 0
            groups = []
            for field, _, val in _iter_fields(payload):
                if field == 1:
                    for sf, _, sval in _iter_fields(val):
                        if sf == 1:
                            strings.append(sval.decode("utf-8", errors="replace"))
                elif field == 2:
                    groups.append(val)
                elif field == 17:
                    gran = val
                elif field == 19:
                    lat_off = val
                elif field == 20:
                    lon_off = val

            for grp in groups:
                for gf, _, gv in _iter_fields(grp):
                    if gf == 2:  # DenseNodes
                        d_ids, d_lats, d_lons, kv = [], [], [], []
                        for df, _, dv in _iter_fields(gv):
                            if df == 1:
                                d_ids = _packed_svarints(dv)
                            elif df == 8:
                                d_lats = _packed_svarints(dv)
                            elif df == 9:
                                d_lons = _packed_svarints(dv)
                            elif df == 10:
                                kv = _packed_uvarints(dv)
                        cur_id = cur_lat = cur_lon = kv_idx = 0
                        kv_len = len(kv)
                        for idx in range(len(d_ids)):
                            cur_id += d_ids[idx]
                            cur_lat += d_lats[idx]
                            cur_lon += d_lons[idx]
                            am = ""
                            br = ""
                            b_foot = ""
                            b_access = ""
                            oh = None
                            while kv_idx < kv_len:
                                k = kv[kv_idx]
                                kv_idx += 1
                                if k == 0:
                                    break
                                v = kv[kv_idx]
                                kv_idx += 1
                                sk = strings[k]
                                if sk == "amenity":
                                    am = strings[v].lower()
                                elif sk == "opening_hours":
                                    oh = strings[v]
                                elif sk == "barrier":
                                    br = strings[v].strip().lower()
                                elif sk == "foot":
                                    b_foot = strings[v].strip().lower()
                                elif sk == "access":
                                    b_access = strings[v].strip().lower()
                            lat = 1e-9 * (lat_off + gran * cur_lat)
                            lon = 1e-9 * (lon_off + gran * cur_lon)
                            if min_lat <= lat <= max_lat and min_lon <= lon <= max_lon:
                                rlat, rlon = round(lat, 6), round(lon, 6)
                                node_coords[cur_id] = (rlat, rlon)
                                if am in AMENITIES:
                                    places.append({
                                        "amenity": am,
                                        "lat": rlat,
                                        "lon": rlon,
                                        **({"opening_hours": oh} if oh else {}),
                                    })
                                if br in BARRIER_KINDS:
                                    barriers.append({
                                        "kind": br,
                                        "lat": rlat,
                                        "lon": rlon,
                                        **({"foot": b_foot} if b_foot else {}),
                                        **({"access": b_access} if b_access else {}),
                                    })
                    elif gf == 3:  # Way
                        keys, vals, refs = [], [], []
                        for wf, _, wv in _iter_fields(gv):
                            if wf == 2:
                                keys = _packed_uvarints(wv)
                            elif wf == 3:
                                vals = _packed_uvarints(wv)
                            elif wf == 8:
                                refs = _packed_svarints(wv)
                        hw = lit_raw = am = foot_raw = sw_raw = br_raw = mr_raw = ac_raw = ""
                        oh = None
                        for k, v in zip(keys, vals):
                            sk = strings[k]
                            if sk == "highway":
                                hw = strings[v]
                            elif sk == "lit":
                                lit_raw = strings[v]
                            elif sk == "foot":
                                foot_raw = strings[v].strip().lower()
                            elif sk in ("sidewalk", "sidewalk:both", "sidewalk:left", "sidewalk:right") and not sw_raw:
                                val_s = strings[v].strip().lower()
                                sw_raw = "no" if val_s == "none" else val_s
                            elif sk == "bridge":
                                br_raw = strings[v].strip().lower()
                            elif sk == "motorroad":
                                mr_raw = strings[v].strip().lower()
                            elif sk == "access":
                                ac_raw = strings[v].strip().lower()
                            elif sk == "amenity":
                                am = strings[v].lower()
                            elif sk == "opening_hours":
                                oh = strings[v]
                        if not hw and am not in AMENITIES:
                            continue
                        coords = []
                        cur_ref = 0
                        for dr in refs:
                            cur_ref += dr
                            pt = node_coords.get(cur_ref)
                            if pt is not None:
                                coords.append([pt[0], pt[1]])
                        if len(coords) < 2:
                            continue
                        if hw:
                            way_entry: Dict[str, object] = {"lit": _normalize_lit(lit_raw), "highway": hw, "coords": coords}
                            if foot_raw:
                                way_entry["foot"] = foot_raw
                            if sw_raw:
                                way_entry["sidewalk"] = sw_raw
                            if br_raw in ("yes", "viaduct", "cantilever", "movable", "boardwalk"):
                                way_entry["bridge"] = True
                            if mr_raw == "yes":
                                way_entry["motorroad"] = True
                            if ac_raw:
                                way_entry["access"] = ac_raw
                            ways.append(way_entry)
                        if am in AMENITIES:
                            places.append({
                                "amenity": am,
                                "lat": round(sum(c[0] for c in coords) / len(coords), 6),
                                "lon": round(sum(c[1] for c in coords) / len(coords), 6),
                                **({"opening_hours": oh} if oh else {}),
                            })

    return {
        "source": "OpenStreetMap Geofabrik/OSM.fr Maharashtra extract (preloaded, ODbL)",
        "bbox": [min_lat, min_lon, max_lat, max_lon],
        "ways": ways,
        "places": places,
        "barriers": barriers,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Preload OSM context extract into gzip JSON.")
    parser.add_argument("--pbf", required=True, help="Path to local .osm.pbf extract")
    parser.add_argument("--out", default=str(DEFAULT_OUT), help="Output .json.gz path")
    parser.add_argument("--bbox", nargs=4, type=float, default=list(DEFAULT_BBOX), metavar=("S", "W", "N", "E"))
    args = parser.parse_args()
    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    payload = extract_osm_context(Path(args.pbf), tuple(args.bbox))
    with gzip.open(out_path, "wt", encoding="utf-8") as gz:
        json.dump(payload, gz, separators=(",", ":"))
    print(f"Wrote {out_path} ({len(payload['ways'])} ways, {len(payload['places'])} places)")


if __name__ == "__main__":
    main()
