"""
Downloads NASA Black Marble yearly night-light composites (VIIRS VNP46A4, Collection 2) for a
region and writes a Lantern raster (.lsr) of night radiance in nW/cm²/sr.

Black Marble measures light at night from orbit (~1:30 am overpass, ~500 m squares), with moonlight,
clouds and snow removed. It is real measurement, not an estimate, but too coarse to tell one lane
from the next; Lantern uses it mainly to recognise roads with no lights anywhere nearby.

Needs a free NASA Earthdata token:  EARTHDATA_TOKEN=... python scripts/fetch_night_lights.py \
    --region maharashtra --out data/enrich/night_lights.lsr
Without a token the script says so and exits successfully, so the build continues without it.

Data: NASA LAADS DAAC (public domain). Credit: "NASA Black Marble (VNP46A4)".
"""
import argparse
import datetime as dt
import json
import math
import os
import re
import sys
import tempfile
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from lantern_raster import write_lsr  # noqa: E402

ARCHIVE = "https://ladsweb.modaps.eosdis.nasa.gov/archive/allData/5000/VNP46A4"
TILE_DEG = 10.0
TILE_PX = 2400
PREFERRED_FIELDS = ("NearNadir_Composite_Snow_Free", "AllAngle_Composite_Snow_Free", "OffNadir_Composite_Snow_Free")


def tiles_for(bbox):
    """Black Marble tiles (h, v) covering bbox: h = (lon + 180) / 10, v = (90 - lat) / 10."""
    h0, h1 = int((bbox[0] + 180) // TILE_DEG), int((bbox[2] + 180 - 1e-9) // TILE_DEG)
    v0, v1 = int((90 - bbox[3]) // TILE_DEG), int((90 - bbox[1] - 1e-9) // TILE_DEG)
    return [(h, v) for h in range(h0, h1 + 1) for v in range(v0, v1 + 1)]


def _get(url, token, binary=False):
    req = urllib.request.Request(url, headers={"Authorization": f"Bearer {token}", "User-Agent": "lantern-night-map"})
    with urllib.request.urlopen(req, timeout=300) as r:
        data = r.read()
    return data if binary else data.decode("utf-8", "replace")


def find_files(token, year, tiles):
    """File names for the tiles in a year's listing, or {} if that year is not published yet."""
    try:
        listing = _get(f"{ARCHIVE}/{year}/001.json", token)
    except Exception:
        return {}
    names = set(re.findall(r"VNP46A4\.A\d{7}\.h\d{2}v\d{2}\.\d{3}\.\d+\.h5", listing))
    out = {}
    for h, v in tiles:
        for n in sorted(names):
            if f".h{h:02d}v{v:02d}." in n:
                out[(h, v)] = n
    return out


def read_tile(path):
    """Returns (radiance 2400x2400 numpy array in nW/cm²/sr with NaN for no data, field name)."""
    import h5py
    import numpy as np

    found = {}

    def visit(name, obj):
        if isinstance(obj, h5py.Dataset) and obj.ndim == 2 and obj.shape == (TILE_PX, TILE_PX):
            found[name.split("/")[-1]] = obj

    with h5py.File(path, "r") as f:
        f.visititems(visit)
        field = next((k for k in PREFERRED_FIELDS if k in found), None)
        if field is None:
            raise ValueError(f"No night-light field in {path}: {sorted(found)}")
        ds = found[field]
        raw = ds[()].astype("float64")
        scale = float(np.ravel(ds.attrs.get("scale_factor", [1.0]))[0])
        offset = float(np.ravel(ds.attrs.get("add_offset", [0.0]))[0])
        fill = ds.attrs.get("_FillValue")
        if fill is not None:
            raw[raw == float(np.ravel(fill)[0])] = np.nan
        return raw * scale + offset, field


def mosaic(tile_arrays, bbox):
    """Crops the tiles to bbox. Returns (meta, uint16 values row-major, scale 10)."""
    import numpy as np
    cell = TILE_DEG / TILE_PX
    west = math.floor(bbox[0] / cell) * cell
    north = math.ceil(bbox[3] / cell) * cell
    width = int(round((math.ceil(bbox[2] / cell) * cell - west) / cell))
    height = int(round((north - math.floor(bbox[1] / cell) * cell) / cell))
    out = np.full((height, width), np.nan)
    for (h, v), arr in tile_arrays.items():
        t_west, t_north = -180 + h * TILE_DEG, 90 - v * TILE_DEG
        c0 = int(round((t_west - west) / cell))
        r0 = int(round((north - t_north) / cell))
        rs, re_ = max(0, r0), min(height, r0 + TILE_PX)
        cs, ce = max(0, c0), min(width, c0 + TILE_PX)
        if rs < re_ and cs < ce:
            out[rs:re_, cs:ce] = arr[rs - r0:re_ - r0, cs - c0:ce - c0]
    stored = np.where(np.isnan(out), 65535, np.clip(np.round(out * 10), 0, 65534)).astype("uint16")
    meta = {"west": west, "north": north, "cellDeg": cell, "width": width, "height": height, "nodata": 65535, "scale": 10}
    return meta, stored.ravel().tolist()


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--region", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--year", type=int, help="default: newest year published")
    ap.add_argument("--from-files", nargs="*", help="use already downloaded .h5 tiles (tests, offline)")
    args = ap.parse_args(argv)

    with open(os.path.join(HERE, "regions.json")) as f:
        region = {r["region"]: r for r in json.load(f)["regions"]}[args.region]
    bbox = region["bbox"]
    tiles = tiles_for(bbox)

    paths = {}
    year = args.year
    if args.from_files:
        for p in args.from_files:
            m = re.search(r"\.h(\d{2})v(\d{2})\.", os.path.basename(p))
            if m:
                paths[(int(m.group(1)), int(m.group(2)))] = p
        year = year or "local"
    else:
        token = os.environ.get("EARTHDATA_TOKEN", "").strip()
        if not token:
            print("EARTHDATA_TOKEN not set: skipping NASA night lights (the map is built without them).")
            return 0
        this_year = dt.date.today().year
        names = {}
        for y in ([year] if year else range(this_year - 1, this_year - 6, -1)):
            names = find_files(token, y, tiles)
            if len(names) == len(tiles):
                year = y
                break
        if len(names) != len(tiles):
            print("Could not find Black Marble tiles for this region; skipping night lights.", file=sys.stderr)
            return 0
        tmp = tempfile.mkdtemp(prefix="blackmarble-")
        for hv, name in names.items():
            dest = os.path.join(tmp, name)
            print(f"Downloading {name}")
            with open(dest, "wb") as f:
                f.write(_get(f"{ARCHIVE}/{year}/001/{name}", token, binary=True))
            paths[hv] = dest

    arrays, field = {}, None
    for hv, p in paths.items():
        arrays[hv], field = read_tile(p)
    meta, values = mosaic(arrays, bbox)
    meta.update({
        "source": f"NASA Black Marble VNP46A4 ({field})",
        "date": str(year),
        "attribution": "NASA Black Marble night lights (VNP46A4)",
        "units": "nW/cm2/sr",
    })
    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    write_lsr(args.out, meta, values)
    print(f"Wrote {args.out}: {meta['width']}x{meta['height']} cells, year {year}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
