"""
Batch 7D end-to-end (real backend + real frontend + two browsers):
commuter starts live sharing -> guardian opens the link and sees the position -> commuter stops
-> guardian sees that sharing ended and no location.
"""
import os, shutil, subprocess, sys, time, unittest, urllib.request
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from api.database import LOCAL_DB_PATH  # noqa: E402

API_PORT, VITE_PORT = 8011, 5183
BASE = f"http://127.0.0.1:{VITE_PORT}"


def _wait(url, timeout=30):
    end = time.time() + timeout
    while time.time() < end:
        try:
            with urllib.request.urlopen(url, timeout=1.5) as r:
                if r.status == 200:
                    return
        except Exception:
            time.sleep(0.3)
    raise RuntimeError(f"{url} not ready")


class TestLiveShareE2E(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.bak = LOCAL_DB_PATH + ".e2ebak"
        cls.had = os.path.exists(LOCAL_DB_PATH)
        if cls.had:
            shutil.copy2(LOCAL_DB_PATH, cls.bak)
        env = {**os.environ, "LANTERN_API_PROXY_TARGET": f"http://127.0.0.1:{API_PORT}"}
        cls.api = subprocess.Popen([sys.executable, "-m", "uvicorn", "api.main:app", "--port", str(API_PORT)], cwd=ROOT,
                                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        cls.vite = subprocess.Popen(["pnpm", "exec", "vite", "--host", "127.0.0.1", "--port", str(VITE_PORT), "--strictPort"],
                                    cwd=ROOT, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
        _wait(f"http://127.0.0.1:{API_PORT}/api/health")
        _wait(BASE)

    @classmethod
    def tearDownClass(cls):
        cls.api.terminate()
        try:
            os.killpg(cls.vite.pid, 15)
        except Exception:
            cls.vite.terminate()
        if cls.had:
            shutil.copy2(cls.bak, LOCAL_DB_PATH)
            os.remove(cls.bak)

    @staticmethod
    def _local_only(route):
        host = urlparse(route.request.url).hostname
        return route.continue_() if host in ("127.0.0.1", "localhost") else route.abort()

    def test_commuter_shares_guardian_follows_then_stop(self):
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            errors = []
            commuter_ctx = browser.new_context(viewport={"width": 1440, "height": 900},
                                               geolocation={"latitude": 28.6315, "longitude": 77.2167, "accuracy": 15},
                                               permissions=["geolocation"])
            c = commuter_ctx.new_page()
            c.on("pageerror", lambda e: errors.append(str(e)))
            c.route("**/*", self._local_only)
            c.goto(BASE + "/", wait_until="domcontentloaded")
            c.get_by_text("Share Location", exact=True).first.click(timeout=20000)
            c.get_by_placeholder("e.g. Priya").fill("Priya")
            c.get_by_role("button", name="1 hour").click()
            c.get_by_role("button", name="Start sharing").click()
            c.wait_for_selector("[data-testid='live-share-link']", timeout=20000)
            link = c.locator("[data-testid='live-share-link']").inner_text().strip()
            self.assertIn("/?mode=track#", link)

            g = browser.new_context(viewport={"width": 420, "height": 860}).new_page()
            g.on("pageerror", lambda e: errors.append(str(e)))
            g.route("**/*", self._local_only)
            g.goto(link, wait_until="domcontentloaded")
            g.wait_for_selector("[data-testid='guardian-status']", timeout=20000)
            self.assertIn("Last position", g.locator("[data-testid='guardian-status']").inner_text())
            self.assertEqual(g.locator("text=Priya's trip").count(), 1)

            # A tampered key must not reveal anything
            bad = browser.new_context().new_page()
            bad.route("**/*", self._local_only)
            bad.goto(link[:-3] + "xyz", wait_until="domcontentloaded")
            bad.wait_for_selector("[data-testid='guardian-error']", timeout=20000)
            self.assertEqual(bad.locator("[data-testid='guardian-status']").count(), 0)

            c.get_by_role("button", name="Stop sharing now").click()
            g.wait_for_selector("[data-testid='guardian-ended']", timeout=20000)
            self.assertIn("stopped sharing", g.locator("[data-testid='guardian-ended']").inner_text())
            self.assertEqual(g.locator("[data-testid='guardian-status']").count(), 0)
            self.assertEqual(errors, [])
            browser.close()

    def test_safe_arrival_timer_overdue_prompt_and_arrived(self):
        import sqlite3
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            errors = []
            ctx = browser.new_context(viewport={"width": 1280, "height": 900},
                                      geolocation={"latitude": 18.52, "longitude": 73.85, "accuracy": 15},
                                      permissions=["geolocation"])
            c = ctx.new_page()
            c.clock.install()
            c.on("pageerror", lambda e: errors.append(str(e)))
            c.route("**/*", self._local_only)
            c.goto(BASE + "/", wait_until="domcontentloaded")
            c.get_by_text("Share Location", exact=True).first.click(timeout=20000)
            c.get_by_placeholder("e.g. Priya").fill("Asha")
            c.get_by_role("button", name="Reach in 15 min").click()
            c.get_by_role("button", name="Start sharing").click()
            c.wait_for_selector("[data-testid='live-share-link']", timeout=20000)
            link = c.locator("[data-testid='live-share-link']").inner_text().strip()
            self.assertIn("Reach by", c.locator(".modal-dialog").inner_text())
            c.get_by_role("button", name="Close").click()
            self.assertIn("Live · by", c.locator("[data-testid='safe-arrival-bar']").inner_text())

            g = browser.new_context(viewport={"width": 420, "height": 860}).new_page()
            g.on("pageerror", lambda e: errors.append(str(e)))
            g.route("**/*", self._local_only)
            g.goto(link, wait_until="domcontentloaded")
            g.wait_for_selector("[data-testid='guardian-status']", timeout=20000)
            self.assertIn("Reach by", g.locator("[data-testid='guardian-status']").inner_text())
            self.assertEqual(g.locator("[data-testid='guardian-overdue']").count(), 0)

            # Server side: the reach-by time passes.
            share_id = link.split("#")[1].split(".")[0]
            db = sqlite3.connect(LOCAL_DB_PATH)
            db.execute("UPDATE live_shares SET expected_by = ? WHERE share_id = ?", (time.time() - 300, share_id))
            db.commit()
            db.close()
            g.wait_for_selector("[data-testid='guardian-overdue']", timeout=25000)
            self.assertIn("Asha has not confirmed arriving", g.locator("[data-testid='guardian-overdue']").inner_text())
            self.assertGreater(g.locator("[data-testid='guardian-map'] .leaflet-container, [data-testid='guardian-map'].leaflet-container").count(), 0)

            # Phone side: 16 minutes later the app asks "Are you safe?"
            c.clock.fast_forward("16:00")
            c.wait_for_selector("[data-testid='checkin-prompt']", timeout=10000)
            c.get_by_role("button", name="I've arrived safely").click()
            c.wait_for_selector("[data-testid='arrived-toast']", timeout=15000)

            # "How did this trip feel?" follows arrival: one tap and send, stored anonymously.
            c.clock.fast_forward("00:03")
            c.wait_for_selector("[data-testid='trip-feedback']", timeout=10000)
            c.locator("[data-testid='feedback-fbUneasy']").click()
            c.get_by_role("button", name="Send").click()
            c.wait_for_selector("text=Thank you", timeout=10000)
            db = sqlite3.connect(LOCAL_DB_PATH)
            row = db.execute("SELECT rating, hour FROM trip_feedback ORDER BY id DESC LIMIT 1").fetchone()
            db.close()
            self.assertEqual(row[0], 1)
            self.assertIsNotNone(row[1])

            g.wait_for_selector("[data-testid='guardian-arrived']", timeout=25000)
            self.assertIn("Asha arrived safely", g.locator("[data-testid='guardian-arrived']").inner_text())
            self.assertEqual(g.locator("[data-testid='guardian-overdue']").count(), 0)
            self.assertEqual(errors, [])
            browser.close()

    def test_sos_opens_with_call_and_text_actions(self):
        """Regression: the SOS screen crashed (React hook after an early return)."""
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            for viewport, label in (({"width": 412, "height": 900}, "Instant Emergency SOS"), ({"width": 1440, "height": 900}, "Instant 1-Tap Emergency SOS")):
                ctx = browser.new_context(viewport=viewport, geolocation={"latitude": 18.52, "longitude": 73.85, "accuracy": 20}, permissions=["geolocation"])
                pg = ctx.new_page()
                errors = []
                pg.on("pageerror", lambda e: errors.append(str(e)))
                pg.on("console", lambda m: errors.append(m.text) if m.type == "error" and "React" in m.text else None)
                pg.route("**/*", self._local_only)
                pg.goto(BASE + "/", wait_until="domcontentloaded")
                pg.get_by_label(label, exact=True).click(timeout=20000)
                pg.wait_for_selector("[data-testid='sos-quick-actions']", timeout=10000)
                self.assertIn("Call 112", pg.locator("[data-testid='sos-quick-actions']").inner_text())
                body = pg.locator("body").inner_text()
                self.assertNotIn("Broadcast will still alert", body)
                self.assertEqual(errors, [])
                ctx.close()
            browser.close()


if __name__ == "__main__":
    unittest.main()
