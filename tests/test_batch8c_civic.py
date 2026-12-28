"""Batch 8C: Civic Admin - area-scoped report queue, status workflow, audit trail, routing effect."""
import os, sys, unittest
REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, REPO)
sys.path.insert(0, os.path.dirname(__file__))
from accounts_testkit import AccountsTestMixin  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
import api.main as main  # noqa: E402

DELHI = [28.6315, 77.2167]
REPORT = {"title": "Streetlight out", "category": "broken_lamp", "urgency": "high", "description": "Three poles dark near gate"}


class TestCivic(AccountsTestMixin, unittest.TestCase):
    def report(self, ip, coords=DELHI, who="alice"):
        with TestClient(main.app, client=(ip, 1)) as c:
            r = c.post("/api/reports", json={**REPORT, "coordinates": coords}, headers=self.as_(who))
        self.assertEqual(r.status_code, 200, r.text)
        return r.json()["report"]

    def setUp(self):
        super().setUp()
        self.org = self.make_org("Delhi Demo Municipality")
        self.invite_and_accept(self.org["id"], "alice", role="member")
        self.oid = self.org["id"]

    def test_queue_is_scoped_to_service_area_and_members(self):
        inside = self.report("10.1.0.1")
        self.report("10.1.0.2", coords=[18.52, 73.85])  # Pune: outside a 15 km Delhi area
        q = self.client.get(f"/api/civic/{self.oid}/reports", headers=self.as_("alice")).json()
        self.assertEqual([r["id"] for r in q["reports"]], [inside["id"]])
        self.assertEqual(q["reports"][0]["status"], "pending")
        self.assertEqual(self.client.get(f"/api/civic/{self.oid}/reports", headers=self.as_("carol")).status_code, 404)

    def test_employer_org_cannot_use_civic_endpoints(self):
        emp = self.client.post("/api/orgs", json={"name": "Acme Corp", "type": "employer"}, headers=self.as_("platform")).json()
        self.assertEqual(self.client.get(f"/api/civic/{emp['id']}/reports", headers=self.as_("platform")).status_code, 404)

    def test_status_workflow_history_and_public_note(self):
        rep = self.report("10.2.0.1")
        url = f"/api/civic/{self.oid}/reports/{rep['id']}"
        self.assertEqual(self.client.post(url + "/status", json={"status": "acknowledged", "public_note": "Crew scheduled"}, headers=self.as_("alice")).status_code, 200)
        self.assertEqual(self.client.post(url + "/status", json={"status": "fixed"}, headers=self.as_("alice")).status_code, 422)  # needs note
        self.assertEqual(self.client.post(url + "/status", json={"status": "fixed", "note": "Replaced lamp"}, headers=self.as_("alice")).status_code, 200)
        d = self.client.get(url, headers=self.as_("alice")).json()
        self.assertEqual([(h["from_status"], h["to_status"]) for h in d["history"]], [("pending", "acknowledged"), ("acknowledged", "fixed")])
        self.assertEqual(d["history"][0]["email"], "alice@city.test")
        public = TestClient(main.app).get("/api/reports?lat=28.6315&lon=77.2167&radius_meters=2000").json()["reports"][0]
        self.assertEqual((public["status"], public["public_note"]), ("fixed", "Crew scheduled"))
        self.assertNotIn("note", public)
        self.assertEqual(self.client.get(f"/api/civic/{self.oid}/reports?status=closed", headers=self.as_("alice")).json()["count"], 1)

    def test_closed_reports_stop_affecting_routing(self):
        # I2 defaults REPORT_REQUIRE_ADMIN_APPROVAL=true (see test_panindia_i2_admin_gate.py).
        # Verify the civic close transition stops routing impact even when quorum-only mode is enabled.
        prev_flag = os.environ.get("REPORT_REQUIRE_ADMIN_APPROVAL")
        os.environ["REPORT_REQUIRE_ADMIN_APPROVAL"] = "false"
        try:
            reps = [self.report(f"10.3.0.{i}", coords=[28.6315 + i * 0.0002, 77.2167], who=who) for i, who in enumerate(("alice", "bob", "carol"))]
            public = TestClient(main.app).get("/api/reports?lat=28.6315&lon=77.2167&radius_meters=2000").json()["reports"]
            self.assertTrue(all(r["affects_routing"] for r in public))
            for r in reps:
                self.client.post(f"/api/civic/{self.oid}/reports/{r['id']}/status", json={"status": "fixed", "note": "Repaired"}, headers=self.as_("alice"))
            public = TestClient(main.app).get("/api/reports?lat=28.6315&lon=77.2167&radius_meters=2000").json()["reports"]
            self.assertFalse(any(r["affects_routing"] for r in public))
        finally:
            if prev_flag is None:
                os.environ.pop("REPORT_REQUIRE_ADMIN_APPROVAL", None)
            else:
                os.environ["REPORT_REQUIRE_ADMIN_APPROVAL"] = prev_flag

    def test_summary_and_csv_export(self):
        a = self.report("10.4.0.1")
        self.report("10.4.0.2", coords=[28.70, 77.10])
        self.client.post(f"/api/civic/{self.oid}/reports/{a['id']}/status", json={"status": "in_progress"}, headers=self.as_("alice"))
        s = self.client.get(f"/api/civic/{self.oid}/summary", headers=self.as_("alice")).json()
        self.assertEqual((s["total"], s["open"], s["by_status"].get("in_progress"), s["responded"]), (2, 2, 1, 1))
        csv_r = self.client.get(f"/api/civic/{self.oid}/reports.csv", headers=self.as_("alice"))
        self.assertEqual(csv_r.status_code, 200)
        lines = csv_r.text.strip().splitlines()
        self.assertEqual(len(lines), 3)
        self.assertTrue(lines[0].startswith("report_id,"))

    def test_csv_neutralises_formula_injection(self):
        with TestClient(main.app, client=("10.5.0.1", 1)) as c:
            c.post("/api/reports", json={**REPORT, "title": "=HYPERLINK(\"http://evil\")", "coordinates": DELHI}, headers=self.as_("alice"))
        text = self.client.get(f"/api/civic/{self.oid}/reports.csv", headers=self.as_("alice")).text
        self.assertNotIn(",=HYPERLINK", text)


if __name__ == "__main__":
    unittest.main()
