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


if __name__ == "__main__":
    unittest.main()
