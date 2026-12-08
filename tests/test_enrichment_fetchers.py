"""Tests for the night-light, Mapillary and built-up fetchers, with made-up inputs (no network)."""
import datetime as dt
import json
import os
import sys
import tempfile
import unittest

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.join(REPO, "scripts"))


def have(mod):
    try:
        __import__(mod)
        return True
    except ImportError:
        return False


class NightLightTests(unittest.TestCase):
    def test_tiles_for_maharashtra(self):
        from fetch_night_lights import tiles_for
        self.assertEqual(sorted(tiles_for([72.6, 15.6, 80.9, 22.1])), [(25, 6), (25, 7), (26, 6), (26, 7)])

    def test_without_token_it_skips(self):
        from fetch_night_lights import main
        old = os.environ.pop("EARTHDATA_TOKEN", None)
        try:
            out = os.path.join(tempfile.mkdtemp(), "n.lsr")
            self.assertEqual(main(["--region", "sample", "--out", out]), 0)
            self.assertFalse(os.path.exists(out))
        finally:
            if old is not None:
                os.environ["EARTHDATA_TOKEN"] = old

    @unittest.skipUnless(have("h5py") and have("numpy"), "h5py/numpy not installed")
    def test_reads_black_marble_tile_and_crops_region(self):
        import h5py
        import numpy as np
        from fetch_night_lights import main
        from lantern_raster import Raster
        tmp = tempfile.mkdtemp()
        tile = os.path.join(tmp, "VNP46A4.A2023001.h25v07.001.2024100000000.h5")
        # Tile h25v07 spans lon 70..80, lat 20..10; rows 0..354 (north of ~18.521) are bright.
        arr = np.zeros((2400, 2400), dtype="uint16")
        arr[:355, :] = 600
        arr[2000:, :] = 65535
        with h5py.File(tile, "w") as f:
            ds = f.create_dataset("HDFEOS/GRIDS/VIIRS_Grid_DNB_2d/Data Fields/NearNadir_Composite_Snow_Free", data=arr)
            ds.attrs["scale_factor"] = np.array([0.1])
            ds.attrs["_FillValue"] = np.array([65535], dtype="uint16")
            f.create_dataset("HDFEOS/GRIDS/VIIRS_Grid_DNB_2d/Data Fields/Other_small", data=np.zeros((10, 10)))
        out = os.path.join(tmp, "night.lsr")
        self.assertEqual(main(["--region", "sample", "--out", out, "--from-files", tile]), 0)
        r = Raster(out)
        self.assertAlmostEqual(r.value(18.5225, 73.852), 60.0)
        self.assertEqual(r.value(18.5180, 73.852), 0.0)
        self.assertIn("NearNadir", r.meta["source"])
        self.assertIsNone(r.value(25.0, 73.85))  # outside
        r.close()


class MapillaryTests(unittest.TestCase):
    def fake_api(self, lamps, dense_box_deg=None):
        calls = []

        def fetch(url):
            from urllib.parse import parse_qs, urlparse
            q = parse_qs(urlparse(url).query)
            box = [float(v) for v in q["bbox"][0].split(",")]
            calls.append(box)
            self.assertEqual(q["object_values"][0], "object--street-light")
            if dense_box_deg and box[2] - box[0] > dense_box_deg:
                return {"data": [{"id": f"x{i}", "geometry": {"type": "Point", "coordinates": [box[0], box[1]]}} for i in range(2000)]}
            inside = [l for l in lamps if box[0] <= l["geometry"]["coordinates"][0] < box[2] and box[1] <= l["geometry"]["coordinates"][1] < box[3]]
            return {"data": inside}
        return fetch, calls

    def lamp(self, i, lon, lat, last=None):
        return {"id": str(i), "geometry": {"type": "Point", "coordinates": [lon, lat]}, "last_seen_at": last}

    def test_collects_dedupes_and_drops_stale(self):
        from fetch_mapillary_lamps import run
        now = dt.datetime(2026, 12, 1, tzinfo=dt.timezone.utc)
        recent = int(dt.datetime(2025, 1, 1, tzinfo=dt.timezone.utc).timestamp() * 1000)
        old = int(dt.datetime(2015, 1, 1, tzinfo=dt.timezone.utc).timestamp() * 1000)
        lamps = [self.lamp(1, 73.851, 18.520, recent), self.lamp(2, 73.854, 18.520, recent), self.lamp(3, 73.853, 18.521, old)]
        fetch, calls = self.fake_api(lamps + [lamps[0]])
        out = os.path.join(tempfile.mkdtemp(), "l.jsonl")
        n = run((73.85, 18.517, 73.857, 18.523), "tok", out, None, fetch=fetch, workers=2, now=now)
        self.assertEqual(n, 2)
        rows = [json.loads(l) for l in open(out)]
        self.assertEqual({(r["lat"], r["lon"]) for r in rows}, {(18.52, 73.851), (18.52, 73.854)})

    def test_dense_areas_are_split(self):
        from fetch_mapillary_lamps import run
        fetch, calls = self.fake_api([self.lamp(1, 73.851, 18.520)], dense_box_deg=0.02)
        out = os.path.join(tempfile.mkdtemp(), "l.jsonl")
        run((73.80, 18.50, 73.85, 18.55), "tok", out, None, fetch=fetch, workers=1)
        self.assertGreater(len(calls), 1)
        self.assertTrue(any(c[2] - c[0] <= 0.02 for c in calls))

    def test_cache_avoids_refetching(self):
        from fetch_mapillary_lamps import run
        fetch, calls = self.fake_api([self.lamp(1, 73.851, 18.520)])
        tmp = tempfile.mkdtemp()
        run((73.85, 18.50, 73.90, 18.55), "tok", os.path.join(tmp, "a.jsonl"), os.path.join(tmp, "cache"), fetch=fetch, workers=1)
        first = len(calls)
        run((73.85, 18.50, 73.90, 18.55), "tok", os.path.join(tmp, "b.jsonl"), os.path.join(tmp, "cache"), fetch=fetch, workers=1)
        self.assertEqual(len(calls), first)


@unittest.skipUnless(have("rasterio") and have("numpy"), "rasterio not installed")
class BuiltUpTests(unittest.TestCase):
    def test_cuts_ghsl_and_converts_to_share(self):
        import numpy as np
        import rasterio
        from rasterio.transform import from_origin
        from fetch_built_up import main
        from lantern_raster import Raster
        tmp = tempfile.mkdtemp()
        tif = os.path.join(tmp, "ghsl.tif")
        cell = 30 / 3600
        data = np.zeros((40, 40), dtype="float32")
        data[:20, :] = 200000   # m² of buildings in the north half (~23% of a ~0.86 km² cell)
        data[0, 0] = -200
        with rasterio.open(tif, "w", driver="GTiff", width=40, height=40, count=1, dtype="float32", crs="EPSG:4326",
                           transform=from_origin(73.70, 18.70, cell, cell), nodata=-200) as dst:
            dst.write(data, 1)
        out = os.path.join(tmp, "b.lsr")
        self.assertEqual(main(["--region", "sample", "--out", out, "--from-file", tif]), 0)
        r = Raster(out)
        # Sample region (lat 18.5175..18.5225) lies in the southern half: no buildings.
        self.assertEqual(r.value(18.52, 73.852), 0.0)
        self.assertEqual(r.meta["scale"], 10000)
        r.close()
        # A region box in the north half reads ~23%.
        from fetch_built_up import cut
        meta, vals = cut(tif, [73.70, 18.62, 73.75, 18.70])
        share = [v / 10000 for v in vals if v != 65535]
        self.assertTrue(all(0.2 < s < 0.3 for s in share))
        self.assertIn(65535, vals)  # the no-data cell stays missing


if __name__ == "__main__":
    unittest.main()
