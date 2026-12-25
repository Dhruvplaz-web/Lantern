"""Item 5 backend tests: /api/routes/valhalla/status reports configuration without 503."""
import os
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient


class TestValhallaStatusEndpoint(unittest.TestCase):
    def setUp(self) -> None:
        from api.main import app

        self.client = TestClient(app)

    def test_status_reports_false_with_200_when_unconfigured(self) -> None:
        with patch.dict(os.environ, {"VALHALLA_URL": ""}, clear=False):
            res = self.client.get("/api/routes/valhalla/status")
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertFalse(body["available"])
        self.assertFalse(body["is_public_demo"])

    def test_status_reports_true_when_configured(self) -> None:
        with patch.dict(os.environ, {"VALHALLA_URL": "https://valhalla1.openstreetmap.de"}, clear=False):
            res = self.client.get("/api/routes/valhalla/status")
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertTrue(body["available"])
        self.assertTrue(body["is_public_demo"])


if __name__ == "__main__":
    unittest.main()
