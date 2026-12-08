"""Batch 7D: guardian live sharing - secret links, owner-only updates, wipe on stop/expiry."""
import json, os, sys, shutil, sqlite3, time, unittest
from unittest import mock

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, REPO)
from fastapi.testclient import TestClient
import api.main as main
from api import live_share, state_store
from api.database import LOCAL_DB_PATH

POS = {"lat": 28.6315, "lon": 77.2167, "accuracy_m": 12, "battery": 64, "route_name": "Safer Route"}


class TestBatch7DLiveShare(unittest.TestCase):
    def setUp(self):
        self.bak = LOCAL_DB_PATH + ".b7dbak"
        self.had = os.path.exists(LOCAL_DB_PATH)
        if self.had:
            shutil.move(LOCAL_DB_PATH, self.bak)
        state_store.reset_for_tests(bucket_prefix="live_share")
        live_share.reset_for_tests()
        self.c = TestClient(main.app)
        self.c.__enter__()

    def tearDown(self):
        self.c.__exit__(None, None, None)
        state_store.reset_for_tests()
        live_share.reset_for_tests()
        if os.path.exists(LOCAL_DB_PATH):
            os.remove(LOCAL_DB_PATH)
        if self.had:
            shutil.move(self.bak, LOCAL_DB_PATH)

    def start(self, **kw):
        r = self.c.post("/api/live-share/start", json={"display_name": "Priya", "expires_in_minutes": 60, **kw})
        self.assertEqual(r.status_code, 200, r.text)
        return r.json()

    def view(self, s, key=None):
        return self.c.get(f"/api/live-share/{s['share_id']}", headers={"X-View-Key": key if key is not None else s["view_key"]})

    def update(self, s, body=POS, token=None):
        return self.c.post(f"/api/live-share/{s['share_id']}/update", json=body,
                           headers={"Authorization": f"Bearer {token if token is not None else s['owner_token']}"})

    def test_full_flow_guardian_sees_latest_position_and_trail(self):
        s = self.start()
        v = self.view(s).json()
        self.assertEqual((v["status"], v["last"], v["display_name"]), ("active", None, "Priya"))
        self.assertEqual(self.update(s).status_code, 200)
        v = self.view(s).json()
        self.assertEqual(v["last"]["lat"], 28.6315)
        self.assertEqual(v["battery"], 64)
        self.assertEqual(len(v["trail"]), 1)
        self.assertFalse(v["sos"])

    def test_wrong_keys_reveal_nothing(self):
        s = self.start()
        self.update(s)
        self.assertEqual(self.view(s, key="guess").status_code, 404)
        self.assertEqual(self.view(s, key="").status_code, 404)
        self.assertEqual(self.c.get(f"/api/live-share/{s['share_id']}").status_code, 404)
        self.assertEqual(self.update(s, token=s["view_key"]).status_code, 404)  # viewer cannot write
        self.assertEqual(self.c.post(f"/api/live-share/{s['share_id']}/stop", headers={"Authorization": "Bearer nope"}).status_code, 404)

    def test_secrets_are_hashed_and_stop_wipes_location(self):
        s = self.start()
        self.update(s)
        dump = "\n".join(sqlite3.connect(LOCAL_DB_PATH).iterdump())
        self.assertNotIn(s["owner_token"], dump)
        self.assertNotIn(s["view_key"], dump)
        self.assertEqual(self.c.post(f"/api/live-share/{s['share_id']}/stop", headers={"Authorization": f"Bearer {s['owner_token']}"}).status_code, 200)
        v = self.view(s).json()
        self.assertEqual(v["status"], "stopped")
        self.assertNotIn("last", v)
        row = sqlite3.connect(LOCAL_DB_PATH).execute("SELECT last_lat, trail FROM live_shares").fetchone()
        self.assertEqual(row, (None, "[]"))
        self.assertEqual(self.update(s).status_code, 410)

    def test_expiry_hides_and_wipes_location(self):
        s = self.start(expires_in_minutes=15)
        self.update(s)
        with mock.patch("api.live_share.time.time", return_value=time.time() + 16 * 60):
            v = self.view(s).json()
        self.assertEqual(v["status"], "expired")
        self.assertNotIn("last", v)
        self.assertEqual(sqlite3.connect(LOCAL_DB_PATH).execute("SELECT last_lat FROM live_shares").fetchone(), (None,))

    def test_sos_flag_trail_cap_and_update_throttle(self):
        s = self.start()
        self.assertEqual(self.update(s).status_code, 200)
        self.assertEqual(self.update(s).status_code, 429)  # too soon
        self.assertEqual(self.update(s, {**POS, "sos": True}).status_code, 200)  # SOS always goes through
        self.assertTrue(self.view(s).json()["sos"])
        row = sqlite3.connect(LOCAL_DB_PATH)
        trail = [[28.6, 77.2, float(i)] for i in range(40)]
        row.execute("UPDATE live_shares SET trail=?, last_at=0", (json.dumps(trail),)); row.commit()
        self.update(s)
        self.assertEqual(len(self.view(s).json()["trail"]), live_share.TRAIL_MAX_POINTS)

    def test_validation(self):
        s = self.start()
        for bad in ({**POS, "lat": 51.5}, {**POS, "lon": float("nan")}, {**POS, "battery": 101}):
            r = self.c.post(f"/api/live-share/{s['share_id']}/update", content=json.dumps(bad, allow_nan=True),
                            headers={"Authorization": f"Bearer {s['owner_token']}", "Content-Type": "application/json"})
            self.assertEqual(r.status_code, 422, bad)
        for bad in ({"expires_in_minutes": 5}, {"expires_in_minutes": 1000}, {"display_name": ""}):
            self.assertEqual(self.c.post("/api/live-share/start", json=bad).status_code, 422, bad)


if __name__ == "__main__":
    unittest.main()
