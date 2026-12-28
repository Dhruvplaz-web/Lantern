"""Loud-failing quality gate tests for scripts/data/fetch_india.py (Stage 2)."""
import os
import sqlite3
import sys
import tempfile
import unittest

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.join(REPO, "scripts", "data"))

import fetch_india  # noqa: E402


CAP_CANCEL_XML = b"""<cap:alert xmlns:cap="urn:oasis:names:tc:emergency:cap:1.2">
  <cap:identifier>IN-TEST-CANCEL-1</cap:identifier>
  <cap:sender>Test-SDMA</cap:sender>
  <cap:status>Actual</cap:status>
  <cap:msgType>Cancel</cap:msgType>
  <cap:info>
    <cap:event>Flood Watch</cap:event>
    <cap:severity>Severe</cap:severity>
    <cap:expires>2099-01-01T00:00:00+05:30</cap:expires>
    <cap:area><cap:areaDesc>Test District</cap:areaDesc></cap:area>
  </cap:info>
</cap:alert>"""

CAP_EXPIRED_XML = b"""<cap:alert xmlns:cap="urn:oasis:names:tc:emergency:cap:1.2">
  <cap:identifier>IN-TEST-EXP-1</cap:identifier>
  <cap:sender>Test-SDMA</cap:sender>
  <cap:status>Actual</cap:status>
  <cap:msgType>Alert</cap:msgType>
  <cap:info>
    <cap:event>Fog</cap:event>
    <cap:severity>Moderate</cap:severity>
    <cap:expires>2020-01-01T00:00:00+05:30</cap:expires>
    <cap:area><cap:areaDesc>Old District</cap:areaDesc></cap:area>
  </cap:info>
</cap:alert>"""


class TestFetchIndiaQuality(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.db_path = os.path.join(self._tmp.name, "test.sqlite")
        self.db = fetch_india.connect(self.db_path)

    def tearDown(self):
        self.db.close()
        self._tmp.cleanup()

    def _seed_good_source(self, source="good_src", licence="ODbL-1.0", cleared=1):
        self.db.execute(
            "INSERT OR REPLACE INTO sources(source,url,fetched_at,sha256,licence,licence_cleared,row_count,rejected_count,note) "
            "VALUES(?,?,?,?,?,?,?,?,?)",
            (source, "https://example.test", "2026-12-28", "abc", licence, cleared, 12, 0, "ok"),
        )
        major = [
            ("IN-MH", 18.52, 73.85), ("IN-DL", 28.61, 77.20), ("IN-KA", 12.97, 77.59),
            ("IN-TN", 13.08, 80.27), ("IN-UP", 26.84, 80.94), ("IN-WB", 22.57, 88.36),
            ("IN-GJ", 23.02, 72.57), ("IN-RJ", 26.91, 75.78), ("IN-BR", 25.59, 85.13),
            ("IN-KL", 9.93, 76.26), ("IN-AS", 26.14, 91.73), ("IN-TS", 17.38, 78.48),
        ]
        for i, (code, lat, lon) in enumerate(major):
            self.db.execute(
                "INSERT INTO places(source,source_id,category,name,lat,lon,state,state_code,in_production) VALUES(?,?,?,?,?,?,?,?,?)",
                (source, str(i), "police", f"PS {i}", lat, lon, code, code, cleared),
            )
        self.db.commit()

    def test_clean_db_passes_quality_checks(self):
        self._seed_good_source()
        self.assertEqual(fetch_india.run_quality_checks(self.db), [])

    def test_fails_on_point_outside_india(self):
        self._seed_good_source()
        self.db.execute(
            "INSERT INTO places(source,source_id,category,name,lat,lon,state_code,in_production) VALUES('good_src','oob','police','Bad',51.5,-0.12,'IN-DL',1)"
        )
        errs = fetch_india.run_quality_checks(self.db)
        self.assertTrue(any("COORDS_OUTSIDE_INDIA" in e for e in errs), errs)

    def test_fails_on_missing_licence(self):
        self._seed_good_source(licence="")
        errs = fetch_india.run_quality_checks(self.db)
        self.assertTrue(any("MISSING_LICENCE" in e for e in errs), errs)

    def test_fails_on_unlicensed_source_in_production(self):
        self._seed_good_source(licence="Unspecified - ask before publishing", cleared=0)
        self.db.execute("UPDATE places SET in_production=1")
        errs = fetch_india.run_quality_checks(self.db)
        self.assertTrue(any("UNLICENSED_IN_PRODUCTION" in e for e in errs), errs)

    def test_fails_on_large_row_drop(self):
        self._seed_good_source()
        fetch_india.log_run(self.db, "gov:good_src", "ok", 1000, 1000, 0, "prev")
        fetch_india.log_run(self.db, "gov:good_src", "ok", 600, 600, 0, "drop")
        errs = fetch_india.run_quality_checks(self.db)
        self.assertTrue(any("LARGE_ROW_DROP" in e for e in errs), errs)

    def test_fails_on_duplicate_spike(self):
        self._seed_good_source()
        for i in range(5):
            self.db.execute(
                "INSERT INTO places(source,source_id,category,name,lat,lon,state_code,in_production) VALUES('good_src',?,?,?,18.52,73.85,'IN-MH',1)",
                (f"dup_{i}", "police", f"Dup {i}"),
            )
        errs = fetch_india.run_quality_checks(self.db)
        self.assertTrue(any("DUPLICATE_SPIKE" in e for e in errs), errs)

    def test_fails_on_major_state_with_zero_police(self):
        self._seed_good_source()
        self.db.execute("DELETE FROM places WHERE state_code='IN-BR'")
        errs = fetch_india.run_quality_checks(self.db)
        self.assertTrue(any("ZERO_POLICE_STATES" in e and "IN-BR" in e for e in errs), errs)

    def test_cap_parser_handles_cancel_and_expired(self):
        c = fetch_india.parse_cap_xml(CAP_CANCEL_XML)
        self.assertEqual(c["msg_type"], "Cancel")
        self.assertEqual(c["active"], 0)
        ex = fetch_india.parse_cap_xml(CAP_EXPIRED_XML)
        self.assertEqual(ex["active"], 0)

    def test_state_normalization_and_xxe_guard(self):
        self.assertEqual(fetch_india.normalize_state("Orissa"), ("IN-OR", "Odisha"))
        self.assertEqual(fetch_india.normalize_state("NCT of Delhi"), ("IN-DL", "Delhi"))
        self.assertEqual(fetch_india.normalize_state("Uttaranchal"), ("IN-UK", "Uttarakhand"))
        with self.assertRaises(ValueError):
            fetch_india.parse_cap_xml(b'<!DOCTYPE x [<!ENTITY a "b">]><cap:alert/>')


if __name__ == "__main__":
    unittest.main()
