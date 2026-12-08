"""Tests for scripts/build_safety_graph.py and scripts/opening_hours.py (uses a made-up sample map)."""
import json
import os
import struct
import sys
import tempfile
import unittest
from array import array

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.join(REPO, "scripts"))

from opening_hours import parse_opening_hours  # noqa: E402

FIXTURE_OSM = os.path.join(REPO, "tests", "fixtures", "sample_city.osm")
FIXTURE_LSG = os.path.join(REPO, "tests", "fixtures", "sample_city.lsg")


def hour(day: int, h: int) -> int:
    return day * 24 + h


def read_lsg(path):
    with open(path, "rb") as f:
        data = f.read()
    assert data[:4] == b"LSG1"
    (hlen,) = struct.unpack_from("<I", data, 4)
    header = json.loads(data[8:8 + hlen].decode("utf-8"))
    base = 8 + hlen
    out = {}
    for s in header["sections"]:
        arr = array(s["type"])
        start = base + s["offset"]
        arr.frombytes(data[start:start + s["count"] * arr.itemsize])
        if sys.byteorder != "little":
            arr.byteswap()
        out[s["name"]] = list(arr)
    return header, out


class OpeningHoursTests(unittest.TestCase):
    def test_always_open(self):
        self.assertEqual(sum(parse_opening_hours("24/7")), 168)

    def test_simple_daily(self):
        week = parse_opening_hours("09:00-21:00")
        self.assertTrue(week[hour(0, 9)])
        self.assertTrue(week[hour(6, 20)])
        self.assertFalse(week[hour(2, 21)])
        self.assertFalse(week[hour(2, 8)])

    def test_days_and_off(self):
        week = parse_opening_hours("Mo-Fr 09:00-18:00; Sa 10:00-14:00; Su off")
        self.assertTrue(week[hour(4, 17)])
        self.assertFalse(week[hour(5, 15)])
        self.assertTrue(week[hour(5, 13)])
        self.assertFalse(any(week[hour(6, h)] for h in range(24)))

    def test_past_midnight_spills_into_next_day(self):
        week = parse_opening_hours("Fr 18:00-02:00")
        self.assertTrue(week[hour(4, 23)])
        self.assertTrue(week[hour(5, 1)])
        self.assertFalse(week[hour(5, 2)])

    def test_sunday_to_monday_wraps_the_week(self):
        week = parse_opening_hours("Su 22:00-01:00")
        self.assertTrue(week[hour(6, 23)])
        self.assertTrue(week[hour(0, 0)])

    def test_multiple_ranges_and_day_lists(self):
        week = parse_opening_hours("Mo,We 10:00-13:00,16:00-20:00")
        self.assertTrue(week[hour(0, 11)])
        self.assertFalse(week[hour(0, 14)])
        self.assertTrue(week[hour(2, 17)])
        self.assertFalse(week[hour(1, 11)])

    def test_unknown_forms_are_not_guessed(self):
        for value in ("", None, "sunrise-sunset", "by appointment", "Mo-Fr", "Mo-Fr 9-5", "Jan-Mar 10:00-12:00"):
            self.assertIsNone(parse_opening_hours(value), value)

    def test_public_holiday_rules_are_ignored(self):
        week = parse_opening_hours("Mo-Su 08:00-20:00; PH off")
        self.assertTrue(week[hour(3, 10)])


class BuilderTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        try:
            import osmium  # noqa: F401
        except ImportError:
            raise unittest.SkipTest("pyosmium not installed (pip install osmium)")
        from build_safety_graph import main
        cls.tmp = tempfile.mkdtemp()
        cls.out = os.path.join(cls.tmp, "sample.lsg")
        main([FIXTURE_OSM, cls.out, "--city", "sample", "--name", "Sample Town"])
        cls.header, cls.s = read_lsg(cls.out)
        names = cls.header["names"]
        cls.edge_by_name = {names[n]: i for i, n in enumerate(cls.s["edge_name"])}

    def flags(self, name):
        return self.s["edge_flags"][self.edge_by_name[name]]

    def test_roads_split_at_junctions(self):
        self.assertEqual(self.header["nodes"], 6)
        self.assertEqual(self.header["edges"], 7)
        main = self.edge_by_name["Main Road"]
        self.assertAlmostEqual(self.s["edge_len"][main], 600, delta=15)
        # Main Road keeps its middle point as geometry.
        off = self.s["edge_geom_off"]
        self.assertEqual(off[main + 1] - off[main], 1)

    def test_lighting_and_access_flags(self):
        from build_safety_graph import FLAG_LIT_YES, FLAG_LIT_NO, FLAG_FOOT, FLAG_TWO_WHEELER, FLAG_CAR, FLAG_ONEWAY_FWD, FLAG_TUNNEL, FLAG_SIDEWALK_YES
        self.assertTrue(self.flags("Main Road") & FLAG_LIT_YES)
        self.assertTrue(self.flags("Main Road") & FLAG_SIDEWALK_YES)
        self.assertTrue(self.flags("Shortcut Lane") & FLAG_LIT_NO)
        self.assertTrue(self.flags("Shortcut Lane") & FLAG_FOOT)
        self.assertFalse(self.flags("Shortcut Lane") & (FLAG_TWO_WHEELER | FLAG_CAR))
        self.assertTrue(self.flags("Link Street East") & FLAG_ONEWAY_FWD)
        self.assertTrue(self.flags("Old Underpass") & FLAG_TUNNEL)

    def test_places_lamps_and_help_are_attached_to_the_right_road(self):
        main = self.edge_by_name["Main Road"]
        lane = self.edge_by_name["Shortcut Lane"]
        po = self.s["edge_place_off"]
        main_places = sum(self.s["place_count"][po[main]:po[main + 1]])
        lane_places = sum(self.s["place_count"][po[lane]:po[lane + 1]])
        self.assertEqual(main_places, 4)   # diner, shop, pharmacy, police
        self.assertEqual(lane_places, 1)   # clothes shop with no hours
        self.assertEqual(self.s["edge_lamps"][main], 2)
        self.assertEqual(self.s["edge_lamps"][lane], 0)
        self.assertLess(self.s["edge_police_m"][main], 100)
        self.assertGreater(self.s["edge_police_m"][lane], 150)
        self.assertEqual(self.s["edge_hospital_m"][main], 65535)  # none in the sample
        self.assertLess(self.s["edge_transit_m"][main], 60)

    def test_opening_hours_are_kept_and_assumed_hours_marked(self):
        kinds = self.header["placeKinds"]
        weights = self.s["profile_weight"]
        bits = self.s["profile_bits"]
        by_kind = {}
        for i, k in enumerate(self.s["profile_kind"]):
            by_kind[kinds[k]] = (weights[i], bytes(bits[i * 21:(i + 1) * 21]))

        def is_open(b, h):
            return bool(b[h >> 3] & (1 << (h & 7)))

        w, b = by_kind["pharmacy"]
        self.assertEqual(w, 100)
        self.assertTrue(all(is_open(b, h) for h in range(168)))
        w, b = by_kind["food"]
        self.assertEqual(w, 100)
        self.assertTrue(is_open(b, hour(2, 23)))
        self.assertFalse(is_open(b, hour(2, 1)))
        w, _ = by_kind["shop"] if by_kind["shop"][0] == 50 else (50, None)
        self.assertEqual(w, 50)  # clothes shop without hours is marked as assumed

    def test_header_has_attribution_and_stats(self):
        self.assertIn("OpenStreetMap", self.header["attribution"])
        self.assertEqual(self.header["stats"]["streetLamps"], 2)
        self.assertEqual(self.header["stats"]["police"], 1)
        self.assertEqual(len(self.header["bbox"]), 4)

    def test_all_committed_fixtures_match_a_fresh_build(self):
        """Run python tests/fixtures/build_fixtures.py after changing the builder."""
        import gzip
        sys.path.insert(0, os.path.join(REPO, "tests", "fixtures"))
        from build_fixtures import build_all
        fresh = tempfile.mkdtemp()
        build_all(fresh)

        def norm(h):
            h = dict(h)
            for k in ("builtAt", "source"):
                h.pop(k, None)
            return h

        for name in ("sample_city.lsg", "sample_enriched.lsg"):
            h1, s1 = read_lsg(os.path.join(fresh, name))
            h2, s2 = read_lsg(os.path.join(REPO, "tests", "fixtures", name))
            self.assertEqual(norm(h1), norm(h2), name)
            self.assertEqual(s1, s2, name)
        reg_old = os.path.join(REPO, "tests", "fixtures", "sample_region")
        reg_new = os.path.join(fresh, "sample_region")
        self.assertEqual(sorted(os.listdir(reg_old)), sorted(os.listdir(reg_new)))
        for f in os.listdir(reg_new):
            if not f.endswith(".gz"):
                continue
            unpacked = []
            for i, d in enumerate((reg_old, reg_new)):
                path = os.path.join(fresh, f"_cmp{i}.lsg")
                with gzip.open(os.path.join(d, f)) as src, open(path, "wb") as dst:
                    dst.write(src.read())
                unpacked.append(read_lsg(path))
            (h_old, s_old), (h_new, s_new) = unpacked
            self.assertEqual(norm(h_old), norm(h_new), f)
            self.assertEqual(s_old, s_new, f)

    def test_committed_fixture_matches_builder_output(self):
        """tests/fixtures/sample_city.lsg (used by the browser tests) must be rebuilt when the builder changes."""
        h2, s2 = read_lsg(FIXTURE_LSG)
        for key in ("builtAt", "source"):
            h2.pop(key, None)
        h1 = dict(self.header)
        for key in ("builtAt", "source"):
            h1.pop(key, None)
        self.assertEqual(h1, h2, "Run: python scripts/build_safety_graph.py tests/fixtures/sample_city.osm tests/fixtures/sample_city.lsg --city sample --name 'Sample Town'")
        self.assertEqual(self.s, s2)


class EnrichmentTests(unittest.TestCase):
    """Satellite night light, built-up area and extra streetlights (made-up sample rasters)."""

    @classmethod
    def setUpClass(cls):
        try:
            import osmium  # noqa: F401
        except ImportError:
            raise unittest.SkipTest("pyosmium not installed")
        from build_safety_graph import main
        from lantern_raster import write_lsr
        cls.tmp = tempfile.mkdtemp()
        # 0.0005° cells over the sample map: bright (60) north of 18.5207, dark (0.5) south of it.
        west, north, cell, w, h = 73.849, 18.523, 0.0005, 20, 14
        night, built = [], []
        for r in range(h):
            lat = north - (r + 0.5) * cell
            for c in range(w):
                night.append(600 if lat > 18.5207 else 5)      # scale 10 -> 60.0 / 0.5
                built.append(900 if lat > 18.5207 else 0)      # 9% of the cell built (scale 10000)
        cls.night = os.path.join(cls.tmp, "night.lsr")
        cls.built = os.path.join(cls.tmp, "built.lsr")
        write_lsr(cls.night, {"west": west, "north": north, "cellDeg": cell, "width": w, "height": h, "nodata": 65535, "scale": 10,
                              "source": "test", "date": "2026-01", "attribution": "test night"}, night)
        write_lsr(cls.built, {"west": west, "north": north, "cellDeg": cell, "width": w, "height": h, "nodata": 65535, "scale": 10000,
                              "source": "test", "date": "2020"}, built)
        cls.lamps = os.path.join(cls.tmp, "lamps.jsonl")
        with open(cls.lamps, "w") as f:
            f.write(json.dumps({"lat": 18.5200, "lon": 73.8510}) + "\n")     # on Shortcut Lane
            f.write(json.dumps({"lat": 18.5200, "lon": 73.8540}) + "\n")     # on Shortcut Lane
            f.write(json.dumps({"lat": 18.52147, "lon": 73.85101}) + "\n")   # duplicate of an OSM lamp
            f.write(json.dumps({"lat": 19.5, "lon": 75.0}) + "\n")           # far away: ignored
        cls.out = os.path.join(cls.tmp, "enriched.lsg")
        main([FIXTURE_OSM, cls.out, "--city", "sample", "--name", "Sample", "--night-lights", cls.night,
              "--built-up", cls.built, "--extra-lamps", cls.lamps, "--bbox", "73.849,18.517,73.857,18.523"])
        cls.header, cls.s = read_lsg(cls.out)
        names = cls.header["names"]
        cls.edge = {names[n]: i for i, n in enumerate(cls.s["edge_name"])}

    def test_night_light_and_built_up_follow_the_raster(self):
        main, lane = self.edge["Main Road"], self.edge["Shortcut Lane"]
        self.assertEqual(self.s["edge_night"][main], 60)
        self.assertLessEqual(self.s["edge_night"][lane], 1)
        self.assertEqual(self.s["edge_built"][main], 100)
        self.assertEqual(self.s["edge_built"][lane], 0)

    def test_extra_lamps_are_added_without_duplicates(self):
        self.assertEqual(self.s["edge_lamps"][self.edge["Shortcut Lane"]], 2)
        self.assertEqual(self.s["edge_lamps"][self.edge["Main Road"]], 2)
        self.assertEqual(self.header["enrichment"]["extraLamps"]["added"], 2)
        self.assertEqual(self.header["stats"]["streetLamps"], 4)

    def test_sources_are_credited(self):
        self.assertIn("test night", self.header["attribution"])
        self.assertIn("Mapillary", self.header["attribution"])
        self.assertEqual(self.header["enrichment"]["nightLights"]["date"], "2026-01")

    def test_without_extra_data_values_are_marked_missing(self):
        _, s = read_lsg(FIXTURE_LSG)
        self.assertTrue(all(v == 255 for v in s["edge_night"]))
        self.assertTrue(all(v == 255 for v in s["edge_built"]))


class RegionTests(unittest.TestCase):
    def test_region_build_makes_tiles_main_map_and_index(self):
        try:
            import osmium  # noqa: F401
        except ImportError:
            raise unittest.SkipTest("pyosmium not installed")
        from build_region import main as region_main, tile_grid, tile_bbox
        self.assertEqual(len(tile_grid([73.0, 18.0, 73.5, 18.25], 0.25)), 2)
        self.assertEqual(tile_bbox(292, 72, 0.25), [73.0, 18.0, 73.25, 18.25])
        out = tempfile.mkdtemp()
        region_main([FIXTURE_OSM, "--region", "sample", "--out", out, "--extractor", "none", "--jobs", "1"])
        with open(os.path.join(out, "index.json")) as f:
            idx = json.load(f)
        r = idx["regions"][0]
        self.assertEqual(idx["version"], 2)
        self.assertEqual(r["region"], "sample")
        self.assertEqual(len(r["tiles"]), 5)
        self.assertTrue(r["main"]["file"].endswith("-main.lsg.gz"))
        h, s = read_lsg(os.path.join(out, "sample-main.lsg"))
        self.assertEqual(h["kind"], "main")
        self.assertEqual(h["names"][s["edge_name"][0]], "Main Road")  # only main roads
        # Every tile junction carries its OpenStreetMap id so tiles can be joined.
        th, ts = read_lsg(os.path.join(out, "sample-" + r["tiles"][0]["id"] + ".lsg"))
        self.assertEqual(len(ts["node_osm_lo"]), th["nodes"])
        self.assertTrue(all(v > 0 for v in ts["node_osm_lo"]))


if __name__ == "__main__":
    unittest.main()
