# Lantern Master Fix Progress (`fix/master` from `lantern-update` `c610e14`)

Baseline on `fix/master`:
- `pnpm typecheck`: 0 errors
- `pnpm test` (Vitest): 29 files, 160 tests passed
- `pnpm test:node`: 9 passed, 0 failed
- `pnpm test:api`: 104 passed/skipped (5 skipped without `osmium`/`rasterio`), 1 Playwright E2E timeout (`test_batch7d_live_share_e2e.py`)
- `pnpm build`: passed + `[SECRET-CHECK] PASS`

| ID | Problem | Status | Notes / Commit |
| --- | --- | --- | --- |
| P1 | Route comparison (15 m resample, <= 20 m, both directions >= 95%) | DONE | `resamplePolylineMeters`, `isSameCorridor`, `areRouteCoordinatesDistinct`, `analyzeRouteDivergence` updated in `src/engine/routing/routeHelpers.ts`; tests in `tests/p1_route_comparison.test.ts` (30 files / 165 Vitest pass, 9/9 `.mjs`, `tsc` & `build` pass). |
| P2 | Unified candidate pool, beta weighting, honest same-road reason | DONE | Single candidate pool (`findCorridorWaypoints` up to 5 real places + router alternatives) in `routeOrchestrator.ts`; `selectRoutesFromPool` (`1.3x` fastest cap, `w=beta/1.5`); `roadRoutingService.ts` passes `beta`; `RouteComparisonCard` collapses same-road cards with true reason; `tests/p2_candidate_pool.test.ts` (31 files / 170 Vitest pass, 9/9 `.mjs`, `tsc` & `build` pass). |
| P3 | Odd loops and turns (> 50 m repeated within 10 m, faint unselected underneath) | DONE | `validateWaypointRoute` resamples every 5 m and rejects > 50 m travelled twice within 10 m; `MapCockpit` draws unselected alternatives faint (`opacity: 0.35`, `.bringToBack()`) behind active route (`.bringToFront()`) and logs active route in DEV; `tests/p3_loops_and_rendering.test.ts` (32 files / 173 Vitest pass, 9/9 `.mjs`, `tsc` & `build` pass). |
| P4 | Wrong start on GPS fail, error+Retry instead of straight line, suggest two-wheeler, hide Transit | DONE | `App.tsx` blocks routing on `gps_unavailable`/`gps_pending` and prompts for start, suggests two-wheeler on >8 km walks without auto-switching, adds Retry on `routeError`; `routeOrchestrator.ts` rejects instead of returning synthetic straight lines; Transit hidden from `RouteComparisonCard`, `SafetySlider`, `LocationSearchBox`, `App.tsx`; updated `batch4a`, `batch4b`, `batch5c`, `behavioral`, `f02_f15`, `mappls_step2`, `test_mappls_step6`; `tests/p4_routing_honesty.test.ts` (33 files / 176 Vitest pass, 9/9 `.mjs`, `tsc` & `build` pass). |
| P5 | Never use road names in lighting score | DONE | Removed `arterialRatio`/`namedMajor` road-name regex from `evaluateCorridorFactors` in `src/engine/routing/routeHelpers.ts`; `tests/p5_no_road_name_scoring.test.ts` (34 files / 177 Vitest pass, 9/9 `.mjs`, `tsc` & `build` pass). |
| P6 | Backend Overpass endpoint, 25 m sampling, 15 m way match, 45/25/20/10 weights, <50% no score, `docs/SAFETY_SCORE.md` | DONE | Added `POST /api/safety/osm-context` (`api/safety_overpass.py`), `SAFETY_SCORE_CONFIG` (`src/config/safetyScoreConfig.ts`), `evaluateRouteWithOsmContext` (`src/engine/routing/safetyScoring.ts`), removed OpenCity circles & `PUNE_DARK_SPOTS` from `routeHelpers.ts`, equalized weather rule in `applyWeatherAdjustment.ts`, updated `RouteComparisonCard.tsx` + `docs/SAFETY_SCORE.md`; tests `tests/test_p6_osm_context.py` (2 OK) & `tests/p6_safety_score.test.ts` (35 files / 184 Vitest pass, 9/9 `.mjs`, `tsc` & `build` pass). |
| P7 | Optional `VALHALLA_URL` pedestrian provider in P2 pool | DONE | Added `POST /api/routes/valhalla` (`api/valhalla.py`, off unless `VALHALLA_URL` is set, pedestrian `use_lit=1` & `alternates=2`, polyline6 decode, honesty caveats), `src/services/valhallaRoutingService.ts`, P2 orchestrator integration + `RouteComparisonCard` badge + `.env.example`; tests `tests/test_p7_valhalla.py` (2 OK) & `tests/p7_valhalla_pool.test.ts` (36 files / 185 Vitest pass, 9/9 `.mjs`, `tsc` & `build` pass). |
| P8 | Claims backed by computed value or cited source | DONE | Removed unbacked `"Direct OSM Tag"`, invented segment names, `"High-Mast"`, `"Ask for Angela"`, fake `trustScore` badges, and `"SafetiPin"` claims across `src/types/routing.ts`, `routeHelpers.ts`, `planner.ts`, `safetyScorer.ts`, `graphRouter.ts`, `SegmentInspector.tsx`, `QuickSafeHavenButton.tsx`, `SafeSheltersModal.tsx`, `MapCockpit.tsx`, `necessitiesData.ts`, and `api/main.py`; `tests/p8_honest_claims.test.ts` (37 files / 187 Vitest pass, 9/9 `.mjs`, `tsc` & `build` pass). |
| P9 | Disconnect ML/TreeSHAP, hide fake/demo screens (keep real Contact/Feedback/Civic Admin) | IN PROGRESS | — |
| P10 | SOS & live sharing honesty checks | PENDING | — |
| P11 | Reports & offline checks (keep 3-reporter quorum & SW tile cache) | PENDING | — |
| P12 | Ride session secret token, trusted proxy IP, privacy alignment | PENDING | — |
| P13 | Provider rules check (Nominatim search-as-you-type removal, Google tiles, OSM attribution) | PENDING | — |
| P14 | Tests, speed, accessibility, fix Playwright E2E timeout, `npm test` | PENDING | — |
