"""Batch 7A: anonymous trip feedback is really stored (was a fake 'thank you')."""
import os, sys, shutil, sqlite3, unittest
REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, REPO)
from fastapi.testclient import TestClient
import api.main as main
from api.database import LOCAL_DB_PATH
from api import state_store


class TestBatch7AFeedback(unittest.TestCase):
    def setUp(self):
        self.bak = LOCAL_DB_PATH + ".b7abak"
        self.had = os.path.exists(LOCAL_DB_PATH)
        if self.had:
            shutil.move(LOCAL_DB_PATH, self.bak)
        state_store.reset_for_tests(bucket_prefix="feedback_ip")
        self.c = TestClient(main.app, client=("192.0.2.10", 1234))
        self.c.__enter__()

    def tearDown(self):
        self.c.__exit__(None, None, None)
        state_store.reset_for_tests()
        if os.path.exists(LOCAL_DB_PATH):
            os.remove(LOCAL_DB_PATH)
        if self.had:
            shutil.move(self.bak, LOCAL_DB_PATH)

    def test_feedback_is_stored_anonymously(self):
        r = self.c.post("/api/feedback", json={"route_type": "safe", "rating": 2, "tags": ["dark", "dogs"], "comment": "<b>dark</b> near gate"})
        self.assertEqual(r.status_code, 200, r.text)
        rows = sqlite3.connect(LOCAL_DB_PATH).execute("SELECT route_type, rating, tags, comment FROM trip_feedback").fetchall()
        self.assertEqual(rows, [("safe", 2, '["dark", "dogs"]', "&lt;b&gt;dark&lt;/b&gt; near gate")])
        dump = "\n".join(sqlite3.connect(LOCAL_DB_PATH).iterdump())
        self.assertNotIn("192.0.2.10", dump)

    def test_feedback_validation_and_rate_limit(self):
        for bad in ({"rating": 0}, {"rating": 6}, {"rating": 3, "tags": ["made_up"]}, {"rating": 3, "comment": "x" * 501}, {"rating": 3, "route_type": "teleport"}):
            self.assertEqual(self.c.post("/api/feedback", json=bad).status_code, 422, bad)
        codes = [self.c.post("/api/feedback", json={"rating": 4}).status_code for _ in range(21)]
        self.assertEqual(codes[:20], [200] * 20)
        self.assertEqual(codes[20], 429)


if __name__ == "__main__":
    unittest.main()
