import hashlib
import http.server
import os
import sqlite3
import tempfile
import threading
import unittest
from pathlib import Path

from scripts.fetch_places_db import fetch_places_db


def _make_valid_places_db(path: Path) -> str:
    conn = sqlite3.connect(path)
    conn.executescript(
        """
        CREATE TABLE sources (source TEXT PRIMARY KEY, licence TEXT, licence_cleared INTEGER);
        CREATE TABLE places (
            id INTEGER PRIMARY KEY, source TEXT, category TEXT, name TEXT,
            lat REAL, lon REAL, in_production INTEGER
        );
        INSERT INTO sources VALUES ('osm', 'ODbL-1.0', 1);
        INSERT INTO places VALUES (1, 'osm', 'police', 'Test PS', 18.52, 73.85, 1);
        INSERT INTO places VALUES (2, 'osm', 'hospital', 'Test Hosp', 18.53, 73.86, 1);
        """
    )
    conn.commit()
    conn.close()
    return hashlib.sha256(path.read_bytes()).hexdigest()


class TestFetchPlacesDb(unittest.TestCase):
    def setUp(self):
        self.tmpdir = tempfile.TemporaryDirectory()
        self.root = Path(self.tmpdir.name)
        self.serve_dir = self.root / "serve"
        self.serve_dir.mkdir()
        self.src_db = self.serve_dir / "lantern_places.sqlite"
        self.src_sha = _make_valid_places_db(self.src_db)
        (self.serve_dir / "bad.sqlite").write_bytes(b"not a sqlite database")

        serve_dir = str(self.serve_dir)

        class _QuietHandler(http.server.SimpleHTTPRequestHandler):
            def __init__(self, *args, **kwargs):
                super().__init__(*args, directory=serve_dir, **kwargs)

            def log_message(self, format, *args):
                pass

        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), _QuietHandler)
        self.port = self.server.server_address[1]
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.tmpdir.cleanup()

    def test_rejects_non_https_remote_url(self):
        with self.assertRaises(ValueError):
            fetch_places_db("http://example.com/places.sqlite", self.root / "out.sqlite")

    def test_downloads_verifies_and_skips_when_valid(self):
        dest = self.root / "data" / "lantern_places.sqlite"
        url = f"http://127.0.0.1:{self.port}/lantern_places.sqlite"
        count = fetch_places_db(url, dest, expected_sha256=self.src_sha, allow_http_localhost=True)
        self.assertEqual(count, 2)
        self.assertTrue(dest.is_file())
        # Second run skips cleanly with identical checksum
        self.assertEqual(
            fetch_places_db(url, dest, expected_sha256=self.src_sha, allow_http_localhost=True),
            2,
        )

    def test_rejects_bad_checksum_and_leaves_no_tmp_files(self):
        dest = self.root / "data" / "places.sqlite"
        url = f"http://127.0.0.1:{self.port}/lantern_places.sqlite"
        with self.assertRaises(ValueError):
            fetch_places_db(url, dest, expected_sha256="0" * 64, allow_http_localhost=True)
        self.assertFalse(dest.exists())
        leftovers = list((self.root / "data").glob(".places_dl_*.tmp"))
        self.assertEqual(leftovers, [])

    def test_rejects_corrupt_sqlite_payload(self):
        dest = self.root / "data" / "bad_out.sqlite"
        url = f"http://127.0.0.1:{self.port}/bad.sqlite"
        with self.assertRaises(sqlite3.DatabaseError):
            fetch_places_db(url, dest, allow_http_localhost=True)
        self.assertFalse(dest.exists())


if __name__ == "__main__":
    unittest.main()
