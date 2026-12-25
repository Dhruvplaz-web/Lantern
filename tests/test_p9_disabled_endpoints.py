import os
import sys
import unittest
from fastapi.testclient import TestClient

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, REPO)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from api.main import app  # noqa: E402
from db_sandbox import TempDatabase  # noqa: E402


class TestP9DisabledFakeEndpoints(unittest.TestCase):
    def setUp(self) -> None:
        self._sandbox = TempDatabase()
        self._sandbox.start()
        self.client = TestClient(app)
        self.client.__enter__()

    def tearDown(self) -> None:
        self.client.__exit__(None, None, None)
        self._sandbox.stop()

    def test_scada_feeders_is_disabled_with_501(self) -> None:
        res = self.client.get("/api/scada/feeders")
        self.assertEqual(res.status_code, 501)

    def test_dark_spots_does_not_return_seeded_fake_rows(self) -> None:
        res = self.client.get("/api/dark-spots")
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertEqual(body.get("count"), 0)
        self.assertEqual(body.get("dark_spots"), [])
        self.assertIs(body.get("data_available"), False)


if __name__ == "__main__":
    unittest.main()
