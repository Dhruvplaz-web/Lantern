"""Batch 5E: crowdsourced reports - persistent, distinct-reporter quorum; safe photo URLs."""
import os, sys, shutil, sqlite3, unittest

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, REPO)

from fastapi.testclient import TestClient
import api.main as main
from api.database import LOCAL_DB_PATH

BASE = {"title": "Streetlight out", "category": "broken_lamp", "urgency": "high",
        "description": "Three poles dark near the gate", "coordinates": [28.6315, 77.2167]}
TINY_PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="


class TestBatch5EReportQuorum(unittest.TestCase):
    def setUp(self):
        self.bak = LOCAL_DB_PATH + ".b5ebak"
        self.had_db = os.path.exists(LOCAL_DB_PATH)
        if self.had_db:
            shutil.move(LOCAL_DB_PATH, self.bak)  # start from an empty DB
        main.state_store.reset_for_tests(bucket_prefix="reports_ip")
        main._REPORTER_SALT = None
        self.clients = []

    def client(self, ip):
        c = TestClient(main.app, client=(ip, 50000), raise_server_exceptions=False)
        c.__enter__()
        self.clients.append(c)
        return c

    def tearDown(self):
        for c in self.clients:
            c.__exit__(None, None, None)
        if os.path.exists(LOCAL_DB_PATH):
            os.remove(LOCAL_DB_PATH)
        if self.had_db:
            shutil.move(self.bak, LOCAL_DB_PATH)
        main._REPORTER_SALT = None

    def test_one_reporter_cannot_reach_quorum(self):
        a = self.client("10.0.0.1")
        r1 = a.post("/api/reports", json=BASE)
        self.assertEqual(r1.status_code, 200, r1.text)
        self.assertFalse(r1.json()["report"]["affects_routing"])
        self.assertEqual(r1.json()["report"]["quorum_count"], 1)
        # Same person, same spot (even slightly moved): refused, not counted again
        moved = dict(BASE, coordinates=[28.6320, 77.2170])
        r2 = a.post("/api/reports", json=moved)
        self.assertEqual(r2.status_code, 409)
        r3 = a.post("/api/reports", json=moved)
        self.assertEqual(r3.status_code, 409)

    def test_three_distinct_reporters_reach_quorum_and_it_persists(self):
        statuses = []
        for i, ip in enumerate(("10.0.0.1", "10.0.0.2", "10.0.0.3")):
            body = dict(BASE, coordinates=[28.6315 + i * 0.0003, 77.2167])  # within ~70 m
            r = self.client(ip).post("/api/reports", json=body)
            self.assertEqual(r.status_code, 200, r.text)
            statuses.append((r.json()["report"]["quorum_count"], r.json()["report"]["affects_routing"]))
        self.assertEqual(statuses, [(1, False), (2, False), (3, True)])

        # Quorum is computed from the database, not process memory: simulate a restart.
        main.state_store.reset_for_tests(bucket_prefix="reports_ip")
        main._REPORTER_SALT = None
        listing = self.client("10.0.0.9").get("/api/reports?lat=28.6315&lon=77.2167&radius_meters=2000").json()
        self.assertEqual(listing["count"], 3)
        self.assertTrue(all(r["affects_routing"] for r in listing["reports"]))
        self.assertTrue(all("reporter_hash" not in r for r in listing["reports"]))

    def test_far_away_reports_do_not_count_toward_quorum(self):
        for i, ip in enumerate(("10.0.1.1", "10.0.1.2", "10.0.1.3")):
            body = dict(BASE, coordinates=[28.6315 + i * 0.01, 77.2167])  # ~1.1 km apart
            r = self.client(ip).post("/api/reports", json=body)
            self.assertEqual(r.status_code, 200)
            self.assertFalse(r.json()["report"]["affects_routing"])

    def test_raw_ip_is_never_stored(self):
        self.client("203.0.113.77").post("/api/reports", json=BASE)
        dump = "\n".join(sqlite3.connect(LOCAL_DB_PATH).iterdump())
        self.assertNotIn("203.0.113.77", dump)

    def test_photo_url_must_be_inline_raster_image(self):
        c = self.client("10.0.2.1")
        for bad in ('x" onerror="alert(1)', "javascript:alert(1)", "https://tracker.example/p.png",
                    "data:image/svg+xml;base64,PHN2Zz4=", 'data:image/png;base64,AAAA"><script>'):
            r = c.post("/api/reports", json=dict(BASE, photoUrl=bad))
            self.assertEqual(r.status_code, 422, bad)
        ok = c.post("/api/reports", json=dict(BASE, photoUrl=TINY_PNG))
        self.assertEqual(ok.status_code, 200, ok.text)

    def test_list_filters_by_radius(self):
        self.client("10.0.3.1").post("/api/reports", json=BASE)
        self.client("10.0.3.2").post("/api/reports", json=dict(BASE, coordinates=[18.52, 73.85]))
        near_delhi = self.client("10.0.3.3").get("/api/reports?lat=28.63&lon=77.21&radius_meters=5000").json()
        self.assertEqual(near_delhi["count"], 1)


if __name__ == "__main__":
    unittest.main()
