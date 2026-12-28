"""Batch 5A: backend endpoints that used to 500 or fabricate data now validate and answer honestly."""
import os, sys, shutil, unittest
from unittest import mock

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, REPO)

import httpx
from fastapi.testclient import TestClient
from api.main import app
from api import database as _database  # noqa: E402
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from db_sandbox import TempDatabase  # noqa: E402


async def _offline_get(self, url, *args, **kwargs):
    raise httpx.ConnectError("network disabled in test")


VALID_RIDE = {
    "ride_id": "rs_test_123",
    "user_id": "u1",
    "route_id": "route_safe",
    "route_name": "Safe",
    "provider": "uber",
    "pickup_lat": 18.52, "pickup_lng": 73.85,
    "destination_lat": 18.56, "destination_lng": 73.78,
    "pickup_name": "A", "destination_name": "B",
    "started_at": 1700000000000,
    "monitoring_enabled": False,
    "status": "initiated",
}


class TestBatch5ABackendStability(unittest.TestCase):
    def setUp(self):
        self._tmpdb = TempDatabase()
        self._tmpdb.start()
        self.client = TestClient(app, raise_server_exceptions=False)
        self.client.__enter__()

    def tearDown(self):
        self.client.__exit__(None, None, None)
        self._tmpdb.stop()

    def test_routes_calculate_valid_request_no_longer_500s(self):
        body = {"origin": {"lat": 18.5204, "lon": 73.8567}, "destination": {"lat": 18.5590, "lon": 73.7868}, "mode": "two_wheeler"}
        with mock.patch.object(httpx.AsyncClient, "get", _offline_get):
            r = self.client.post("/api/routes/calculate", json=body)
        self.assertEqual(r.status_code, 200, r.text)
        rec = r.json()["active_recommendation"]
        # Offline: no geometry, so no score may be invented.
        self.assertEqual(rec["coordinates"], [])
        self.assertIsNone(rec["safety_score"])

    def test_routes_calculate_scores_from_haven_coordinates(self):
        # Simulate an OSRM response running past seeded Pune havens; the scorer must read h["coordinates"].
        class _Resp:
            status_code = 200
            def json(self):
                return {"routes": [{"distance": 9000, "geometry": {"coordinates": [[73.8567, 18.5204], [73.82, 18.54], [73.7868, 18.5590]]}}]}
        async def _ok_get(self, url, *a, **k):
            return _Resp()
        body = {"origin": {"lat": 18.5204, "lon": 73.8567}, "destination": {"lat": 18.5590, "lon": 73.7868}}
        with mock.patch.object(httpx.AsyncClient, "get", _ok_get):
            r = self.client.post("/api/routes/calculate", json=body)
        self.assertEqual(r.status_code, 200, r.text)
        rec = r.json()["active_recommendation"]
        self.assertEqual(len(rec["coordinates"]), 3)
        # Updated in QA Phase 2 (9383380): without street-lighting data, /api/routes/calculate
        # must report safety_unknown_insufficient_data with safety_score=None (never haven-only scores).
        self.assertEqual(rec["data_status"], "safety_unknown_insufficient_data")
        self.assertIsNone(rec["safety_score"])

    def test_ride_session_rejects_nan_and_out_of_india(self):
        for bad in ({"pickup_lat": float("nan")}, {"pickup_lat": 51.5}, {"destination_lng": -0.12}, {"provider": "evil"}, {"ride_id": "../x"}):
            payload = dict(VALID_RIDE, **bad)
            r = self.client.post("/api/ride/session", content=__import__("json").dumps(payload, allow_nan=True), headers={"Content-Type": "application/json"})
            self.assertEqual(r.status_code, 422, f"{bad} -> {r.status_code} {r.text}")

    def test_ride_session_accepts_frontend_shape_without_fake_score(self):
        r = self.client.post("/api/ride/session", json=VALID_RIDE)
        self.assertEqual(r.status_code, 200, r.text)
        owner_token = r.json().get("owner_token")
        self.assertTrue(owner_token)
        # Updated under Checklist #22 (improve/v2): ride sessions are persisted in SQLite
        # rather than process memory (ACTIVE_RIDE_SESSIONS), so assert against get_ride_session.
        import time as _time
        from api.database import get_ride_session
        stored = get_ride_session("rs_test_123", _time.time())
        self.assertIsNotNone(stored)
        self.assertIsNone(stored["safety_score"])
        r2 = self.client.post(
            "/api/ride/rs_test_123/monitoring",
            json={"monitoring_enabled": True, "status": "monitoring_started"},
            headers={"Authorization": f"Bearer {owner_token}"},
        )
        self.assertEqual(r2.status_code, 200)
        r3 = self.client.post(
            "/api/ride/unknown_ride/monitoring",
            json={"monitoring_enabled": True},
            headers={"Authorization": f"Bearer {owner_token}"},
        )
        self.assertEqual(r3.status_code, 404)

    def test_hazard_risk_refuses_instead_of_inventing_score(self):
        for payload in ({"coordinates": [28.6, 77.2], "lighting_score": None, "amenity_density": None}, {"coordinates": []}, {}):
            r = self.client.post("/api/safety/analyze-hazard-risk", json=payload)
            self.assertEqual(r.status_code, 501, r.text)
            self.assertNotIn("verified", r.text.lower())

    def test_grievance_does_not_claim_dispatch(self):
        r = self.client.post("/api/scada/grievance", json={"category": "broken_lamp", "description": "Lamp out near gate", "coordinates": [18.52, 73.85]})
        self.assertEqual(r.status_code, 501)
        self.assertNotIn("DISPATCHED", r.text)

    def test_weather_failure_is_503_not_fake_clear(self):
        with mock.patch.object(httpx.AsyncClient, "get", _offline_get):
            r = self.client.get("/api/weather/pune")
        self.assertEqual(r.status_code, 503)
        self.assertFalse(r.json()["data_available"])
        self.assertNotIn("Optimal", r.text)

    def test_init_database_honours_custom_path(self):
        import tempfile, sqlite3
        from api.database import init_database
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as d:
            p = os.path.join(d, "custom.db")
            init_database(p)
            conn = sqlite3.connect(p)
            try:
                tables = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            finally:
                conn.close()
            self.assertIn("spatial_pois", tables)


if __name__ == "__main__":
    unittest.main()
