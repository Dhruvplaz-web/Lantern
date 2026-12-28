import os, sys, shutil, unittest
REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, REPO)

from fastapi.testclient import TestClient
from api import accounts, state_store
from api.main import app
from api import database as _database  # noqa: E402
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from accounts_testkit import fake_current_user  # noqa: E402
from db_sandbox import TempDatabase  # noqa: E402

class TestF05F10F12ApiSecurity(unittest.TestCase):
    def setUp(self):
        self._tmpdb = TempDatabase()
        self._tmpdb.start()
        accounts.reset_for_tests()
        state_store.reset_for_tests()
        app.dependency_overrides[accounts.current_user] = fake_current_user
        self.client = TestClient(app, raise_server_exceptions=False)
        self.client.__enter__()
        self._auth = {"Authorization": "Bearer alice"}

    def tearDown(self):
        self.client.__exit__(None, None, None)
        app.dependency_overrides.pop(accounts.current_user, None)
        accounts.reset_for_tests()
        state_store.reset_for_tests()
        self._tmpdb.stop()

    def test_cors_does_not_reflect_evil_origin_with_credentials(self):
        r = self.client.options("/api/reports", headers={
            "Origin": "https://evil.attacker.com",
            "Access-Control-Request-Method": "POST"
        })
        self.assertNotEqual(r.headers.get("access-control-allow-origin"), "https://evil.attacker.com")
        self.assertNotEqual(r.headers.get("access-control-allow-origin"), "*")

    def test_health_reports_real_db_not_fake_postgis(self):
        r = self.client.get("/api/health")
        self.assertEqual(r.status_code, 200)
        db_str = r.json().get("database", "")
        if not os.getenv("DATABASE_URL", "").startswith("postgres"):
            self.assertIn("SQLite", db_str, f"Expected SQLite reported when DATABASE_URL unset, got: {db_str}")
            self.assertNotIn("PostgreSQL/PostGIS", db_str)

    def test_all_audit_fuzz_cases_return_4xx_never_500(self):
        cases = [
            ("GET footfall NaN", self.client.get("/api/footfall/live?lat=NaN&lon=NaN")),
            ("GET footfall out-of-India", self.client.get("/api/footfall/live?lat=99999&lon=-99999")),
            ("POST routes London outside India", self.client.post("/api/routes/calculate", json={"origin":{"lat":51.5074,"lon":-0.1278},"destination":{"lat":51.5007,"lon":-0.1246}})),
            ("POST routes huge lat", self.client.post("/api/routes/calculate", json={"origin":{"lat":999,"lon":999},"destination":{"lat":0,"lon":0}})),
            ("POST routes empty body", self.client.post("/api/routes/calculate", content=b"{}", headers={"Content-Type":"application/json"})),
            ("POST telemetry empty current_position", self.client.post("/api/telemetry/check", json={"current_position":[],"corridor_coordinates":[[18.5,73.8]]})),
            ("POST telemetry NaN coords", self.client.post("/api/telemetry/check", content=b'{"current_position":[NaN,NaN],"corridor_coordinates":[[18.5,73.8]]}', headers={"Content-Type":"application/json"})),
            ("POST reports invalid category & out-of-India coords", self.client.post("/api/reports", headers=self._auth, json={
                "title": "Bad coords",
                "category": "FAKE_ARBITRARY_CATEGORY",
                "urgency": "INVALID_URGENCY",
                "description": "Invalid coords test",
                "coordinates": [999.0, -999.0]
            })),
            ("POST reports oversized 2MB photoUrl", self.client.post("/api/reports", headers=self._auth, json={
                "title": "Oversized photo",
                "category": "dark_stretch",
                "urgency": "high",
                "description": "Oversized photoUrl should be rejected",
                "photoUrl": "data:image/png;base64," + ("A" * 2_000_000),
                "coordinates": [28.63, 77.21]
            })),
            ("POST scada grievance empty coords", self.client.post("/api/scada/grievance", json={
                "category": "outage",
                "description": "test",
                "coordinates": []
            })),
            ("POST safety score negative length", self.client.post("/api/safety/score", json={
                "length_meters": -5000,
                "lighting_lux": 0.5
            })),
        ]
        for label, resp in cases:
            if "scada grievance" in label:
                # Updated in QA Phase 4 (dd0d9bc): disabled municipal bridge returns 501 before validation
                self.assertEqual(resp.status_code, 501, f"{label} expected 501, got {resp.status_code}")
                continue
            self.assertGreaterEqual(resp.status_code, 400, f"{label} returned {resp.status_code}, expected 4xx")
            self.assertLess(resp.status_code, 500, f"{label} crashed with HTTP {resp.status_code}")

    def test_report_html_escaping_rate_limit_and_quorum(self):
        # 1. Valid Indian report with HTML tags gets escaped, not raw <script>, and starts unverified (quorum not met)
        r1 = self.client.post("/api/reports", headers=self._auth, json={
            "title": "<script>alert(1)</script> Broken streetlight",
            "category": "broken_lamp",
            "urgency": "high",
            "description": "<img src=x onerror=alert(1)> Streetlight dead near gate",
            "coordinates": [28.6315, 77.2167]
        })
        self.assertEqual(r1.status_code, 200)
        rep = r1.json()["report"]
        self.assertNotIn("<script>", rep["title"])
        self.assertNotIn("<img", rep["description"])
        self.assertEqual(rep.get("affects_routing"), False, "Single uncorroborated report must NOT immediately divert routes (quorum required)")

        # 2. Rapid spam from same account/IP must hit 429 rate limit within 10 requests
        statuses = []
        for i in range(10):
            rr = self.client.post("/api/reports", headers=self._auth, json={
                "title": f"Spam test report {i}",
                "category": "dark_stretch",
                "urgency": "medium",
                "description": f"Testing per-account/per-IP rate limiting #{i}",
                "coordinates": [28.6315, 77.2167]
            })
            statuses.append(rr.status_code)
        self.assertIn(429, statuses, f"Expected HTTP 429 rate limit on rapid report spam, got {statuses}")

if __name__ == "__main__":
    unittest.main()
