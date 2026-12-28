import unittest
from fastapi.testclient import TestClient
from api.main import app


class TestQaPhase4Backend(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)

    def test_scada_grievance_returns_501_even_without_body(self):
        res = self.client.post("/api/scada/grievance", json={})
        self.assertEqual(res.status_code, 501, f"Expected 501 before body validation, got {res.status_code}: {res.text}")


if __name__ == "__main__":
    unittest.main()
