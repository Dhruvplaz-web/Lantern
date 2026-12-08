"""
Builds a Lantern night map for a whole region (e.g. Maharashtra) as:
  - detail tiles: every road and path, one file per TILE x TILE degree square
    (0.25° ≈ 28 km), so a phone downloads only the area it is in;
  - a main-roads map: motorways to tertiary roads for the whole region, for long trips
    (e.g. Pune -> Nagpur at night), with places, lamps and help along them.
and writes public/graphs/index.json listing them.

Usage:
  python scripts/build_region.py REGION_EXTRACT.osm.pbf --region maharashtra [--out public/graphs]
         [--extractor osmium|none] [--jobs 4] [--tiles 295_74,296_74]

--extractor osmium (default) cuts each tile with osmium-tool first (fast, low memory; needed for a
whole state). --extractor none lets every tile read the whole input (fine for small test files).
"""
import argparse
import datetime as dt
import gzip
import json
import math
import os
import shutil
import subprocess
import sys
import tempfile
from concurrent.futures import ProcessPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, ".."))
sys.path.insert(0, HERE)

MAIN_CLASSES = "motorway,trunk,primary,secondary,tertiary"
PLACE_MARGIN = 0.05   # ≈ 5 km: help points near a tile edge still count
EXTRACT_BATCH = 60    # tiles cut per osmium pass


def load_region(region_id):
    with open(os.path.join(HERE, "regions.json")) as f:
        regions = {r["region"]: r for r in json.load(f)["regions"]}
    if region_id not in regions:
        raise SystemExit(f"Unknown region {region_id}; see scripts/regions.json")
    return regions[region_id]


def tile_grid(bbox, size):
    """All tiles (ix, iy) whose square overlaps bbox = [minLon, minLat, maxLon, maxLat]."""
    eps = 1e-9
    x0, x1 = math.floor(bbox[0] / size + eps), math.floor((bbox[2] - eps) / size)
    y0, y1 = math.floor(bbox[1] / size + eps), math.floor((bbox[3] - eps) / size)
    return [(ix, iy) for ix in range(x0, x1 + 1) for iy in range(y0, y1 + 1)]


def tile_bbox(ix, iy, size):
    return [round(ix * size, 6), round(iy * size, 6), round((ix + 1) * size, 6), round((iy + 1) * size, 6)]


def tile_id(ix, iy):
    return f"{ix}_{iy}"


def osmium_extract(src, tiles, size, workdir):
    """Cuts many tiles from src in a few passes with osmium-tool. Returns {tile_id: path}."""
    out = {}
    for start in range(0, len(tiles), EXTRACT_BATCH):
        batch = tiles[start:start + EXTRACT_BATCH]
        extracts = []
        for ix, iy in batch:
            b = tile_bbox(ix, iy, size)
            m = PLACE_MARGIN
            name = f"{tile_id(ix, iy)}.osm.pbf"
            extracts.append({"output": name, "bbox": [b[0] - m, b[1] - m, b[2] + m, b[3] + m]})
            out[tile_id(ix, iy)] = os.path.join(workdir, name)
        cfg = os.path.join(workdir, f"extract-{start}.json")
        with open(cfg, "w") as f:
            json.dump({"directory": workdir, "extracts": extracts}, f)
        subprocess.run(["osmium", "extract", "--overwrite", "--strategy", "complete_ways", "-c", cfg, src], check=True)
    return out


def osmium_main_filter(src, workdir):
    """Keeps main roads plus the places, lamps and stops Lantern reads (much smaller input)."""
    out = os.path.join(workdir, "main-input.osm.pbf")
    hw = ",".join(MAIN_CLASSES.split(",") + [c + "_link" for c in MAIN_CLASSES.split(",")])
    subprocess.run([
        "osmium", "tags-filter", "--overwrite", "-o", out, src,
        f"w/highway={hw}", "nwr/amenity", "nwr/shop", "nwr/tourism", "nwr/railway=station,halt,subway_entrance,tram_stop",
        "nwr/public_transport", "n/highway=street_lamp,bus_stop",
    ], check=True)
    return out


def _build_one(job):
    """Runs the graph builder for one file; returns (key, output path or None, message)."""
    from build_safety_graph import main as build_main
    key, src, dst, args = job
    try:
        build_main([src, dst] + args)
    except SystemExit as e:
        if e.code not in (0, None):
            return key, None, str(e.code)
    with open(dst, "rb") as fi, gzip.open(dst + ".gz", "wb", compresslevel=9) as fo:
        shutil.copyfileobj(fi, fo)
    return key, dst, "ok"


def read_header(path):
    import struct
    with open(path, "rb") as f:
        assert f.read(4) == b"LSG1"
        (n,) = struct.unpack("<I", f.read(4))
        return json.loads(f.read(n).decode("utf-8"))


def write_index(out_dir, region, main_path, tile_paths):
    idx_path = os.path.join(out_dir, "index.json")
    existing = {}
    if os.path.exists(idx_path):
        try:
            with open(idx_path) as f:
                existing = json.load(f)
        except ValueError:
            existing = {}
    regions = [r for r in existing.get("regions", []) if r.get("region") != region["region"]]
    entry = {
        "region": region["region"],
        "name": region["name"],
        "bbox": region["bbox"],
        "tileSize": region["tileSize"],
        "builtAt": dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat(),
        "tiles": [],
    }
    osm_at = None
    if main_path:
        h = read_header(main_path)
        osm_at = h.get("osmDataAt")
        entry["main"] = {"file": os.path.basename(main_path) + ".gz", "bytes": os.path.getsize(main_path + ".gz"), "builtAt": h["builtAt"]}
    for tid, path in sorted(tile_paths.items()):
        h = read_header(path)
        osm_at = osm_at or h.get("osmDataAt")
        entry["tiles"].append({
            "id": tid, "bbox": h["bbox"], "file": os.path.basename(path) + ".gz",
            "bytes": os.path.getsize(path + ".gz"), "builtAt": h["builtAt"],
        })
    entry["osmDataAt"] = osm_at
    regions.append(entry)
    out = {"version": 2, "regions": regions, "cities": existing.get("cities", [])}
    with open(idx_path, "w") as f:
        json.dump(out, f, indent=1)
    return entry


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("input")
    ap.add_argument("--region", required=True)
    ap.add_argument("--out", default=os.path.join(REPO, "public", "graphs"))
    ap.add_argument("--extractor", choices=["osmium", "none"], default="osmium")
    ap.add_argument("--jobs", type=int, default=os.cpu_count() or 2)
    ap.add_argument("--tiles", help="only these tile ids (comma-separated)")
    ap.add_argument("--tile-size", type=float, help="override regions.json (tests)")
    ap.add_argument("--no-main", action="store_true", help="skip the main-roads map")
    ap.add_argument("--night-lights", help="raster from fetch_night_lights.py")
    ap.add_argument("--built-up", help="raster from fetch_built_up.py")
    ap.add_argument("--extra-lamps", help="JSON lines from fetch_mapillary_lamps.py")
    args = ap.parse_args(argv)

    region = load_region(args.region)
    if args.tile_size:
        region = dict(region, tileSize=args.tile_size)
    size = region["tileSize"]
    os.makedirs(args.out, exist_ok=True)
    tiles = tile_grid(region["bbox"], size)
    if args.tiles:
        wanted = set(args.tiles.split(","))
        tiles = [t for t in tiles if tile_id(*t) in wanted]
    print(f"{region['name']}: {len(tiles)} tiles of {size}°")

    work = tempfile.mkdtemp(prefix="lantern-region-")
    try:
        if args.extractor == "osmium":
            sources = osmium_extract(args.input, tiles, size, work)
            main_src = osmium_main_filter(args.input, work)
        else:
            sources = {tile_id(*t): args.input for t in tiles}
            main_src = args.input

        prefix = region["region"]
        enrich = []
        for flag, val in (("--night-lights", args.night_lights), ("--built-up", args.built_up), ("--extra-lamps", args.extra_lamps)):
            if val and os.path.exists(val):
                enrich += [flag, os.path.abspath(val)]
            elif val:
                print(f"{flag} {val} not found; building without it")
        jobs = []
        for ix, iy in tiles:
            tid = tile_id(ix, iy)
            b = tile_bbox(ix, iy, size)
            jobs.append((tid, sources[tid], os.path.join(args.out, f"{prefix}-{tid}.lsg"), [
                "--city", prefix, "--name", f"{region['name']} tile {tid}", "--kind", "tile", "--tile", tid,
                "--bbox", ",".join(str(v) for v in b), "--place-margin", str(PLACE_MARGIN), "--keep-islands",
            ] + enrich))
        if not args.no_main:
            jobs.append(("__main__", main_src, os.path.join(args.out, f"{prefix}-main.lsg"), [
                "--city", prefix, "--name", f"{region['name']} main roads", "--kind", "main",
                "--bbox", ",".join(str(v) for v in region["bbox"]), "--classes", MAIN_CLASSES,
            ] + enrich))

        built = {}
        main_path = None
        with ProcessPoolExecutor(max_workers=max(1, args.jobs)) as pool:
            for key, path, msg in pool.map(_build_one, jobs):
                if path is None:
                    continue  # empty tile (sea, outside the extract)
                if key == "__main__":
                    main_path = path
                else:
                    built[key] = path
        # Keep only the compressed files next to the index; the raw .lsg files are build output.
        entry = write_index(args.out, region, main_path, built)
        total = sum(t["bytes"] for t in entry["tiles"]) + (entry.get("main", {}).get("bytes") or 0)
        print(f"Built {len(built)} tiles + {'main roads' if main_path else 'no main map'}; {total / 1e6:.1f} MB compressed")
    finally:
        shutil.rmtree(work, ignore_errors=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
