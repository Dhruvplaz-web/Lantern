"""Tests for P6 backend Overpass endpoint (/api/safety/osm-context)."""
import json
import os
import sys
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from tests.db_sandbox import TempDatabase


class TestOsmSafetyContext(unittest.TestCase):
    def setUp(self):
        self.db = TempDatabase("p6_osm.db")
        self.db.start()
        from api.main import app
        from api import safety_overpass
        safety_overpass.reset_for_tests()
        self.client = TestClient(app)

    def tearDown(self):
        self.db.stop()

    def test_queries_overpass_once_caches_and_normalizes(self):
        from api import safety_overpass

        fake_overpass = {
            "elements": [
                {
                    "type": "way",
                    "id": 101,
                    "tags": {"highway": "primary", "lit": "yes"},
                    "geometry": [
                        {"lat": 18.591, "lon": 73.739},
                        {"lat": 18.592, "lon": 73.741},
                    ],
                },
                {
                    "type": "way",
                    "id": 102,
                    "tags": {"highway": "residential"},
                    "geometry": [
                        {"lat": 18.592, "lon": 73.741},
                        {"lat": 18.593, "lon": 73.742},
                    ],
                },
                {
                    "type": "node",
                    "id": 201,
                    "lat": 18.5915,
                    "lon": 73.740,
                    "tags": {"amenity": "pharmacy", "opening_hours": "24/7"},
                },
                {
                    "type": "way",
                    "id": 202,
                    "tags": {"amenity": "hospital", "opening_hours": "24/7"},
                    "geometry": [
                        {"lat": 18.592, "lon": 73.740},
                        {"lat": 18.5924, "lon": 73.7404},
                    ],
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
                json={"bbox": [18.589, 73.737, 18.595, 73.744]},
            )
            self.assertEqual(r1.status_code, 200)
            body = r1.json()
            self.assertTrue(body["available"])
            self.assertEqual(body["source"], "OpenStreetMap Overpass")
            self.assertEqual(len(body["ways"]), 2)
            self.assertEqual(body["ways"][0]["lit"], "yes")
            self.assertEqual(body["ways"][1]["lit"], "unknown")
            self.assertEqual(len(body["places"]), 2)

            # Second identical/nearby quantized bbox hits cache -> no second Overpass call
            r2 = self.client.post(
                "/api/safety/osm-context",
                json={"bbox": [18.5891, 73.7371, 18.5951, 73.7441]},
            )
            self.assertEqual(r2.status_code, 200)
            self.assertEqual(calls, 1)

    def test_handles_overpass_failure_gracefully(self):
        from api import safety_overpass

        async def fail_post(*_args, **_kwargs):
            raise RuntimeError("Overpass down")

        with patch.object(safety_overpass, "_post_overpass", side_effect=fail_post):
            res = self.client.post(
                "/api/safety/osm-context",
                json={"bbox": [18.58, 73.73, 18.59, 73.74]},
            )
            self.assertEqual(res.status_code, 503)
            data = res.json()
            self.assertFalse(data["available"])
            self.assertEqual(data["ways"], [])
            self.assertEqual(data["places"], [])


if __name__ == "__main__":
    unittest.main()
