"""
Behavioral Playwright TDD test for Step 6: UI Honesty & Per-Route Mappls Attribution.
- Case A (Mappls down): mocks /api/mappls/status -> available=false and /api/mappls/route -> 503.
  Asserts ZERO occurrences of "Mappls" or "MapmyIndia" anywhere in the rendered DOM,
  and asserts the neutral note "Indian road data provider unavailable, using OSRM" is shown.
- Case B (Mappls up; Transit always from OSRM):
  mocks /api/mappls/status -> available=true and /api/mappls/route -> 200 fixture.
  Asserts the Safe route card displays the Mappls pill + attribution, while the Transit
  route card displays OSRM and NEVER claims Mappls.
"""

import json
import os
import sys
import subprocess
import time
import unittest
import urllib.request
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
FIXTURE_PATH = ROOT / "tests" / "fixtures" / "mappls_delhi_cp_igi.json"
MAPPLS_ROUTE_FIXTURE = json.loads(FIXTURE_PATH.read_text(encoding="utf-8"))

OSRM_MOCK = {
    "code": "Ok",
    "routes": [
        {
            "distance": 19200,
            "duration": 1480,
            "geometry": {
                "type": "LineString",
                "coordinates": [
                    [77.2167, 28.6315],
                    [77.2050, 28.6180],
                    [77.1800, 28.5980],
                    [77.1500, 28.5780],
                    [77.1200, 28.5630],
                    [77.1000, 28.5562],
                ],
            },
            "legs": [
                {
                    "steps": [
                        {
                            "name": "Sansad Marg",
                            "distance": 5000,
                            "duration": 400,
                            "maneuver": {"type": "depart", "location": [77.2167, 28.6315]},
                        },
                        {
                            "name": "NH-48",
                            "distance": 14200,
                            "duration": 1080,
                            "maneuver": {"type": "arrive", "location": [77.1000, 28.5562]},
                        },
                    ]
                }
            ],
        }
    ],
}

VITE_PORT = 5179
BASE_URL = f"http://127.0.0.1:{VITE_PORT}"


sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from local_servers import start_vite, stop, wait_ready  # noqa: E402


class TestMapplsStep6UIHonesty(unittest.TestCase):
    vite_proc = None

    @classmethod
    def setUpClass(cls):
        cls.vite_proc = start_vite(ROOT, VITE_PORT)
        try:
            wait_ready(BASE_URL)
        except Exception:
            stop(cls.vite_proc)
            raise

    @classmethod
    def tearDownClass(cls):
        stop(cls.vite_proc)

    def _stub_common_background(self, page):
        # Prevent any live external network calls during UI tests
        page.route("**/api/safe-havens**", lambda route: route.fulfill(status=200, content_type="application/json", body=json.dumps({"havens": []})))
        page.route("**/api/reports**", lambda route: route.fulfill(status=200, content_type="application/json", body=json.dumps({"reports": []})))
        page.route("**/api/interpreter**", lambda route: route.fulfill(status=200, content_type="application/json", body=json.dumps({"elements": []})))
        page.route("**nominatim**", lambda route: route.fulfill(status=200, content_type="application/json", body=json.dumps([])))
        page.route("**photon.komoot.io**", lambda route: route.fulfill(status=200, content_type="application/json", body=json.dumps({"features": []})))
        page.route("**freeipapi**", lambda route: route.abort())
        page.route("**ipwho.is**", lambda route: route.abort())
        page.route("**ipapi.co**", lambda route: route.abort())
        page.route("**/nearest/**", lambda route: route.fulfill(
            status=200,
            content_type="application/json",
            body=json.dumps({"code": "Ok", "waypoints": [{"location": [77.185, 28.595]}]}),
        ))
        page.route("**openstreetmap.de/routed-**", lambda route: route.fulfill(
            status=200, content_type="application/json", body=json.dumps(OSRM_MOCK)
        ))
        page.route("**project-osrm.org/route/**", lambda route: route.fulfill(
            status=200, content_type="application/json", body=json.dumps(OSRM_MOCK)
        ))

    def test_case_a_mappls_down_shows_zero_mappls_claims_and_neutral_osrm_note(self):
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            context = browser.new_context(viewport={"width": 1440, "height": 900})
            page = context.new_page()
            self._stub_common_background(page)

            page.route(
                "**/api/mappls/status**",
                lambda route: route.fulfill(
                    status=200,
                    content_type="application/json",
                    body=json.dumps({
                        "available": False,
                        "reason": "MAPPLS_DAILY_QUOTA_CUTOFF",
                        "quota_used_estimate": 800,
                        "checked_at": time.time(),
                    }),
                ),
            )
            page.route(
                "**/api/mappls/route**",
                lambda route: route.fulfill(
                    status=503,
                    content_type="application/json",
                    body=json.dumps({"detail": "MAPPLS_UNAVAILABLE"}),
                ),
            )
            page.route(
                "**/api/mappls/nearby**",
                lambda route: route.fulfill(
                    status=503,
                    content_type="application/json",
                    body=json.dumps({"detail": "MAPPLS_UNAVAILABLE"}),
                ),
            )

            page.goto(f"{BASE_URL}/?origin=28.6315,77.2167&dest=28.5562,77.1000&profile=two_wheeler", wait_until="domcontentloaded")
            balanced_card = page.locator("[data-testid='route-card-route_balanced']")
            balanced_card.wait_for(timeout=15000)
            page.wait_for_timeout(1200)

            body_text = page.locator("body").inner_text()
            self.assertNotIn("mappls", body_text.lower(), "Mappls text must NOT appear anywhere in DOM when Mappls is down")
            self.assertNotIn("mapmyindia", body_text.lower(), "MapmyIndia text must NOT appear anywhere in DOM when Mappls is down")
            self.assertIn(
                "Indian road data provider unavailable, using OSRM",
                body_text,
                "Neutral OSRM fallback note must appear when Mappls is unavailable",
            )
            osrm_card_text = balanced_card.inner_text()
            self.assertIn("OSRM Road Graph", osrm_card_text, f"Fallback card must identify OSRM; got: {osrm_card_text}")
            self.assertEqual(balanced_card.get_attribute("data-engine-source"), "osrm")
            browser.close()

    def test_case_b_mappls_up_shows_mappls_pill_only_on_mappls_sourced_routes(self):
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            context = browser.new_context(viewport={"width": 1440, "height": 900})
            page = context.new_page()
            self._stub_common_background(page)

            page.route(
                "**/api/mappls/status**",
                lambda route: route.fulfill(
                    status=200,
                    content_type="application/json",
                    body=json.dumps({
                        "available": True,
                        "reason": "ok",
                        "quota_used_estimate": 2,
                        "quota_daily_limit": 1000,
                        "checked_at": time.time(),
                    }),
                ),
            )
            page.route(
                "**/api/mappls/nearby**",
                lambda route: route.fulfill(
                    status=200,
                    content_type="application/json",
                    body=json.dumps({"source": "mappls", "count": 0, "havens": []}),
                ),
            )

            # Since Batch 4B there are no invented via-waypoints: Safe/SwiftSafe/Fastest all come from the
            # direct Mappls alternatives request, while Transit is always fetched from OSRM. That gives a
            # real mixed-engine comparison to check per-card attribution against.
            page.route(
                "**/api/mappls/route**",
                lambda route: route.fulfill(
                    status=200,
                    content_type="application/json",
                    body=json.dumps(MAPPLS_ROUTE_FIXTURE),
                ),
            )

            # Stub lit OSM context along fixture corridors so route_safe and route_fastest cards render distinctly
            fixture_ways = [
                {
                    "lit": "yes",
                    "highway": "primary",
                    "coords": [[c[1], c[0]] for c in MAPPLS_ROUTE_FIXTURE["routes"][0]["geometry"]["coordinates"]],
                }
                if isinstance(MAPPLS_ROUTE_FIXTURE["routes"][0].get("geometry"), dict)
                else {
                    "lit": "yes",
                    "highway": "primary",
                    "coords": MAPPLS_ROUTE_FIXTURE["routes"][0]["coordinates"],
                }
            ]
            page.route(
                "**/api/safety/osm-context**",
                lambda route: route.fulfill(
                    status=200,
                    content_type="application/json",
                    body=json.dumps({
                        "available": True,
                        "source": "OpenStreetMap Overpass",
                        "ways": fixture_ways,
                        "places": [],
                    }),
                ),
            )

            # Test Case B with explicit two_wheeler profile because the Mappls Delhi CP->IGI fixture uses
            # ~26 min driving speeds, while Item 1 compares Mappls + OSRM foot in parallel for pedestrian.
            page.goto(f"{BASE_URL}/?origin=28.6315,77.2167&dest=28.5562,77.1000&profile=two_wheeler", wait_until="domcontentloaded")
            safe_card = page.locator("[data-testid='route-card-route_safe']")
            safe_card.wait_for(timeout=15000)
            page.wait_for_timeout(1200)

            safe_card_text = safe_card.inner_text()
            # P4 hid the fake Transit route card; verify it does not render
            self.assertEqual(page.locator("[data-testid='route-card-route_transit']").count(), 0)

            self.assertEqual(safe_card.get_attribute("data-engine-source"), "mappls")
            self.assertIn("Mappls", safe_card_text, f"Safe card must show Mappls pill when sourced from Mappls; got: {safe_card_text}")
            self.assertIn("Powered by Mappls", safe_card_text, "Mappls-sourced route must display attribution")
            self.assertNotIn("OSRM Road Graph", safe_card_text)

            # Every card that mentions Mappls must carry the attribution; no card may claim both engines.
            for card in page.locator("[data-testid^='route-card-']").all():
                text = card.inner_text()
                if "Mappls" in text:
                    self.assertIn("Powered by Mappls", text)
                    self.assertNotIn("OSRM Road Graph", text)
            browser.close()

    def test_case_c_mixed_pedestrian_pool_shows_osrm_only_card_without_mappls(self):
        """Mixed pedestrian pool: OSRM card must show OSRM Road Graph and never claim Mappls."""
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            context = browser.new_context(viewport={"width": 1440, "height": 900})
            page = context.new_page()
            self._stub_common_background(page)
            page.route(
                "**/api/mappls/status**",
                lambda route: route.fulfill(
                    status=200,
                    content_type="application/json",
                    body=json.dumps({"available": True, "reason": "ok", "quota_used_estimate": 2, "checked_at": time.time()}),
                ),
            )
            page.route(
                "**/api/mappls/nearby**",
                lambda route: route.fulfill(status=200, content_type="application/json", body=json.dumps({"source": "mappls", "count": 0, "havens": []})),
            )
            page.route(
                "**/api/mappls/route**",
                lambda route: route.fulfill(status=200, content_type="application/json", body=json.dumps(MAPPLS_ROUTE_FIXTURE)),
            )
            page.route(
                "**/api/safety/osm-context**",
                lambda route: route.fulfill(
                    status=200,
                    content_type="application/json",
                    body=json.dumps({"available": True, "source": "OpenStreetMap Overpass", "ways": [], "places": []}),
                ),
            )

            page.goto(f"{BASE_URL}/?origin=28.6315,77.2167&dest=28.5562,77.1000&profile=pedestrian", wait_until="domcontentloaded")
            osrm_card = page.locator("[data-testid='route-card-route_balanced']")
            osrm_card.wait_for(timeout=15000)
            page.wait_for_timeout(1000)

            osrm_text = osrm_card.inner_text()
            self.assertEqual(osrm_card.get_attribute("data-engine-source"), "osrm")
            self.assertIn("OSRM Road Graph", osrm_text)
            self.assertNotIn("Mappls", osrm_text)
            browser.close()


if __name__ == "__main__":
    unittest.main()
