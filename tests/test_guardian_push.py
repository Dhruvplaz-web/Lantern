"""Guardian push alerts: subscribe with the view key, SOS / late / arrived alerts, safety rules."""
import asyncio, os, shutil, sqlite3, subprocess, sys, time, unittest
from unittest import mock

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, REPO)
from fastapi.testclient import TestClient
import api.main as main
from api import live_share, push, state_store
from api import database as _database  # noqa: E402
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from db_sandbox import TempDatabase  # noqa: E402

KEYS = dict(line.split("=", 1) for line in subprocess.run([sys.executable, os.path.join(REPO, "scripts", "make_vapid_keys.py")],
                                                           capture_output=True, text=True).stdout.splitlines()[:2])
SUB = {"endpoint": "https://fcm.googleapis.com/fcm/send/abc123", "keys": {"p256dh": "B" * 87, "auth": "a" * 22}}
POS = {"lat": 18.52, "lon": 73.85, "accuracy_m": 10}


class TestGuardianPush(unittest.TestCase):
    def setUp(self):
        self._tmpdb = TempDatabase()
        self._tmpdb.start()
        self.env = mock.patch.dict(os.environ, {"LANTERN_VAPID_PUBLIC_KEY": KEYS["LANTERN_VAPID_PUBLIC_KEY"],
                                                "LANTERN_VAPID_PRIVATE_KEY": KEYS["LANTERN_VAPID_PRIVATE_KEY"],
                                                "LANTERN_VAPID_SUBJECT": "mailto:test@example.invalid"})
        self.env.start()
        self.sent = []
        self.status = 201
        self.sender = mock.patch.object(push, "sender", lambda sub, payload, cfg: (self.sent.append((sub["endpoint"], payload)), self.status)[1])
        self.sender.start()
        state_store.reset_for_tests(bucket_prefix="live_share")
        live_share.reset_for_tests()
        self.c = TestClient(main.app)
        self.c.__enter__()

    def tearDown(self):
        self.c.__exit__(None, None, None)
        self.sender.stop()
        self.env.stop()
        state_store.reset_for_tests()
        live_share.reset_for_tests()
        self._tmpdb.stop()

    def start(self, **kw):
        r = self.c.post("/api/live-share/start", json={"display_name": "Asha", "expires_in_minutes": 60, **kw})
        self.assertEqual(r.status_code, 200, r.text)
        return r.json()

    def subscribe(self, s, body=SUB, key=None):
        return self.c.post(f"/api/live-share/{s['share_id']}/subscribe", json=body, headers={"X-View-Key": key or s["view_key"]})

    def owner(self, s):
        return {"Authorization": f"Bearer {s['owner_token']}"}

    def test_public_key_is_offered(self):
        r = self.c.get("/api/live-share/push-key").json()
        self.assertTrue(r["enabled"])
        self.assertEqual(r["public_key"], KEYS["LANTERN_VAPID_PUBLIC_KEY"])

    def test_without_keys_push_is_off(self):
        with mock.patch.dict(os.environ, {"LANTERN_VAPID_PUBLIC_KEY": "", "LANTERN_VAPID_PRIVATE_KEY": ""}):
            self.assertFalse(self.c.get("/api/live-share/push-key").json()["enabled"])
            s = self.start()
            self.assertEqual(self.subscribe(s).status_code, 503)

    def test_subscribe_needs_the_view_key_and_a_real_push_service(self):
        s = self.start()
        self.assertEqual(self.subscribe(s, key="wrong-key-123456").status_code, 404)
        for bad in ("http://fcm.googleapis.com/x", "https://example.com/push", "https://127.0.0.1/x", "https://fcm.googleapis.com.evil.com/x"):
            self.assertEqual(self.subscribe(s, {**SUB, "endpoint": bad}).status_code, 400, bad)
        self.assertEqual(self.subscribe(s).status_code, 200)
        self.assertEqual(self.subscribe(s, {**SUB, "endpoint": "https://web.push.apple.com/QGx"}).status_code, 200)
        for i in range(3):
            self.assertEqual(self.subscribe(s, {**SUB, "endpoint": f"https://fcm.googleapis.com/fcm/send/d{i}"}).status_code, 200)
        self.assertEqual(self.subscribe(s, {**SUB, "endpoint": "https://fcm.googleapis.com/fcm/send/six"}).status_code, 409)

    def test_sos_alerts_once(self):
        s = self.start()
        self.subscribe(s)
        self.c.post(f"/api/live-share/{s['share_id']}/update", json={**POS, "sos": True}, headers=self.owner(s))
        self.assertEqual(len(self.sent), 1)
        self.assertIn("pressed SOS", self.sent[0][1]["title"])
        self.assertTrue(self.sent[0][1]["urgent"])
        time.sleep(3.1)
        self.c.post(f"/api/live-share/{s['share_id']}/update", json={**POS, "sos": True}, headers=self.owner(s))
        self.assertEqual(len(self.sent), 1)

    def test_late_alert_once_then_again_after_extend_then_arrived(self):
        s = self.start(expected_in_minutes=10)
        self.subscribe(s)
        now = time.time()
        self.assertEqual(asyncio.run(live_share.check_late_shares(now + 300)), 0)
        self.assertEqual(asyncio.run(live_share.check_late_shares(now + 11 * 60)), 1)
        self.assertIn("has not confirmed arriving", self.sent[-1][1]["title"])
        self.assertEqual(asyncio.run(live_share.check_late_shares(now + 12 * 60)), 0)
        self.c.post(f"/api/live-share/{s['share_id']}/extend", json={"extra_minutes": 15}, headers=self.owner(s))
        self.assertEqual(asyncio.run(live_share.check_late_shares(now + 40 * 60)), 1)
        self.c.post(f"/api/live-share/{s['share_id']}/arrived", headers=self.owner(s))
        self.assertIn("arrived safely", self.sent[-1][1]["title"])
        self.assertEqual(len(self.sent), 3)

    def test_gone_subscriptions_are_removed(self):
        s = self.start()
        self.subscribe(s)
        self.status = 410
        self.c.post(f"/api/live-share/{s['share_id']}/update", json={**POS, "sos": True}, headers=self.owner(s))
        n = sqlite3.connect(_database.LOCAL_DB_PATH).execute("SELECT COUNT(*) FROM push_subscriptions").fetchone()[0]
        self.assertEqual(n, 0)

    def test_subscriptions_are_deleted_with_the_share(self):
        s = self.start()
        self.subscribe(s)
        conn = sqlite3.connect(_database.LOCAL_DB_PATH)
        conn.execute("UPDATE live_shares SET stopped_at = ?", (time.time() - 2 * 86400,))
        conn.commit()
        self.c.get(f"/api/live-share/{s['share_id']}", headers={"X-View-Key": s["view_key"]})
        self.assertEqual(conn.execute("SELECT COUNT(*) FROM push_subscriptions").fetchone()[0], 0)
        conn.close()

    def test_update_reports_push_accepted_count(self):
        s = self.start()
        self.subscribe(s, {**SUB, "endpoint": "https://fcm.googleapis.com/fcm/send/phone1"})
        self.subscribe(s, {**SUB, "endpoint": "https://fcm.googleapis.com/fcm/send/phone2"})
        r = self.c.post(f"/api/live-share/{s['share_id']}/update", json={**POS, "sos": True}, headers=self.owner(s))
        self.assertEqual(r.status_code, 200, r.text)
        self.assertEqual(r.json()["push_accepted"], 2)

        # When zero guardians are subscribed, reports 0
        s2 = self.start()
        r2 = self.c.post(f"/api/live-share/{s2['share_id']}/update", json={**POS, "sos": True}, headers=self.owner(s2))
        self.assertEqual(r2.status_code, 200, r2.text)
        self.assertEqual(r2.json()["push_accepted"], 0)

    def test_guardian_respond_requires_view_key_and_rate_limits_and_syncs_to_wearer(self):
        s = self.start()
        self.c.post(f"/api/live-share/{s['share_id']}/update", json={**POS, "sos": True}, headers=self.owner(s))

        # Wrong or missing view key is rejected with 404
        self.assertEqual(self.c.post(f"/api/live-share/{s['share_id']}/respond", json={"label": "Mom"}).status_code, 404)
        self.assertEqual(
            self.c.post(f"/api/live-share/{s['share_id']}/respond", json={"label": "Mom"}, headers={"X-View-Key": "wrong-key-123456"}).status_code,
            404,
        )

        # Valid view key saves reply and appears on both GET view and owner POST update
        r = self.c.post(
            f"/api/live-share/{s['share_id']}/respond",
            json={"label": "Mom"},
            headers={"X-View-Key": s["view_key"]},
        )
        self.assertEqual(r.status_code, 200, r.text)
        self.assertEqual(r.json()["label"], "Mom")
        self.assertIsNotNone(r.json()["responding_at"])

        view = self.c.get(f"/api/live-share/{s['share_id']}", headers={"X-View-Key": s["view_key"]}).json()
        self.assertEqual(view["guardian_responding_label"], "Mom")
        self.assertIsNotNone(view["guardian_responding_at"])

        time.sleep(3.1)
        upd = self.c.post(f"/api/live-share/{s['share_id']}/update", json={**POS, "sos": True}, headers=self.owner(s)).json()
        self.assertEqual(upd["guardian_responding_label"], "Mom")
        self.assertIsNotNone(upd["guardian_responding_at"])

        # Clearing SOS clears the previous reply and blocks /respond with 409
        cleared = self.c.post(f"/api/live-share/{s['share_id']}/update", json={**POS, "sos": False}, headers=self.owner(s)).json()
        self.assertIsNone(cleared["guardian_responding_at"])
        self.assertEqual(
            self.c.post(f"/api/live-share/{s['share_id']}/respond", json={"label": "Mom"}, headers={"X-View-Key": s["view_key"]}).status_code,
            409,
        )

        # Stopping a share wipes guardian_responding fields too
        self.c.post(f"/api/live-share/{s['share_id']}/update", json={**POS, "sos": True}, headers=self.owner(s))
        # Rate limit (10/min per IP) returns 429 on 11th request
        statuses = [
            self.c.post(f"/api/live-share/{s['share_id']}/respond", json={"label": "Mom"}, headers={"X-View-Key": s["view_key"]}).status_code
            for _ in range(11)
        ]
        self.assertIn(429, statuses)
        self.c.post(f"/api/live-share/{s['share_id']}/stop", headers=self.owner(s))
        stopped_row = sqlite3.connect(_database.LOCAL_DB_PATH).execute(
            "SELECT guardian_responding_at, guardian_responding_label FROM live_shares WHERE share_id = ?",
            (s["share_id"],),
        ).fetchone()
        self.assertEqual(stopped_row, (None, None))


    def test_real_sender_builds_a_valid_request(self):
        """The real pywebpush call (network replaced) accepts our keys and payload."""
        captured = {}

        class Resp:
            status_code = 201
            text = ""
            headers = {}

        def fake_post(url, data=None, headers=None, timeout=None, **kw):
            captured.update(url=url, headers=headers, data=data)
            return Resp()

        import requests
        with mock.patch.object(requests, "post", fake_post):
            status = push._default_sender(
                {"endpoint": "https://fcm.googleapis.com/fcm/send/x",
                 "p256dh": "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM",
                 "auth": "tBHItJI5svbpez7KI4CCXg"},
                push.payload_for("sos", "abc", "Asha"), push.config())
        self.assertEqual(status, 201)
        self.assertEqual(captured["url"], "https://fcm.googleapis.com/fcm/send/x")
        self.assertIn("vapid", captured["headers"].get("Authorization", "").lower())
        self.assertEqual(captured["headers"].get("Urgency"), "high")


if __name__ == "__main__":
    unittest.main()
