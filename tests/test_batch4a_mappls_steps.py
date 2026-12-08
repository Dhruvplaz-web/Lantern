import unittest
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from api.mappls import _parse_mappls_steps


class TestBatch4AMapplsSteps(unittest.TestCase):
    def test_multi_leg_parse_includes_all_legs_and_single_final_arrive(self):
        route = {
            "legs": [
                {
                    "steps": [
                        {"name": "FC Road", "distance": 300, "duration": 40, "maneuver": {"type": "depart", "location": [73.841, 18.522]}},
                        {"name": "JM Road", "distance": 500, "duration": 60, "maneuver": {"type": "turn", "modifier": "left", "location": [73.845, 18.525]}},
                        {"name": "JM Road", "distance": 0, "duration": 0, "maneuver": {"type": "arrive", "location": [73.848, 18.528]}},
                    ]
                },
                {
                    "steps": [
                        {"name": "JM Road", "distance": 0, "duration": 0, "maneuver": {"type": "depart", "location": [73.848, 18.528]}},
                        {"name": "SB Road", "distance": 700, "duration": 80, "maneuver": {"type": "turn", "modifier": "right", "location": [73.832, 18.531]}},
                        {"name": "SB Road", "distance": 0, "duration": 0, "maneuver": {"type": "arrive", "location": [73.828, 18.536]}},
                    ]
                },
            ]
        }

        maneuvers = _parse_mappls_steps(route)
        self.assertEqual([m["roadName"] for m in maneuvers], ["FC Road", "JM Road", "SB Road", "SB Road"])
        arrives = [m for m in maneuvers if m["type"] == "arrive"]
        self.assertEqual(len(arrives), 1)
        self.assertEqual(maneuvers[-1]["type"], "arrive")


if __name__ == "__main__":
    unittest.main()
