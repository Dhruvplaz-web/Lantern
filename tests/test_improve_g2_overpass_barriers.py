import unittest

from api import safety_overpass


class ImproveG2OverpassBarriersTests(unittest.TestCase):
    def test_parses_barrier_gate_nodes_and_preserves_access_and_foot_tags(self):
        elements = [
            {
                "type": "node",
                "id": 1,
                "lat": 18.5201,
                "lon": 73.8521,
                "tags": {"barrier": "gate", "access": "private", "foot": "no"},
            },
            {
                "type": "node",
                "id": 2,
                "lat": 18.5202,
                "lon": 73.8522,
                "tags": {"barrier": "wicket_gate", "foot": "yes"},
            },
            {
                "type": "node",
                "id": 3,
                "lat": 18.5203,
                "lon": 73.8523,
                "tags": {"barrier": "lift_gate"},
            },
        ]
        parsed = safety_overpass._parse_overpass_elements(elements)
        barriers = parsed.get("barriers")
        self.assertIsNotNone(barriers, "Expected parsed output to include 'barriers'")
        self.assertEqual(len(barriers), 3)
        self.assertEqual(barriers[0]["kind"], "gate")
        self.assertEqual(barriers[0]["foot"], "no")
        self.assertEqual(barriers[0]["access"], "private")
        self.assertEqual(barriers[1]["kind"], "wicket_gate")
        self.assertEqual(barriers[1]["foot"], "yes")

    def test_overpass_query_requests_barrier_nodes(self):
        q = safety_overpass._build_overpass_query((18.50, 73.80, 18.55, 73.88))
        self.assertIn("barrier", q)


if __name__ == "__main__":
    unittest.main()
