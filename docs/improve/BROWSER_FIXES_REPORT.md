# Browser Data, Geolocation & Safe-Havens Fixes Report

Date: 2026-12-28  
Branch: `fix/browser-data-and-gps` (branched from `feature/jugnu` at `002561a`)  
Nothing pushed, merged, or deployed yet. Pre-existing untracked `.agents/`, `audit/`, and `docs/AUDIT_REPORT.md` were left untouched.

---

## Summary of All 5 Phases

| Phase | Problem | Fix Implemented | Commit | Test Proof | Status |
|---|---|---|---|---|---|
| **1 — Weather cache & honesty** | Single global `cachedWeather` ignored coordinates (serving Pune weather in Delhi/Mumbai), read the last 7-day forecast visibility hour instead of `current.time`, and returned `"Optimal Visibility / Calibrated Live"` when offline. | Replaced global var with `BoundedTtlCache(24, 5 min)` keyed by quantized `0.1°` `(lat, lon)` grid; matched `hourly.visibility` to `current.time` hour; dropped silent Pune default; returned honest `"Weather unavailable"` when unreachable. | `3812a57` | `tests/browser_fix_p1_weather.test.ts` (**2/2 passed**; before: `visibilityKm` was `15` instead of `8.0` and offline returned `isLive: true`). | **FIXED** |
| **2 — Geolocation reliability** | `4.5 s` / `3.5 s` timeouts failed cold locks; `watchUserLiveLocation()` permanently downgraded to coarse network location after 1 timeout; fresh-cache background refresh never notified the caller; coarse fixes (`>150 m`) were not flagged. | Raised high-accuracy timeout to `12 s` and coarse fallback to `8 s`; retried high-accuracy GPS every `45 s` (cleaned up on unmount); added optional `onRefresh(coords, accuracy)` callback; appended `±X m` (and `(low accuracy)` when `>150 m`). | `2da71e3` | `tests/browser_fix_p2_geolocation.test.ts` (**3/3 passed**) + `tests/batch3_gps_and_weather.test.ts` (**6/6 passed**). | **FIXED** *(web lock-screen background pause remains a browser limit)* |
| **3 — Safe havens hours & cache** | Overpass havens only parsed `/24\/7/i` (showing closed pharmacies as `"unknown"` instead of closed); `fetchLiveSafeHavens` silently defaulted to Pune; `getKnownSafeHavensSync` hardcoded `_6500` missing custom-radius caches. | Reused strict IST `isOsmOpeningHoursOpenAt()` parser from `safetyScoring.ts` (marks `(Open now)` / `(Closed now)` / `verified_24_7` / `unknown`); removed Pune default (returns `[]` without valid coords); tracked `latestKeyByCell` (`BoundedTtlCache`) so custom-radius caches resolve synchronously. | `cf28ada` | `tests/browser_fix_p3_havens.test.ts` (**3/3 passed**), `tests/mappls_step3_havens.test.ts` (**2/2**), `tests/item6_caches_and_trust_score.test.ts` (**6/6**). | **FIXED** |
| **4 — Mobile `360/375 px` map CSS** | Map `+`/`-` zoom controls overlapped `"Full Route"` pill; `.gmaps-fields-col` lacked `min-width: 0`, clipping the swap (`↑↓`) button off the right edge. | Added `min-width: 0` on `.gmaps-fields-col` and `.gmaps-input-card`; bounded `.map-floating-layer-controls` to `right: 54px; flex-wrap: wrap;` on `<=768 px` and tightened `.leaflet-control-zoom` margins. | `3c3aca7` | Playwright `bfix_p4_360.png` & `bfix_p4_375.png`: **`horizontal_overflow: false`**, zero overlap between zoom and pills, swap button centered inside card. | **FIXED** |
| **5 — Preloaded safe-havens fallback** | Fresh DBs with `0` `spatial_pois` rows forced browsers straight onto throttled public Overpass even though `api/data/pune_osm_context.json.gz` ships with real Pune/PCMC POIs. | Added `lookup_preloaded_safe_havens()` in `api/safety_overpass.py` and wired `/api/safe-havens` to fall back to real preloaded `police`/`hospital`/`pharmacy`/`24/7 fuel` POIs inside Pune/PCMC when DB is empty (outside Pune still returns `count: 0`, `level: "none"` — never leaks Pune). | `6f6b60a` | `tests/test_browser_fix_p5_preloaded_havens.py` (**2/2 OK**) + `tests/test_f14_spatial_store_and_coverage.py` (**2/2 OK**). | **FIXED** |

---

## Final Checks Run
- `fnm exec --using=22 pnpm.cmd typecheck`: **exit `0` (0 errors)**
- `fnm exec --using=22 pnpm.cmd test`:
  - Vitest: **`60 passed (60)` / `255 passed (255)`** (up from 57 / 247)
  - `node:test`: **`9 passed, 0 failed`**
- `fnm exec --using=22 pnpm.cmd build`: **`2392 modules`**, `[SECRET-CHECK] PASS`
- Python targeted checks: `test_browser_fix_p5_preloaded_havens.py` + `test_f14_spatial_store_and_coverage.py` (**`4/4 OK`**) *(note: full 136-test `test:api` was not re-run in this branch — only the touched backend endpoints' tests were run)*
- Playwright visual check (`vite preview` on production `dist/`):
  - `360×800`: `OVERFLOW: False` ([bfix_p4_360.png](file:///C:/Users/DHRUV/.gemini/antigravity/brain/cb62d706-b3c5-487f-a12b-12b4bf7320b0/bfix_p4_360.png))
  - `375×812`: `OVERFLOW: False` ([bfix_p4_375.png](file:///C:/Users/DHRUV/.gemini/antigravity/brain/cb62d706-b3c5-487f-a12b-12b4bf7320b0/bfix_p4_375.png))

---

## Remaining Limitations (Honest — Cannot Be Fixed Purely in Client JS)
1. **Background GPS stops when locked / switching apps:** Web `watchPosition()` freezes in background tabs; continuous tracking requires the native Android foreground service inside Capacitor.
2. **No live street-lighting, crowd, or staffing feed:** OSM `lit` coverage in Pune is `0.11%–1.46%`; `/api/footfall/live` stays honestly `unknown`; OSM `police`/`hospital` tags cannot verify whether a gate or post is physically open/staffed right now.
3. **Browser Overpass fallback outside Pune:** Cities outside the preloaded Pune/PCMC extract still rely on live Overpass (unless preloaded via Geofabrik `.osm.pbf` into `spatial_pois`).
4. **Road closures:** Still sourced from community OSM `highway=construction` tags (no live police/traffic feed).
5. **Real-phone field verification:** GPS cold-lock timing (`12 s`), coarse-to-GPS recovery under flyovers, and touch ergonomics on `360 px` Android/iOS devices should be tested outdoors at night.
