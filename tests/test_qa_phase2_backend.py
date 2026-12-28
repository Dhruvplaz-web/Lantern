import unittest
from fastapi.testclient import TestClient
from api.main import app


class TestQaPhase2Backend(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)

    def test_absurd_walking_distance_is_rejected(self):
        res = self.client.post(
            "/api/routes/calculate",
            json={
                "origin": {"lat": 18.5913, "lon": 73.7389, "name": "Hinjawadi"},
                "destination": {"lat": 28.6139, "lon": 77.2090, "name": "New Delhi"},
                "mode": "pedestrian",
                "safety_beta": 0.8,
            },
        )
        self.assertEqual(res.status_code, 400, f"Expected 400 for 1,500 km walk, got {res.status_code}: {res.text[:200]}")
        self.assertIn("walk", res.json().get("detail", "").lower())

    def test_calculate_never_labels_candidate_safe_corridor(self):
        # Short Pune trip should succeed without claiming "Candidate Safe Corridor"
        res = self.client.post(
            "/api/routes/calculate",
            json={
                "origin": {"lat": 18.5204, "lon": 73.8567, "name": "FC Road"},
                "destination": {"lat": 18.5320, "lon": 73.8520, "name": "Shivajinagar"},
                "mode": "pedestrian",
                "safety_beta": 0.8,
            },
        )
        self.assertEqual(res.status_code, 200)
        data = res.json()
        for r in [data["active_recommendation"], *data["alternative_routes"]]:
            self.assertNotIn("safe corridor", r["name"].lower())
            # Without OSM lighting data, backend must not invent a haven-only safety score
            self.assertIsNone(r["safety_score"])

    def test_transit_mode_is_rejected(self):
        res = self.client.post(
            "/api/routes/calculate",
            json={
                "origin": {"lat": 18.5204, "lon": 73.8567, "name": "FC Road"},
                "destination": {"lat": 18.5320, "lon": 73.8520, "name": "Shivajinagar"},
                "mode": "transit",
                "safety_beta": 0.8,
            },
        )
        self.assertEqual(res.status_code, 422, f"Expected 422 for removed transit mode, got {res.status_code}: {res.text[:200]}")

    def test_transit_feedback_mode_is_rejected(self):
        res = self.client.post(
            "/api/feedback",
            json={"rating": 4, "route_type": "transit", "travel_mode": "transit"},
        )
        self.assertEqual(res.status_code, 422, f"Expected 422 for removed transit feedback enum, got {res.status_code}: {res.text[:200]}")


if __name__ == "__main__":
    unittest.main()
