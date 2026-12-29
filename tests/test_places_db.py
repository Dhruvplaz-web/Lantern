import unittest
import sqlite3
import tempfile
import os
from pathlib import Path
from unittest.mock import patch

from api.places_db import query_places_db_havens, places_db_status


class TestPlacesDbAdapter(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.NamedTemporaryFile(suffix=".sqlite", delete=False)
        self.tmp.close()
        conn = sqlite3.connect(self.tmp.name)
        conn.executescript(
            """
            CREATE TABLE sources (source TEXT PRIMARY KEY, licence TEXT, licence_cleared INTEGER);
            CREATE TABLE places (
                id INTEGER PRIMARY KEY, source TEXT, category TEXT, name TEXT,
                lat REAL, lon REAL, district TEXT, state TEXT,
                opening_hours TEXT, phone TEXT, source_date TEXT, in_production INTEGER
            );
            INSERT INTO sources VALUES ('osm', 'ODbL-1.0', 1);
            INSERT INTO sources VALUES ('bprd_police_2019', 'Unspecified', 0);
            INSERT INTO places VALUES (1, 'osm', 'police', 'Shivajinagar PS', 18.531, 73.852, 'Pune', 'MH', '24/7', '020-123', '2026-01', 1);
            INSERT INTO places VALUES (2, 'bprd_police_2019', 'police', 'Uncleared PS', 18.532, 73.853, 'Pune', 'MH', '', '', '2019', 1);
            INSERT INTO places VALUES (3, 'osm', 'hospital', 'Sassoon Hospital', 18.528, 73.872, 'Pune', 'MH', '', '020-456', '2026-01', 1);
            INSERT INTO places VALUES (4, 'osm', 'health_sub_center', 'Tiny Sub Center', 18.530, 73.851, 'Pune', 'MH', '', '', '2026-01', 1);
            INSERT INTO places VALUES (5, 'osm', 'police', 'Not Prod PS', 18.530, 73.851, 'Pune', 'MH', '', '', '2026-01', 0);
            """
        )
        conn.commit()
        conn.close()

    def tearDown(self):
        os.unlink(self.tmp.name)

    def test_excludes_uncleared_non_prod_and_sub_centers(self):
        with patch.dict(os.environ, {"LANTERN_PLACES_DB": self.tmp.name}):
            st = places_db_status()
            self.assertTrue(st["connected"])
            self.assertEqual(st["production_places"], 3)

            res = query_places_db_havens(18.530, 73.852, radius_meters=5000)
            names = [h["name"] for h in res]
            self.assertIn("Shivajinagar PS", names)
            self.assertIn("Sassoon Hospital", names)
            self.assertNotIn("Uncleared PS", names)
            self.assertNotIn("Tiny Sub Center", names)
            self.assertNotIn("Not Prod PS", names)

            hosp = next(h for h in res if h["name"] == "Sassoon Hospital")
            self.assertEqual(hosp["hoursConfidence"], "unknown")
            self.assertEqual(hosp["timing"], "Hours unknown")

            ps = next(h for h in res if h["name"] == "Shivajinagar PS")
            self.assertEqual(ps["hoursConfidence"], "verified_24_7")

    def test_deduplicates_nearby_same_name_keeping_richer_row(self):
        conn = sqlite3.connect(self.tmp.name)
        conn.executescript(
            """
            INSERT INTO places VALUES (10, 'osm', 'hospital', 'KAMLA NEHRU HOSPITAL', 18.52294, 73.86203, 'Pune', 'MH', '', '', '2026-01', 1);
            INSERT INTO places VALUES (11, 'osm', 'hospital', 'Kamla Nehru Hospital', 18.52289, 73.86199, 'Pune', 'MH', '24/7', '020-26050600', '2026-01', 1);
            INSERT INTO places VALUES (12, 'osm', 'hospital', 'Kamla Nehru Hospital', 18.53200, 73.87500, 'Pune', 'MH', '', '', '2026-01', 1);
            """
        )
        conn.commit()
        conn.close()

        with patch.dict(os.environ, {"LANTERN_PLACES_DB": self.tmp.name}):
            res = query_places_db_havens(18.523, 73.862, radius_meters=5000, haven_type="hospital")
            kamla = [h for h in res if "kamla nehru" in h["name"].lower()]
            # Nearby duplicate (~7 m) collapses to 1; distinct branch (~1.7 km away) stays.
            self.assertEqual(len(kamla), 2)
            kept_nearby = min(kamla, key=lambda h: h["distanceMeters"])
            self.assertEqual(kept_nearby["contact"], "020-26050600")
            self.assertEqual(kept_nearby["hoursConfidence"], "verified_24_7")

    def test_returns_empty_when_db_missing(self):
        with patch.dict(
            os.environ,
            {
                "LANTERN_PLACES_DB": str(Path(self.tmp.name).parent / "does_not_exist.sqlite"),
                "SUPABASE_URL": "",
                "SUPABASE_PUBLISHABLE_KEY": "",
            },
        ):
            self.assertEqual(query_places_db_havens(18.53, 73.85), [])
            self.assertFalse(places_db_status()["connected"])

    def test_supabase_rest_fallback_uses_shared_dedup_and_honesty_rules(self):
        sample = [
            {"id": 100, "source": "osm", "category": "hospital", "name": "City Hospital", "lat": 18.52, "lon": 73.85, "district": "Pune", "state": "MH", "opening_hours": "", "phone": "", "source_date": "2026-12"},
            {"id": 101, "source": "osm", "category": "hospital", "name": "CITY HOSPITAL", "lat": 18.52005, "lon": 73.85005, "district": "Pune", "state": "MH", "opening_hours": "24/7", "phone": "020-999", "source_date": "2026-12"},
            {"id": 102, "source": "osm", "category": "health_sub_center", "name": "Sub Center", "lat": 18.52, "lon": 73.85, "district": "Pune", "state": "MH", "opening_hours": "", "phone": "", "source_date": "2026-12"},
        ]
        with (
            patch.dict(
                os.environ,
                {
                    "LANTERN_PLACES_DB": str(Path(self.tmp.name).parent / "missing.sqlite"),
                    "SUPABASE_URL": "https://example.supabase.co",
                    "SUPABASE_PUBLISHABLE_KEY": "sb_publishable_test",
                },
            ),
            patch("api.places_db._query_supabase_rest", return_value=sample),
        ):
            res = query_places_db_havens(18.52, 73.85, radius_meters=5000)
            self.assertEqual(len(res), 1)
            self.assertEqual(res[0]["contact"], "020-999")
            self.assertEqual(res[0]["hoursConfidence"], "verified_24_7")


if __name__ == "__main__":
    unittest.main()
