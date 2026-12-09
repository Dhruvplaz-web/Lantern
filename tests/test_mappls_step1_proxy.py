import os, sys, unittest
from unittest.mock import patch, AsyncMock
import httpx

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from db_sandbox import TempDatabase  # noqa: E402

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, REPO)

from fastapi.testclient import TestClient
from api.main import app



_MODULE_DB = None


def setUpModule():
    """Use a throwaway database for this whole file (never api/lantern_local.db)."""
    global _MODULE_DB
    _MODULE_DB = TempDatabase()
    _MODULE_DB.start()


def tearDownModule():
    _MODULE_DB.stop()

class TestMapplsStep1Proxy(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app, raise_server_exceptions=False)
        self.client.__enter__()

    def tearDown(self):
        self.client.__exit__(None, None, None)

    def test_missing_credentials_returns_503_with_reason_and_status_unavailable(self):
        with patch.dict(os.environ, {"MAPPLS_API_KEY": "", "MAPPLS_CLIENT_ID": "", "MAPPLS_CLIENT_SECRET": ""}, clear=False):
            # Force status cache clear if module exposes it
            try:
                from api import mappls as mmod
                mmod.reset_state_for_tests()
            except Exception:
                pass

            r_status = self.client.get("/api/mappls/status")
            self.assertEqual(r_status.status_code, 200, f"/api/mappls/status must return 200 JSON, got {r_status.status_code}")
            st = r_status.json()
            self.assertEqual(st.get("available"), False)
            self.assertTrue(bool(st.get("reason")))
            self.assertIn("quota_used_estimate", st)
            self.assertIn("checked_at", st)

            for ep in [
                "/api/mappls/route?locations=77.2167,28.6315;77.1000,28.5562&profile=driving",
                "/api/mappls/nearby?lat=28.6315&lon=77.2167&category=police",
                "/api/mappls/autosuggest?query=Connaught+Place",
            ]:
                r = self.client.get(ep)
                self.assertEqual(r.status_code, 503, f"{ep} must return 503 when credentials absent, got {r.status_code}: {r.text}")
                self.assertTrue(bool(r.json().get("detail")))

    def test_validation_rejects_bad_inputs_with_422(self):
        with patch.dict(os.environ, {"MAPPLS_API_KEY": "test_dummy_key_0000"}, clear=False):
            bad_cases = [
                "/api/mappls/route?locations=0.0,51.5;0.1,51.6&profile=driving",  # outside India
                "/api/mappls/route?locations=77.2,28.6;77.1,28.5&profile=spaceship",  # bad enum
                "/api/mappls/nearby?lat=NaN&lon=77.2&category=police",
                "/api/mappls/nearby?lat=28.6&lon=77.2&category=invalid_cat",
                "/api/mappls/autosuggest?query=a",  # too short
                "/api/mappls/autosuggest?query=" + ("x" * 200),  # too long
            ]
            for ep in bad_cases:
                r = self.client.get(ep)
                self.assertEqual(r.status_code, 422, f"{ep} must return 422, got {r.status_code}: {r.text}")

    def test_distinct_explicit_errors_for_401_429_and_timeout(self):
        from api import mappls as mmod
        mmod.reset_state_for_tests()

        with patch.dict(os.environ, {"MAPPLS_API_KEY": "test_dummy_key_0000"}, clear=False):
            # 1. Upstream 401 -> distinct 502 MAPPLS_AUTH_REJECTED
            mock_401 = httpx.Response(401, json={"error": "invalid_token"})
            with patch.object(mmod, "_http_get", new=AsyncMock(return_value=mock_401)):
                r401 = self.client.get("/api/mappls/route?locations=77.2167,28.6315;77.1000,28.5562&profile=driving")
                self.assertEqual(r401.status_code, 502)
                self.assertIn("MAPPLS_AUTH_REJECTED", r401.text)

            # 2. Upstream 429 -> distinct 429 MAPPLS_UPSTREAM_RATE_LIMITED
            mock_429 = httpx.Response(429, text="Rate limit exceeded")
            with patch.object(mmod, "_http_get", new=AsyncMock(return_value=mock_429)):
                r429 = self.client.get("/api/mappls/route?locations=77.2167,28.6315;77.1000,28.5562&profile=driving")
                self.assertEqual(r429.status_code, 429)
                self.assertIn("MAPPLS_UPSTREAM_RATE_LIMITED", r429.text)

            # 3. Upstream Timeout -> distinct 504 MAPPLS_UPSTREAM_TIMEOUT
            with patch.object(mmod, "_http_get", new=AsyncMock(side_effect=httpx.TimeoutException("timed out"))):
                r504 = self.client.get("/api/mappls/route?locations=77.2167,28.6315;77.1000,28.5562&profile=driving")
                self.assertEqual(r504.status_code, 504)
                self.assertIn("MAPPLS_UPSTREAM_TIMEOUT", r504.text)

    def test_daily_quota_80_percent_cutoff(self):
        from api import mappls as mmod
        mmod.reset_state_for_tests()
        with patch.dict(os.environ, {"MAPPLS_API_KEY": "test_dummy_key_0000", "MAPPLS_DAILY_QUOTA": "10"}, clear=False):
            # 80% of 10 = 8 -> 9th call must be blocked locally with HTTP 429
            mmod._set_quota_used_for_tests(8)
            r = self.client.get("/api/mappls/route?locations=77.2167,28.6315;77.1000,28.5562&profile=driving")
            self.assertEqual(r.status_code, 429)
            self.assertIn("quota", r.text.lower())


if __name__ == "__main__":
    unittest.main()
