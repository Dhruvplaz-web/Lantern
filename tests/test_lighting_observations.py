import os
import tempfile
import time
import unittest
from fastapi.testclient import TestClient

import api.database as db_mod
from api.accounts import CurrentUser, current_user as _accounts_current_user
from api.main import app


class TestLightingObservations(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.NamedTemporaryFile(suffix=".sqlite", delete=False)
        self.tmp.close()
        self.old_db = db_mod.LOCAL_DB_PATH
        db_mod.LOCAL_DB_PATH = self.tmp.name
        db_mod.init_database(self.tmp.name)
        self.client = TestClient(app)

    def tearDown(self):
        app.dependency_overrides.pop(_accounts_current_user, None)
        db_mod.LOCAL_DB_PATH = self.old_db
        try:
            os.unlink(self.tmp.name)
        except OSError:
            pass

    def test_requires_auth_fail_closed(self):
        resp = self.client.post(
            "/api/lighting/observations",
            json={"lat": 18.52, "lon": 73.85, "status": "dark"},
        )
        self.assertIn(resp.status_code, (401, 503))

    def test_pending_observation_escaped_and_excluded_from_approved_summary(self):
        app.dependency_overrides[_accounts_current_user] = lambda: CurrentUser(
            uid="uid_test_walker",
            email="walker@example.com",
            display_name="Walker",
            email_verified=True,
        )
        bad = self.client.post(
            "/api/lighting/observations",
            json={"lat": 51.5, "lon": -0.1, "status": "dark"},
        )
        self.assertEqual(bad.status_code, 422)

        bad_status = self.client.post(
            "/api/lighting/observations",
            json={"lat": 18.52, "lon": 73.85, "status": "safe_forever"},
        )
        self.assertEqual(bad_status.status_code, 422)

        ok = self.client.post(
            "/api/lighting/observations",
            json={"lat": 18.5204, "lon": 73.8567, "status": "dark", "note": "<script>alert(1)</script> broken pole"},
        )
        self.assertEqual(ok.status_code, 200)
        obs = ok.json()["observation"]
        self.assertEqual(obs["admin_status"], "pending")
        self.assertFalse(obs["affects_score"])
        self.assertNotIn("<script>", obs["note"])
        self.assertIn("&lt;script&gt;", obs["note"])

        # Default GET returns approved ONLY (pending must NOT enter approved_summary)
        listed = self.client.get("/api/lighting/observations?lat=18.5204&lon=73.8567&radius_meters=1000")
        self.assertEqual(listed.status_code, 200)
        data = listed.json()
        self.assertEqual(data["count"], 0)
        self.assertEqual(data["approved_count"], 0)
        self.assertEqual(data["approved_summary"]["dark"], 0)

        # With include_pending=true it is visible, still NOT counted in approved_summary
        listed_p = self.client.get("/api/lighting/observations?lat=18.5204&lon=73.8567&radius_meters=1000&include_pending=true")
        data_p = listed_p.json()
        self.assertEqual(data_p["count"], 1)
        self.assertEqual(data_p["approved_count"], 0)
        self.assertFalse(data_p["observations"][0]["affects_score"])


if __name__ == "__main__":
    unittest.main()
