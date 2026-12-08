"""Rebuilds the made-up test fixtures from tests/fixtures/sample_city.osm.

  python tests/fixtures/build_fixtures.py [OUT_DIR]

Writes sample_city.lsg (plain), sample_enriched.lsg (with sample night-light / built-up rasters and
extra streetlights) and the sample_region/ tiles. tests/test_safety_graph_builder.py checks that the
committed copies match a fresh build.
"""
import json
import os
import shutil
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", ".."))
sys.path.insert(0, os.path.join(REPO, "scripts"))

OSM = os.path.join(HERE, "sample_city.osm")


def sample_inputs(tmp):
    from lantern_raster import write_lsr
    west, north, cell, w, h = 73.849, 18.523, 0.0005, 20, 14
    night, built = [], []
    for r in range(h):
        lat = north - (r + 0.5) * cell
        for _ in range(w):
            night.append(600 if lat > 18.5207 else 5)   # bright north (60), dark south (0.5)
            built.append(900 if lat > 18.5207 else 0)   # 9% of the cell is buildings (scale 10000)
    paths = {k: os.path.join(tmp, k) for k in ("night.lsr", "built.lsr", "lamps.jsonl")}
    write_lsr(paths["night.lsr"], {"west": west, "north": north, "cellDeg": cell, "width": w, "height": h, "nodata": 65535,
                                    "scale": 10, "source": "test", "date": "2026-01", "attribution": "test night"}, night)
    write_lsr(paths["built.lsr"], {"west": west, "north": north, "cellDeg": cell, "width": w, "height": h, "nodata": 65535,
                                    "scale": 10000, "source": "test", "date": "2020", "attribution": "test built"}, built)
    with open(paths["lamps.jsonl"], "w") as f:
        for lat, lon in ((18.5200, 73.8510), (18.5200, 73.8540), (18.52147, 73.85101), (19.5, 75.0)):
            f.write(json.dumps({"lat": lat, "lon": lon}) + "\n")
    return paths


def build_all(out_dir):
    from build_safety_graph import main as build
    from build_region import main as region
    os.makedirs(out_dir, exist_ok=True)
    build([OSM, os.path.join(out_dir, "sample_city.lsg"), "--city", "sample", "--name", "Sample Town"])
    tmp = os.path.join(out_dir, "_inputs")
    os.makedirs(tmp, exist_ok=True)
    p = sample_inputs(tmp)
    build([OSM, os.path.join(out_dir, "sample_enriched.lsg"), "--city", "sample", "--name", "Sample Town",
           "--bbox", "73.849,18.517,73.857,18.523", "--night-lights", p["night.lsr"], "--built-up", p["built.lsr"],
           "--extra-lamps", p["lamps.jsonl"]])
    shutil.rmtree(tmp)
    reg = os.path.join(out_dir, "sample_region")
    shutil.rmtree(reg, ignore_errors=True)
    region([OSM, "--region", "sample", "--out", reg, "--extractor", "none", "--jobs", "1"])
    for f in os.listdir(reg):
        if f.endswith(".lsg"):
            os.remove(os.path.join(reg, f))


if __name__ == "__main__":
    build_all(sys.argv[1] if len(sys.argv) > 1 else HERE)
