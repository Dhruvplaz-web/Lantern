"""Pan-India I4: NDMA SACHET CAP 1.2 alert feed proxy tests."""
import os
import sys
import unittest
from unittest.mock import patch

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, REPO)

from fastapi.testclient import TestClient  # noqa: E402
import api.main as main  # noqa: E402
from api import sachet_alerts  # noqa: E402

SAMPLE_RSS = b"""<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>SACHET Alerts</title>
    <item>
      <guid>IN-MH-2026-001</guid>
      <title>Heavy Rain Warning - Pune District</title>
      <description>&lt;b&gt;Orange alert&lt;/b&gt; for heavy rain in next 3 hours.</description>
      <pubDate>Mon, 28 Dec 2026 12:00:00 +0530</pubDate>
      <link>https://sachet.ndma.gov.in/cap_public_website/FetchXMLFile?identifier=IN-MH-2026-001</link>
    </item>
    <item>
      <guid>BAD-LINK-002</guid>
      <title>Lightning Advisory</title>
      <description>Seek shelter indoors.</description>
      <link>https://evil.example/phish</link>
    </item>
  </channel>
</rss>"""


class TestPanIndiaI4Sachet(unittest.TestCase):
    def setUp(self):
        sachet_alerts.reset_cache_for_tests()
        self.client = TestClient(main.app)

    def tearDown(self):
        sachet_alerts.reset_cache_for_tests()

    def test_parses_valid_rss_strips_html_and_filters_untrusted_links(self):
        with patch.object(sachet_alerts, "_fetch_rss_bytes", return_value=SAMPLE_RSS):
            res = self.client.get("/api/alerts/sachet?state=maharashtra")
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertTrue(body["available"])
        self.assertFalse(body["stale"])
        self.assertEqual(body["count"], 2)
        self.assertEqual(body["alerts"][0]["title"], "Heavy Rain Warning - Pune District")
        self.assertEqual(body["alerts"][0]["summary"], "Orange alert for heavy rain in next 3 hours.")
        self.assertTrue(body["alerts"][0]["link"].startswith("https://sachet.ndma.gov.in/"))
        self.assertIsNone(body["alerts"][1]["link"])

    def test_rejects_xxe_doctype_and_entity_declarations(self):
        xxe = b'<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><rss><channel/></rss>'
        with self.assertRaises(ValueError):
            sachet_alerts.parse_sachet_rss(xxe)

    def test_rejects_oversized_payload(self):
        oversized = b"<rss>" + (b"a" * (sachet_alerts._MAX_BYTES + 10)) + b"</rss>"
        with self.assertRaises(ValueError):
            sachet_alerts.parse_sachet_rss(oversized)

    def test_rejects_invalid_state_slug_ssrf_guard(self):
        res = self.client.get("/api/alerts/sachet?state=../../etc/passwd")
        self.assertEqual(res.status_code, 400)

    def test_cold_failure_reports_unavailable_honestly(self):
        with patch.object(sachet_alerts, "_fetch_rss_bytes", side_effect=TimeoutError("timed out")):
            res = self.client.get("/api/alerts/sachet?state=india")
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertFalse(body["available"])
        self.assertEqual(body["alerts"], [])
        self.assertIn("unknown", body["notice"].lower())

    def test_stale_cache_used_when_refresh_fails(self):
        with patch.object(sachet_alerts, "_fetch_rss_bytes", return_value=SAMPLE_RSS):
            first = self.client.get("/api/alerts/sachet?state=kerala")
        self.assertTrue(first.json()["available"])
        self.assertFalse(first.json()["stale"])

        # Force cache expiry, then fail live fetch -> serves stale cache honestly
        fetched_at, alerts = sachet_alerts._CACHE["kerala"]
        sachet_alerts._CACHE["kerala"] = (fetched_at - sachet_alerts._CACHE_TTL_SEC - 5, alerts)
        with patch.object(sachet_alerts, "_fetch_rss_bytes", side_effect=RuntimeError("upstream down")):
            second = self.client.get("/api/alerts/sachet?state=kerala")
        body = second.json()
        self.assertTrue(body["available"])
        self.assertTrue(body["stale"])
        self.assertEqual(body["count"], 2)


if __name__ == "__main__":
    unittest.main()
