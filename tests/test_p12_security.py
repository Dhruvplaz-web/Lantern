import os
import sys
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, REPO)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from api.main import app, ACTIVE_RIDE_SESSIONS  # noqa: E402
from api import state_store  # noqa: E402
from db_sandbox import TempDatabase  # noqa: E402

VALID_RIDE = {
    "ride_id": "rs_p12_test_1",
    "user_id": "u1",
    "route_id": "route_safe",
    "route_name": "Safe",
    "provider": "uber",
    "pickup_lat": 18.52,
    "pickup_lng": 73.85,
    "destination_lat": 18.56,
    "destination_lng": 73.78,
    "pickup_name": "A",
    "destination_name": "B",
    "started_at": 1700000000000,
    "monitoring_enabled": False,
    "status": "initiated",
}


class TestP12Security(unittest.TestCase):
    def setUp(self) -> None:
        self._sandbox = TempDatabase()
        self._sandbox.start()
        ACTIVE_RIDE_SESSIONS.clear()
        self.client = TestClient(app)
        self.client.__enter__()

    def tearDown(self) -> None:
        self.client.__exit__(None, None, None)
        ACTIVE_RIDE_SESSIONS.clear()
        self._sandbox.stop()

    def test_ride_session_issues_secret_token_and_requires_it_to_mutate(self) -> None:
        res = self.client.post("/api/ride/session", json=VALID_RIDE)
        self.assertEqual(res.status_code, 200, res.text)
        body = res.json()
        token = body.get("owner_token")
        self.assertTrue(isinstance(token, str) and len(token) >= 16, body)

        # Updating monitoring without token -> rejected (401/403)
        no_tok = self.client.post(
            f"/api/ride/{VALID_RIDE['ride_id']}/monitoring",
            json={"monitoring_enabled": True, "status": "monitoring_started"},
        )
        self.assertIn(no_tok.status_code, (401, 403))

        # Updating monitoring with wrong token -> rejected (403)
        bad_tok = self.client.post(
            f"/api/ride/{VALID_RIDE['ride_id']}/monitoring",
            json={"monitoring_enabled": True, "status": "monitoring_started"},
            headers={"Authorization": "Bearer wrong-token"},
        )
        self.assertEqual(bad_tok.status_code, 403)

        # Updating monitoring with valid owner_token -> succeeds
        ok = self.client.post(
            f"/api/ride/{VALID_RIDE['ride_id']}/monitoring",
            json={"monitoring_enabled": True, "status": "monitoring_started"},
            headers={"Authorization": f"Bearer {token}"},
        )
        self.assertEqual(ok.status_code, 200, ok.text)
        self.assertTrue(ok.json().get("monitoring"))

    def test_trusted_proxy_ip_helper_ignores_untrusted_xff(self) -> None:
        class _Client:
            host = "203.0.113.10"

        class _Req:
            client = _Client()
            headers = {"x-forwarded-for": "198.51.100.2, 203.0.113.10"}

        with patch.dict(os.environ, {"TRUSTED_PROXY_IPS": ""}, clear=False):
            self.assertEqual(state_store.get_client_ip(_Req()), "203.0.113.10")

        # Spoofed client from non-trusted peer cannot override IP
        class _AttackerClient:
            host = "198.51.100.99"

        class _SpoofReq:
            client = _AttackerClient()
            headers = {"x-forwarded-for": "1.2.3.4"}

        with patch.dict(os.environ, {"TRUSTED_PROXY_IPS": "127.0.0.1,10.0.0.0/8"}, clear=False):
            self.assertEqual(state_store.get_client_ip(_SpoofReq()), "198.51.100.99")

        # Trusted reverse proxy forwards rightmost non-trusted client IP
        class _ProxyClient:
            host = "10.0.0.5"

        class _ProxiedReq:
            client = _ProxyClient()
            headers = {"x-forwarded-for": "1.2.3.4, 198.51.100.50, 10.0.0.5"}

        with patch.dict(os.environ, {"TRUSTED_PROXY_IPS": "10.0.0.0/8"}, clear=False):
            self.assertEqual(state_store.get_client_ip(_ProxiedReq()), "198.51.100.50")


if __name__ == "__main__":
    unittest.main()
