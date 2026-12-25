import unittest
from fastapi.testclient import TestClient

from api import database, main
from tests.db_sandbox import TempDatabase


class ImproveG1FeedbackSchemaTests(unittest.TestCase):
    def setUp(self):
        self.db = TempDatabase()
        self.db.start()
        database.init_database()
        self.client = TestClient(main.app)

    def tearDown(self):
        self.db.stop()

    def test_feedback_accepts_alternative_route_and_valhalla_engine(self):
        res = self.client.post(
            "/api/feedback",
            json={
                "route_type": "alternative",
                "rating": 4,
                "tags": ["lit"],
                "engine": "valhalla",
            },
        )
        self.assertEqual(res.status_code, 200, res.text)
        self.assertTrue(res.json().get("success"))


if __name__ == "__main__":
    unittest.main()
