"""
Cuts the EU Global Human Settlement Layer built-up surface (GHS-BUILT-S, epoch 2020) to a region
and writes a Lantern raster (.lsr) of the share of each cell covered by buildings (0-1).

Lantern uses it to recognise roads through open country (fields, ghats, forest) where nobody is
around after dark. No key needed.

  python scripts/fetch_built_up.py --region maharashtra --out data/enrich/built_up.lsr
  python scripts/fetch_built_up.py --region sample --out x.lsr --from-file some.tif   (tests/offline)

Data: European Commission, Joint Research Centre, GHSL (CC BY 4.0).
"""
import argparse
import json
import math
import os
import sys
import tempfile
import urllib.request
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from lantern_raster import write_lsr  # noqa: E402

# 30 arc-second (≈ 1 km) global file. Override with GHSL_URL if JRC moves it.
DEFAULT_URL = (
    "https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_BUILT_S_GLOBE_R2023A/"
    "GHS_BUILT_S_E2020_GLOBE_R2023A_4326_30ss/V1-0/GHS_BUILT_S_E2020_GLOBE_R2023A_4326_30ss_V1_0.zip"
)


def cut(tif_path, bbox):
    """Reads the bbox window; returns (meta, values as share-of-cell * 10000)."""
    import numpy as np
    import rasterio
    from rasterio.windows import from_bounds

    with rasterio.open(tif_path) as src:
        if src.crs is not None and src.crs.to_epsg() not in (4326, None):
            raise ValueError(f"Expected a lat/lon (EPSG:4326) file, got {src.crs}")
        win = from_bounds(*bbox, transform=src.transform).round_offsets().round_lengths()
        data = src.read(1, window=win, boundless=True, fill_value=src.nodata if src.nodata is not None else 0).astype("float64")
        t = src.window_transform(win)
        nodata = src.nodata
    cell_x, cell_y = t.a, -t.e
    west, north = t.c, t.f
    height, width = data.shape
    # Built-up surface is in m² per cell; turn it into a share of the cell's area.
    lats = north - (np.arange(height) + 0.5) * cell_y
    cell_m2 = (cell_x * 111320.0 * np.cos(np.radians(lats)))[:, None] * (cell_y * 110540.0)
    share = data / cell_m2
    if nodata is not None:
        share[data == nodata] = np.nan
    stored = np.where(np.isnan(share), 65535, np.clip(np.round(share * 10000), 0, 10000)).astype("uint16")
    meta = {"west": west, "north": north, "cellDeg": cell_x, "width": width, "height": height, "nodata": 65535, "scale": 10000}
    if abs(cell_x - cell_y) > 1e-9:
        raise ValueError("Non-square cells are not supported")
    return meta, stored.ravel().tolist()


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--region", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--from-file", help="a GHSL GeoTIFF (or .zip) already on disk")
    args = ap.parse_args(argv)

    with open(os.path.join(HERE, "regions.json")) as f:
        region = {r["region"]: r for r in json.load(f)["regions"]}[args.region]
    bbox = region["bbox"]

    path = args.from_file
    if not path:
        url = os.environ.get("GHSL_URL", DEFAULT_URL)
        path = os.path.join(tempfile.mkdtemp(prefix="ghsl-"), os.path.basename(url))
        print(f"Downloading {url}")
        try:
            urllib.request.urlretrieve(url, path)
        except Exception as e:
            print(f"Could not download GHSL ({e}); skipping built-up area.", file=sys.stderr)
            return 0
    if path.endswith(".zip"):
        with zipfile.ZipFile(path) as z:
            tif = next(n for n in z.namelist() if n.lower().endswith(".tif"))
        path = f"zip://{os.path.abspath(path)}!/{tif}"

    meta, values = cut(path, bbox)
    meta.update({"source": "GHS-BUILT-S E2020 R2023A", "date": "2020",
                 "attribution": "GHSL built-up area, European Commission JRC (CC BY 4.0)", "units": "share of cell built"})
    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    write_lsr(args.out, meta, values)
    print(f"Wrote {args.out}: {meta['width']}x{meta['height']} cells")
    return 0


if __name__ == "__main__":
    sys.exit(main())
