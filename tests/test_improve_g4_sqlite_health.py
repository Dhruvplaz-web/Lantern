import os
import unittest
from unittest import mock

from fastapi.testclient import TestClient

from api import database, main
from tests.db_sandbox import TempDatabase


class ImproveG4SqliteHealthTests(unittest.TestCase):
    def setUp(self):
        self.db = TempDatabase()
        self.db.start()
        database.init_database()
        self.client = TestClient(main.app)

    def tearDown(self):
        self.db.stop()

    def test_health_reports_sqlite_persistence_status_and_journal_mode(self):
        with mock.patch.dict(os.environ, {"LANTERN_DB_PATH": self.db.path}, clear=False):
            res = self.client.get("/api/health")
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertIn("db_persistence", body)
        dp = body["db_persistence"]
        self.assertEqual(dp["engine"], "sqlite")
        self.assertEqual(dp["mode"], "custom_path")
        self.assertFalse(dp["ephemeral_warning"])
        self.assertIn("journal_mode", dp)

    def test_health_warns_when_using_default_local_sqlite_path_or_database_url_ignored(self):
        env = {k: v for k, v in os.environ.items() if k != "LANTERN_DB_PATH"}
        env["DATABASE_URL"] = "postgres://example/ignored"
        with mock.patch.dict(os.environ, env, clear=True):
            res = self.client.get("/api/health")
        self.assertEqual(res.status_code, 200)
        dp = res.json()["db_persistence"]
        self.assertEqual(dp["mode"], "default_local")
        self.assertTrue(dp["ephemeral_warning"])
        self.assertTrue(dp["database_url_ignored"])

    def test_init_database_is_idempotent(self):
        # Running schema init multiple times must never fail or lose data.
        database.insert_trip_feedback("fastest", 5, ["lit"], "ok", 22, "pedestrian", 80, "osrm")
        database.init_database()
        database.init_database()
        conn = database.get_db_connection()
        try:
            (cnt,) = conn.execute("SELECT COUNT(*) FROM trip_feedback").fetchone()
        finally:
            conn.close()
        self.assertEqual(cnt, 1)


if __name__ == "__main__":
    unittest.main()
