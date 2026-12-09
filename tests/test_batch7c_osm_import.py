"""Batch 7C: OSM import covers points, building outlines and multipolygons; replaces snapshots atomically."""
import os, sys, sqlite3, tempfile, unittest

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, REPO)
sys.path.insert(0, os.path.join(REPO, "scripts"))
import ingest_geofabrik_india as ing  # noqa: E402

def osm(nodes_extra=""):
    return f"""<?xml version='1.0' encoding='UTF-8'?>
<osm version="0.6">
  <node id="1" lat="28.6000" lon="77.2000"><tag k="amenity" v="police"/><tag k="name" v="Connaught Place PS"/></node>
  <node id="10" lat="28.6100" lon="77.2100"/>
  <node id="11" lat="28.6100" lon="77.2120"/>
  <node id="12" lat="28.6120" lon="77.2120"/>
  <node id="13" lat="28.6120" lon="77.2100"/>
  <node id="20" lat="28.6200" lon="77.2200"/>
  <node id="21" lat="28.6200" lon="77.2240"/>
  <node id="22" lat="28.6240" lon="77.2240"/>
  <node id="30" lat="28.6300" lon="77.2300"><tag k="amenity" v="clinic"/><tag k="name" v="Day Clinic"/></node>
  <node id="31" lat="28.6310" lon="77.2310"><tag k="amenity" v="clinic"/><tag k="emergency" v="yes"/><tag k="name" v="Emergency Clinic"/></node>
  {nodes_extra}
  <way id="100"><nd ref="10"/><nd ref="11"/><nd ref="12"/><nd ref="13"/><nd ref="10"/>
    <tag k="amenity" v="hospital"/><tag k="name" v="Outline Hospital"/><tag k="opening_hours" v="24/7"/></way>
  <way id="200"><nd ref="20"/><nd ref="21"/><nd ref="22"/><nd ref="20"/></way>
  <relation id="300"><member type="way" ref="200" role="outer"/>
    <tag k="type" v="multipolygon"/><tag k="amenity" v="hospital"/><tag k="name" v="Campus Hospital"/></relation>
</osm>"""


class TestBatch7COsmImport(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.db = os.path.join(self.dir.name, "t.db")
        self.xml = os.path.join(self.dir.name, "sample.osm")

    def tearDown(self):
        import gc
        gc.collect()  # close any test connections before deleting the folder (Windows)
        self.dir.cleanup()

    def rows(self):
        return {r[0]: r for r in sqlite3.connect(self.db).execute("SELECT id, name, type, hours_confidence, lat, lon FROM spatial_pois")}

    def check(self, rows):
        self.assertEqual(set(rows), {"osm_1", "osm_w100", "osm_r300", "osm_31"})
        _, name, typ, conf, lat, lon = rows["osm_w100"]
        self.assertEqual((name, typ, conf), ("Outline Hospital", "hospital", "verified_24_7"))
        self.assertAlmostEqual(lat, 28.611, places=4)
        self.assertAlmostEqual(lon, 77.211, places=4)
        self.assertAlmostEqual(rows["osm_r300"][4], (28.62 * 2 + 28.624) / 3, places=4)
        self.assertEqual(rows["osm_r300"][3], "likely")
        self.assertNotIn("osm_30", rows)  # ordinary clinic is not a night-time haven

    def test_xml_import_points_outlines_multipolygons(self):
        open(self.xml, "w").write(osm())
        self.assertEqual(ing.ingest(self.xml, self.db), 4)
        self.check(self.rows())
        meta = dict(sqlite3.connect(self.db).execute("SELECT key, value FROM app_meta"))
        self.assertEqual(meta["osm_pois_source_file"], "sample.osm")
        self.assertGreater(float(meta["osm_pois_imported_at"]), 0)

    def test_reimport_replaces_snapshot_and_keeps_other_sources(self):
        open(self.xml, "w").write(osm('<node id="2" lat="28.6" lon="77.3"><tag k="amenity" v="pharmacy"/></node>'))
        ing.ingest(self.xml, self.db)
        conn = sqlite3.connect(self.db)
        conn.execute("INSERT INTO spatial_pois (id, name, type, address, timing, hours_confidence, lat, lon, source) VALUES ('manual_1','Manual','police','x','x','likely',28.5,77.1,'Manual entry')")
        conn.commit()
        self.assertIn("osm_2", self.rows())
        open(self.xml, "w").write(osm())  # pharmacy deleted upstream
        self.assertEqual(ing.ingest(self.xml, self.db), 4)
        rows = self.rows()
        self.assertNotIn("osm_2", rows)
        self.assertIn("manual_1", rows)

    def test_pbf_import_matches_xml(self):
        try:
            import osmium
        except ImportError:
            self.skipTest("pyosmium not installed")
        open(self.xml, "w").write(osm())
        pbf = os.path.join(self.dir.name, "sample.osm.pbf")
        writer = osmium.SimpleWriter(pbf)

        class Copy(osmium.SimpleHandler):
            def node(self, n): writer.add_node(n)
            def way(self, w): writer.add_way(w)
            def relation(self, r): writer.add_relation(r)

        Copy().apply_file(self.xml)
        writer.close()
        self.assertEqual(ing.ingest(pbf, self.db), 4)
        self.check(self.rows())


if __name__ == "__main__":
    unittest.main()
