"""Safe-arrival timer: reach-by time, 'I've arrived', extend, overdue and missed check-ins."""
import os, sys, shutil, sqlite3, time, unittest
from unittest import mock

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, REPO)
from fastapi.testclient import TestClient
import api.main as main
from api import live_share, state_store
from api.database import LOCAL_DB_PATH

POS = {"lat": 18.52, "lon": 73.85, "accuracy_m": 10, "battery": 41}


class TestSafeArrival(unittest.TestCase):
    def setUp(self):
        self.bak = LOCAL_DB_PATH + ".sabak"
        self.had = os.path.exists(LOCAL_DB_PATH)
        if self.had:
            shutil.move(LOCAL_DB_PATH, self.bak)
        state_store.reset_for_tests(bucket_prefix="live_share")
        live_share.reset_for_tests()
        self.c = TestClient(main.app)
        self.c.__enter__()
        self.now = time.time()

    def tearDown(self):
        self.c.__exit__(None, None, None)
        state_store.reset_for_tests()
        live_share.reset_for_tests()
        if os.path.exists(LOCAL_DB_PATH):
            os.remove(LOCAL_DB_PATH)
        if self.had:
            shutil.move(self.bak, LOCAL_DB_PATH)

    def at(self, offset_sec):
        return mock.patch.object(live_share.time, "time", return_value=self.now + offset_sec)

    def start(self, **kw):
        with self.at(0):
            r = self.c.post("/api/live-share/start", json={"display_name": "Asha", "expires_in_minutes": 30, **kw})
        self.assertEqual(r.status_code, 200, r.text)
        return r.json()

    def auth(self, s):
        return {"Authorization": f"Bearer {s['owner_token']}"}

    def view(self, s, offset):
        with self.at(offset):
            r = self.c.get(f"/api/live-share/{s['share_id']}", headers={"X-View-Key": s["view_key"]})
        self.assertEqual(r.status_code, 200, r.text)
        return r.json()

    def update(self, s, offset):
        with self.at(offset):
            return self.c.post(f"/api/live-share/{s['share_id']}/update", json=POS, headers=self.auth(s))

    def test_reach_by_keeps_sharing_an_hour_past_the_deadline(self):
        s = self.start(expected_in_minutes=40)
        self.assertAlmostEqual(s["expected_by"], self.now + 2400, delta=1)
        self.assertAlmostEqual(s["expires_at"], self.now + 2400 + 3600, delta=1)

    def test_overdue_then_arrived(self):
        s = self.start(expected_in_minutes=20)
        self.update(s, 60)
        v = self.view(s, 600)
        self.assertEqual((v["status"], v["overdue"]), ("active", False))
        v = self.view(s, 20 * 60 + 300)
        self.assertEqual((v["status"], v["overdue"]), ("active", True))
        self.assertAlmostEqual(v["overdue_seconds"], 300, delta=2)
        self.assertEqual(v["last"]["lat"], 18.52)
        with self.at(20 * 60 + 400):
            self.assertEqual(self.c.post(f"/api/live-share/{s['share_id']}/arrived", headers=self.auth(s)).status_code, 200)
        v = self.view(s, 20 * 60 + 410)
        self.assertEqual((v["status"], v["overdue"]), ("arrived", False))
        self.assertNotIn("last", v)
        self.assertIsNotNone(v["arrived_at"])
        row = sqlite3.connect(LOCAL_DB_PATH).execute("SELECT last_lat, trail FROM live_shares").fetchone()
        self.assertEqual(row, (None, "[]"))

    def test_extend_clears_overdue(self):
        s = self.start(expected_in_minutes=10)
        with self.at(11 * 60):
            r = self.c.post(f"/api/live-share/{s['share_id']}/extend", json={"extra_minutes": 15}, headers=self.auth(s))
        self.assertEqual(r.status_code, 200, r.text)
        v = self.view(s, 12 * 60)
        self.assertFalse(v["overdue"])
        self.assertAlmostEqual(v["expected_by"], self.now + 26 * 60, delta=2)

    def test_phone_dies_guardian_still_sees_last_position(self):
        s = self.start(expected_in_minutes=10)
        self.update(s, 5 * 60)
        # No more updates; share ends (10 min + 1 h grace). Guardian still sees where she was.
        v = self.view(s, 10 * 60 + 3600 + 60)
        self.assertEqual(v["status"], "missed")
        self.assertTrue(v["overdue"])
        self.assertEqual(v["last"]["lat"], 18.52)
        self.assertEqual(v["battery"], 41)
        # Deleted after 24 hours.
        with self.at(10 * 60 + 3600 + 25 * 3600):
            r = self.c.get(f"/api/live-share/{s['share_id']}", headers={"X-View-Key": s["view_key"]})
        self.assertEqual(r.status_code, 404)

    def test_stopping_on_purpose_wipes_position_even_when_late(self):
        s = self.start(expected_in_minutes=10)
        self.update(s, 60)
        with self.at(15 * 60):
            self.c.post(f"/api/live-share/{s['share_id']}/stop", headers=self.auth(s))
        v = self.view(s, 15 * 60 + 5)
        self.assertEqual((v["status"], v["overdue"]), ("stopped", False))
        self.assertNotIn("last", v)

    def test_without_reach_by_nothing_changes(self):
        s = self.start()
        self.update(s, 60)
        self.assertIsNone(s["expected_by"])
        v = self.view(s, 31 * 60)
        self.assertEqual((v["status"], v["overdue"]), ("expired", False))
        self.assertNotIn("last", v)

    def test_only_the_owner_can_extend_or_confirm(self):
        s = self.start(expected_in_minutes=10)
        bad = {"Authorization": "Bearer nope"}
        self.assertEqual(self.c.post(f"/api/live-share/{s['share_id']}/arrived", headers=bad).status_code, 404)
        self.assertEqual(self.c.post(f"/api/live-share/{s['share_id']}/extend", json={"extra_minutes": 15}, headers=bad).status_code, 404)

    def test_twelve_hour_cap(self):
        s = self.start(expected_in_minutes=480)
        with self.at(60):
            r = self.c.post(f"/api/live-share/{s['share_id']}/extend", json={"extra_minutes": 240}, headers=self.auth(s))
        self.assertEqual(r.status_code, 400)


if __name__ == "__main__":
    unittest.main()
