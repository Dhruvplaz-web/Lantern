import io
import json
import os
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

from fastapi.testclient import TestClient

from api.main import app
from api.walk_check import check_walking_polyline


def _build_temp_no_walk_db(path: Path) -> None:
    conn = sqlite3.connect(path)
    conn.executescript(
        """
        CREATE TABLE ways (id INTEGER PRIMARY KEY, osm_id INTEGER, reason TEXT, coords_json TEXT);
        CREATE VIRTUAL TABLE ways_rtree USING rtree(id, min_lon, max_lon, min_lat, max_lat);
        """
    )
    # East-west motorway (~500 m at lat=18.52)
    mw = [[18.5200, 73.8500], [18.5200, 73.8550]]
    conn.execute("INSERT INTO ways VALUES (1, 1001, 'highway=motorway', ?)", (json.dumps(mw),))
    conn.execute("INSERT INTO ways_rtree VALUES (1, 73.8500, 73.8550, 18.5200, 18.5200)")
    # North-south foot=no segment (~330 m at lon=73.8600)
    fn = [[18.5200, 73.8600], [18.5230, 73.8600]]
    conn.execute("INSERT INTO ways VALUES (2, 1002, 'foot=no', ?)", (json.dumps(fn),))
    conn.execute("INSERT INTO ways_rtree VALUES (2, 73.8600, 73.8600, 18.5200, 18.5230)")
    conn.commit()
    conn.close()


class TestWalkCheckAndValhalla(unittest.TestCase):
    def setUp(self):
        self.tmpdir = tempfile.TemporaryDirectory()
        self.db_path = Path(self.tmpdir.name) / "no_walk_rtree.sqlite"
        _build_temp_no_walk_db(self.db_path)
        self.client = TestClient(app)

    def tearDown(self):
        self.tmpdir.cleanup()

    def test_flags_aligned_overlap_and_ignores_perpendicular_crossing(self):
        with patch.dict(os.environ, {"LANTERN_NO_WALK_DB": str(self.db_path)}):
            # Walking straight along the foot=no way (~330 m)
            along = check_walking_polyline([(18.5200, 73.8600), (18.5230, 73.8600)])
            self.assertTrue(along["available"])
            self.assertGreater(along["flagged_length_m"], 250)
            self.assertIn("foot=no", along["reasons_m"])
            # Additive flagged_polylines field for map overlays
            self.assertIn("flagged_polylines", along)
            self.assertGreaterEqual(len(along["flagged_polylines"]), 1)
            self.assertEqual(along["flagged_polylines"][0]["reason"], "foot=no")
            self.assertGreaterEqual(len(along["flagged_polylines"][0]["coordinates"]), 2)
            self.assertLessEqual(len(along["flagged_polylines"]), 15)

            # Walking perpendicularly north-south across the east-west motorway
            cross = check_walking_polyline([(18.5190, 73.8525), (18.5210, 73.8525)])
            self.assertTrue(cross["available"])
            self.assertEqual(cross["flagged_length_m"], 0)

    def test_endpoint_validates_bounds_and_handles_missing_index(self):
        bad = self.client.post("/api/walk/check", json={"points": [[51.5, -0.1], [51.51, -0.11]]})
        self.assertEqual(bad.status_code, 422)

        with patch.dict(os.environ, {"LANTERN_NO_WALK_DB": str(self.db_path.parent / "missing.sqlite")}):
            res = self.client.post("/api/walk/check", json={"points": [[18.52, 73.85], [18.53, 73.86]]})
            self.assertEqual(res.status_code, 200)
            self.assertFalse(res.json()["available"])

    def test_valhalla_sends_accuracy_first_pedestrian_costing(self):
        captured = {}

        def _fake_urlopen(req, timeout=15):
            captured["body"] = json.loads(req.data.decode("utf-8"))
            mock_resp = MagicMock()
            mock_resp.read.return_value = json.dumps({"trip": {"legs": []}}).encode("utf-8")
            mock_resp.__enter__.return_value = mock_resp
            return mock_resp

        with (
            patch.dict(os.environ, {"VALHALLA_URL": "http://127.0.0.1:8002"}),
            patch("api.valhalla.urllib.request.urlopen", side_effect=_fake_urlopen),
        ):
            r = self.client.post(
                "/api/routes/valhalla",
                json={"origin": [18.52, 73.85], "destination": [18.53, 73.86], "profile": "pedestrian"},
            )
            self.assertEqual(r.status_code, 200)
            ped = captured["body"]["costing_options"]["pedestrian"]
            self.assertEqual(ped["use_lit"], 1)
            self.assertEqual(ped["sidewalk_factor"], 0.5)
            self.assertEqual(ped["walkway_factor"], 0.5)
            self.assertEqual(ped["private_access_penalty"], 600)


if __name__ == "__main__":
    unittest.main()
