"""Tests for Item 2: server-verified login token, distinct-account quorum, rate limits, and excluding unverified reports."""
import os
import sqlite3
import sys
import time
import unittest
from pathlib import Path

from fastapi import Header, HTTPException
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "tests"))

import api.main as main  # noqa: E402
from api import accounts, database as _database, state_store  # noqa: E402
from db_sandbox import TempDatabase  # noqa: E402

BASE = {
    "title": "Broken streetlamp",
    "category": "broken_lamp",
    "urgency": "high",
    "description": "Long dark stretch near bus stop",
    "coordinates": [18.5204, 73.8567],
}

MOCK_USERS = {
    "alice": dict(uid="uid_alice", email="alice@example.org", email_verified=True, name="Alice", sign_in_provider="google.com"),
    "bob": dict(uid="uid_bob", email="bob@example.org", email_verified=True, name="Bob", sign_in_provider="google.com"),
    "carol": dict(uid="uid_carol", email="carol@example.org", email_verified=True, name="Carol", sign_in_provider="google.com"),
    "anon": dict(uid="uid_anon", email=None, email_verified=False, name="Guest", sign_in_provider="anonymous"),
    "unverified_email": dict(uid="uid_unv", email="u@example.org", email_verified=False, name="Unv", sign_in_provider="password"),
}


async def mock_current_user(authorization: str = Header(default=None)):
    tok = (authorization or "").removeprefix("Bearer ").strip()
    if tok not in MOCK_USERS:
        raise HTTPException(status_code=401, detail="Sign in to continue.")
    u = accounts.CurrentUser(**MOCK_USERS[tok])
    accounts._touch_user(u)
    return u


class TestAccountVerifiedReportQuorum(unittest.TestCase):
    def setUp(self):
        self._tmpdb = TempDatabase("item2_quorum.db")
        self._tmpdb.start()
        accounts.reset_for_tests()
        state_store.reset_for_tests(bucket_prefix="reports")
        main._REPORTER_SALT = None
        main.app.dependency_overrides[accounts.current_user] = mock_current_user

    def tearDown(self):
        main.app.dependency_overrides.pop(accounts.current_user, None)
        accounts.reset_for_tests()
        state_store.reset_for_tests()
        main._REPORTER_SALT = None
        self._tmpdb.stop()

    def _client(self, ip="10.10.0.1"):
        return TestClient(main.app, client=(ip, 50000), raise_server_exceptions=False)

    def test_requires_verified_non_anonymous_account(self):
        # Missing / bad token -> 401
        with self._client() as c:
            r_no_auth = c.post("/api/reports", json=BASE)
            self.assertEqual(r_no_auth.status_code, 401)
            r_bad_tok = c.post("/api/reports", json=BASE, headers={"Authorization": "Bearer forged"})
            self.assertEqual(r_bad_tok.status_code, 401)
            # Anonymous guest Firebase account -> 403
            r_anon = c.post("/api/reports", json=BASE, headers={"Authorization": "Bearer anon"})
            self.assertEqual(r_anon.status_code, 403)
            # Unverified email/password account -> 403
            r_unv = c.post("/api/reports", json=BASE, headers={"Authorization": "Bearer unverified_email"})
            self.assertEqual(r_unv.status_code, 403)

        # Even if accounts are not configured on server -> 503 when override removed
        main.app.dependency_overrides.pop(accounts.current_user, None)
        old_json = os.environ.pop("FIREBASE_SERVICE_ACCOUNT_JSON", None)
        old_file = os.environ.pop("FIREBASE_SERVICE_ACCOUNT_FILE", None)
        old_gac = os.environ.pop("GOOGLE_APPLICATION_CREDENTIALS", None)
        try:
            with self._client() as c:
                r_unconf = c.post("/api/reports", json=BASE, headers={"Authorization": "Bearer alice"})
                self.assertEqual(r_unconf.status_code, 503)
        finally:
            if old_json is not None:
                os.environ["FIREBASE_SERVICE_ACCOUNT_JSON"] = old_json
            if old_file is not None:
                os.environ["FIREBASE_SERVICE_ACCOUNT_FILE"] = old_file
            if old_gac is not None:
                os.environ["GOOGLE_APPLICATION_CREDENTIALS"] = old_gac

    def test_same_account_across_3_ips_cannot_fake_quorum(self):
        headers = {"Authorization": "Bearer alice"}
        with self._client("10.0.1.1") as c1:
            r1 = c1.post("/api/reports", json=BASE, headers=headers)
            self.assertEqual(r1.status_code, 200, r1.text)
            self.assertEqual(r1.json()["report"]["quorum_count"], 1)
            self.assertFalse(r1.json()["report"]["affects_routing"])

        # Same user behind 2 other IPs cannot submit again or reach quorum
        with self._client("10.0.2.2") as c2:
            r2 = c2.post("/api/reports", json={**BASE, "coordinates": [18.5206, 73.8568]}, headers=headers)
            self.assertEqual(r2.status_code, 409)
        with self._client("10.0.3.3") as c3:
            r3 = c3.post("/api/reports", json={**BASE, "coordinates": [18.5208, 73.8569]}, headers=headers)
            self.assertEqual(r3.status_code, 409)

        with self._client("10.0.4.4") as c4:
            listed = c4.get("/api/reports?lat=18.5204&lon=73.8567&radius_meters=1000").json()
            self.assertEqual(listed["count"], 1)
            self.assertEqual(listed["reports"][0]["quorum_count"], 1)
            self.assertFalse(listed["reports"][0]["affects_routing"])

    def test_rate_limits_same_account_even_across_distinct_locations_and_ips(self):
        headers = {"Authorization": "Bearer alice"}
        codes = []
        for idx in range(7):
            with self._client(f"10.20.0.{idx + 1}") as c:
                r = c.post(
                    "/api/reports",
                    json={**BASE, "coordinates": [18.5204 + idx * 0.01, 73.8567]},
                    headers=headers,
                )
                codes.append(r.status_code)
        self.assertIn(429, codes)

    def test_three_distinct_accounts_reach_quorum_and_unverified_rows_are_excluded(self):
        # Insert 3 legacy / unverified rows directly (verified_account = 0): must NEVER count or affect routes
        conn = _database.get_db_connection()
        now = time.time()
        for i in range(3):
            conn.execute(
                "INSERT INTO citizen_reports (id, title, category, urgency, description, lat, lon, status, upvotes, reporter_hash, created_ts, verified_account) "
                "VALUES (?, 'Legacy', 'broken_lamp', 'high', 'old ip report', ?, ?, 'pending', 1, ?, ?, 0)",
                (f"legacy_{i}", 18.5204, 73.8567, f"legacy_ip_hash_{i}", now),
            )
        conn.commit()
        conn.close()

        with self._client("198.51.100.1") as c:
            pre = c.get("/api/reports?lat=18.5204&lon=73.8567&radius_meters=1000").json()
            self.assertEqual(pre["count"], 3)
            self.assertFalse(any(r["affects_routing"] for r in pre["reports"]))
            self.assertTrue(all(r["quorum_count"] == 0 for r in pre["reports"]))

        # Now 3 distinct verified accounts from the same NAT IP submit.
        # I2 defaults REPORT_REQUIRE_ADMIN_APPROVAL=true (see test_panindia_i2_admin_gate.py);
        # explicitly set false here to keep verifying legacy quorum-only mode.
        prev_flag = os.environ.get("REPORT_REQUIRE_ADMIN_APPROVAL")
        os.environ["REPORT_REQUIRE_ADMIN_APPROVAL"] = "false"
        try:
            for idx, who in enumerate(("alice", "bob", "carol")):
                with self._client("203.0.113.5") as c:
                    r = c.post(
                        "/api/reports",
                        json={**BASE, "coordinates": [18.5204 + idx * 0.0002, 73.8567]},
                        headers={"Authorization": f"Bearer {who}"},
                    )
                    self.assertEqual(r.status_code, 200, r.text)
                    expected_routing = idx == 2
                    self.assertEqual(r.json()["report"]["quorum_count"], idx + 1)
                    self.assertEqual(r.json()["report"]["affects_routing"], expected_routing)
        finally:
            if prev_flag is None:
                os.environ.pop("REPORT_REQUIRE_ADMIN_APPROVAL", None)
            else:
                os.environ["REPORT_REQUIRE_ADMIN_APPROVAL"] = prev_flag


if __name__ == "__main__":
    unittest.main()
