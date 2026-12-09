"""Trip feedback with context (hour, mode, predicted score) and the admin-only summary."""
import os, sqlite3, sys, unittest

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, REPO)
sys.path.insert(0, os.path.dirname(__file__))
from accounts_testkit import AccountsTestMixin  # noqa: E402
from api import database as _database  # noqa: E402
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from db_sandbox import TempDatabase  # noqa: E402


class TestFeedbackCalibration(AccountsTestMixin, unittest.TestCase):
    def send(self, **kw):
        body = {"rating": 5, "tags": [], **kw}
        r = self.client.post("/api/feedback", json=body)
        self.assertEqual(r.status_code, 200, r.text)

    def test_context_is_stored_without_identity_or_location(self):
        self.send(route_type="safe", rating=1, tags=["dark"], hour=23, travel_mode="pedestrian", predicted_score=82, engine="lantern_city_graph")
        cols = [c[1] for c in sqlite3.connect(_database.LOCAL_DB_PATH).execute("PRAGMA table_info(trip_feedback)")]
        row = dict(zip(cols, sqlite3.connect(_database.LOCAL_DB_PATH).execute("SELECT * FROM trip_feedback").fetchone()))
        self.assertEqual((row["hour"], row["travel_mode"], row["predicted_score"], row["engine"]), (23, "pedestrian", 82, "lantern_city_graph"))
        for col in cols:
            self.assertNotIn(col, ("lat", "lon", "user_id", "ip", "uid"))

    def test_bad_context_is_rejected(self):
        for bad in ({"hour": 24}, {"predicted_score": 101}, {"travel_mode": "rocket"}, {"engine": "google"}):
            r = self.client.post("/api/feedback", json={"rating": 3, **bad})
            self.assertEqual(r.status_code, 422, bad)

    def test_summary_groups_by_score_and_night(self):
        self.send(rating=5, hour=23, predicted_score=85)
        self.send(rating=1, hour=23, predicted_score=88, tags=["dark"])
        self.send(rating=5, hour=14, predicted_score=90)
        self.send(rating=1, hour=22, predicted_score=30)
        self.send(rating=3)  # no score: not counted
        r = self.client.get("/api/feedback/summary", headers=self.as_("platform"))
        self.assertEqual(r.status_code, 200, r.text)
        data = r.json()
        self.assertEqual(data["trips"], 4)
        by = {(b["score_range"], b["time"]): b for b in data["by_score"]}
        night_high = by[("80-100", "night")]
        self.assertEqual(night_high["trips"], 2)
        self.assertEqual(night_high["share_felt_uneasy"], 0.5)
        self.assertEqual(night_high["share_reported_dark"], 0.5)
        self.assertEqual(by[("80-100", "day")]["share_felt_safe"], 1.0)
        self.assertEqual(by[("20-39", "night")]["average_rating"], 1.0)
        self.assertNotIn("comment", str(data))

    def test_summary_is_for_platform_admins_only(self):
        self.assertEqual(self.client.get("/api/feedback/summary", headers=self.as_("alice")).status_code, 403)
        self.assertEqual(self.client.get("/api/feedback/summary").status_code, 401)


if __name__ == "__main__":
    unittest.main()
