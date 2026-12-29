import os
import sys
import unittest
from fastapi.testclient import TestClient

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, REPO)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from db_sandbox import TempDatabase
from api import sos_events, state_store
from api.main import app


class TestSosEventsApi(unittest.TestCase):
    def setUp(self):
        self._tmpdb = TempDatabase()
        self._tmpdb.start()
        state_store.reset_for_tests(bucket_prefix="sos_events")
        sos_events.reset_for_tests()
        self.client = TestClient(app)

    def tearDown(self):
        state_store.reset_for_tests()
        sos_events.reset_for_tests()
        self._tmpdb.stop()

    def test_rejects_missing_or_short_device_token(self):
        r = self.client.post("/api/sos/events", json={"channel": "call_112"})
        self.assertEqual(r.status_code, 422)
        r2 = self.client.post(
            "/api/sos/events",
            headers={"X-Device-Token": "short"},
            json={"channel": "call_112"},
        )
        self.assertEqual(r2.status_code, 422)

    def test_device_isolation_and_honest_response(self):
        tok_a = "device_alpha_token_123456"
        tok_b = "device_bravo_token_654321"
        r = self.client.post(
            "/api/sos/events",
            headers={"X-Device-Token": tok_a},
            json={
                "channel": "manual_post",
                "lat": 18.5018,
                "lon": 73.8636,
                "accuracy_m": 18,
                "digipin": "42K-73C-9P2T",
                "station_name": "Swargate Police Station",
                "route_name": "Swargate -> Kharadi",
                "note": "Need help <script>alert(1)</script>",
            },
        )
        self.assertEqual(r.status_code, 200, r.text)
        body = r.json()
        self.assertTrue(body["saved"])
        self.assertFalse(body["police_notified"])
        self.assertIn("not alert police", body["message"].lower())

        mine = self.client.get("/api/sos/events", headers={"X-Device-Token": tok_a}).json()
        self.assertEqual(mine["count"], 1)
        self.assertNotIn("<script>", mine["events"][0]["note"])
        self.assertEqual(mine["events"][0]["digipin"], "42K-73C-9P2T")

        other = self.client.get("/api/sos/events", headers={"X-Device-Token": tok_b}).json()
        self.assertEqual(other["count"], 0)


if __name__ == "__main__":
    unittest.main()
