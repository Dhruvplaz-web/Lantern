import os, sys, shutil, unittest
from unittest import mock
REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, REPO)

from fastapi.testclient import TestClient
from api.main import app
from api import database as _database  # noqa: E402
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from db_sandbox import TempDatabase  # noqa: E402

class TestF14SpatialStoreAndCoverage(unittest.TestCase):
    def setUp(self):
        self._env_patch = mock.patch.dict(
            os.environ,
            {
                "LANTERN_PLACES_DB": "__none_for_hermetic_test__",
                "SUPABASE_URL": "",
                "SUPABASE_PUBLISHABLE_KEY": "",
            },
        )
        self._env_patch.start()
        self._tmpdb = TempDatabase()
        self._tmpdb.start()
        self.client = TestClient(app)
        self.client.__enter__()

    def tearDown(self):
        self.client.__exit__(None, None, None)
        self._tmpdb.stop()
        self._env_patch.stop()

    def test_non_pune_query_does_not_return_pune_havens_and_reports_limited_coverage(self):
        # Query Ahmedabad (outside Pune) with 6500m radius
        r = self.client.get("/api/safe-havens?lat=23.0277&lon=72.5074&radius_meters=6500")
        self.assertEqual(r.status_code, 200)
        data = r.json()
        # Must NOT return Pune havens when querying Ahmedabad
        for h in data.get("havens", []):
            self.assertNotIn("pune", (h.get("address") or "").lower(), f"Pune haven leaked into Ahmedabad query: {h}")
        # Must report honest per-city coverage status
        cov = data.get("coverage")
        self.assertIsNotNone(cov, "Response must include per-city coverage metadata")
        self.assertIn(cov.get("level"), ("none", "limited"), f"Expected none/limited coverage in Ahmedabad before PBF ingest, got {cov}")
        self.assertIn("limited", (cov.get("notice") or "").lower())

    def test_geofabrik_ingestion_script_exists_and_ingests_osm_xml_fixture(self):
        script_path = os.path.join(REPO, "scripts", "ingest_geofabrik_india.py")
        self.assertTrue(os.path.exists(script_path), "scripts/ingest_geofabrik_india.py must exist")
        import tempfile
        from scripts.ingest_geofabrik_india import ingest_osm_xml
        sample_xml = """<?xml version="1.0" encoding="UTF-8"?>
        <osm version="0.6">
          <node id="90001" lat="23.0285" lon="72.5075">
            <tag k="amenity" v="police"/>
            <tag k="name" v="Sola High Court Police Station"/>
            <tag k="addr:city" v="Ahmedabad"/>
          </node>
          <node id="90002" lat="23.0290" lon="72.5080">
            <tag k="amenity" v="hospital"/>
            <tag k="name" v="CIMS Hospital"/>
            <tag k="opening_hours" v="24/7"/>
          </node>
        </osm>"""
        with tempfile.NamedTemporaryFile("w", suffix=".osm", delete=False, encoding="utf-8") as tf:
            tf.write(sample_xml)
            tmp_xml = tf.name
        try:
            count = ingest_osm_xml(tmp_xml, db_path=_database.LOCAL_DB_PATH)
            self.assertGreaterEqual(count, 2)
            r = self.client.get("/api/safe-havens?lat=23.0285&lon=72.5075&radius_meters=3000")
            self.assertEqual(r.status_code, 200)
            havens = r.json()["havens"]
            names = [h["name"] for h in havens]
            self.assertIn("Sola High Court Police Station", names)
            self.assertIn("CIMS Hospital", names)
            police = next(h for h in havens if h["name"] == "Sola High Court Police Station")
            hosp = next(h for h in havens if h["name"] == "CIMS Hospital")
            self.assertEqual(police["hoursConfidence"], "likely")
            self.assertEqual(hosp["hoursConfidence"], "verified_24_7")
        finally:
            os.remove(tmp_xml)

if __name__ == "__main__":
    unittest.main()
