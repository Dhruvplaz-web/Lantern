import unittest
from fastapi.testclient import TestClient

from api.main import app


class TestSecurityHeaders(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)

    def test_owasp_headers_present_and_geolocation_allowed(self):
        resp = self.client.get("/api/health")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.headers.get("x-content-type-options"), "nosniff")
        self.assertEqual(resp.headers.get("x-frame-options"), "DENY")
        self.assertEqual(resp.headers.get("referrer-policy"), "strict-origin-when-cross-origin")
        perm = resp.headers.get("permissions-policy", "")
        self.assertIn("camera=()", perm)
        self.assertIn("microphone=()", perm)
        self.assertNotIn("geolocation=()", perm)


if __name__ == "__main__":
    unittest.main()
