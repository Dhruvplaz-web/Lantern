"""Guardian push alerts: subscribe with the view key, SOS / late / arrived alerts, safety rules."""
import asyncio, os, shutil, sqlite3, subprocess, sys, time, unittest
from unittest import mock

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, REPO)
from fastapi.testclient import TestClient
import api.main as main
from api import live_share, push, state_store
from api.database import LOCAL_DB_PATH

KEYS = dict(line.split("=", 1) for line in subprocess.run([sys.executable, os.path.join(REPO, "scripts", "make_vapid_keys.py")],
                                                           capture_output=True, text=True).stdout.splitlines()[:2])
SUB = {"endpoint": "https://fcm.googleapis.com/fcm/send/abc123", "keys": {"p256dh": "B" * 87, "auth": "a" * 22}}
POS = {"lat": 18.52, "lon": 73.85, "accuracy_m": 10}


class TestGuardianPush(unittest.TestCase):
    def setUp(self):
        self.bak = LOCAL_DB_PATH + ".pushbak"
        self.had = os.path.exists(LOCAL_DB_PATH)
        if self.had:
            shutil.move(LOCAL_DB_PATH, self.bak)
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
        if os.path.exists(LOCAL_DB_PATH):
            os.remove(LOCAL_DB_PATH)
        if self.had:
            shutil.move(self.bak, LOCAL_DB_PATH)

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
        n = sqlite3.connect(LOCAL_DB_PATH).execute("SELECT COUNT(*) FROM push_subscriptions").fetchone()[0]
        self.assertEqual(n, 0)

    def test_subscriptions_are_deleted_with_the_share(self):
        s = self.start()
        self.subscribe(s)
        conn = sqlite3.connect(LOCAL_DB_PATH)
        conn.execute("UPDATE live_shares SET stopped_at = ?", (time.time() - 2 * 86400,))
        conn.commit()
        self.c.get(f"/api/live-share/{s['share_id']}", headers={"X-View-Key": s["view_key"]})
        self.assertEqual(conn.execute("SELECT COUNT(*) FROM push_subscriptions").fetchone()[0], 0)
        conn.close()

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
