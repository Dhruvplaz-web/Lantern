"""New Item 1: Backend OSM context preserves pedestrian access tags (foot, sidewalk, bridge, motorroad)."""
import os
import sys
import unittest
from pathlib import Path

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, REPO)

from fastapi.testclient import TestClient  # noqa: E402
import api.main as main  # noqa: E402
import api.safety_overpass as safety_overpass  # noqa: E402
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from db_sandbox import TempDatabase  # noqa: E402


class TestNewItem1OsmPedestrianTags(unittest.TestCase):
    def setUp(self):
        self._tmpdb = TempDatabase()
        self._tmpdb.start()
        safety_overpass.reset_for_tests(use_preload=True)
        self.client = TestClient(main.app)

    def tearDown(self):
        safety_overpass.reset_for_tests(use_preload=False)
        self._tmpdb.stop()

    def test_parse_overpass_elements_preserves_pedestrian_access_tags(self):
        parsed = safety_overpass._parse_overpass_elements([
            {
                "type": "way",
                "id": 1001,
                "tags": {
                    "highway": "primary",
                    "name": "Wakad Flyover",
                    "bridge": "yes",
                    "foot": "no",
                    "sidewalk": "none",
                    "motorroad": "yes",
                    "access": "private",
                },
                "geometry": [{"lat": 18.595, "lon": 73.760}, {"lat": 18.596, "lon": 73.761}],
            }
        ])
        self.assertEqual(len(parsed["ways"]), 1)
        w = parsed["ways"][0]
        self.assertEqual(w.get("foot"), "no")
        self.assertEqual(w.get("sidewalk"), "no")
        self.assertTrue(w.get("bridge"))
        self.assertTrue(w.get("motorroad"))
        self.assertEqual(w.get("access"), "private")

    def test_preload_extract_has_pedestrian_tags_near_hinjawadi_flyover(self):
        # Verify the shipped preloaded Pune extract actually carries foot/bridge tags around Hinjawadi/Wakad Flyover
        r = self.client.post(
            "/api/safety/osm-context",
            json={"bbox": [18.587, 73.738, 18.604, 73.766]},
        )
        self.assertEqual(r.status_code, 200, r.text)
        data = r.json()
        ways = data.get("ways") or []
        self.assertGreater(len(ways), 50)
        has_bridge = any(w.get("bridge") is True for w in ways)
        self.assertTrue(has_bridge, "Preloaded Pune OSM context must preserve bridge=true tags near Hinjawadi/Wakad Flyover")


if __name__ == "__main__":
    unittest.main()
