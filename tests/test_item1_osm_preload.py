"""Tests for Item 1: preloaded Pune OSM extract and persistent SQLite tile cache."""
import sys
import time
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from tests.db_sandbox import TempDatabase


class TestOsmPreloadAndTileCache(unittest.TestCase):
    def setUp(self):
        self.db = TempDatabase("item1_osm_preload.db")
        self.db.start()
        from api.main import app
        from api import safety_overpass

        safety_overpass.reset_for_tests(use_preload=True)
        self.client = TestClient(app)

    def tearDown(self):
        from api import safety_overpass

        safety_overpass.reset_for_tests(use_preload=True)
        self.db.stop()

    def test_pune_corridor_served_from_preloaded_extract_without_overpass(self):
        from api import safety_overpass

        async def fail_post(*_args, **_kwargs):
            raise AssertionError("Live Overpass must NOT be called inside preloaded Pune bbox")

        with patch.object(safety_overpass, "_post_overpass", side_effect=fail_post):
            res = self.client.post(
                "/api/safety/osm-context",
                json={"bbox": [18.525, 73.735, 18.595, 73.880]},
            )
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertTrue(body["available"])
        self.assertTrue(body.get("cached"))
        self.assertIn("OpenStreetMap", body["source"])
        self.assertGreater(len(body["ways"]), 1000)
        self.assertGreater(len(body["places"]), 20)

    def test_outside_pune_uses_sqlite_tile_cache_across_ram_resets_and_stale_fallback(self):
        from api import safety_overpass

        fake_overpass = {
            "elements": [
                {
                    "type": "way",
                    "id": 901,
                    "tags": {"highway": "primary", "lit": "yes"},
                    "geometry": [
                        {"lat": 28.615, "lon": 77.210},
                        {"lat": 28.620, "lon": 77.215},
                    ],
                },
                {
                    "type": "node",
                    "id": 902,
                    "lat": 28.617,
                    "lon": 77.212,
                    "tags": {"amenity": "police", "opening_hours": "24/7"},
                },
            ]
        }

        class FakeResp:
            status_code = 200

            def json(self):
                return fake_overpass

        calls = 0

        async def fake_post(*_args, **_kwargs):
            nonlocal calls
            calls += 1
            return FakeResp()

        with patch.object(safety_overpass, "_post_overpass", side_effect=fake_post):
            r1 = self.client.post(
                "/api/safety/osm-context",
                json={"bbox": [28.610, 77.205, 28.625, 77.220]},
            )
            self.assertEqual(r1.status_code, 200)
            self.assertGreaterEqual(calls, 1)

        # Simulate server restart / RAM eviction: SQLite persistent tile cache still serves without Overpass
        safety_overpass.clear_ram_cache_for_tests()
        with patch.object(safety_overpass, "_post_overpass", side_effect=RuntimeError("Overpass timed out")):
            r2 = self.client.post(
                "/api/safety/osm-context",
                json={"bbox": [28.610, 77.205, 28.625, 77.220]},
            )
            self.assertEqual(r2.status_code, 200)
            b2 = r2.json()
            self.assertTrue(b2["available"])
            self.assertTrue(b2.get("cached"))
            self.assertEqual(len(b2["ways"]), 1)
            self.assertEqual(len(b2["places"]), 1)

        # Simulate stale tile (> 24h) when Overpass is down: falls back to stale cache cleanly
        safety_overpass.clear_ram_cache_for_tests()
        with patch.object(safety_overpass, "PERSISTENT_CACHE_TTL_SEC", 0.0), \
             patch.object(safety_overpass, "_post_overpass", side_effect=RuntimeError("Overpass 504")):
            r3 = self.client.post(
                "/api/safety/osm-context",
                json={"bbox": [28.610, 77.205, 28.625, 77.220]},
            )
            self.assertEqual(r3.status_code, 200)
            b3 = r3.json()
            self.assertTrue(b3["available"])
            self.assertTrue(b3.get("cached"))
            self.assertEqual(len(b3["ways"]), 1)


if __name__ == "__main__":
    unittest.main()
