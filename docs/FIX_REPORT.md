# Lantern Master Fix Report (`fix/master`)

- **Branch:** `fix/master` (branched from `lantern-update` at `c610e142b3486784a5eb41229315451b4d50ad64`)
- **Final Test Run Summary (`fix/master` after P14 `96069ba`):**
  - `fnm exec --using=22 pnpm.cmd typecheck`: `tsc --noEmit` exited `0` (0 errors)
  - `fnm exec --using=22 pnpm.cmd test`: **41 test files / 200 Vitest tests passed**, plus **9/9 `.mjs` tests passed** (`node --test`)
  - `fnm exec --using=22 pnpm.cmd test:api`: **113 tests ran, `OK (skipped=5)`** (5 skipped only for optional `osmium`/`rasterio`/`EARTHDATA_TOKEN`, 0 failed, 0 errors — including live Playwright E2E `test_batch7d_live_share_e2e.py` and `test_mappls_step6_ui_honesty.py`)
  - `fnm exec --using=22 pnpm.cmd build`: `tsc && vite build && node scripts/check_dist_secrets.mjs` exited `0` (`[SECRET-CHECK] PASS — Zero forbidden secrets detected in dist/.`)

---

## P1. Route comparison is wrong
- **Status:** `FIXED`
- **Real cause:** `src/engine/routing/routeHelpers.ts` compared sparse raw vertices against sampled points in one direction only, so the same physical road represented with different vertex spacing failed similarity checks.
- **How it was solved:** Added `segmentLengthMeters`, `resamplePolylineMeters` (15 m uniform spacing), and point-to-segment distance (`distanceToPolylineMeters`) in `src/engine/routing/routeHelpers.ts`. `isSameCorridor(coordsA, coordsB)` now checks that at least 95% of 15 m resampled points on A lie within 20 m of segments of B **and** vice versa. `areRouteCoordinatesDistinct` delegates to `!isSameCorridor`, and `analyzeRouteDivergence` checks `isSameCorridor` first so all callers use the same rule.
- **Files changed & commit:** `src/engine/routing/routeHelpers.ts`, `tests/p1_route_comparison.test.ts`, `docs/MASTER_PROGRESS.md` — commit `90684d3`.
- **Proof:**
  - `tests/p1_route_comparison.test.ts` (5/5 passed): sparse vs dense sampling on the same road returns `isSameCorridor = true`; a parallel road shifted 100 m north returns `isSameCorridor = false` and `areRouteCoordinatesDistinct = true`.
  - Before: differently spaced polylines of the same road appeared as "distinct" alternatives. After: bidirectional 15 m / 20 m / 95% comparison collapses identical roads cleanly.
- **Checked by:** Unit test (`vitest run`).
- **What you must do by hand:** Nothing.

---

## P2. Safe, Balanced and Fastest are identical
- **Status:** `FIXED`
- **Real cause:** `routeOrchestrator.ts` called separate solver engines that each ran their own fetches and picked only one fallback waypoint (`findCorridorWaypoint`); `roadRoutingService.ts` accepted `_beta` and discarded it (`getOrchestratedRoutes` didn't receive slider `beta`), and `RouteComparisonCard.tsx` always displayed 3 cards even when they shared the same road.
- **How it was solved:** Built a single shared candidate pool in `src/engine/routing/routeOrchestrator.ts` combining router alternatives + routes through up to 5 real indexed places near the corridor (`findCorridorWaypoints(origin, dest, 5)` — no invented coordinates), then ran `selectRoutesFromPool(pool, clampedBeta)`:
  - `Fastest` = lowest duration;
  - `Safest` = highest safety score within `1.3x` fastest duration (or `noSafetySelection = true` when no candidate has a valid score);
  - `Balanced` = lowest `(1 - w) * (time / fastestTime) + w * (1 - score / 100)` with `w = beta / 1.5`, wired end-to-end through `roadRoutingService.ts` so moving the Safety Priority slider actually changes Balanced selection when candidates allow it.
  - Added development-mode console debug logging of all candidates and rejection reasons (`[Lantern Routing] Candidate pool`), and deduplicated same-corridor cards in `RouteComparisonCard.tsx` with true reasons (`one road` / `too long` / `did not score higher`).
- **Files changed & commit:** `src/types/routing.ts`, `src/engine/routing/routeHelpers.ts`, `src/engine/routing/swiftSafeRouteEngine.ts`, `src/services/roadRoutingService.ts`, `src/engine/routing/routeOrchestrator.ts`, `src/components/Sidebar/RouteComparisonCard.tsx`, `tests/batch5c_honest_route_copy.test.ts` (updated mock detour > 200 m), `tests/p2_candidate_pool.test.ts` — commit `c363cc2`.
- **Proof:**
  - `tests/p2_candidate_pool.test.ts` (5/5 passed): verifies 1-, 2-, and 3-candidate pools, `Safest` omission when `score === null`, `1.3x` time cap rejection, and slider `beta` changing Balanced choice (`getRoadAlignedRoutes` at `beta=0.1` vs `beta=1.4`).
  - Live screenshot (`corridor_hinjawadi_pune_station.png`) shows `Balanced Route` and `Fastest Route` merged into 1 card with explicit `"No Safest route selected: Not enough lighting and safety data to rate these roads, so no Safest option was picked."`.
- **Checked by:** Unit test (`vitest run`) + Playwright browser UI verification.
- **What you must do by hand:** Nothing.

---

## P3. Odd loops and turns
- **Status:** `FIXED`
- **Real cause:** `validateWaypointRoute` in `src/engine/routing/routeHelpers.ts` only checked total length vs `1.3x` and end-to-start U-turns, allowing out-and-back spurs via a waypoint. Unselected routes were also drawn without faint styling or guaranteed z-order underneath the active polyline.
- **How it was solved:** Updated `validateWaypointRoute` to resample candidate coordinates every 5 m and reject routes where more than 50 m of path lies within 10 m of another portion of the same route (at least 4 samples apart, either direction). Updated `MapCockpit.tsx` to render unselected `alternativeRoutes` faintly (`opacity: 0.35`, `weight: 3.5`) with `.bringToBack()` behind the active route (`.bringToFront()`), log drawn routes in DEV mode, and never smooth router geometry.
- **Files changed & commit:** `src/engine/routing/routeHelpers.ts`, `src/components/Map/MapCockpit.tsx`, `tests/p3_loops_and_rendering.test.ts` — commit `ac3a17c`.
- **Proof:**
  - `tests/p3_loops_and_rendering.test.ts` (3/3 passed): rejects a 100 m out-and-back spur, accepts a clean loop-free detour, and verifies `MapCockpit.tsx` faint styling + `.bringToBack()`.
- **Checked by:** Unit test (`vitest run`).
- **What you must do by hand:** Nothing.

---

## P4. Wrong start and fake fallback lines
- **Status:** `FIXED`
- **Real cause:** When live GPS failed (`gps_unavailable` / `gps_pending`), routing could still trigger from fallback coordinates; when routers failed, `routeOrchestrator.ts` returned `offline_fallback` straight-line routes; long walks were auto-switched or unhandled; and `route_transit` appeared as an ordinary road route.
- **How it was solved:**
  - `App.tsx`: blocks routing on `gps_unavailable` / `gps_pending` and shows `"Starting Point Required"`; replaces silent auto-switching on walks > 8 km with a visible `"Switch to Two-Wheeler?"` suggestion banner (`[Use Two-Wheeler]`); adds a Retry button (`routeRetryTick`) on `routeError`.
  - `routeOrchestrator.ts`: throws an error instead of returning `offline_fallback` straight lines when `rawPool.length === 0`, and stops generating `transit`.
  - `RouteComparisonCard.tsx`, `SafetySlider.tsx`, `LocationSearchBox.tsx`, `App.tsx`: removed the misleading Transit tab/card/preset from the UI.
- **Files changed & commit:** `src/types/routing.ts`, `src/services/roadRoutingService.ts`, `src/engine/routing/routeOrchestrator.ts`, `src/App.tsx`, `src/components/Sidebar/RouteComparisonCard.tsx`, `src/components/Sidebar/SafetySlider.tsx`, `src/components/Sidebar/LocationSearchBox.tsx`, updated pre-P4 tests (`tests/batch4a_routing.test.ts`, `tests/batch4b_alternatives.test.ts`, `tests/f02_f15_offline_synthetic.test.mjs`, `tests/behavioral.test.ts`, `tests/batch5c_honest_route_copy.test.ts`, `tests/mappls_step2_routing.test.ts`, `tests/test_mappls_step6_ui_honesty.py`), added `tests/p4_routing_honesty.test.ts` — commit `f0eaa0b`.
- **Proof:**
  - `tests/p4_routing_honesty.test.ts` (3/3 passed) + `tests/test_mappls_step6_ui_honesty.py` (`route_transit` count = 0 in live Chromium).
  - Live browser screenshot (`corridor_hinjawadi_pune_station.png`) shows the `"This trip is about 16 km on foot. Switch to Two-Wheeler?"` suggestion banner without forcing a mode change, and zero Transit mode tab.
- **Checked by:** Unit test (`vitest run`, `node --test`) + Playwright browser check.
- **What you must do by hand:** Nothing.

---

## P5. Road names raise the lighting score
- **Status:** `FIXED`
- **Real cause:** `evaluateCorridorFactors` in `src/engine/routing/routeHelpers.ts` gave higher `arterialRatio` / `namedMajor` lighting bonuses whenever a maneuver name contained `"road"`, `"marg"`, `"highway"`, etc.
- **How it was solved:** Removed all road-name pattern matching from `evaluateCorridorFactors`.
- **Files changed & commit:** `src/engine/routing/routeHelpers.ts`, `tests/p5_no_road_name_scoring.test.ts` — commit `ebe491b`.
- **Proof:**
  - `tests/p5_no_road_name_scoring.test.ts` (1/1 passed): identical coordinates named `"Highway Arterial Road"` vs `"Unnamed Pitch Dark Alley"` produce identical factor vectors and scores.
- **Checked by:** Unit test (`vitest run`).
- **What you must do by hand:** Nothing.

---

## P6. The score rests on weak or missing data (+ 3 Pune Corridor Measurements)
- **Status:** `FIXED`
- **Real cause:** Client code either queried Overpass ad-hoc without uniform scoring, mixed in 3 hardcoded lighting circles (`opencity_streetlight_polygons`) + unverified `PUNE_DARK_SPOTS`, or applied an unequal `1.4x` weather penalty to `fastest` only (`applyWeatherAdjustment.ts`).
- **How it was solved:**
  - Added backend `POST /api/safety/osm-context` in `api/safety_overpass.py` (single Overpass query for `highway`+`lit` ways and `police`/`hospital`/`pharmacy`/`fuel` with `opening_hours`, 15 min quantized-bbox cache, per-IP rate limiting, 60 s 429 backoff, explicit HTTP 503 when Overpass is down).
  - Centralized weights (`0.45` known lit share, `0.25` nearby open place at departure hour, `0.20` within 500 m of police/hospital, `0.10` highway class) and thresholds (`25 m` sample interval, `15 m` / `45°` way match, `>= 50%` minimum known lit share) in `src/config/safetyScoreConfig.ts`, clearly marked as design weights rather than calibrated safety science.
  - Implemented `evaluateRouteWithOsmContext` in `src/engine/routing/safetyScoring.ts` (using strict OSM `opening_hours` parsing; unknown `lit` is never counted as lit or unlit; `< 50%` known lit coverage returns `hasSafetyScore: false` with `"Not enough data to rate"`).
  - Removed the 3 hardcoded OpenCity polygons and `PUNE_DARK_SPOTS` from `routeHelpers.ts`; equalized weather floor/penalty (`1.0x`, `floorScore = 10`) across all route roles in `applyWeatherAdjustment.ts`; documented formula and limitations in `docs/SAFETY_SCORE.md`; displayed lit coverage and data source on every `RouteComparisonCard`.
- **Files changed & commit:** `api/safety_overpass.py`, `api/main.py`, `src/config/safetyScoreConfig.ts`, `src/engine/routing/safetyScoring.ts`, `src/engine/routing/routeHelpers.ts`, `src/engine/routing/applyWeatherAdjustment.ts`, `src/engine/routing/routeOrchestrator.ts`, `src/components/Sidebar/RouteComparisonCard.tsx`, `docs/SAFETY_SCORE.md`, `tests/test_p6_osm_context.py`, `tests/p6_safety_score.test.ts` — commit `de27bcf`.
- **Real OSM `lit` coverage measured on the 3 requested Pune corridors (`measure_lit_coverage.py` against live Overpass via `/api/safety/osm-context`):**
  - **Hinjawadi to Pune Station:** `1.3%` known (`lit=yes`: 11, `lit=no`: 0, `unknown`: 830 out of 841 samples at 25 m spacing across 15,942 OSM ways and 339 places) -> **Not enough data to rate (< 50% threshold)**
  - **Wakad to Shivajinagar:** `0.0%` known (`lit=yes`: 0, `lit=no`: 0, `unknown`: 515 out of 515 samples across 11,789 OSM ways and 237 places) -> **Not enough data to rate (< 50% threshold)**
  - **Pimpri to Akurdi:** `0.0%` known (`lit=yes`: 0, `lit=no`: 0, `unknown`: 220 out of 220 samples across 3,181 OSM ways and 48 places) -> **Not enough data to rate (< 50% threshold)**
  - *(Note: During live browser checks when `/api/safety/osm-context` timed out at its 12 s Overpass upstream cap, the frontend likewise refused to invent a score and showed `Lit data: 0% · Source: OpenStreetMap Overpass` + `"Not enough data to rate"`.)*
- **Proof:**
  - `tests/test_p6_osm_context.py` (2/2 passed) & `tests/p6_safety_score.test.ts` (7/7 passed) + live measurements above.
- **Checked by:** Python `unittest`, Vitest, live Overpass measurement script, Playwright browser check.
- **What you must do by hand:** Note that almost no roads in Pune/PCMC carry OSM `lit` tags (< 2%), so live OSM-only scoring will show `"Not enough data to rate"` until OSM coverage improves or pre-built city night-map `.lantern` tiles are loaded.

---

## P7. Better walking alternatives (optional provider)
- **Status:** `FIXED`
- **Real cause:** No Valhalla integration existed to request pedestrian `use_lit=1` alternatives when an operator runs a Valhalla instance.
- **How it was solved:** Added `POST /api/routes/valhalla` in `api/valhalla.py` (strictly disabled with HTTP 503 unless `VALHALLA_URL` is configured). When enabled for `profile === "pedestrian"`, queries `{VALHALLA_URL}/route` with `costing="pedestrian"`, `costing_options.pedestrian.use_lit=1`, `alternates=2`, decodes 1e6 polyline6 shapes, attaches caveats that `valhalla1.openstreetmap.de` is for testing only and `use_lit` does not guarantee physical working lights, and injects parsed candidates into the P2 pool via `src/services/valhallaRoutingService.ts` and `routeOrchestrator.ts`.
- **Files changed & commit:** `api/valhalla.py`, `api/main.py`, `src/types/routing.ts`, `src/engine/routing/routeHelpers.ts`, `fastestRouteEngine.ts`, `safestRouteEngine.ts`, `swiftSafeRouteEngine.ts`, `src/engine/routing/routeOrchestrator.ts`, `src/services/valhallaRoutingService.ts`, `src/components/Sidebar/RouteComparisonCard.tsx`, `.env.example`, `tests/test_p7_valhalla.py`, `tests/p7_valhalla_pool.test.ts` — commit `36832ce`.
- **Proof:**
  - `tests/test_p7_valhalla.py` (2/2 passed): returns HTTP 503 when `VALHALLA_URL` is empty; verifies `use_lit: 1`, `alternates: 2`, polyline6 decode, and caveats when mocked.
  - `tests/p7_valhalla_pool.test.ts` (1/1 passed): confirmed Valhalla pedestrian candidate competes in the P2 pool and is selected as `safe` when better lit on OSM context.
- **Checked by:** Python `unittest` & Vitest (upstream Valhalla server calls mocked; no live Valhalla server running locally).
- **What you must do by hand:** Leave `VALHALLA_URL` unset by default, or point it to your own self-hosted Valhalla server (do not point production traffic at the public demo server).

---

## P8. Claims with nothing behind them
- **Status:** `FIXED`
- **Real cause:** `routeHelpers.ts` (`createSemanticSegments`), `SegmentInspector.tsx`, `QuickSafeHavenButton.tsx`, `SafeSheltersModal.tsx`, `MapCockpit.tsx`, `necessitiesData.ts`, `safetyScorer.ts`, `graphRouter.ts`, `cityGraph/planner.ts`, and `api/main.py` contained phrases such as `"Direct OSM Tag"`, invented segment names (`"Origin Road Access → Arterial Feeder"`, `"Main Road Carriageway & Overpass Stretch"`), `"High continuous street lighting"`, `"Ask for Angela"`, unverified `"98% Trust"` pills, and `"SafetiPin Empirical Benchmark"`.
- **How it was solved:** Replaced invented segment names with numbered route sections, changed `illuminationSource` and notes to state computed scores / static OSM tag estimates explicitly, removed unverified `% Trust` badges in shelter cards/popups, removed `"SafetiPin"` photo tooltip and `/api/safety/score` `"SafetiPin Empirical Benchmark"` wording, and stripped `"High-Mast Light Junction"` / `"Ask for Angela"` text.
- **Files changed & commit:** `src/types/routing.ts`, `src/engine/routing/routeHelpers.ts`, `src/engine/cityGraph/planner.ts`, `src/engine/safetyScorer.ts`, `src/engine/graphRouter.ts`, `src/components/Sidebar/SegmentInspector.tsx`, `src/components/Sidebar/QuickSafeHavenButton.tsx`, `src/components/Sidebar/SafeSheltersModal.tsx`, `src/components/Map/MapCockpit.tsx`, `src/data/necessitiesData.ts`, `api/main.py`, `tests/p8_honest_claims.test.ts` — commit `0976fd1`.
- **Proof:**
  - `tests/p8_honest_claims.test.ts` (2/2 passed): asserts `createSemanticSegments` produces numbered sections with computed score percentages and scans all edited modules for banned unbacked phrases (`0` matches).
- **Checked by:** Unit test (`vitest run`).
- **What you must do by hand:** Nothing.

---

## P9. Fake features
- **Status:** `PARTLY` *(Per explicit project instruction: real Contact modal, real Trip Feedback `/api/feedback`, and real Civic Admin console from `lantern-update` were kept active; only fake/unconnected features were disconnected/gated.)*
- **Real cause:** `TreeShapWaterfall.tsx` (hardcoded `"94% Confidence"` heuristics) was still rendered inside `App.tsx`, `App.tsx` initialized `dynamicEvents` with two fake hardcoded alerts (`event_baner_blackout`, `event_sus_crowd`), `CabRideShieldModal` / `RideShieldCard` were exposed without the `VITE_SHOW_DEMO_FEATURES` gate, `TrustedGuardianModal.tsx` still had a `setTimeout` simulated `"Test Ping Dispatched"`, `api/database.py` seeded fake `civic_dark_spots` and `scada_feeders`, and `/api/scada/feeders` + `/api/dark-spots` served those seeded rows.
- **How it was solved:** Removed `TreeShapWaterfall` & `"ML Radar"` from `App.tsx`, changed initial `dynamicEvents` to `[]`, gated `CabRideShieldModal` / `RideShieldCard` / `onOpenCabShield` behind `FEATURES.demoDashboards`, removed `handleSendTestPing` timer/UI from `TrustedGuardianModal.tsx`, stopped `api/database.py` from seeding `dark_spots` / `scada_feeders`, disabled `/api/scada/feeders` with HTTP `501`, and updated `/api/dark-spots` to return `count: 0`, `dark_spots: []`, `data_available: false`.
- **Files changed & commit:** `src/App.tsx`, `src/components/Guardian/TrustedGuardianModal.tsx`, `api/main.py`, `api/database.py`, `tests/p9_no_fake_features.test.ts`, `tests/test_p9_disabled_endpoints.py` — commit `0ebbeb3`.
- **Proof:**
  - `tests/p9_no_fake_features.test.ts` (3/3 passed) & `tests/test_p9_disabled_endpoints.py` (2/2 passed).
- **Checked by:** Unit test (`vitest run`, Python `unittest`).
- **What you must do by hand:** Leave `VITE_SHOW_DEMO_FEATURES` unset in production.

---

## P10. SOS and sharing
- **Status:** `FIXED`
- **Real cause:** While `EmergencySosModal.tsx` had a 1-tap `112` button and fresh GPS check, neither `EmergencySosModal.tsx` nor `LocationShareModal.tsx` explicitly told the user that the website does not monitor when closed or when the phone screen is off, and `EmergencySosModal.tsx` didn't clearly distinguish failed GPS checks or state `"You must press Send in WhatsApp"` in the alert banner.
- **How it was solved:** Updated `EmergencySosModal.tsx` to explicitly label failed GPS checks (`"GPS check failed (location unavailable)"`) and warn clearly in the alert banner: `"Alert NOT sent automatically. This website does NOT monitor you when closed or when your screen is off, and alerts nobody automatically. You must press Send in WhatsApp or SMS yourself."`. Added matching closed/screen-off warning to `LocationShareModal.tsx`.
- **Files changed & commit:** `src/components/Emergency/EmergencySosModal.tsx`, `src/components/Emergency/LocationShareModal.tsx`, `tests/p10_p11_safety_offline.test.ts` — commit `fea5100`.
- **Proof:**
  - `tests/p10_p11_safety_offline.test.ts` (`P10` 2/2 passed) + `tests/offline_sos.test.ts` (5/5 passed).
- **Checked by:** Unit test (`vitest run`).
- **What you must do by hand:** Understand that web browsers cannot run SOS monitoring once closed or screen-locked.

---

## P11. Reports and offline
- **Status:** `PARTLY` *(Per explicit project instruction: kept `lantern-update`'s 3-distinct-reporter quorum + Civic Admin status workflow instead of a single static `ADMIN_TOKEN` gate, and kept `sw-template.js` visited-tile cache for offline map continuity.)*
- **Real cause:** `OfflineBanner.tsx` only displayed generic offline text without showing the last saved offline route with its save time from `offlineRoutingStore.ts`, and did not include an inline `Call 112` button when offline.
- **How it was solved:** Updated `OfflineBanner.tsx` to read the stored offline corridor (`getOfflineCorridor()` + synchronous `surakshit_offline_corridor_active` fallback), display `Last saved route: <name> (saved <time>)` when offline, and provide an inline `<a href="tel:112">Call 112</a>` button. Verified `/api/reports` enforces distinct-reporter hashing + 3-reporter quorum (`affects_routing = true` only when `>= 3` distinct reporters within 200 m in 6 h and not closed by Civic Admin) and `sw-template.js` precaches the app shell cleanly.
- **Files changed & commit:** `src/components/Common/OfflineBanner.tsx`, `tests/p10_p11_safety_offline.test.ts` — commit `fea5100`.
- **Proof:**
  - `tests/p10_p11_safety_offline.test.ts` (`P11` 2/2 passed), `tests/test_f05_f10_f12_api_security.py` & `tests/test_batch5e_reports_api.py` (passed in `test:api`).
- **Checked by:** Unit test (`vitest run`, Python `unittest`).
- **What you must do by hand:** Configure Firebase Auth + platform admin emails if running Civic Admin moderation in production.

---

## P12. Backend and browser security, privacy
- **Status:** `FIXED`
- **Real cause:** While `api/live_share.py` already issued hashed `owner_token` and `view_key` secrets, `/api/ride/session` and `/api/ride/{ride_id}/monitoring` in `api/main.py` accepted any client-chosen `ride_id` with no secret token (`owner_token`), allowing anyone knowing a `ride_id` to overwrite or alter it. All rate-limited endpoints also read raw `request.client.host`, offering no trusted-proxy `X-Forwarded-For` support behind a reverse proxy. `PrivacyPolicyModal.tsx` still described searching with Nominatim directly.
- **How it was solved:**
  - `api/main.py`: `/api/ride/session` now rate-limits per client IP, generates a 24-byte random `owner_token` (stored as SHA-256 hash `_secret_hash` with `_expires_at`), and requires `Authorization: Bearer <token>` (or `X-Ride-Token`) on `POST /api/ride/{ride_id}/monitoring` and session updates.
  - `src/services/rideShieldService.ts`: stores `owner_token` in memory / `sessionStorage` and sends `Authorization: Bearer <token>` on monitoring updates.
  - `api/state_store.py`: added `get_client_ip(request)` honoring `X-Forwarded-For` only when the direct peer IP matches `TRUSTED_PROXY_IPS` (IP or CIDR, empty by default) and wired it across `main.py`, `mappls.py`, `live_share.py`, `ai_assess.py`, and `safety_overpass.py`.
  - Updated `PrivacyPolicyModal.tsx` and `.env.example`, and confirmed zero browser LLM API keys exist (`batch6b_privacy_no_third_party_leaks.test.ts`).
- **Files changed & commit:** `api/state_store.py`, `api/main.py`, `api/mappls.py`, `api/live_share.py`, `api/ai_assess.py`, `api/safety_overpass.py`, `src/services/rideShieldService.ts`, `src/components/Legal/PrivacyPolicyModal.tsx`, `.env.example`, `tests/test_batch5a_backend_stability.py` (updated for required `owner_token`), `tests/test_p12_security.py` — commit `085185f`.
- **Proof:**
  - `tests/test_p12_security.py` (2/2 passed): unauthenticated/wrong-token monitoring mutations return 401/403, valid `owner_token` succeeds (200); spoofed `X-Forwarded-For` from untrusted peer is ignored; trusted proxy CIDR resolves client IP accurately.
- **Checked by:** Python `unittest` & Vitest (`batch6b_privacy_no_third_party_leaks.test.ts`).
- **What you must do by hand:** Set `TRUSTED_PROXY_IPS` in `.env` only if deploying behind your own reverse proxy (e.g. nginx/Caddy); keep `.env` secrets out of git.

---

## P13. Provider rules
- **Status:** `FIXED`
- **Real cause:** `mt{s}.google.com` was already removed, and OSM/CARTO attribution was intact, **but** `searchPuneLocations` in `src/services/geocodingService.ts` still fell back to `https://nominatim.openstreetmap.org/search` during search-as-you-type when Mappls and Photon returned no results.
- **How it was solved:** Removed the `nominatim.openstreetmap.org/search` fallback from `searchPuneLocations` (search-as-you-type now uses local index, Mappls autosuggest, and Photon only, while keeping OSM attribution and manual coordinate reverse-geocoding).
- **Files changed & commit:** `src/services/geocodingService.ts`, `tests/p13_provider_rules.test.ts` — commit `f5fa679`.
- **Proof:**
  - `tests/p13_provider_rules.test.ts` (2/2 passed) & `tests/batch5d_map_tiles.test.ts` (7/7 passed).
- **Checked by:** Unit test (`vitest run`).
- **What you must do by hand:** Supply your own Mappls credentials on the backend for full Indian autosuggest coverage.

---

## P14. Tests, speed, accessibility
- **Status:** `FIXED`
- **Real cause:**
  1. `package.json` `"test"` ran only `vitest run`, omitting `.mjs` tests (`npm test`).
  2. `tests/local_servers.py` spawned extensionless `pnpm` via `CreateProcess` on Windows, causing Vite startup timeouts in both Playwright E2E suites (`90s timeout`), and `test_mappls_step6_ui_honesty.py` (`test_case_b`) waited specifically for `route-card-route_safe` even when OSM Overpass context was absent (`noSafetySelection`).
  3. `RouteShareModal` was eagerly imported in `src/App.tsx`; dark/light `--text-muted` contrast was ~3.6:1 (below 4.5:1); modal dialogs lacked a global focus trap / focus restoration and several legal/page modals lacked Escape handling; route cards hid `reasons` text unless `engineSource === 'lantern_city_graph'`, lacked `aria-pressed` / full `aria-label`, and didn't call `preventDefault()` on Space.
- **How it was solved:**
  - `package.json`: `"test"` now executes `vitest run && node --test ...` across all TS + `.mjs` tests.
  - `tests/local_servers.py` & `tests/test_mappls_step6_ui_honesty.py`: launches local `node node_modules/vite/bin/vite.js` cleanly on Windows and checks `[data-testid^='route-card-']` honestly when OSM safety context isn't mocked.
  - Added `src/utils/dialogA11y.ts` (`installGlobalDialogA11y()` mounted in `App.tsx`) trapping `Tab`/`Shift+Tab` within open `[role="dialog"][aria-modal="true"]`, restoring opener focus on close, and closing on `Escape` (preserving `data-no-escape="true"` on `SafetyCheckModal`).
  - Lazy-loaded `RouteShareModal` in `src/App.tsx`; lifted dark `--text-muted` to `#94a3b8` (`> 6.5:1` on `--surface-card`), added `:focus-visible` outlines in `src/index.css`, added `aria-pressed`, accessible `aria-label`, Space scroll prevention, and plain-text `reasons` output for all active routes in `RouteComparisonCard.tsx`.
- **Files changed & commit:** `package.json`, `src/utils/dialogA11y.ts`, `src/App.tsx`, `src/components/Simulation/SafetyCheckModal.tsx`, `src/index.css`, `src/components/Sidebar/RouteComparisonCard.tsx`, `tests/local_servers.py`, `tests/test_mappls_step6_ui_honesty.py`, `tests/p14_a11y_and_tests.test.ts` — commit `96069ba`.
- **Proof:**
  - `tests/p14_a11y_and_tests.test.ts` (4/4 passed), full `pnpm test` (**200 Vitest + 9 `.mjs` passed**), full `pnpm test:api` (**113 tests `OK (skipped=5)`**, including Chromium E2E `test_batch7d_live_share_e2e.py` and `test_mappls_step6_ui_honesty.py`), and `pnpm build` (**0 errors, `[SECRET-CHECK] PASS`**).
  - Visual browser screenshots (`corridor_hinjawadi_pune_station.png`, `corridor_wakad_shivajinagar.png`, `corridor_pimpri_akurdi.png`, `mobile_375px.png` — 375px horizontal overflow `false`).
- **Checked by:** Vitest, `node:test`, Python `unittest`, Playwright Chromium E2E + viewport screenshots, `tsc`, and production `vite build`.
- **What you must do by hand:** Always run with Node 22 LTS + pnpm 10 (`fnm exec --using=22`) while system Node is v26+.

---

## Screenshots (Live Chromium Verification)

All four screenshots were captured after `P14` against running FastAPI + Vite dev servers:
- `C:\Users\DHRUV\.gemini\antigravity\brain\cb62d706-b3c5-487f-a12b-12b4bf7320b0\corridor_hinjawadi_pune_station.png` (1440×900 desktop — Hinjawadi → Pune Station)
- `C:\Users\DHRUV\.gemini\antigravity\brain\cb62d706-b3c5-487f-a12b-12b4bf7320b0\corridor_wakad_shivajinagar.png` (1440×900 desktop — Wakad → Shivajinagar)
- `C:\Users\DHRUV\.gemini\antigravity\brain\cb62d706-b3c5-487f-a12b-12b4bf7320b0\corridor_pimpri_akurdi.png` (1440×900 desktop — Pimpri → Akurdi)
- `C:\Users\DHRUV\.gemini\antigravity\brain\cb62d706-b3c5-487f-a12b-12b4bf7320b0\mobile_375px.png` (375×812 mobile — 0 horizontal overflow)

---

## What still makes this app unsafe to rely on

1. **Severe OpenStreetMap `lit` tag scarcity in Indian cities:** As measured live on all three Pune test corridors (`1.3%`, `0.0%`, and `0.0%`), OpenStreetMap almost never records whether streetlights exist — and **never** tells you whether an installed streetlight is actually switched on or working tonight.
2. **Design weights, not empirical crime/safety science:** The 45/25/20/10 scoring weights (`SAFETY_SCORE_CONFIG`) and heuristic road-class priors are an unvalidated engineering index, not a statistical predictor of assault, robbery, or road danger.
3. **Browser OS limitations on SOS & background tracking:** A web application cannot transmit GPS when the browser tab is killed or the phone is locked/sleeping, cannot send WhatsApp/SMS messages silently without the user tapping Send, and cannot detect danger automatically.
4. **Routing engines can still suggest unsafe roads:** Public routers (OSRM, Mappls, and optional Valhalla even with `use_lit=1`) optimize travel graph topology and cannot see broken streetlights, construction excavations, flooding, stray dogs, or hostile crowds at night.
5. **Unverified opening hours & shelter directories:** OSM `opening_hours` and static indexed safe-haven records may be outdated, closed, or unstaffed late at night.
6. **In-memory volatile state & single-host SQLite:** Active ride sessions (`ACTIVE_RIDE_SESSIONS`) reset on server restart unless backed by persistent storage, and Overpass upstream rate limits (`HTTP 429`/`503`) can disable live lighting context at peak times.
