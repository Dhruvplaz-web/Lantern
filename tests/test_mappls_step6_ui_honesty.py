"""
Behavioral Playwright TDD test for Step 6: UI Honesty & Per-Route Mappls Attribution.
- Case A (Mappls down): mocks /api/mappls/status -> available=false and /api/mappls/route -> 503.
  Asserts ZERO occurrences of "Mappls" or "MapmyIndia" anywhere in the rendered DOM,
  and asserts the neutral note "Indian road data provider unavailable, using OSRM" is shown.
- Case B (Mappls up for Safe/SwiftSafe, OSRM fallback for Fastest):
  mocks /api/mappls/status -> available=true, 3-waypoint /api/mappls/route -> 200 fixture,
  2-waypoint /api/mappls/route -> 503 (so Fastest falls back to OSRM).
  Asserts the Safe route card displays the Mappls pill + attribution, while the Fastest
  route card displays OSRM and NEVER claims Mappls.
"""

import json
import os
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


def _wait_for_server(url: str, timeout_sec: float = 20.0) -> None:
    deadline = time.time() + timeout_sec
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=1.5) as resp:
                if resp.status == 200:
                    return
        except Exception:
            time.sleep(0.3)
    raise RuntimeError(f"Vite server did not become ready at {url} within {timeout_sec}s")


class TestMapplsStep6UIHonesty(unittest.TestCase):
    vite_proc = None

    @classmethod
    def setUpClass(cls):
        cmd = ["pnpm", "exec", "vite", "--host", "127.0.0.1", "--port", str(VITE_PORT), "--strictPort"]
        cls.vite_proc = subprocess.Popen(
            cmd,
            cwd=str(ROOT),
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            shell=(os.name == "nt"),
        )
        _wait_for_server(BASE_URL)

    @classmethod
    def tearDownClass(cls):
        if cls.vite_proc is not None:
            try:
                if os.name == "nt":
                    subprocess.run(
                        ["taskkill", "/F", "/T", "/PID", str(cls.vite_proc.pid)],
                        stdout=subprocess.DEVNULL,
                        stderr=subprocess.DEVNULL,
                        check=False,
                    )
                else:
                    cls.vite_proc.terminate()
            except Exception:
                pass

    def _stub_common_background(self, page):
        # Prevent any live external network calls during UI tests
        page.route("**/api/safe-havens**", lambda route: route.fulfill(status=200, content_type="application/json", body=json.dumps({"havens": []})))
        page.route("**/api/reports**", lambda route: route.fulfill(status=200, content_type="application/json", body=json.dumps({"reports": []})))
        page.route("**overpass**", lambda route: route.fulfill(status=200, content_type="application/json", body=json.dumps({"elements": []})))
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

            page.goto(f"{BASE_URL}/?origin=28.6315,77.2167&dest=28.5562,77.1000", wait_until="domcontentloaded")
            page.wait_for_selector(".gmaps-route-card", timeout=15000)
            page.wait_for_timeout(1200)

            body_text = page.locator("body").inner_text()
            self.assertNotIn("mappls", body_text.lower(), "Mappls text must NOT appear anywhere in DOM when Mappls is down")
            self.assertNotIn("mapmyindia", body_text.lower(), "MapmyIndia text must NOT appear anywhere in DOM when Mappls is down")
            self.assertIn(
                "Indian road data provider unavailable, using OSRM",
                body_text,
                "Neutral OSRM fallback note must appear when Mappls is unavailable",
            )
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

            def _route_handler(route):
                parsed = urlparse(route.request.url)
                locs = parse_qs(parsed.query).get("locations", [""])[0]
                waypoint_count = len([x for x in locs.split(";") if x.strip()])
                if waypoint_count >= 3:
                    # Via-haven / corridor queries (Safe & SwiftSafe) succeed with Mappls geometry
                    route.fulfill(
                        status=200,
                        content_type="application/json",
                        body=json.dumps(MAPPLS_ROUTE_FIXTURE),
                    )
                else:
                    # 2-waypoint direct queries (Fastest) fail -> Fastest must fall back to OSRM
                    route.fulfill(
                        status=503,
                        content_type="application/json",
                        body=json.dumps({"detail": "MAPPLS_ROUTE_UNAVAILABLE"}),
                    )

            page.route("**/api/mappls/route**", _route_handler)

            page.goto(f"{BASE_URL}/?origin=28.6315,77.2167&dest=28.5562,77.1000", wait_until="domcontentloaded")
            page.wait_for_selector("[data-testid='route-card-route_safe']", timeout=15000)
            page.wait_for_selector("[data-testid='route-card-route_fastest']", timeout=15000)
            page.wait_for_timeout(1200)

            safe_card_text = page.locator("[data-testid='route-card-route_safe']").first.inner_text()
            fastest_card_text = page.locator("[data-testid='route-card-route_fastest']").first.inner_text()

            self.assertIn("Mappls", safe_card_text, f"Safe card must show Mappls pill when sourced from Mappls; got: {safe_card_text}")
            self.assertIn("Powered by Mappls", safe_card_text, "Mappls-sourced route must display attribution")

            self.assertIn("OSRM", fastest_card_text, f"Fastest card must show OSRM when Mappls failed for it; got: {fastest_card_text}")
            self.assertNotIn("Mappls", fastest_card_text, f"Fastest card must NOT claim Mappls when sourced from OSRM; got: {fastest_card_text}")
            browser.close()


if __name__ == "__main__":
    unittest.main()
