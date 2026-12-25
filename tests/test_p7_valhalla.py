import json
import os
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient


def _encode_polyline6(coords: list[tuple[float, float]]) -> str:
    """Encode (lat, lon) points in Valhalla's 1e6-precision polyline format."""
    out: list[str] = []
    prev_lat = 0
    prev_lon = 0
    for lat, lon in coords:
        ilat = round(lat * 1e6)
        ilon = round(lon * 1e6)
        for val in (ilat - prev_lat, ilon - prev_lon):
            v = ~(val << 1) if val < 0 else (val << 1)
            while v >= 0x20:
                out.append(chr((0x20 | (v & 0x1F)) + 63))
                v >>= 5
            out.append(chr(v + 63))
        prev_lat, prev_lon = ilat, ilon
    return "".join(out)


class TestP7ValhallaBackend(unittest.TestCase):
    def setUp(self) -> None:
        from api.main import app

        self.client = TestClient(app)

    def test_disabled_by_default_when_valhalla_url_unset(self) -> None:
        with patch.dict(os.environ, {"VALHALLA_URL": ""}, clear=False):
            res = self.client.post(
                "/api/routes/valhalla",
                json={
                    "origin": [18.5204, 73.8567],
                    "destination": [18.5314, 73.8446],
                    "profile": "pedestrian",
                },
            )
        self.assertEqual(res.status_code, 503)
        data = res.json()
        self.assertIn("VALHALLA_URL", str(data.get("detail", "")))

    def test_pedestrian_request_uses_use_lit_and_alternates_and_decodes_polyline6(self) -> None:
        captured: dict = {}

        fake_valhalla_response = {
            "trip": {
                "summary": {"length": 1.85, "time": 1320},
                "legs": [
                    {
                        "shape": _encode_polyline6([(18.5204, 73.8567), (18.5250, 73.8510), (18.5314, 73.8446)]),
                        "summary": {"length": 1.85, "time": 1320},
                        "maneuvers": [
                            {
                                "instruction": "Walk north-west on JM Road",
                                "length": 1.85,
                                "time": 1320,
                                "begin_shape_index": 0,
                                "type": 1,
                            }
                        ],
                    }
                ],
            },
            "alternates": [
                {
                    "trip": {
                        "summary": {"length": 2.1, "time": 1500},
                        "legs": [
                            {
                                "shape": _encode_polyline6([(18.5204, 73.8567), (18.5280, 73.8540), (18.5314, 73.8446)]),
                                "summary": {"length": 2.1, "time": 1500},
                                "maneuvers": [],
                            }
                        ],
                    }
                }
            ],
        }

        class _FakeResp:
            status_code = 200

            def read(self) -> bytes:
                return json.dumps(fake_valhalla_response).encode("utf-8")

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

        def _fake_urlopen(req, timeout=15):
            captured["url"] = req.full_url
            captured["body"] = json.loads(req.data.decode("utf-8"))
            return _FakeResp()

        with (
            patch.dict(os.environ, {"VALHALLA_URL": "http://127.0.0.1:8002"}, clear=False),
            patch("api.valhalla.urllib.request.urlopen", side_effect=_fake_urlopen),
        ):
            res = self.client.post(
                "/api/routes/valhalla",
                json={
                    "origin": [18.5204, 73.8567],
                    "destination": [18.5314, 73.8446],
                    "profile": "pedestrian",
                },
            )

        self.assertEqual(res.status_code, 200, res.text)
        self.assertTrue(captured["url"].endswith("/route"))
        self.assertEqual(captured["body"]["costing"], "pedestrian")
        self.assertEqual(captured["body"]["costing_options"]["pedestrian"]["use_lit"], 1)
        self.assertEqual(captured["body"]["alternates"], 2)

        body = res.json()
        self.assertEqual(len(body["routes"]), 2)
        first = body["routes"][0]
        self.assertEqual(first["source"], "valhalla")
        self.assertAlmostEqual(first["distanceMeters"], 1850.0, delta=1.0)
        self.assertAlmostEqual(first["durationMinutes"], 22.0, delta=0.1)
        self.assertAlmostEqual(first["coordinates"][0][0], 18.5204, places=4)
        self.assertAlmostEqual(first["coordinates"][0][1], 73.8567, places=4)
        self.assertIn("lit", body.get("caveat", "").lower())


if __name__ == "__main__":
    unittest.main()
