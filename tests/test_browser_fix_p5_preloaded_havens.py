import os
import unittest
from unittest import mock

from fastapi.testclient import TestClient

from api import database, main
from tests.db_sandbox import TempDatabase


class Phase5PreloadedSafeHavensTests(unittest.TestCase):
    def setUp(self):
        self._env_patch = mock.patch.dict(
            os.environ,
            {
                "LANTERN_PLACES_DB": "__none_for_hermetic_test__",
                "SUPABASE_URL": "",
                "SUPABASE_PUBLISHABLE_KEY": "",
            },
        )
        self._env_patch.start()
        self.db = TempDatabase()
        self.db.start()
        database.init_database()
        # Clear seeded safe_havens to simulate a fresh DB with no Geofabrik import.
        conn = database.get_db_connection()
        try:
            conn.execute("DELETE FROM safe_havens")
            conn.commit()
        finally:
            conn.close()
        self.client = TestClient(main.app)

    def tearDown(self):
        self.db.stop()
        self._env_patch.stop()

    def test_pune_safe_havens_served_from_preloaded_extract_when_db_empty(self):
        res = self.client.get("/api/safe-havens?lat=18.5204&lon=73.8567&radius_meters=3000")
        self.assertEqual(res.status_code, 200, res.text)
        body = res.json()
        self.assertGreater(body["count"], 0)
        self.assertIn("preloaded", body["coverage"].get("source", "").lower())
        first = body["havens"][0]
        self.assertEqual(len(first["coordinates"]), 2)
        self.assertIn("distance_meters", first)

    def test_outside_pune_does_not_leak_pune_preloaded_havens(self):
        res = self.client.get("/api/safe-havens?lat=28.6139&lon=77.2090&radius_meters=3000")
        self.assertEqual(res.status_code, 200, res.text)
        body = res.json()
        self.assertEqual(body["count"], 0)
        self.assertEqual(body["coverage"]["level"], "none")


if __name__ == "__main__":
    unittest.main()
