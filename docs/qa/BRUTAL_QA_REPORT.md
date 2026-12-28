# Lantern — Brutal, Zero-Mercy End-to-End QA Report

**Date:** `2026-12-28`  
**Branch Tested:** `panindia/v1` (`ad508dd`)  
**Environment:** Live local stack — FastAPI (`http://127.0.0.1:8000`, Mappls LIVE) + Vite React (`http://127.0.0.1:5173`) + Headless **Chromium (Playwright)** at `1440×900` and `375×812` (GPS denied) + live upstream probes (`routing.openstreetmap.de`, `overpass-api.de`, `api.open-meteo.com`, `sachet.ndma.gov.in`, `basemaps.cartocdn.com`).  
**Code Changes Made:** **None** (audit & testing only).

> **Verdict upfront: THIS APP IS NOT READY FOR PUBLIC USE.**  
> Unit tests passing (`260/260` Vitest, `145/146` Python) created a dangerous illusion of quality. The moment you open the live app in a real browser, **the night map is literally dead ("API KEY REQUIRED" tiles), mobile `375×812` hides the entire route, Desktop overlaps `Start Navigation` right on top of `Full Route`, every route looks half-orange because segment #0 is auto-highlighted at 12 px, `0°C` appears in Pune during a 503, NDMA SACHET fails 100% live because our own mocked test lied to us, and `POST /api/routes/calculate` sells a 1,554 km Pune→Delhi highway walk as `"Candidate Safe Corridor"` with `safety_score: 13`.**

---

## Summary Scorecard

| Severity | Count | Headline Failures |
|---|---:|---|
| **P0 — BLOCKER (Broken / Dangerous)** | **6** | Dead CARTO Night Map; Mobile 375×812 hides entire route; Broken live NDMA SACHET parser; Mappls walking sends users onto `foot=no` / `busway`; Uncompliant global OSM borders (CLAA 1961); `POST /api/routes/calculate` 1,554 km fake `"Candidate Safe Corridor"` |
| **P1 — CRITICAL (Wrong Routes / Lies to User)** | **9** | Auto-selected 12 px orange segment #0 looks like a mystery detour; Duplicate overlapping dashed polylines (`6–10` SVG paths); Waypoint fallback to `PUNE_SAFE_HAVENS` + weak `60 m` loop/U-turn rejection; `Start Navigation` covers `Full Route` on desktop; `emptyRoute` hardcodes `safetyScore: 100` & `"Safe Radar Aura Active"`; `0°C` fake weather on Open-Meteo 503; `QuickSafeHavenButton` stamps `"24/7 Pharmacy"` & `"VERIFIED"` on unknown chemists; `NearestPoliceCard` mislabels PCMC stations + stamps `"24/7 OPEN"` on offices; Contradictory `"92% police/hosp"` vs `"0 indexed shelters, 4593 m away"` |
| **P2 — HIGH (UX / A11y / Broken Flows)** | **11** | URL `?from=&to=` deep links silently ignored; Half-translated Hindi UI; Hardcoded `"Mom"` trusted contact; 10–25 noisy `🚧` construction icons + fake `"WIP Construction: Unnamed r..."` card; Privacy Notice covers `© OpenStreetMap` attribution; Autocomplete+Enter picked **Central Secretariat** instead of **India Gate**; `LocationSearchBox` uses `<div role="button">` with nested `<button>`s; Layer toggles are non-keyboard `<div onClick>`; Zero `<h1>` tags; 35+ duplicate geolocation warnings; Reporting/Auth/Feedback summary dead (`503`) locally |
| **P3 — MEDIUM (Polish / API Hygiene)** | **6** | Stale footer `"v1.2.0-prod"` vs API `1.3.0`; `"National Safe Corridor"` shown with no route; Redundant 3–4× `"Call 112"` banners; `"Damini (1091)"` label confusing outside Pune; `GET /api/scada/grievance` validates body (`422`) before `501`; Duplicate/confusing rejection list (`5 found / 4 candidates / 5 rejected`) |

---

## 1. Root Cause of "Random Paths, Unnecessary Roads & Useless Loops"

The user's core complaint is **100% real** — here is the exact chain of bugs causing it:

1. **Giant mystery orange highlight on every route (`src/App.tsx:619`, `src/components/Map/MapCockpit.tsx:605`):**  
   `App.tsx` auto-selects `activeRoute.segments[0].edgeId` even when the user never clicked a segment. `MapCockpit.tsx` draws a **12 px thick `#f59e0b` (bright orange)** line on top of that first segment. On a 1.5 km walk (`qa_live_r4_fc_jm_walk.png`), **~70% of the route is glowing thick orange**; on Wakad→Shivajinagar (`qa_live_r2_wakad_walk.png`), **a massive 4 km orange stripe runs down the highway** while the rest is grey. It looks broken and random.
2. **Duplicate overlapping dashed polylines (`src/App.tsx:608-616`, `src/engine/routing/routeOrchestrator.ts:487-535`):**  
   `alternativeRoutes` passes `[safe, fastest, balanced, ...alternatives]` filtered ONLY by `r.id !== activeRoute.id` — **never deduplicated by physical corridor!** On Hinjawadi→Pune walking (only **1** permitted road!), Leaflet draws **6 SVG paths** — **two duplicate dashed grey lines right under the solid grey line**. On Pimpri→Akurdi (`qa_live_r3_pimpri_walk.png`), Leaflet dumps **10 SVG paths** on one 4.9 km walk!
3. **Engine mixing + Mappls walking mirroring driving highways (`src/engine/routing/routeOrchestrator.ts:210-228`):**  
   Live geometry check proved Mappls `walking` returns `17,599 m` vs Mappls `driving` `17,597 m` on Hinjawadi→Pune Station — **literally the same highway/busway route!** In live Chrome, Lantern rejected Mappls walking on **Hinjawadi (`highway=busway, foot=no`)**, **Wakad (`highway=busway`)**, **FC→JM Road (`foot=no`)**, and **Delhi CP (`access=no`)**! And `fetchViaProvider` still switches to **Mappls** for waypoint probes even on `pedestrian` trips.
4. **Cross-city fallback to `PUNE_SAFE_HAVENS` + generic landmark detours (`src/engine/routing/routeHelpers.ts:422,448-451`):**  
   Both `findCorridorWaypoint` and `findCorridorWaypoints` fall back to `PUNE_SAFE_HAVENS` whenever live havens are empty **anywhere in India**, plus inject arbitrary `PAN_INDIA_LANDMARKS` as mid-trip detours (which can pull routes onto irrelevant roads on wide corridors).
5. **Weak loop & U-turn validator (`src/engine/routing/routeHelpers.ts:617-656`):**  
   `validateWaypointRoute` only rejects >150° heading reversals inside a tiny **`60 m` window**, and divides repeated samples by 2 (`>50 m`). Any **circular loop >60 m**, square block detour, or service-road loop passes straight through unchallenged.
6. **Buggy divergence marker fallback (`src/engine/routing/routeHelpers.ts:836`):**  
   When two routes differ slightly (`20–35 m`, e.g., opposite carriageways of the same road), `analyzeRouteDivergence` sets `divergenceIdx = 0` and falsely flags a bifurcation at the start pin.

---

## 2. Full Test Case Matrix (Every Feature Checked — No Mercy)

| ID | Area | Test Case | Expected | Actual Result | Verdict |
|---|---|---|---|---|---|
| **TC-01** | Initial Load | Desktop `1440×900`, GPS denied | Clean prompt, neutral map, honest state | Neutral India view shown (good), **BUT** shows fake **`0°C`**, hardcoded `"Mom"`, stale `"v1.2.0-prod"`, `"National Safe Corridor"` with no route, 4 redundant red boxes, and Consent Banner covers `© OpenStreetMap`. (`qa_01_desktop_initial.png`) | **FAIL (P1/P2)** |
| **TC-02** | Initial Load | GPS denied console hygiene | 1 clear warning | **35+ duplicate `[Geolocation]` / `[Watchdog]` warnings** spammed into console (`qa_results.json`). | **FAIL (P2)** |
| **TC-03** | URL State | Open `?from=18.5913,73.7389&to=18.5289,73.8744&mode=pedestrian` | Loads route directly | **Completely ignored.** App stayed on `"India Overview (No Start Point Yet)"` (`T2a`–`T2f`, 0 polylines). | **FAIL (P2)** |
| **TC-04** | Map Tiles | Switch to Night Map (`osm_dark`) | Dark street map tiles | **CATASTROPHIC:** Every single tile renders **`API KEY REQUIRED — carto.com/basemaps/apikey`** (`qa_09_hindi.png`). Because CARTO returns HTTP 200 images, `shouldFailOver()` never fires! | **FAIL (P0)** |
| **TC-05** | Map Tiles | Default OSM border compliance (India) | Survey of India external borders | Global `tile.openstreetmap.org` shows non-SoI borders + Urdu/Chinese/Tibetan labels (`qa_01_desktop_initial.png`). Criminal Law Amendment Act 1961 risk (`I1`). | **FAIL (P0 Legal)** |
| **TC-06** | Map Layers | Layer menu keyboard & NASA Night | Accessible toggles + disclaimer | NASA disclaimer present (good). **FAIL:** `"State & District Outlines"` & `"City & District Badges"` are `<div onClick>` (broken keyboard a11y). | **PARTIAL (P2)** |
| **TC-07** | Routing Live | **Hinjawadi → Pune Station (Walk)** | Clean foot route, no highway/glitch | Autocomplete+Enter picked `"Pune Railway Station Bus Stop"`. Both Mappls routes rejected (`highway=busway`, `foot=no`). Left 1 OSRM route (`275 min`, `20.6 km`, **1% lit**), **6 SVG paths drawn**, half the map bright orange (`segments[0]`), **`Start Navigation` overlaps `Full Route`**, `open-meteo` returned **503 -> fake `0°C`!** (`qa_live_r1_hinjawadi_walk.png`). | **FAIL (P0/P1)** |
| **TC-08** | Routing Live | **Hinjawadi → Pune Station (2W)** | Distinct 2W options, clear UI | `29 min`, `18.9 km`, **7 SVG paths**, **4 stacked badges** (`Balanced`, `Fastest`, `Safety unknown`, `More help nearby`) + contradictory text `"Weighs travel time against the same lighting..."`, **`WIP Construction: Unnamed r...` card**, **`Start Navigation` overlaps `Full Route`**. (`qa_live_r1b_hinjawadi_2w.png`). | **FAIL (P1)** |
| **TC-09** | Routing Live | **Wakad → Shivajinagar (Walk)** | Safe pedestrian route | **3 of 4 candidates (including 1 OSRM!) crossed `highway=busway`.** Remaining route has **150 m unverified bridge/flyover** + **84% unverified sidewalks** + **massive 4 km straight orange stripe** + **25 orange `🚧` markers** + **`Start Navigation` overlaps `Full Route`**. (`qa_live_r2_wakad_walk.png`). | **FAIL (P0/P1)** |
| **TC-10** | Routing Live | **Pimpri → Akurdi (Walk)** | Clean alternatives, honest counts | **10 SVG paths** cluttering one 4.9 km walk! Contradiction: **`Police / hospital <=500 m: 92%`** vs **`Indexed shelters: 0 on / 0 near` & `"Nearest indexed safe haven is 4593 m away"`!** (`qa_live_r3_pimpri_walk.png`). | **FAIL (P1)** |
| **TC-11** | Routing Live | **FC Road → JM Road (1.5 km Walk)** | Short, crisp, uncluttered walk | Both Mappls walking routes rejected (`foot=no`). **7 SVG paths**, **70% of route painted thick orange**, engine header still says `Mappls · OpenStreetMap` when OSRM drew the route (`qa_live_r4_fc_jm_walk.png`). | **FAIL (P1)** |
| **TC-12** | Routing Live | **Connaught Place → India Gate (Walk)** | Accurate Delhi walk + honest coverage | **WRONG DESTINATION:** Autocomplete+Enter routed to **Central Secretariat / Raisina Hill**, ~1.7 km away from India Gate! Mappls crossed `access=no`. Rejection list shows duplicate/confusing `5 found / 4 candidates / 5 rejected`. `Limited data here` banner works (good). (`qa_live_r5_delhi_walk.png`). | **FAIL (P1/P2)** |
| **TC-13** | Routing API | `POST /api/routes/calculate` Pune→Delhi | Reject absurd walk or cap honestly | Returns **HTTP 200**, **13,315 points**, **`1,554 km` (`18,652 min` = 13 DAYS)** labeled **`"Candidate Safe Corridor"`** with **`safety_score: 13` (`computed_from_verified_havens`)**, ignoring names (`"Selected Point"`). | **FAIL (P0)** |
| **TC-14** | Routing API | Live Mappls vs OSRM probe | Foot differs from driving | **CONFIRMED:** Mappls `walking` #1 (`17,599 m`) == Mappls `driving` #1 (`17,597 m`). | **FAIL (P0)** |
| **TC-15** | Weather | Open-Meteo `503` on Hinjawadi | Show `--°C` / unavailable | Renders **`0°C`** in Pune (`qa_r1_hinjawadi_pune_walk.png` & `qa_01`). | **FAIL (P1)** |
| **TC-16** | Weather | Open-Meteo `200` on Wakad/FC/Delhi | Accurate live temp | `29°C`, `30°C`, `19°C` respectively (`qa_r2`, `r4`, `r5`). | **PASS** |
| **TC-17** | Safe Havens | Random Mappls chemist near origin | Honest `"Hours unknown"` | `liveShelterService.ts` sets `unknown`, **BUT** `QuickSafeHavenButton.tsx:134,307` overrides it and stamps **`"24/7 Pharmacy"` + `"VERIFIED"`** on `Vahatosh Medical`, `Shubham Medical`, `Medi Point`, `Sampoorna Arogya`! | **FAIL (P1)** |
| **TC-18** | Police Card | Hinjawadi / Wakad / Pimpri / Delhi | Accurate authority & hours | `NearestPoliceCard.tsx:243` stamps **`"Pune City Police Beat Patrol"`** on **PCMC** stations; line `328` stamps **`"24/7 OPEN"`** even on Delhi administrative office (`Karyalaya Sahayak Aayukt Police`). | **FAIL (P1)** |
| **TC-19** | Havens API | `GET /api/safe-havens` Delhi | Zero Pune leakage | Returns `count: 0`, `level: "none"`, honest `112` message. | **PASS** |
| **TC-20** | Havens API | `GET /api/safe-havens` Pune | Real verified source | Returns 3 seeded rows with marketing copy (`"verifiedBy": "Integrated Multi-Modal Transit Nexus"`). | **PARTIAL (P2)** |
| **TC-21** | Live Alerts | `GET /api/alerts/sachet?state=india` (live) | Real NDMA CAP alerts | **100% BROKEN LIVE:** `sachet.ndma.gov.in/.../rss_india.xml` returns **`text/html;charset=UTF-8` (`41 KB`, zero `<rss>` / `<item>` tags)**! Our mocked unit test missed this completely, so live endpoint always returns `available: false`. | **FAIL (P0)** |
| **TC-22** | Alerts API | `GET /api/alerts/sachet?state=../../etc/passwd` | Reject SSRF | Returns HTTP `400`. | **PASS** |
| **TC-23** | SOS Modal | Open SOS with no GPS / no route | Honest 112 + warnings, Escape works | `tel:112`, manual-send & background-limit warnings are visible (good). **FAIL:** Shows **`"Safe Radar Aura Active"`** (from `emptyRoute`), **3 duplicate `112` buttons**, confusing **`"Damini (1091)"`**, **no DIGIPIN**, **no `181`**, active `"Flag SOS on my live share"` with 0 shares/guardians. (`qa_08_sos_modal.png`). | **FAIL (P1/P3)** |
| **TC-24** | Trusted Contact | No guardians saved | `"No trusted contact"` | `EmergencyAssistCard.tsx:45` literally hardcodes **`"Trusted Contact: Mom"`** while SOS modal says `"No guardians saved yet"`! | **FAIL (P2)** |
| **TC-25** | Localization | Switch language to Hindi (`HI`) | Complete Hindi UI | **Severely half-translated:** Top bar, SOS, Emergency Assist, Location unavailable, Fake Call, Share Location, Police/Shelter cards, `9 pm/10 pm/11 pm`, and Footer all stay English (`qa_09_hindi.png`). | **FAIL (P2)** |
| **TC-26** | Mobile `375×812` | Open loaded route on phone | Route + `A`/`B` + `Start Navigation` visible | **UNUSABLE:** **0% of route visible**, `A`/`B` off-screen, `Start Navigation` invisible, tiny top map strip buried under 3 buttons + zoom, `WIP Constructio...` clipped, footer eats 22% of screen (`qa_10_mobile_375.png`, `qa_live_r1c_mobile_375_route.png`). No horizontal overflow (`375/375`) is the only win. | **FAIL (P0)** |
| **TC-27** | Desktop Overlap | `1440×900` with route loaded | Clean non-overlapping controls | **`Start Navigation` directly covers `Full Route` button** on **5 out of 5** route screenshots (`qa_live_r1`–`r5`). | **FAIL (P1)** |
| **TC-28** | Legal Modals | Privacy, Terms, Contact, About | Open + Escape closes | All 4 open and close on `Escape` cleanly (`qa_results.json`). | **PASS** |
| **TC-29** | Auth & Reports | `POST /api/reports` & `GET /api/feedback/summary` | Clear setup / honest errors | Both return **`503 Accounts are not set up on this server yet.`** — entire reporting, civic admin, and feedback stack is dead out-of-the-box locally. | **PARTIAL (P2)** |
| **TC-30** | Disabled APIs | `analyze-hazard-risk`, `footfall/live`, `dark-spots` | Honest 501 / unavailable | `501`, `data_available: false`, `count: 0` (good). **Minor bug:** `POST /api/scada/grievance` returns `422` (validates body before `501`). | **PASS (P3 minor)** |
| **TC-31** | Security Inputs | OOB lat/lon, `NaN`, SQLi `type`, invalid rating `99` | Strict `422` / safe parameterized query | All rejected cleanly (`422` or safe `0` rows). `valhalla` properly returns `503`. | **PASS** |
| **TC-32** | Accessibility | DOM a11y scan | `h1`, semantic buttons, `alt` | **`h1_count: 0`**, **16 `<img>` missing `alt`** (Leaflet tiles), `LocationSearchBox.tsx:356,433` uses `<div role="button">` with nested `<button>`s, layer toggles use `<div onClick>`. | **FAIL (P2)** |
| **TC-33** | Construction Noise | Wakad/Hinjawadi/Delhi maps | Relevant hazards only | Overpass `construction` tags spam **10–25 orange `🚧` icons** across the map and generate `"WIP Construction: Unnamed road"` alert banners. | **FAIL (P2)** |
| **TC-34** | Search Efficiency | Type `"Hinjawadi"` / `"Wakad"` | Single clean search | Fires Mappls autosuggest with India center `22.5937,78.9629`, **plus 2 extra Photon queries** (including Hangawadi, Karnataka!). | **FAIL (P2)** |
| **TC-35** | Footer Honesty | Any page before routing | Accurate version & state | Hardcodes `"National Safe Corridor"` (even with no route) and `"v1.2.0-prod"` (backend reports `1.3.0`). | **FAIL (P3)** |

---

## 3. Screenshots Captured (Evidence)

- Initial desktop (`0°C`, `"Mom"`, consent covering OSM, non-SoI borders): [qa_01_desktop_initial.png](file:///C:/Users/DHRUV/.gemini/antigravity/brain/cb62d706-b3c5-487f-a12b-12b4bf7320b0/qa_01_desktop_initial.png)
- SOS modal (`"Safe Radar Aura Active"`, 3× `112`, `"Damini (1091)"`, no DIGIPIN/`181`): [qa_08_sos_modal.png](file:///C:/Users/DHRUV/.gemini/antigravity/brain/cb62d706-b3c5-487f-a12b-12b4bf7320b0/qa_08_sos_modal.png)
- **Dead Night Map (`API KEY REQUIRED`) + half-translated Hindi:** [qa_09_hindi.png](file:///C:/Users/DHRUV/.gemini/antigravity/brain/cb62d706-b3c5-487f-a12b-12b4bf7320b0/qa_09_hindi.png)
- Mobile `375×812` initial (consent covers 30%, map crushed): [qa_10_mobile_375.png](file:///C:/Users/DHRUV/.gemini/antigravity/brain/cb62d706-b3c5-487f-a12b-12b4bf7320b0/qa_10_mobile_375.png)
- Hinjawadi → Pune Station (Walk, 6 SVG paths, half-orange, overlapping `Start Navigation`): [qa_live_r1_hinjawadi_walk.png](file:///C:/Users/DHRUV/.gemini/antigravity/brain/cb62d706-b3c5-487f-a12b-12b4bf7320b0/qa_live_r1_hinjawadi_walk.png)
- Hinjawadi → Pune Station (2W, 7 SVG paths, 4 stacked badges, overlapping `Start Navigation`): [qa_live_r1b_hinjawadi_2w.png](file:///C:/Users/DHRUV/.gemini/antigravity/brain/cb62d706-b3c5-487f-a12b-12b4bf7320b0/qa_live_r1b_hinjawadi_2w.png)
- **Mobile `375×812` with live route (route completely invisible):** [qa_live_r1c_mobile_375_route.png](file:///C:/Users/DHRUV/.gemini/antigravity/brain/cb62d706-b3c5-487f-a12b-12b4bf7320b0/qa_live_r1c_mobile_375_route.png)
- Wakad → Shivajinagar (Walk, 4 km orange highway stripe, 25 `🚧` icons): [qa_live_r2_wakad_walk.png](file:///C:/Users/DHRUV/.gemini/antigravity/brain/cb62d706-b3c5-487f-a12b-12b4bf7320b0/qa_live_r2_wakad_walk.png)
- Pimpri → Akurdi (Walk, **10 SVG paths**, `92%` vs `0 shelters / 4593 m`): [qa_live_r3_pimpri_walk.png](file:///C:/Users/DHRUV/.gemini/antigravity/brain/cb62d706-b3c5-487f-a12b-12b4bf7320b0/qa_live_r3_pimpri_walk.png)
- FC Road → JM Road (Walk, 70% orange line, `foot=no` Mappls rejections): [qa_live_r4_fc_jm_walk.png](file:///C:/Users/DHRUV/.gemini/antigravity/brain/cb62d706-b3c5-487f-a12b-12b4bf7320b0/qa_live_r4_fc_jm_walk.png)
- Delhi CP → India Gate (**routed to Central Secretariat instead!**): [qa_live_r5_delhi_walk.png](file:///C:/Users/DHRUV/.gemini/antigravity/brain/cb62d706-b3c5-487f-a12b-12b4bf7320b0/qa_live_r5_delhi_walk.png)

Raw telemetry JSON:
- `qa_results.json` & `qa_routes_live.json` in `C:\Users\DHRUV\.gemini\antigravity\brain\cb62d706-b3c5-487f-a12b-12b4bf7320b0\scratch\`

---

## 4. What To Fix First (Merciless Priority Order)

1. **Kill the dead Night Map (`src/config/mapTiles.ts`)**: Remove CARTO (`basemaps.cartocdn.com`) from primary/fallback — use CSS-darkened OSM (or a real licensed tile key via `VITE_TILE_URL`) so Night Map never shows `"API KEY REQUIRED"`.
2. **Stop drawing giant orange `segments[0]` + duplicate dashed polylines (`src/App.tsx:608-619`, `src/components/Map/MapCockpit.tsx`)**: Set `selectedEdgeId` to `null` by default (only highlight when the user hovers/clicks a segment!). Deduplicate `alternativeRoutes` by `isSameCorridor()` so only genuinely distinct roads are drawn underneath — max 2–3 crisp lines, never 6–10 overlapping paths!
3. **Fix routing hygiene (`src/engine/routing/routeHelpers.ts`, `routeOrchestrator.ts`)**: Drop `PUNE_SAFE_HAVENS` fallback outside Pune; stop probing Mappls for `pedestrian` waypoints; tighten `validateWaypointRoute` to catch circular loops and >60 m U-turns; fix `POST /api/routes/calculate` so it never returns a 1,554 km `"Candidate Safe Corridor"` with `safety_score: 13`.
4. **Fix mobile `375×812` & desktop `Start Navigation` overlap**: Make desktop `Start Navigation` dock cleanly above or right of the layer pill bar; on mobile `<=768 px`, give the map >=50% height (collapsible bottom sheet!) with compact icon-only controls so the actual route + `A`/`B` + `Start Navigation` are visible.
5. **Fix `api/sachet_alerts.py` against real live `sachet.ndma.gov.in`**: Switch to the actual machine-readable CAP JSON/XML endpoint (not the XSLT HTML page) and add a live integration check (or contract fixture captured from the real server!).
6. **Kill every remaining lie in the UI**:
   - `NocturnalWeatherCard.tsx`: render `--°C` instead of `0°C` when unavailable.
   - `App.tsx:585`: rename `emptyRoute` (`"No route selected"`, `safetyScore: null`, `hasSafetyScore: false`) so SOS never prints `"Safe Radar Aura Active"`.
   - `QuickSafeHavenButton.tsx:134,307`: stop stamping `"24/7 Pharmacy"` & `"VERIFIED"` when `hoursConfidence === 'unknown'`.
   - `NearestPoliceCard.tsx:243,328`: stop stamping `"Pune City Police Beat Patrol"` on PCMC stations and `"24/7 OPEN"` on admin offices.
   - `EmergencyAssistCard.tsx:45`: remove hardcoded `"Mom"` fallback -> `"None added"`.
   - `Footer.tsx:25,117`: remove `"National Safe Corridor"` when no route exists and sync version to `1.3.0`.
   - Wire `digipin.ts` + `indiaHelplines.ts` (`181`, `1091`) into SOS modal and move `ConsentBanner` so it never hides `© OpenStreetMap` attribution.
