import unittest
import sqlite3
import tempfile
import os
from pathlib import Path
from unittest.mock import patch

from api.places_db import query_places_db_havens, places_db_status, query_area_road_stats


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
                opening_hours TEXT, phone TEXT, source_date TEXT, in_production INTEGER,
                tags TEXT, coord_shared INTEGER DEFAULT 0
            );
            CREATE TABLE road_cells (
                cell TEXT PRIMARY KEY, total_m REAL, lit_yes_m REAL, lit_no_m REAL, sidewalk_m REAL
            );
            INSERT INTO sources VALUES ('osm', 'ODbL-1.0', 1);
            INSERT INTO sources VALUES ('bprd_police_2019', 'Unspecified', 0);
            INSERT INTO places VALUES (1, 'osm', 'police', 'Shivajinagar PS', 18.531, 73.852, 'Pune', 'MH', '24/7', '020-123', '2026-01', 1, NULL, 0);
            INSERT INTO places VALUES (2, 'bprd_police_2019', 'police', 'Uncleared PS', 18.532, 73.853, 'Pune', 'MH', '', '', '2019', 1, NULL, 0);
            INSERT INTO places VALUES (3, 'osm', 'hospital', 'Sassoon Hospital', 18.528, 73.872, 'Pune', 'MH', '', '020-456', '2026-01', 1, NULL, 0);
            INSERT INTO places VALUES (4, 'osm', 'health_sub_center', 'Tiny Sub Center', 18.530, 73.851, 'Pune', 'MH', '', '', '2026-01', 1, NULL, 0);
            INSERT INTO places VALUES (5, 'osm', 'police', 'Not Prod PS', 18.530, 73.851, 'Pune', 'MH', '', '', '2026-01', 0, NULL, 0);
            INSERT INTO road_cells VALUES ('18.53,73.85', 10000.0, 250.0, 50.0, 400.0);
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
            INSERT INTO places VALUES (10, 'osm', 'hospital', 'KAMLA NEHRU HOSPITAL', 18.52294, 73.86203, 'Pune', 'MH', '', '', '2026-01', 1, NULL, 0);
            INSERT INTO places VALUES (11, 'osm', 'hospital', 'Kamla Nehru Hospital', 18.52289, 73.86199, 'Pune', 'MH', '24/7', '020-26050600', '2026-01', 1, NULL, 0);
            INSERT INTO places VALUES (12, 'osm', 'hospital', 'Kamla Nehru Hospital', 18.53200, 73.87500, 'Pune', 'MH', '', '', '2026-01', 1, NULL, 0);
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

    def test_enriches_missing_fields_from_osm_tags_and_flags_coord_shared(self):
        conn = sqlite3.connect(self.tmp.name)
        conn.execute(
            "INSERT INTO places VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (
                20, "osm", "hospital", "", 18.525, 73.855, None, None, "", "", "2026-12", 1,
                '{"addr:street":"FC Road","addr:city":"Pune","addr:state":"MH","contact:phone":"+91-20-55551234","emergency":"yes","wheelchair":"yes","operator":"PMC Care"}',
                1,
            ),
        )
        conn.commit()
        conn.close()
        with patch.dict(os.environ, {"LANTERN_PLACES_DB": self.tmp.name}):
            res = query_places_db_havens(18.525, 73.855, radius_meters=1000, haven_type="hospital")
            h = next(x for x in res if x["id"] == "places_20")
            self.assertEqual(h["name"], "Hospital (PMC Care)")
            self.assertEqual(h["address"], "FC Road, Pune, MH")
            self.assertEqual(h["contact"], "+91-20-55551234")
            self.assertTrue(h["coordShared"])
            self.assertIn("Emergency dept (OSM)", h["facilities"])
            self.assertIn("Wheelchair accessible", h["facilities"])
            self.assertIn("Approximate pin (shared coord)", h["facilities"])

    def test_query_area_road_stats_reads_real_coverage(self):
        with patch.dict(os.environ, {"LANTERN_PLACES_DB": self.tmp.name}):
            st = query_area_road_stats(18.53, 73.85, radius_meters=3000)
            self.assertTrue(st["available"])
            self.assertEqual(st["total_km"], 10.0)
            self.assertEqual(st["lit_yes_km"], 0.25)
            self.assertEqual(st["lit_no_km"], 0.05)
            self.assertEqual(st["sidewalk_km"], 0.4)
            self.assertEqual(st["lit_known_pct"], 3.0)
            self.assertEqual(st["sidewalk_pct"], 4.0)

    def test_cross_source_fuzzy_dedup_merges_spelling_variants_without_merging_distinct(self):
        conn = sqlite3.connect(self.tmp.name)
        conn.executescript(
            """
            INSERT INTO sources VALUES ('nic_health', 'GODL-India', 1);
            INSERT INTO places VALUES (30, 'nic_health', 'health_taluk_hospital', 'PMC Kamala Nehru Hospital', 18.52254, 73.86268, 'Pune', 'Maharashtra', '', '', 'undoc', 1, NULL, 0);
            INSERT INTO places VALUES (31, 'osm', 'hospital', 'KAMLA NEHRU HOSPITAL', 18.52294, 73.86203, 'Pune', 'Maharashtra', '24/7', '020-2605', '2026-12', 1, NULL, 0);
            INSERT INTO places VALUES (32, 'osm', 'hospital', 'Surya Sahyadri Hospital', 18.52280, 73.86220, 'Pune', 'Maharashtra', '', '', '2026-12', 1, NULL, 0);
            """
        )
        conn.commit()
        conn.close()
        with patch.dict(os.environ, {"LANTERN_PLACES_DB": self.tmp.name}):
            res = query_places_db_havens(18.5228, 73.8622, radius_meters=500, haven_type="hospital")
            names = [h["name"] for h in res]
            kamla = [n for n in names if "nehru" in n.lower()]
            self.assertEqual(len(kamla), 1)
            self.assertIn("Surya Sahyadri Hospital", names)

    def test_enriched_schema_excludes_doubtful_hospitals_and_labels_overture_phones(self):
        tmp = tempfile.NamedTemporaryFile(suffix=".sqlite", delete=False)
        tmp.close()
        try:
            conn = sqlite3.connect(tmp.name)
            conn.executescript(
                """
                CREATE TABLE places (
                    id INTEGER PRIMARY KEY, source TEXT, category TEXT, name TEXT,
                    lat REAL, lon REAL, district TEXT, state TEXT,
                    opening_hours TEXT, phone TEXT, source_date TEXT,
                    licence TEXT, tags_json TEXT, coord_shared INTEGER DEFAULT 0,
                    is_doubtful_hospital INTEGER DEFAULT 0, emergency_flag INTEGER DEFAULT 0
                );
                INSERT INTO places VALUES (1, 'overture', 'police', 'Overture PS', 18.530, 73.852, 'Pune', 'Maharashtra', '', '+912027472218', '2026-12-16', 'CDLA-Permissive-2.0', '{}', 0, 0, 0);
                INSERT INTO places VALUES (2, 'overture', 'hospital', 'Laser Aesthetic Clinic', 18.531, 73.853, 'Pune', 'Maharashtra', '', '+912012345678', '2026-12-16', 'CDLA-Permissive-2.0', '{}', 0, 1, 0);
                INSERT INTO places VALUES (3, 'osm', 'hospital', 'Real Emergency Hospital', 18.532, 73.854, 'Pune', 'Maharashtra', '24/7', '+912026128000', '2026-12', 'ODbL-1.0', '{"emergency":"yes"}', 0, 0, 1);
                INSERT INTO places VALUES (4, 'overture', 'hospital', 'Unlicensed Hosp', 18.533, 73.855, 'Pune', 'Maharashtra', '', '', '2026-12-16', '', '{}', 0, 0, 0);
                INSERT INTO places VALUES (5, 'overture', 'police', 'Pune Police and Military Stores', 18.530, 73.853, 'Pune', 'Maharashtra', '', '+912024463693', '2026-12-16', 'CDLA-Permissive-2.0', '{}', 0, 0, 0);
                INSERT INTO places VALUES (6, 'overture', 'hospital', 'Shashwat Ayurveda', 18.531, 73.852, 'Pune', 'Maharashtra', '', '+918796032960', '2026-12-16', 'CDLA-Permissive-2.0', '{}', 0, 0, 0);
                INSERT INTO places VALUES (7, 'overture', 'hospital', 'NM Wadia Hospital Shukrawarpeth', 18.510, 73.856, 'Pune', 'Maharashtra', '', '+912024444800', '2026-12-16', 'CDLA-Permissive-2.0', '{}', 0, 0, 0);
                INSERT INTO places VALUES (8, 'overture', 'hospital', '君安国际', 18.525, 73.854, 'Pune', 'Maharashtra', '', '+917722005863', '2026-12-16', 'CDLA-Permissive-2.0', '{}', 0, 0, 0);
                INSERT INTO places VALUES (9, 'overture', 'hospital', 'Atharva Nature Healthcare Pvt. Ltd.', 18.526, 73.855, 'Pune', 'Maharashtra', '', '+912020261364', '2026-12-16', 'CDLA-Permissive-2.0', '{}', 0, 0, 0);
                """
            )
            conn.commit()
            conn.close()
            with patch.dict(os.environ, {"LANTERN_PLACES_DB": tmp.name}):
                st = places_db_status()
                self.assertTrue(st["connected"])
                self.assertEqual(st["production_places"], 7)

                res = query_places_db_havens(18.525, 73.853, radius_meters=5000)
                names = [h["name"] for h in res]
                self.assertIn("Overture PS", names)
                self.assertIn("Real Emergency Hospital", names)
                self.assertIn("NM Wadia Hospital Shukrawarpeth", names)
                self.assertNotIn("Laser Aesthetic Clinic", names)
                self.assertNotIn("Unlicensed Hosp", names)
                self.assertNotIn("Pune Police and Military Stores", names)
                self.assertNotIn("Shashwat Ayurveda", names)
                self.assertNotIn("君安国际", names)
                self.assertNotIn("Atharva Nature Healthcare Pvt. Ltd.", names)

                ps = next(h for h in res if h["name"] == "Overture PS")
                self.assertIn("Phone unverified (Overture)", ps["facilities"])

                hosp = next(h for h in res if h["name"] == "Real Emergency Hospital")
                self.assertEqual(hosp["facilities"].count("Emergency dept (OSM)"), 1)
        finally:
            os.unlink(tmp.name)


if __name__ == "__main__":
    unittest.main()
