"""Pan-India I2: citizen reports never affect routing by default without municipality approval."""
import os
import sys
import unittest

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, REPO)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from accounts_testkit import AccountsTestMixin  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
import api.main as main  # noqa: E402

DELHI = [28.6315, 77.2167]
BASE = {
    "title": "Streetlight out",
    "category": "broken_lamp",
    "urgency": "high",
    "description": "Three poles dark near the gate",
    "coordinates": DELHI,
}


class TestPanIndiaI2AdminGate(AccountsTestMixin, unittest.TestCase):
    def setUp(self):
        self._prev_env = os.environ.pop("REPORT_REQUIRE_ADMIN_APPROVAL", None)
        super().setUp()
        self.org = self.make_org("Delhi Test Municipality")
        self.invite_and_accept(self.org["id"], "alice", role="admin")
        self.oid = self.org["id"]

    def tearDown(self):
        super().tearDown()
        if self._prev_env is not None:
            os.environ["REPORT_REQUIRE_ADMIN_APPROVAL"] = self._prev_env

    def test_three_unapproved_accounts_cannot_affect_routing_by_default(self):
        for i, who in enumerate(("alice", "bob", "carol")):
            body = dict(BASE, coordinates=[DELHI[0] + i * 0.0002, DELHI[1]])
            with TestClient(main.app, client=(f"10.8.0.{i + 1}", 50000)) as c:
                r = c.post("/api/reports", json=body, headers=self.as_(who))
            self.assertEqual(r.status_code, 200, r.text)
            rep = r.json()["report"]
            self.assertFalse(rep["affects_routing"])
            self.assertFalse(rep["admin_approved"])
            self.assertTrue(rep["requires_admin_approval"])

        listing = self.client.get(
            f"/api/reports?lat={DELHI[0]}&lon={DELHI[1]}&radius_meters=2000"
        ).json()
        self.assertEqual(listing["count"], 3)
        self.assertTrue(listing["requires_admin_approval"])
        self.assertTrue(all(r["quorum_count"] == 3 for r in listing["reports"]))
        self.assertFalse(any(r["affects_routing"] for r in listing["reports"]))

    def test_admin_approval_enables_routing_and_close_disables_it(self):
        with TestClient(main.app, client=("10.8.1.1", 50000)) as c:
            r = c.post("/api/reports", json=BASE, headers=self.as_("bob"))
        self.assertEqual(r.status_code, 200, r.text)
        rep_id = r.json()["report"]["id"]
        self.assertFalse(r.json()["report"]["affects_routing"])

        # Non-member cannot approve via civic endpoint
        denied = self.client.post(
            f"/api/civic/{self.oid}/reports/{rep_id}/status",
            json={"status": "acknowledged"},
            headers=self.as_("bob"),
        )
        self.assertIn(denied.status_code, (403, 404))

        # Municipality admin acknowledges -> now affects routing
        ok = self.client.post(
            f"/api/civic/{self.oid}/reports/{rep_id}/status",
            json={"status": "acknowledged", "public_note": "Crew dispatched"},
            headers=self.as_("alice"),
        )
        self.assertEqual(ok.status_code, 200, ok.text)
        after_ack = self.client.get(
            f"/api/reports?lat={DELHI[0]}&lon={DELHI[1]}&radius_meters=2000"
        ).json()["reports"][0]
        self.assertTrue(after_ack["admin_approved"])
        self.assertTrue(after_ack["affects_routing"])

        # Closing disables routing impact again
        closed = self.client.post(
            f"/api/civic/{self.oid}/reports/{rep_id}/status",
            json={"status": "fixed", "note": "Lamp repaired"},
            headers=self.as_("alice"),
        )
        self.assertEqual(closed.status_code, 200, closed.text)
        after_fix = self.client.get(
            f"/api/reports?lat={DELHI[0]}&lon={DELHI[1]}&radius_meters=2000"
        ).json()["reports"][0]
        self.assertFalse(after_fix["admin_approved"])
        self.assertFalse(after_fix["affects_routing"])


if __name__ == "__main__":
    unittest.main()
