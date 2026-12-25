import io
import json
import logging
import sqlite3
import tempfile
import time
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

from api import database, live_share, main, state_store
from scripts import backup_sqlite
from tests.db_sandbox import TempDatabase


class ImprovePhase5HardeningTests(unittest.TestCase):
    def setUp(self):
        self.db = TempDatabase()
        self.db.start()
        database.init_database()
        state_store.reset_for_tests()
        self.client = TestClient(main.app)

    def tearDown(self):
        self.db.stop()

    def test_22_ride_sessions_survive_restart_and_enforce_owner_token(self):
        payload = {
            "ride_id": "ride_persist_1",
            "provider": "generic",
            "pickup_lat": 18.52,
            "pickup_lng": 73.85,
            "destination_lat": 18.53,
            "destination_lng": 73.86,
        }
        r1 = self.client.post("/api/ride/session", json=payload)
        self.assertEqual(r1.status_code, 200, r1.text)
        owner_token = r1.json()["owner_token"]

        # Simulate clearing any in-memory dict (server restart).
        main.ACTIVE_RIDE_SESSIONS.clear()

        # Without token -> 401
        r_no_tok = self.client.post(
            "/api/ride/ride_persist_1/monitoring",
            json={"monitoring_enabled": True, "status": "monitoring_started"},
        )
        self.assertEqual(r_no_tok.status_code, 401)

        # Wrong token -> 403
        r_bad_tok = self.client.post(
            "/api/ride/ride_persist_1/monitoring",
            json={"monitoring_enabled": True, "status": "monitoring_started"},
            headers={"Authorization": "Bearer wrong-token"},
        )
        self.assertEqual(r_bad_tok.status_code, 403)

        # Valid token -> 200 (served directly from SQLite)
        r_ok = self.client.post(
            "/api/ride/ride_persist_1/monitoring",
            json={"monitoring_enabled": True, "status": "monitoring_started"},
            headers={"Authorization": f"Bearer {owner_token}"},
        )
        self.assertEqual(r_ok.status_code, 200, r_ok.text)
        self.assertTrue(r_ok.json()["monitoring"])

    def test_25_live_share_idempotency_key_avoids_duplicate_creation(self):
        body = {"display_name": "Test User", "expires_in_minutes": 60}
        r1 = self.client.post("/api/live-share/start", json=body, headers={"Idempotency-Key": "idem-share-abc"})
        r2 = self.client.post("/api/live-share/start", json=body, headers={"Idempotency-Key": "idem-share-abc"})
        self.assertEqual(r1.status_code, 200, r1.text)
        self.assertEqual(r2.status_code, 200, r2.text)
        self.assertEqual(r1.json()["share_id"], r2.json()["share_id"])
        self.assertEqual(r1.json()["owner_token"], r2.json()["owner_token"])

    def test_26_sqlite_backup_scrubs_expired_locations_and_verifies_restore(self):
        # Create an expired live share with coordinates directly in temp DB
        conn = live_share._conn()
        now = time.time()
        conn.execute(
            "INSERT INTO live_shares (share_id, owner_hash, view_hash, display_name, created_at, expires_at, last_lat, last_lon, trail, stopped_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            ("exp1", "h1", "v1", "User", now - 7200, now - 3600, 18.5204, 73.8567, "[[18.52,73.85]]", now - 3600),
        )
        conn.commit()
        conn.close()

        with tempfile.TemporaryDirectory(prefix="lantern-bak-") as tmp:
            out_dir = Path(tmp) / "backups"
            b1 = backup_sqlite.create_backup(Path(self.db.path), out_dir, keep=2, now=now)
            self.assertTrue(b1.exists())
            self.assertTrue(backup_sqlite.verify_restore(b1))

            bconn = sqlite3.connect(str(b1))
            row = bconn.execute("SELECT last_lat, last_lon, trail FROM live_shares WHERE share_id='exp1'").fetchone()
            bconn.close()
            self.assertIsNotNone(row)
            self.assertIsNone(row[0])
            self.assertIsNone(row[1])
            self.assertEqual(row[2], "[]")

            # Verify retention keep=2
            time.sleep(0.02)
            backup_sqlite.create_backup(Path(self.db.path), out_dir, keep=2, now=now)
            time.sleep(0.02)
            backup_sqlite.create_backup(Path(self.db.path), out_dir, keep=2, now=now)
            self.assertLessEqual(len(list(out_dir.glob("lantern_backup_*.db"))), 2)

    def test_27_structured_json_logging_omits_query_coords(self):
        stream = io.StringIO()
        handler = logging.StreamHandler(stream)
        logger = logging.getLogger("lantern.http")
        logger.addHandler(handler)
        try:
            res = self.client.get("/api/safe-havens?lat=18.5204&lon=73.8567&radius_meters=1000")
            self.assertEqual(res.status_code, 200)
            self.assertTrue(res.headers.get("X-Request-ID"))
        finally:
            logger.removeHandler(handler)

        log_text = stream.getvalue().strip()
        self.assertTrue(log_text)
        last_line = json.loads(log_text.splitlines()[-1])
        self.assertEqual(last_line["path"], "/api/safe-havens")
        self.assertEqual(last_line["status_code"], 200)
        self.assertNotIn("18.5204", log_text)
        self.assertNotIn("73.8567", log_text)

    def test_16_feedback_summary_rejects_unauthenticated_and_non_admin_users(self):
        # Unauthenticated (fails closed with 401/403, or 503 when Firebase auth is unconfigured).
        res = self.client.get("/api/feedback/summary")
        self.assertIn(res.status_code, (401, 403, 503))

        # Authenticated normal user (not platform admin) -> MUST be 403.
        from api.accounts import CurrentUser, current_user as _cu
        main.app.dependency_overrides[_cu] = lambda: CurrentUser(
            uid="normal-user-1",
            email="u@example.com",
            email_verified=True,
            sign_in_provider="password",
            is_platform_admin=False,
        )
        try:
            r_user = self.client.get("/api/feedback/summary")
            self.assertEqual(r_user.status_code, 403)
        finally:
            main.app.dependency_overrides.pop(_cu, None)

    def test_17_hostile_sqli_input_does_not_break_queries(self):
        res = self.client.get("/api/safe-havens?type='; DROP TABLE safe_havens; --")
        self.assertEqual(res.status_code, 200)
        conn = database.get_db_connection()
        try:
            (cnt,) = conn.execute("SELECT COUNT(*) FROM safe_havens").fetchone()
        finally:
            conn.close()
        self.assertGreater(cnt, 0)


if __name__ == "__main__":
    unittest.main()
