# SurakshitPath — Evidence-Based Technical State-of-the-Project Report

**Branch:** `fix/audit-remediation` (`42ef64b`) · **Audit Date:** 2026-11-18 · **Mode:** Read-only empirical verification.  
**Status Legend:** `WORKS` (reproduced live) · `CODE-ONLY` (exists, unexercised) · `BROKEN` (fails when run) · `STUB/MOCK` (hardcoded/placeholder) · `DEAD` (unreferenced) · `UNVERIFIED` (not empirically tested; reason given).

---

## PART 1: IDENTITY AND ENVIRONMENT

### 1.1 Project Purpose (As Actually Implemented in Code)
SurakshitPath is a client-heavy React/Leaflet web application (with a Capacitor Android wrapper and a small FastAPI proxy/store) that computes up to four candidate night routes between two India-bounded coordinates using Mappls (primary via backend proxy) and OSRM (fallback), then ranks them with a heuristic corridor score derived from road-name keywords, nearby indexed safe havens, and 3 static city lighting polygons. Most core features—routing orchestration, scoring, shelter merging, geocoding, citizen hazard injection, and weather—execute directly in the browser, while the FastAPI backend primarily serves as a Mappls API-key proxy and a 32-row Maharashtra SQLite store. Auxiliary modules (PMC SCADA telemetry, civic dark-spot admin views, BLE "Kavach" hardware firmware, ride-shield booking links, and cross-device guardian tracking via public `ntfy.sh`) are prototypes/stubs or unauthenticated client relays rather than production civic integrations.

### 1.2 Tech Stack & Verified Versions

| Layer | Technology | Declared (`package.json` / `api/requirements.txt`) | Installed / Observed | Status |
|---|---|---|---|---|
| Frontend Runtime | Node.js / pnpm | — | Node `v26.7.0`, pnpm `12.8.1` | `WORKS` |
| Frontend UI | React / React DOM / TypeScript | `react ^19.0.0`, `typescript ~5.7.3` | `react 19.3.0`, `typescript 5.7.3` | `WORKS` |
| Mapping & Geo | Leaflet / Turf.js | `leaflet ^1.9.4`, `@turf/turf ^7.2.0` | `leaflet 1.9.4`, `@turf/turf 7.2.0` | `WORKS` |
| Icons / Auth / Mobile | Lucide / Firebase / Capacitor | `lucide-react ^1.16.0`, `firebase ^13.0.0`, `@capacitor/* ^8.x` | `lucide 1.55.0`, `firebase 13.0.0`, `@capacitor/core 8.5.3` | `WORKS` (web); Android `UNVERIFIED` (no emulator/SDK build run) |
| Build & JS Tests | Vite / Vitest | `vite ^6.2.0`, `vitest ^5.1.0` | `vite 6.4.4`, `vitest 5.1.0` | `WORKS` |
| Backend Runtime | Python / FastAPI / Uvicorn | `fastapi >=0.110.0`, `uvicorn >=0.28.0`, `pydantic >=2.0.0`, `httpx >=0.27.0` | Python `3.12.10`, `fastapi 0.141.1`, `uvicorn 0.52.1`, `pydantic 2.13.4`, `httpx 0.28.1` | `WORKS` |
| Backend DB | SQLite (`sqlite3` stdlib) | `sqlalchemy >=2.0.0`, `aiosqlite >=0.19.0`, `psycopg2-binary` | `sqlalchemy` **MISSING**, `aiosqlite` **MISSING**; code uses stdlib `sqlite3` only (`api/database.py:8`) | `WORKS` (SQLite only); Postgres `STUB/MOCK` |
| Browser Automation | Python Playwright | Not in `api/requirements.txt` | `playwright 1.64.0` (global Python) | `WORKS` |

### 1.3 Repository Layout (Depth 3)

| Top-Level Folder / File | Purpose | Key Subpaths (Depth ≤ 3) |
|---|---|---|
| `api/` | FastAPI backend, Mappls proxy, SQLite DB | `main.py`, `mappls.py`, `database.py`, `surakshit_local.db` (57 KB), `Dockerfile`, `requirements.txt` |
| `src/` | React + TS frontend application | `components/{Admin,Auth,Common,Community,Commuter,Emergency,Enterprise,Guardian,Hardware,Legal,Map,Mobile,Navigation,Pages,Sidebar,Simulation,Volunteer}`, `engine/{routing/*,graphRouter.ts,kalmanFilter.ts,mlSafetyModel.ts,safetyScorer.ts,telemetryWatchdog.ts}`, `services/*` (28 files), `data/*` (9 files), `config/firebase.ts`, `context/*`, `types/routing.ts` |
| `tests/` | Vitest, `node:test`, `unittest`, Playwright suites | `behavioral.test.ts`, `mappls_step{2,3,4}_*.test.ts`, `f01..f15_*.test.mjs` (9 legacy `node:test` files), `smoke/live_network_smoke.test.mjs`, `test_*.py` (5 files), `fixtures/*.json` (6 fixtures) |
| `scripts/` | Build secret check & Geofabrik OSM importer | `check_dist_secrets.mjs`, `ingest_geofabrik_india.py` |
| `db/` | Unused PostGIS SQL schema reference | `schema.sql` (`CODE-ONLY`, not applied to SQLite) |
| `docs/` | Operational docs & this report | `FIREBASE_AND_SECRETS.md`, `PROJECT_REPORT.md` |
| `android/` | Capacitor Android wrapper project | `app/src/main/java/in/surakshitpath/app/BackgroundWatchdogService.java`, Gradle configs (`UNVERIFIED`) |
| `hardware/` | ESP32/BLE "Kavach" wearable prototype | `firmware/main.c`, `BOM_SURAKSHIT_KAVACH.csv`, `KAVACH_CIRCUIT_DESIGN.md` (`CODE-ONLY`) |
| `patent/` | Draft Indian Patent Office forms | `IPO_FORM_1_AND_2_APPLICATION.md` |
| `public/` | Static web assets & SEO files | `favicon.svg`, `logo.png`, `robots.txt`, `sitemap.xml`, `llms.txt`, `_redirects` |
| `scratch/` | 17 leftover one-off `.cjs` patch scripts & backup `.tsx` files | `fix_sos_modal.cjs`, `origin_app.tsx`, `patch_*.cjs` (`DEAD` clutter in repo root) |
| `.agents/` | Local AI skill definitions | `skills/notebooklm/SKILL.md` |
| Root artifacts | Configs + large committed binaries | `SurakshitPath-v1.0-debug.apk`, `SurakshitPath_Strategic_Architecture_Dossier.{html,pdf}`, `Test.pdf`, `generate_dossier.py`, `docker-compose.yml`, `vercel.json`, `vite.config.ts`, `pnpm-lock.yaml`, `yarn.lock` |

### 1.4 Git State
- **Current branch:** `fix/audit-remediation`
- **Local branches:** `fix/audit-remediation` (HEAD), `master`, `backup-all-phases`. Remotes: `origin/main`, `origin/master`.
- **Branches not merged into HEAD (`git branch --no-merged`):** none (empty output).
- **Working tree clean?** **NO — DIRTY.** `git status -s` shows **40 modified tracked files** (e.g., `android/app/src/main/AndroidManifest.xml`, `hardware/firmware/main.c`, `index.html`, `vite.config.ts`, `vercel.json`, 35 files under `src/`) plus **5 untracked paths** (`.agents/`, `android/.../BackgroundWatchdogService.java`, `src/components/Enterprise/`, `src/services/directActionService.ts`, `src/services/realtimeTelemetryBridge.ts`). These are pre-existing uncommitted feature edits outside the 18 clean audit/Mappls commits. `.env` is properly gitignored (`git ls-files .env` empty).
- **Last 25 commits (`git log --oneline -n 25`):**

| Hash | Subject |
|---|---|
| `42ef64b` | feat(mappls-step6): add truthful per-route Mappls pills/attribution, /status check, and Playwright UI honesty tests |
| `8cab850` | feat(mappls-step5): add ToS-safe RAM-only short-TTL cache and asyncio in-flight deduplication |
| `98e93f7` | feat(mappls-step4): integrate Mappls Autosuggest first with eLoc support and India-bounded fallback |
| `d0c2a95` | feat(mappls-step3): merge Mappls Nearby safe havens with spatial store, 50m/name dedup, and honest hoursConfidence |
| `90eb2fe` | feat(mappls-step2): wire Mappls primary routing with alternatives and honest OSRM fallback |
| `88de89f` | feat(mappls-step1): add server-side Mappls auth proxy, validation, rate limit, 80% quota cutoff, and /status |
| `5bce87f` | chore: remove 2 unused locals caught by strict tsc build |
| `99944e3` | fix(tests): replace substring-grep/copy-paste tests with Vitest behavioral suite, CI fixtures, and strict live smoke tests |
| `7b33662` | fix(F-08): remove heuristic NASA satellite lighting claim and document ~500m resolution limit |
| `16ae630` | fix(F-14): add backend Geofabrik spatial store, remove cross-city Pune fallback, show coverage status |
| `9f348aa` | fix(F-09,F-13): fix nasa_night layer button label and delete unmounted AISettingsModal |
| `6a5b3c8` | fix(F-11): debounce route requests, cache/deduplicate OSRM & Overpass, backoff on 429 |
| `f991cec` | fix(F-07): unify OSRM profile across solvers and derive safety factors strictly from route geometry |
| `3a1a0bf` | fix(F-05,F-10,F-12): strict Pydantic validation, safe CORS, report rate limit/quorum, honest health/scores |
| `85b0830` | fix(F-03): remove inactive Mappls UI claims and add server-side Mappls proxy endpoints |
| `2c0e746` | fix(F-04): strip hardcoded Mappls key, add dist secret guard, document Firebase key restrictions |
| `6dc5177` | fix(F-02,F-15): add isOfflineSynthetic, remove default mappls source, add offline banner |
| `2b1f1c8` | fix(F-06): bound geocoding to India, reject out-of-bounds/3000km routes, remove silent fallback |
| `1491ee0` | fix(F-01): delete synthetic safe havens and enforce hoursConfidence |
| `45d1bc3` | fix(routing): guarantee topologically distinct road geometry across candidate routes and enable map click selection |
| `e088c2d` | feat(release): deploy v1.2 safe routing engine, Maharashtra 36-district network, and zero-watermark maps |
| `6b4f3de` | feat(core): clean slate radar startup, Maharashtra 36-district safety dataset, sub-80ms recent search, and discrete routing engines |
| `5c0fe75` | feat(integration): integrate recent changes module, road routing service, and hardware kavach component |
| `de9fdb3` | style(ui): clean up header hierarchy, travel mode tabs, and map overlays |
| `eaebc59` | feat(restore): merge GitHub main features (Fake Call, Ride Shield, Navigation HUD, Necessities, Shelters) with road-aligned OSRM routing and Maharashtra testbed |

### 1.5 Exact Run Commands & Verified Results

| Task | Exact Command | Observed Result | Status |
|---|---|---|---|
| Install JS deps | `pnpm install` | Not re-run (read-only audit; `node_modules` already populated) | `UNVERIFIED` (already installed) |
| Install Python deps | `pip install -r api/requirements.txt` | Note: `sqlalchemy` & `aiosqlite` are missing in current Python env yet server runs because `api/database.py` uses stdlib `sqlite3` | `UNVERIFIED` (not re-run) |
| Start Backend | `python -m uvicorn api.main:app --host 127.0.0.1 --port 8000` | Starts cleanly (`Application startup complete`), serves `/api/health` HTTP 200 | `WORKS` |
| Start Frontend | `pnpm exec vite --host 127.0.0.1 --port 5173 --strictPort` | Starts cleanly, serves app on port 5173 | `WORKS` |
| Production Build + Secret Check | `pnpm run build` (`tsc && vite build && node scripts/check_dist_secrets.mjs`) | Exited `0` in 22.07s; `[SECRET-CHECK] PASS — Zero forbidden secrets detected in dist/.` | `WORKS` |
| Default JS Tests | `pnpm run test` (`vitest run tests/behavioral.test.ts`) | `6 passed (6)` (misses `mappls_step2/3/4` unless explicitly passed) | `WORKS` |
| All Vitest TS Tests | `pnpm exec vitest run tests/behavioral.test.ts tests/mappls_step2_routing.test.ts tests/mappls_step3_havens.test.ts tests/mappls_step4_autosuggest.test.ts` | `4 passed (4)`, `12 passed (12)` | `WORKS` |
| Bare `vitest run` | `pnpm exec vitest run` | **FAILS** on 10 `.test.mjs` files (`No test suite found` because they use `node:test`, not Vitest) | `BROKEN` |
| Legacy `node:test` files | `node --test tests/f*.test.mjs` | **8 pass, 1 FAIL** (`tests/f03_no_false_mappls_claims.test.mjs` fails because Step 6 re-introduced conditional Mappls text) | `BROKEN` (1 obsolete test) |
| Python API Tests (unit) | `python -m unittest discover -s tests -p "test_*.py"` (excluding Playwright step 6 in sandbox) | `12 tests in 0.382s — OK` (`test_f05_f10_f12`, `test_f14`, `test_mappls_step1`, `test_mappls_step5`) | `WORKS` |
| Playwright UI Test | `python -m unittest tests/test_mappls_step6_ui_honesty.py -v` | `2 tests in 12.435s — OK` (requires port binding outside sandbox) | `WORKS` |
| Live Network Smoke | `pnpm run test:smoke` (`node --test tests/smoke/live_network_smoke.test.mjs`) | `3 passed (3)` in 2.13s (OSRM DE, Photon, NASA GIBS PNG) | `WORKS` (needs live internet) |

### 1.6 Environment Variables (Names Only — Zero Values)

| Variable Name | Where Read (`file:line`) | Scope | Required? | Side Effect If Missing |
|---|---|---|---|---|
| `MAPPLS_API_KEY` | `api/mappls.py:190` | Backend `.env` | Optional (if OAuth set) | `/api/mappls/*` returns HTTP 503 (`MAPPLS_CREDENTIALS_MISSING`); UI shows OSRM fallback |
| `MAPPLS_CLIENT_ID` | `api/mappls.py:191` | Backend `.env` | Optional | Unused when `MAPPLS_API_KEY` is present; required only for OAuth2 mode |
| `MAPPLS_CLIENT_SECRET` | `api/mappls.py:192` | Backend `.env` | Optional | Same as above |
| `MAPPLS_DAILY_QUOTA` | `api/mappls.py:146` | Backend `.env` | Optional | Defaults to `1000` (80% cutoff = `800`) |
| `ALLOWED_ORIGINS` | `api/main.py:69` | Backend `.env` | Optional | Defaults to `http://localhost:5173,http://127.0.0.1:5173` |
| `DATABASE_URL` | `api/database.py:13` | Backend env | Optional | Defaults to `""` (SQLite); setting `postgres://` only flips `/api/health` label — **SQLite is still used** |
| `VITE_API_BASE_URL` | `src/services/mapplsRoutingService.ts:9`, `src/services/liveShelterService.ts:346` | Frontend build | Optional | Defaults to `http://127.0.0.1:8000` (breaks deployed production unless set!) |
| `VITE_API_URL` | `src/services/apiClient.ts:6` | Frontend (`DEAD`) | Optional | File is unimported; defaults to `http://localhost:8000/api` |
| `VITE_FIREBASE_API_KEY` | `src/config/firebase.ts:14` | Frontend build | Optional | Falls back to hardcoded demo string `"AIza..."` (len 39) shipped in `dist/` |
| `VITE_FIREBASE_AUTH_DOMAIN` | `src/config/firebase.ts:15` | Frontend build | Optional | Falls back to `"surakshit-path-pune.firebaseapp.com"` |
| `VITE_FIREBASE_PROJECT_ID` | `src/config/firebase.ts:16` | Frontend build | Optional | Falls back to `"surakshit-path-pune"` |
| `VITE_FIREBASE_STORAGE_BUCKET` | `src/config/firebase.ts:17` | Frontend build | Optional | Falls back to `"surakshit-path-pune.firebasestorage.app"` |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | `src/config/firebase.ts:18` | Frontend build | Optional | Falls back to `"987654321012"` |
| `VITE_FIREBASE_APP_ID` | `src/config/firebase.ts:19` | Frontend build | Optional | Falls back to `"1:987654321012:web:..."` |
| `VITE_GEMINI_API_KEY` | `src/services/aiHubService.ts:53` | Frontend build | Optional | Falls back to `localStorage` or local regex heuristic (`local-heuristic-engine`) |
| `VITE_GROK_API_KEY` | `src/services/aiHubService.ts:62` | Frontend build | Optional | Falls back to `localStorage` or static `PUNE_VERIFIED_ROADWORKS` |

*(Note: `.env.example` also lists `VITE_APP_ENV`, `VITE_PMC_IOT_FEED_URL`, `VITE_NOMINATIM_ENDPOINT`, `VITE_OVERPASS_ENDPOINT`, `VITE_SITE_URL` — **none of these 5 are read anywhere in code**.)*

---

## PART 2: ARCHITECTURE AND DATA FLOW

### 2.1 End-to-End Request Path for One Route Search

```text
[User types query in LocationSearchBox.tsx (200ms debounce, L188-210)]
  └─> searchPuneLocations() [src/services/geocodingService.ts:865]
       ├─ 1. Local match against PAN_INDIA_LANDMARKS [geocodingService.ts:895]
       ├─ 2. GET /api/mappls/autosuggest [mapplsRoutingService.ts:175 -> api/mappls.py:586 -> search.mappls.com]
       │      └─ If Mappls returns coordinates: null (static key), resolves via PAN_INDIA_LANDMARKS or
       │         resolveIndiaCoordsViaPhoton() [geocodingService.ts:911 -> photon.komoot.io (India bbox + IN)]
       ├─ 3. Fallback: Photon India-bounded [geocodingService.ts:1001]
       └─ 4. Fallback: Nominatim India-bounded [geocodingService.ts:1060]

[User selects Origin & Destination -> App.tsx debounced routing useEffect]
  ├─ (Parallel side effect) fetchLiveSafeHavens(origin) [src/services/liveShelterService.ts:323]
  │    ├─ GET /api/safe-havens [api/main.py:189 -> api/database.py:335 -> SQLite spatial_pois + safe_havens]
  │    ├─ 3x GET /api/mappls/nearby (police, hospital, pharmacy) [mapplsRoutingService.ts:128 -> api/mappls.py:488]
  │    └─ If both return 0: POST Overpass QL mirrors [liveShelterService.ts:415] -> mergeWithCuratedHavens()
  │
  └─> getOrchestratedRoutes(origin, dest, profile, dynamicEvents) [src/engine/routing/routeOrchestrator.ts:54]
       ├─ Guard: isWithinIndia(origin/dest) & haversineKm <= 3000 [routeOrchestrator.ts:60-66]
       ├─ Phase 1 (Promise.allSettled):
       │    ├─ solveFastestRoute() [fastestRouteEngine.ts:18]
       │    │    ├─ 1x GET /api/mappls/route (direct, alternatives=true) -> fallback fetchOsrmRoutes()
       │    │    └─ Pick min duration -> evaluateCorridorFactors() [routeHelpers.ts:20]
       │    └─ solveSafestRoute() [safestRouteEngine.ts:22]
       │         ├─ findCorridorWaypoint(origin, dest, 'safe_haven') [routeHelpers.ts:352]
       │         ├─ 2x GET /api/mappls/route (via-haven + direct) -> fallback snapToNearestRoad + fetchOsrmRoutes()
       │         └─ Pick min calculateShieldCost() [routeHelpers.ts:98] -> evaluateCorridorFactors()
       ├─ Phase 2 (Promise.allSettled):
       │    ├─ solveSwiftSafeRoute() [swiftSafeRouteEngine.ts:21]
       │    │    ├─ findCorridorWaypoint(origin, dest, 'necessity') -> 2x GET /api/mappls/route -> fallback OSRM
       │    │    └─ Pick min calculateSwiftSafeCost() * distinctBonus (0.75 if distinct from safe & fastest)
       │    └─ Transit inline closure [routeOrchestrator.ts:93-115]
       │         └─ ALWAYS uses OSRM (never Mappls) -> calculateTransitRoute() [transitRouteEngine.ts:5] (HARDCODED score 79!)
       ├─ Phase 3: analyzeRouteDivergence(safe, fastest, 35m) [routeHelpers.ts:503] (skipped if synthetic)
       └─ Phase 4 (UI Render):
            ├─ RouteComparisonCard.tsx: renders 4 cards, per-card Mappls/OSRM pill, shelter metrics via analyzeRouteShelters()
            └─ MapCockpit.tsx: plots Leaflet polylines, haven pins (skipping coordinates===null), Google/OSM/NASA tiles
```

### 2.2 External Services Inventory

| External Service | Purpose | Caller | Auth | Timeout | Retry / Backoff | Cache Policy | Failure Behavior |
|---|---|---|---|---|---|---|---|
| **Mappls Route** (`route.mappls.com`) | Primary India routing + alternatives | Backend (`api/mappls.py:41`) | `?access_token=` (static) or OAuth2 Bearer | `6s` | 1x OAuth refresh on 401; none for static | RAM LRU 90s, 256 cap + in-flight dedup | Explicit HTTP 502/429/504/503; frontend falls back to OSRM (shows neutral note if `/status` down) |
| **Mappls Search** (`search.mappls.com`) | Nearby POIs, Autosuggest, Rev-Geocode (`/status`) | Backend (`api/mappls.py:42`) | Same as above | `6s` | Same as above | RAM LRU: Nearby 120s, Autosuggest 90s, Status 60s + dedup | Explicit HTTP errors; frontend falls back to SQLite/Overpass/Photon (**silent on per-call fallback**) |
| **OSRM** (`routing.openstreetmap.de`, `router.project-osrm.org`) | Fallback routing + Transit routing + `/api/routes/calculate` | Frontend (`routeHelpers.ts:672`) & Backend (`api/main.py:372`) | None | `5s` (FE), `3.5s` (BE) | Mirror failover (DE → project-osrm); exponential backoff on 429 (`routeHelpers.ts:641`) | FE Map 5m TTL, no size cap | Falls back to `offline_fallback` straight line (red UI banner); BE silently returns synthetic distance |
| **Photon** (`photon.komoot.io`) | India-bounded geocoding & eLoc coord resolution | Frontend (`geocodingService.ts:919,1001`) | None | `2.5s` / `3.5s` | None | FE `searchMemoryCache` 10m | **Silent** catch → falls through to Nominatim |
| **Nominatim** (`nominatim.openstreetmap.org`) | Fallback search & reverse geocode | Frontend (`geocodingService.ts:1060,1138`) | None | `3.5s` | None | FE `searchMemoryCache` 10m / `reverseMemoryCache` unbounded | **Silent** catch → returns raw lat/lng string or local landmarks |
| **Overpass API** (`overpass-api.de`, `lz4.overpass-api.de`, `overpass.kumi.systems`) | Shelters fallback, live road closures, live transit stops | Frontend (`liveShelterService.ts:51`, `liveClosureService.ts:102`, `liveTransitService.ts:218`) | None | `10s` | Mirror loop; 30s→5m backoff on 429 in `liveShelterService` only; **NO backoff** in `liveClosureService`/`liveTransitService` | Shelters: 15m RAM + `localStorage`; Closures: 10m; Transit: 15m | **Silent** catch → closures falls back to `PUNE_VERIFIED_ROADWORKS`; shelters to empty/curated. Fires 429/502 errors on load |
| **Google Map Tiles** (`mt{0-3}.google.com/vt/lyrs=...`) | Default basemap, satellite hybrid, terrain | Frontend (`MapCockpit.tsx:185,199,206`, `EnterpriseCockpit.tsx`, `ZeroInstallGuardianView.tsx`) | **None (unofficial tile URL scraping)** | Browser default | None | Browser HTTP cache | Broken/blank tiles if Google throttles |
| **OSM Standard Tiles** (`{s}.tile.openstreetmap.org`) | Night Dark (CSS-filtered) & OSM Classic layers | Frontend (`MapCockpit.tsx:213,220`) | None | Browser default | None | Browser HTTP cache | Blank tiles if rate-limited |
| **NASA GIBS Black Marble** (`gibs.earthdata.nasa.gov`) | Macro ~560m/px night radiance visual tile overlay | Frontend (`MapCockpit.tsx:192`) | None | Browser default | None | Browser HTTP cache | Blank tile layer; never used in scoring |
| **Open-Meteo** (`api.open-meteo.com`) | Live weather & visibility | Frontend (`weatherService.ts:138`) & Backend (`api/main.py:539`) | None | `4s` | None | FE single-slot global 5m cache (**ignores coords!**) | **Silent** catch → hardcoded fallback (`24.5°C`, `10km`, `Clear & Optimal`) |
| **ntfy.sh** (`https://ntfy.sh/{topic}`) | Cross-device live GPS telemetry pub/sub | Frontend (`realtimeTelemetryBridge.ts:112,187`) | **None (public plaintext topic!)** | `3.5s` | None (fallback POST `/api/location-share/update`) | `localStorage` latest packet | **Silent** catch → falls back to relative `/api/location-share/update` (404 on Vite port 5173 without proxy!) |
| **Firebase Auth** (`firebase/auth`) | Optional Google/Email login | Frontend (`src/config/firebase.ts`) | Demo/env `apiKey` | SDK default | SDK default | `localStorage` | Falls back to local mock user (`firebaseAuthService.ts:130`) |
| **Gemini / Groq / xAI** (`generativelanguage.googleapis.com`, `api.groq.com`, `api.x.ai`) | Optional hazard photo NLP & road closure intel | Frontend (`aiHubService.ts:178,310,311`) | Client `VITE_*` or `localStorage` key | `9s` | None | None | **Silent** fallback to local keyword heuristic / `PUNE_VERIFIED_ROADWORKS` |
| **IP Geolocation** (`freeipapi.com`, `ipwho.is`, `ipapi.co`) | Fallback when browser GPS denied/fails | Frontend (`geocodingService.ts:1374-1398`) | None | `2s` | `Promise.any` race | None | **Silent** null |
| **Deep Links** (`m.uber.com`, `book.olacabs.com`, `rapido.bike`, `wa.me`, `maps.google.com`) | External redirect buttons | Frontend (`rideShieldService.ts`, `directActionService.ts`) | None | N/A | N/A | N/A | Opens external browser tab |

### 2.3 Backend Endpoints (`api/main.py` & `api/mappls.py`)

| Method | Path | Validation | Auth | Rate Limit | Reads / Writes | Called by Frontend? | Live Status |
|---|---|---|---|---|---|---|---|
| `GET` | `/api/health` | None | None | None | Reads `IS_POSTGRES` flag (misleading if `DATABASE_URL` set) | **No** | `WORKS` |
| `GET` | `/api/safe-havens` | `lat 6..38`, `lon 68..98`, `radius 250..50000`, finite | None | None | Reads SQLite `spatial_pois` + `safe_havens` | **Yes** (`liveShelterService.ts:354`) | `WORKS` |
| `GET` | `/api/reports` | None | None | None | Reads SQLite `citizen_reports` | **No** | `WORKS` |
| `POST` | `/api/reports` | Strict Pydantic + HTML escape + `photoUrl <= 256KB` | None | 5/60s per IP (RAM) | Writes SQLite `citizen_reports` + RAM quorum (3 within 200m / 6h) | **No** (`App.tsx:894` is client-only!) | `WORKS` |
| `GET` | `/api/dark-spots` | None | None | None | Reads SQLite `civic_dark_spots` (7 sample rows) | **No** (dead `apiClient.ts` only) | `WORKS` |
| `GET` | `/api/scada/feeders` | None | None | None | Reads SQLite `scada_feeders` (5 sample Pune rows) | **No** | `STUB/MOCK` |
| `POST` | `/api/scada/grievance` | India coords + lengths | None | None | None (fabricates fake `PMC-SCADA-*` ticket ID) | **No** | `STUB/MOCK` |
| `POST` | `/api/safety/score` | Finite floats + bounds | None | None | Pure math (`0.35L+0.25A+0.20T+0.15E-0.25R`) | **No** | `WORKS` |
| `POST` | `/api/routes/calculate` | `LocationPoint` India bounds | None | None | Calls `router.project-osrm.org` + `get_all_safe_havens()` | **No** | **`BROKEN` (HTTP 500 `KeyError: 'lat'` at `api/main.py:417`)** |
| `POST` | `/api/telemetry/check` | India coords + max 5000 pts | None | None | Pure cross-track (>85m) & dwell (>180s) math | **No** | `WORKS` |
| `GET` | `/api/weather/pune` | None | None | None | Calls Open-Meteo for hardcoded Pune `[18.5204,73.8567]` | **No** | `WORKS` (Pune-only) |
| `POST` | `/api/location-share/update` | **NONE on lat/lon** (accepts `NaN` & `99999`!) | None | None | Writes unbounded RAM dict `ACTIVE_LOCATION_SHARES` | **Yes** (`locationShareService.ts:170`, `realtimeTelemetryBridge.ts:125`) | `WORKS` (unsafe validation) |
| `POST` | `/api/location-share/stop` | `session_id: str` only | None | None | Pops RAM dict | **Yes** (`locationShareService.ts:188`) | `WORKS` |
| `POST` | `/api/ride/session` | **NONE on floats** (`NaN` causes HTTP 500!) | None | None | Writes unbounded RAM dict `ACTIVE_RIDE_SESSIONS` | **Yes** (`rideShieldService.ts:395`) | `BROKEN` on `NaN` (HTTP 500) |
| `POST` | `/api/ride/{ride_id}/monitoring` | `bool` + optional `str` | None | None | Mutates RAM dict | **Yes** (`rideShieldService.ts:407`) | `WORKS` |
| `POST` | `/api/safety/analyze-hazard-risk` | **NONE on coords/nulls** (`lighting_score: null` → HTTP 500!) | None | None | Pure formula (defaults to Pune on `[]` coords) | **Yes** (`aiRiskService.ts:205`) | `BROKEN` on `null` (HTTP 500) |
| `GET` | `/api/footfall/live` | `lat 6..38`, `lon 68..98`, finite | None | None | Returns honest `status: "unknown", data_available: false` | **No** | `WORKS` (honest stub) |
| `GET` | `/api/mappls/status` | None | Server `.env` | None (60s cache) | Calls Mappls `rev-geocode` | **Yes** (`App.tsx:335`) | `WORKS` |
| `GET` | `/api/mappls/route` | India bounds, 2–5 waypoints/eLocs, enums | Server `.env` | 30/60s per IP + 80% daily quota | Calls Mappls `route_adv`/`route_eta`; RAM cache 90s + dedup | **Yes** (`mapplsRoutingService.ts:83`) | `WORKS` (rate limit fires before cache!) |
| `GET` | `/api/mappls/nearby` | India bounds, category enum, `radius 100..10000` | Server `.env` | 30/60s per IP + 80% daily quota | Calls Mappls `places/nearby`; RAM cache 120s + dedup | **Yes** (`mapplsRoutingService.ts:148`) | `WORKS` (returns `coordinates: null`) |
| `GET` | `/api/mappls/autosuggest` | `query 2..120`, optional India bounds | Server `.env` | 30/60s per IP + 80% daily quota | Calls Mappls `places/autosuggest`; RAM cache 90s + dedup | **Yes** (`mapplsRoutingService.ts:194`) | `WORKS` (returns `coordinates: null`) |

### 2.4 Database State (`api/surakshit_local.db`, 57,344 bytes)
- **Engine:** SQLite 3 via Python stdlib `sqlite3` (`api/database.py:30`). Despite `api/database.py:3,13-14` mentioning PostgreSQL/PostGIS and `db/schema.sql` existing, **no PostgreSQL driver or SQL dialect path is implemented**.

| Table | Columns (PK marked `*`) | Indexes | Row Count | Data Nature |
|---|---|---|---|---|
| `safe_havens` | `id*`, `name`, `type`, `address`, `timing`, `contact`, `lat`, `lon`, `ask_for_angela_trained`, `has_phone_charger`, `safe_waiting_area`, `security_staff_on_duty`, `accreditation_badge`, `created_at` | Auto PK only (**no `(lat, lon)` index**) | **32** | Hardcoded seed data (`api/database.py:133-182`): 20 Pune, 5 Mumbai, 2 Nashik, 1 Sambhaji Nagar, 2 Nagpur, 1 Kolhapur, 1 Solapur |
| `spatial_pois` | `id*`, `name`, `type`, `address`, `timing`, `hours_confidence`, `contact`, `lat`, `lon`, `source` | `idx_spatial_pois_lat_lon (lat, lon)` + PK | **0** | **EMPTY — Geofabrik India ingest has never been executed** |
| `citizen_reports` | `id*`, `title`, `category`, `urgency`, `description`, `photo_url`, `lat`, `lon`, `status`, `upvotes`, `reported_at` | Auto PK only | **0** | Empty (frontend never POSTs here) |
| `civic_dark_spots` | `id*`, `name`, `district`, `severity`, `lux_level`, `status`, `reported_count`, `lat`, `lon` | Auto PK only | **7** | Hardcoded Maharashtra samples (4 Pune, 1 Mumbai, 1 Nagpur, 1 Nashik) |
| `scada_feeders` | `feeder_id*`, `substation_name`, `circuit_code`, `status`, `current_draw_amps`, `voltage_volts`, `lumens_utilization_pct`, `active_lamp_count`, `failed_lamp_count`, `last_heartbeat`, `lat`, `lon` | Auto PK only | **5** | Hardcoded Pune sample feeders (mock SCADA) |

### 2.5 State and Caching Matrix

| Location | Store / Symbol | Key Shape | TTL | Size Limit | Survives Restart? | Multi-Worker Safe? |
|---|---|---|---|---|---|---|
| Backend `api/mappls.py:73` | `_ram_cache` (`OrderedDict`) + `_inflight_tasks` | `route/nearby/autosuggest` + rounded 4-dec coords + params | `90s` / `120s` / `90s` | `256` entries (LRU) | No (RAM-only by ToS) | No (per-process) |
| Backend `api/mappls.py:72` | `_status_cache` | Single global dict | `60s` | 1 | No | No |
| Backend `api/mappls.py:67-71` | `_ip_hits`, `_quota_used`, `_oauth_token` | IP / UTC date / single token | 60s / daily UTC / `expires_in - 60s` | Unbounded IPs | **No** (quota & rate limits reset on restart!) | **No** (N workers = N× quota!) |
| Backend `api/main.py:85-86,564-565` | `_REPORT_IP_HITS`, `_RECENT_REPORT_COORDS`, `ACTIVE_RIDE_SESSIONS`, `ACTIVE_LOCATION_SHARES` | IP / list / `ride_id` / `session_id` | 60s / 6h / **never expires** / **never expires** | **Unbounded** (memory leak) | No | No |
| Frontend `routeOrchestrator.ts:27` | `ORCHESTRATOR_CACHE` (`Map`) | `origin->dest_profile_eventsLen` | None (session) | `30` (FIFO) | No | N/A (browser tab) |
| Frontend `routeHelpers.ts:637,639` | `OSRM_ROUTE_CACHE`, `OSRM_SNAP_CACHE` (`Map`) | `mode:alts:coords` / `mode:lat,lng` | `5 min` | **Unbounded** | No | N/A |
| Frontend `liveShelterService.ts:43,454` | `shelterMemoryCache` + `localStorage` (`surakshit_shelters_*`) | `lat2_lon2_radius` | `15 min` (RAM); **no expiry check on `localStorage` read** | Unbounded | `localStorage`: Yes | N/A |
| Frontend `geocodingService.ts:855-856` | `searchMemoryCache`, `reverseMemoryCache` | `query_region_coords` / `lat4_lon4` | `10 min` / none | Unbounded | No | N/A |
| Frontend `weatherService.ts:33` | `cachedWeather` (single variable) | **NO KEY** (single slot for all cities!) | `5 min` | 1 | No | N/A (stale cross-city bug) |
| Frontend `liveClosureService.ts:72` / `liveTransitService.ts:184` | In-memory caches | Grid bucket | `10 min` / `15 min` | Unbounded | No | N/A |
| Frontend `offlineRoutingStore.ts:22` | IndexedDB + `localStorage` | `surakshit_offline_corridor_active` | None | Browser quota | Yes | N/A |
| Frontend `spatialCache.ts:11` | `localStorage` (`surakshit_cache_*`) | Custom key | `7 days` | Browser quota | Yes | N/A |

---

## PART 3: THE ROUTING AND SAFETY LOGIC (THE CORE)

### 3.1 Per-Solver Mathematical Cost Functions & Data Audit

| Solver | Inputs | Plain-Math Cost / Selection Function | Data Actually Used | Data Claimed in UI/Comments But NOT Used |
|---|---|---|---|---|
| **Safest** (`safestRouteEngine.ts:22`) | `origin`, `dest`, `profile`, `activeEvents` | Minimizes `ShieldCost = max(1, round(distMeters * max(0.2, 1.0 - 0.40*L - 0.35*H - 0.15*A + 1.50*R)))` where `H = 1.0` if `minHavenDist <= 200m` else `max(0.15, 1.0 - (minHavenDist - 200)/800)` (`routeHelpers.ts:98-110`) | Candidate geometry, road-name regex (`highway\|marg\|road\|nh-` etc.), 3 static city lighting polygons, `getKnownSafeHavensSync()` (coords-only), hardcoded `PUNE_DARK_SPOTS` + React `activeEvents` | Claims `"verified high-mast lighting"`, `"open fuel plazas"`, `"24/7 pharmacies"`, `"NASA Black Marble"`, `"live footfall"`. Outside Pune/BLR/AMD lighting polygons = 0; Mappls havens have `coordinates: null` so they contribute **0** to `H` or `A`! |
| **Swift & Safe** (`swiftSafeRouteEngine.ts:21`) | `origin`, `dest`, `profile`, `activeEvents`, `baselineFastestCoords`, `baselineSafeCoords` | Minimizes `AdjustedCost = durationMinutes * (1.0 + 0.80*R - 0.20*L) * distinctBonus`, where `distinctBonus = 0.75` if >30m distinct from both Safe & Fastest, else `1.0` (`routeHelpers.ts:115-122`, `swiftSafeRouteEngine.ts:69-77`) | Same geometry/factor inputs as Safest + candidate `durationMinutes` | Claims `"Balanced Route · Metro Transit"` (`RouteComparisonCard.tsx:70`) and `"steady vehicular traffic"` — uses neither metro routes nor traffic feeds |
| **Fastest** (`fastestRouteEngine.ts:18`) | `origin`, `dest`, `profile`, `activeEvents` | Minimizes `durationMinutes`, tie-breaking on `distanceMeters` (`fastestRouteEngine.ts:44`) | Direct Mappls/OSRM route `durationMinutes` & `distanceMeters` | Badge ALWAYS says `"4 High-Risk Unlit Cuts"` and `"Generic GPS Default"` (`RouteComparisonCard.tsx:64,316`) even when **identical** to Safest! |
| **Transit** (`routeOrchestrator.ts:93`, `transitRouteEngine.ts:5`) | `origin`, `dest`, `profile`, `activeEvents` | **No multi-candidate cost optimization** — takes first OSRM via-transit-waypoint route. Score is **HARDCODED**: `lighting=0.76, activity=0.88, transit=0.94, emergency=(minHavenDist<=400?0.85:0.72), compositeScore=max(30, round(79 - R*70))` | Only `minHavenDist` (for 0.85 vs 0.72) and `hazardPenalty` | Claims `"BRTS Public Transit Boulevard"`, `"active bus stops and metro stations"` — never uses GTFS/transit schedules and **hardcodes 79/100 even on offline straight lines!** |

### 3.2 Candidate Generation & Mixed-Engine Behavior
- **Profile unification (`routeHelpers.ts:12`):** `pedestrian` → OSRM `foot` / Mappls `walking`; `two_wheeler`, `four_wheeler`, `transit` → OSRM `driving` / Mappls `driving`.
- **Waypoints:** Safest uses `findCorridorWaypoint(..., 'safe_haven')` (picks highest `trustScore - ratio*15` located haven in 5%–55% detour band, else `PAN_INDIA_LANDMARKS`, else 240m left lateral offset). SwiftSafe uses `'necessity'` (`PAN_INDIA_LANDMARKS` IT/landmark, else 180m left offset). Transit uses `'transit'` (transit haven/landmark, else 260m right offset). Fastest uses direct `[origin, dest]` with `alternatives=true`.
- **Engines per route & mixing:**
  - Safe, SwiftSafe, and Fastest each independently call `/api/mappls/route` first and fall back to OSRM if Mappls returns empty/error. **Transit NEVER calls Mappls — it ALWAYS calls OSRM (`routeOrchestrator.ts:96`) and leaves `engineSource` undefined (renders as OSRM).**
  - **CAN engines be mixed inside one comparison? YES — PROVEN LIVE.** On Delhi CP → IGI, Safe/Swift/Fast came from `mappls` (26 min) while Transit came from `osrm` (25 min, score 79). Worse, in Part 4 Mumbai Run 2 and Bhuj Runs 1–2, Safe & Swift came from `osrm` while Fastest fell back to `offline_fallback` (2-point straight line, score 0) inside the exact same `RouteCollection`! Because Mappls uses Indian urban speeds and OSRM uses OSM maxspeed tags, cross-engine durations are non-comparable.

### 3.3 Safety Factor Computation & Real Delhi CP → IGI Output
Shared evaluator `evaluateCorridorFactors()` (`src/engine/routing/routeHelpers.ts:20-83`) computes:
`compositeScore = clamp(10, 98, round((0.35*L + 0.25*A + 0.15*T + 0.25*E - 0.35*R) * 100))`
*(Note: backend `/api/safety/score` uses different weights `0.35L + 0.25A + 0.20T + 0.15E - 0.25R` at `api/main.py:322`.)*

| Factor | Formula (`routeHelpers.ts`) | Data Source Today | Reality Outside Pune |
|---|---|---|---|
| **Lighting (`L`)** | If within 2.2 km of a static polygon: `0.65*polyCoverage + 0.35*arterialRatio`; else `0.45 + 0.35*arterialRatio` (clamped `0.25..0.95`), where `arterialRatio` = fraction of maneuver road names matching `/highway\|expressway\|marg\|road\|ring\|avenue\|boulevard\|nh-\|sh-/i` | `panIndiaOpenData.json` (only **3 polygons** in all of India: Pune, BLR, AMD) + maneuver string regex | **Default + keyword heuristic** (0 real streetlight data in Delhi/Mumbai/Jaipur/Bhuj; NASA Black Marble is NOT sampled) |
| **Activity (`A`)** | `clamp(0.30, 0.92, 0.35 + min(1, nearbyHavenHits / (sampleCount*1.5)) * 0.55)` within 450m | `getKnownSafeHavensSync()` (only entries with non-null `coordinates`) | **Default floor `0.35`** when no coordinate-bearing havens exist (Mappls `coordinates: null` havens add 0!) |
| **Transit (`T`)** | `0.55 + min(0.35, nearbyTransitHits*0.08)` if `type==='transit_hub'` within 600m, else `0.40` | `getKnownSafeHavensSync()` | **Default `0.40`** outside Pune (no `transit_hub` entries outside Pune) |
| **Emergency (`E`)** | `clamp(0.20, 0.95, exp(-minHavenDist / 650))` if `minHavenDist < 5000m`, else `0.20` | `getKnownSafeHavensSync()` (coords-only) | **Default floor `0.20`** outside Pune/Mumbai (because `spatial_pois = 0` and Mappls Nearby has `coordinates: null`!) |
| **Hazard (`R`)** | `+0.08` per sampled point within 90m of `PUNE_DARK_SPOTS` + `evt.severity * 0.15` within 120m of `activeEvents` (capped `0.65`) | Hardcoded `PUNE_DARK_SPOTS` (`civicAdminData.ts`, Pune only) + session-local React `activeEvents` | **`0.0`** outside Pune unless user manually submits a local report in the current tab |

**Observed Real Factors — Delhi CP (`28.6315, 77.2167`) → IGI (`28.5562, 77.1000`), `two_wheeler`, Live Run:**

| Route | Engine | Dist / Dur / Pts | `lighting` | `activity` | `transit` | `emergency` | `incidentPenalty` | `compositeScore` |
|---|---|---|---|---|---|---|---|---|
| **Safe** | `mappls` | `19,818 m` / `26 min` / 537 pts | `0.73` | `0.35` (floor) | `0.40` (default) | `0.20` (floor) | `0` | **45** |
| **Swift & Safe** | `mappls` | `19,818 m` / `26 min` / 537 pts | `0.73` | `0.35` (floor) | `0.40` (default) | `0.20` (floor) | `0` | **45** |
| **Fastest** | `mappls` | `19,818 m` / `26 min` / 537 pts | `0.73` | `0.35` (floor) | `0.40` (default) | `0.20` (floor) | `0` | **45** |
| **Transit** | `osrm` (`undefined`) | `19,900 m` / `25 min` | `0.76` (hardcoded) | `0.88` (hardcoded) | `0.94` (hardcoded) | `0.72` (hardcoded) | `0` | **79** |

### 3.4 Divergence / Convergence Analysis — Confirmed Bug
`analyzeRouteDivergence(coordsA, coordsB, 35)` (`routeHelpers.ts:503-575`) iterates every point `i` of `coordsA` and computes minimum distance to **strided samples** of `coordsB` (`stepB = Math.max(1, Math.floor(coordsB.length / 50))`).
- **How it misleads (PROVEN LIVE on Delhi CP → IGI):** Safe and Fastest returned the **EXACT SAME 537-point Mappls polyline** (`19818m`, `26m`, `537 pts`). Because `stepB = Math.floor(537 / 50) = 10`, intermediate points of `coordsA` between every 10th vertex of `coordsB` along straight arterial stretches fell `> 35m` from the nearest sampled vertex of `coordsB`! Result: `analyzeRouteDivergence` **falsely reported `isIdentical: false, divergentDistanceMeters: 169` ("Diverges for 169 m via illuminated secondary carriageway") on two byte-for-byte identical routes!** Same false divergence occurred on Bengaluru (`85m`) and Mumbai (`60m`) where Safe and Fastest were identical.

### 3.5 Offline & Failure Fallback Behavior

| Failure Scenario | Code Path | What User Sees | Honestly Labeled? |
|---|---|---|---|
| Mappls down (`503`/`429`), OSRM up | `safest/swift/fastestRouteEngine.ts` falls back to `fetchOsrmRoutes` | Neutral banner `"Indian road data provider unavailable, using OSRM"` (if `/status` down); `🌐 OSRM Road Graph` pill on cards | **Mostly YES** (per-route pill is accurate; if `/status` cached `available: true` while `/route` hit 429, top banner says `Open-Data Routing Engine`) |
| All network disabled (tested live via `context.set_offline(True)`) | Each solver builds 2–3 point straight/lateral line (`isOfflineSynthetic=true`, `engineSource='offline_fallback'`, `safetyScore=0`) | Red `role="alert"` banner `"OFFLINE APPROXIMATE LINE — NOT ROAD-ALIGNED"`; Safe/Swift/Fast show score `0` and offline taglines | **PARTIAL FAIL:** `route_transit` still shows **`safetyScore: 79`** on a 3-point straight line, and `route_fastest.warningNotice` still says `"interior cuts"` instead of offline warning (`fastestRouteEngine.ts:103`)! |
| Out-of-India or >3000 km route | `routeOrchestrator.ts:60-66` throws explicit Error | `App.tsx` catches and renders error banner (no silent Pune fallback) | **YES** (verified live: London → Paris rejected in 74ms) |

### 3.6 Safe Havens — All Code Paths & Zero-Synthetic Confirmation

| Source Code Path | `source` Tag | `hoursConfidence` Rule | Coordinates? | Active Outside Pune? |
|---|---|---|---|---|
| `GET /api/safe-havens` (`api/database.py:335`) → SQLite `spatial_pois` + `safe_havens` | `'spatial_store'` | `spatial_pois`: from OSM `opening_hours` (`verified_24_7`/`likely`/`unknown`); `safe_havens`: `verified_24_7` if `"24"` in `timing` | Yes (`[lat, lon]`) | Only 5 Mumbai + 7 other Maharashtra cities (**0 in Delhi/BLR/AMD/Jaipur/Bhuj**) |
| `GET /api/mappls/nearby` (`api/mappls.py:488`, `liveShelterService.ts:223`) | `'mappls'` | `police`/`hospital` → `'likely'`; `pharmacy`/other → `'unknown'`; **NEVER `'verified_24_7'`** | **`null`** on current static-key tier (never fabricated) | Yes — 10 per category Pan-India, but invisible on map & ignored by corridor math |
| Overpass QL fallback (`liveShelterService.ts:415`) | `'overpass'` | `opening_hours` matches `/24\/7/i` → `'verified_24_7'`; police/hospital/shelter without tag → `'likely'`; else `'unknown'` | Yes | Only runs if BOTH `/api/safe-havens` AND Mappls Nearby return 0 |
| Curated `PUNE_SAFE_HAVENS` + `PAN_INDIA_OPEN_DATA.pmbjp_247_pharmacies` (`liveShelterService.ts:280`) | `'curated'` | PMBJP filtered by `p.verified === true` (0/17 pass today); Pune only within `lat 18.2..18.9, lon 73.5..74.2` | Yes | **0 outside Pune** |
| **Synthetic havens (`generateLocalEmergencyHavens`)** | — | **CONFIRMED DELETED** (grep returns 0 matches; `tests/behavioral.test.ts` F-01 passes). Empty state shows `"No verified havens nearby. Call 112"` with `tel:112` links. | — | — |

*(Note one leftover bug in `src/components/Sidebar/LocationSearchBox.tsx:108-115`: quick-button "Nearest Police/Hospital" still creates a `fallbackHaven` offset by `±0.0028°` from `userCoords` if `locatedFiltered` is empty!)*

### 3.7 Hazards & Crowdsourced Reports Lifecycle
- **Backend (`api/main.py:227-259`):** Validates India bounds, escapes HTML (`html.escape`), caps `photoUrl` at 256 KB, rate-limits at 5/60s per IP, requires 3 reports within 200m over 6 hours (`affects_routing = nearby_count >= 3`), and stores in SQLite `citizen_reports`. **HOWEVER, `_RECENT_REPORT_COORDS` and `_REPORT_IP_HITS` live only in RAM (reset on restart), and 1 attacker from 1 IP can submit 3 reports at the same coordinate in 1 second (3 < 5 rate limit!) to trigger quorum immediately.**
- **Frontend (`src/App.tsx:894-899`):** `ReportHazardModal` calls `handleNewCitizenReport()` which **NEVER calls `POST /api/reports`**. It appends directly to React `citizenReports` and `dynamicEvents` state (affecting routing immediately in that browser tab with zero quorum, zero backend persistence, and snapping against `PUNE_EDGES` in `hazardService.ts:18` even when the user is in Delhi!). On page refresh, all user reports disappear and revert to `INITIAL_CITIZEN_REPORTS` (Pune samples).

---

## PART 4: VERIFIED BEHAVIOR (LIVE RUNS)

All tests executed live against `uvicorn api.main:app` (`127.0.0.1:8000`) and `vite` (`127.0.0.1:5173`) on 2026-11-18 with `.env` `MAPPLS_API_KEY=dxzt...`.

### 4.1 Five Real Indian Route Pairs × 3 Runs (Fresh Browser Contexts via `getOrchestratedRoutes`, `two_wheeler`)

| Pair | Run | Latency | Safe (Engine / Dist / Dur / Pts / Score / Ident / Div) | SwiftSafe (Engine / Dist / Dur / Score / Div) | Fastest (Engine / Dist / Dur / Score) | Transit (Score) | Deterministic (3/3)? |
|---|---|---|---|---|---|---|---|
| **Delhi**: CP → IGI | 1 / 2 / 3 | `3717ms` / `528ms` / `537ms` | `mappls` / `19818m` / `26m` / 537 / `45` / `F` / `169m`\* | `mappls` / `19818m` / `26m` / `45` / `169m`\* | `mappls` / `19818m` / `26m` / `45` | `79` (hardcoded) | **YES** (3/3 identical) |
| **Ahmedabad**: SG Hwy → Sola | 1 / 2 | `986ms` / `534ms` | `mappls` / `5792m` / `7m` / 93 / `48` / `T` / `0m` | `mappls` / `5792m` / `7m` / `48` / `0m` | `mappls` / `5792m` / `7m` / `48` | `79` | **NO** (2 unique; Run 3 hit own backend `HTTP 429` per-IP 30/60s cap!) |
| **Ahmedabad** (Run 3) | 3 | `653ms` | `osrm` / `6339m` / `7m` / 133 / `52` / `F` / `382m` | `osrm` / `5797m` / `5m` / `46` / `0m` | `osrm` / `5797m` / `5m` / `46` | `79` | ↑ |
| **Bengaluru**: Koramangala → Bellandur | 1 / 2 / 3 | `661ms` / `662ms` / `1598ms` | `osrm`† / `7333m` / `9m` / 167 / `53` / `F` / `85m`\* | `osrm`† / `7333m` / `9m` / `53` / `85m`\* | `osrm`† / `7333m` / `9m` / `53` | `79` | **YES** (all on OSRM due to 429) |
| **Mumbai**: BKC → Bandra West | 1 & 3 | `885ms` / `900ms` | `osrm`† / `7550m` / `9m` / 220 / `46` / `F` / `60m`\* | `osrm`† / `7550m` / `9m` / `46` / `60m`\* | `osrm`† / `7550m` / `9m` / `46` | `79` | **NO** (Run 2 had **mixed `osrm` + `offline_fallback`**!) |
| **Mumbai** (Run 2) | 2 | `923ms` | `osrm`† / `8422m` / `12m` / 275 / `47` / `F` / `0m` | `osrm`† / `8422m` / `12m` / `47` / `0m` | **`offline_fallback`** / `4182m` / `9m` / `0` (2 pts) | `79` | ↑ |
| **Bhuj (Tier-2)**: Bhuj → Madhapar | 1 & 2 | `936ms` / `882ms` | `osrm`† / `11217m` / `17m` / 343 / `47` / `F` / `0m` | `osrm`† / `11217m` / `17m` / `47` / `0m` | **`offline_fallback`** / `8291m` / `18m` / `0` (2 pts) | `79` | **NO** (Run 3 recovered OSRM on Fastest) |
| **Bhuj** (Run 3) | 3 | `1050ms` | `osrm`† / `10933m` / `14m` / 385 / `45` / `F` / `150m` | `osrm`† / `11518m` / `14m` / `46` / `4671m` | `osrm`† / `10933m` / `14m` / `45` | `79` | ↑ |

*\*False divergence reported by `analyzeRouteDivergence` vertex-stride bug on identical routes. †Fell back to OSRM because backend `PER_IP_MAX_REQUESTS = 30/60s` triggered on request #31 (each search fires 5 `/api/mappls/route` calls, and rate limit runs BEFORE the RAM cache check!). In isolated Step 7 testing without hitting the 30/60s cap, all 5 pairs returned Mappls HTTP 200 in 249–353ms.*

### 4.2 Out-of-India & Network-Disabled Runs
- **Out-of-India (`[51.5072, -0.1276]` → `[48.8566, 2.3522]`, 74ms):** Rejected cleanly with Error: `"Route rejected: origin and destination must both be within India bounds (lat 6.5–37.5, lon 68.0–97.5)."` (`WORKS`).
- **Network-Disabled (Delhi CP → IGI, `context.set_offline(True)`, 41ms):**
  - `route_safe`: `engineSource='offline_fallback'`, `isOfflineSynthetic=true`, `17073m`, `37m`, `3 pts`, `score=0`.
  - `route_balanced`: `engineSource='offline_fallback'`, `isOfflineSynthetic=true`, `14846m`, `32m`, `2 pts`, `score=0`.
  - `route_fastest`: `engineSource='offline_fallback'`, `isOfflineSynthetic=true`, `14846m`, `32m`, `2 pts`, `score=0`, **but `warningNotice` still says `"interior cuts"`**.
  - `route_transit`: `engineSource='offline_fallback'`, `isOfflineSynthetic=true`, `17073m`, `37m`, `3 pts`, **`score=79` (BUG!)**, `warn=null`.
  - `divergenceAnalysis`: `null` (`WORKS`).

### 4.3 Live `/api/mappls/*` Endpoint Probes (Masked Key `dxzt...`)

| Endpoint | HTTP | Latency | Observed Response Summary |
|---|---|---|---|
| `GET /api/mappls/status` | `200` | `463ms` | `available: true, reason: "ok", quota_used_estimate: 1, quota_daily_limit: 1000, quota_cutoff: 800` |
| `GET /api/mappls/route` (Delhi CP→IGI) | `200` | `525ms` | `source: "mappls"`, `19818m`, `26m`, `537` GeoJSON points, `3` alternatives |
| `GET /api/mappls/nearby` (Delhi CP, `police`) | `200` | `333ms` | `count: 10`, first: `Karyalaya Sahayak Aayukt Police` (`eLoc: Q0GNYS`, `306m`, **`coordinates: null`**, `hoursConfidence: "likely"`) |
| `GET /api/mappls/autosuggest` (`Lal Qila Dilli`) | `200` | `284ms` | `count: 5`, first: `Lal Qila Gate` (`eLoc: UNVO38`, `Lal Qila, New Delhi, Delhi, 110006`, **`coordinates: null`**) |

### 4.4 Backend Endpoint Fuzzing (34 Cases — **3 Real HTTP 500s Found!**)

| Endpoint | Payload / Case | HTTP | Root Cause (`file:line`) |
|---|---|---|---|
| **`POST /api/routes/calculate`** | **Valid** Delhi CP → IGI JSON | **`500`** | `KeyError: 'lat'` at `api/main.py:417` — `get_all_safe_havens()` returns `coordinates: [lat, lon]`, not `lat`/`lon` keys! |
| **`POST /api/ride/session`** | `{"ride_id":"r1","pickup_lat":NaN,...}` | **`500`** | `RideSessionModel` (`api/main.py:578`) lacks `allow_inf_nan=False`; FastAPI crashes serializing `NaN` back to JSON |
| **`POST /api/safety/analyze-hazard-risk`** | `{"coordinates":[28.6,77.2],"lighting_score":null,"amenity_density":null}` | **`500`** | `TypeError: unsupported operand type(s) for *: 'NoneType' and 'float'` at `api/main.py:638` |
| `POST /api/location-share/update` | `latitude: NaN` AND `latitude: 99999, longitude: -99999` | `200` (should be `422`) | `LocationUpdateRequest` (`api/main.py:567`) has zero finite/India bounds checks |
| `POST /api/safety/analyze-hazard-risk` | `{"coordinates": []}` / `lighting_score: NaN` | `200` (should be `422`) | Silently defaults to Pune `[18.5204, 73.8567]` and returns fake `"risk_score": 5.0` |
| All other 27 fuzz cases (`/api/safety/score`, `/api/telemetry/check`, `/api/reports`, `/api/scada/grievance`, `/api/safe-havens`, `/api/footfall/live`, `/api/mappls/*`) | `NaN`, out-of-India, empty `{}`, oversized arrays/strings/photos, bad enums | `422` | Properly rejected (`WORKS`) |

### 4.5 Headless Browser (Playwright) Full App & Map Layer Audit (`1440×900` & `375×812`)
- **Route cards visible in:** `3872ms`.
- **Total external/API requests for 1 route page load:** **107** (`80+` Google map tiles, **`10x /api/mappls/route`** from React StrictMode double-mount × 5 solver calls, `3x /api/mappls/nearby`, `2x /api/mappls/status`, `2x api.open-meteo.com`, `4x Overpass`, `1x /api/safe-havens`, `1x OSRM DE` for Transit).
- **Console errors (4 on load):**
  - `2x` `Blocked call to navigator.vibrate because user hasn't tapped on the frame...`
  - `2x` `Failed to load resource: the server responded with a status of 502 ()` (from `overpass-api.de` & `lz4.overpass-api.de` via `liveClosureService.ts`/`liveTransitService.ts`, plus `HTTP 429` on Overpass!).
- **Map layers switched live (all 6 layers in `.map-layer-dropdown-menu` — note all 6 are `<div onClick>`, not `<button>`!):**

| Layer Label | Tile Requests | Tile Errors | Observed Tile Host |
|---|---|---|---|
| `Google Maps Roadmap` | 20 | 0 | `mt{0-3}.google.com/vt/lyrs=m` (unofficial scraping) |
| `NASA Black Marble Night (~500m)` | 1 | 0 | `gibs.earthdata.nasa.gov/.../GoogleMapsCompatible_Level8/8/...` (single zoom-8 tile upscaled across zoom-13!) |
| `Google Satellite Hybrid` | 20 | 0 | `mt{0-3}.google.com/vt/lyrs=y` |
| `Google Physical Terrain` | 20 | 0 | `mt{0-3}.google.com/vt/lyrs=p` |
| `Night Street Map` | 20 | 0 | `a.tile.openstreetmap.org/13/...` + CSS invert/dark filter |
| `OpenStreetMap Classic` | 0 (cached) | 0 | Reuses browser-cached `tile.openstreetmap.org` tiles from Night Street Map |

- **Mobile (`375×812`, geolocation denied):** `scrollWidth=375 === innerWidth=375` (0 horizontal overflow), 2 console errors (Overpass/vibrate), `tel:112` links present (`2x`), **no `tel:181` link rendered on main screen** (only inside modals).
- **Unbacked UI Claims Observed Live on Delhi CP → IGI:**
  1. Safe card claims `"Continuous Lighting"` and `"Maximizes continuous street illumination and 24/7 verified police shelters"` despite 0 Delhi lighting polygons and 0 Delhi coordinate-bearing shelters.
  2. Fastest card claims `"4 High-Risk Unlit Cuts"` and `"Generic GPS Default"` on the **exact same 19.8 km / score 45 route** as Safe.
  3. Transit card shows **`79` safety score** (beating Safe's `45` by +34 points!) from hardcoded constants.
  4. Footer displays `"Zero-Tracker Privacy Notice"` & `"DPDPA 2023"` while `realtimeTelemetryBridge.ts:112` posts live unencrypted GPS JSON to public `https://ntfy.sh/`.

---

## PART 5: DATA COVERAGE

### 5.1 Per-City Empirical Coverage (25 km Radius Around City Center)

| City | SQLite `safe_havens` | SQLite `spatial_pois` (Geofabrik) | SQLite `civic_dark_spots` | SQLite `scada_feeders` | `panIndiaOpenData` Lighting Polygons | `panIndiaOpenData` PMBJP (Verified / Total) | Live Mappls Nearby (`pol`/`hsp`/`phm`, **no coords!**) |
|---|---|---|---|---|---|---|---|
| **Pune** | 20 | 0 | 4 | 5 | 1 | 0 / 1 | `UNVERIFIED` (not probed in 5-city Step 7 set) |
| **Delhi** | 0 | 0 | 0 | 0 | 0 | 0 / 1 | 10 / 10 / 10 (30 total, 0% coords, 0% hours) |
| **Mumbai** | 5 | 0 | 1 | 0 | 0 | 0 / 1 | 10 / 10 / 10 (30 total, 0% coords, 0% hours) |
| **Bengaluru** | 0 | 0 | 0 | 0 | 1 | 0 / 1 | 10 / 10 / 10 (30 total, 0% coords, 0% hours) |
| **Ahmedabad** | 0 | 0 | 0 | 0 | 1 | 0 / 1 | 10 / 10 / 10 (30 total, 0% coords, 0% hours) |
| **Jaipur** | 0 | 0 | 0 | 0 | 0 | 0 / 1 | `UNVERIFIED` (Overpass fixture only) |
| **Bhuj** | 0 | 0 | 0 | 0 | 0 | 0 / 0 | 10 / 10 / 10 (30 total, 0% coords, 0% hours) |

*(Static TS files: `src/data/safeHavens.ts` has 37 entries—Maharashtra only; `src/data/civicAdminData.ts` has 14 dark spots/tickets—Pune only; `src/data/punePois.ts` has 14 POIs—Pune only.)*

### 5.2 Geofabrik India Ingest Status
- **Has `scripts/ingest_geofabrik_india.py` been run?** **NO.** `SELECT COUNT(*) FROM spatial_pois` in `api/surakshit_local.db` is **`0`**. Only unit test `test_f14_spatial_store_and_coverage.py` exercises the script against a tiny temporary XML fixture.

### 5.3 UI Coverage Messaging vs. Numbers
- On Delhi CP → IGI, `RouteComparisonCard.tsx:140-153` displays `"Limited data here: Only 0 verified local safe haven(s) indexed near this route. In an emergency, dial 112."` — **this matches `spatial_pois = 0`**, **HOWEVER** once `fetchLiveSafeHavens` resolves with 30 Mappls Nearby POIs (`coordinates: null`), `originHavensCount` becomes `30` (hiding the `"Limited data here"` banner!), even though **all 30 have `coordinates: null`** and therefore contribute **0 map pins and 0 corridor shelter coverage (`0 Havens on Corridor`)**!

---

## PART 6: TESTS AND QUALITY

### 6.1 Complete Test Inventory & Classification

| Test File | Runner | Tests | Class | What It Actually Tests | Passes Offline? |
|---|---|---|---|---|---|
| `tests/behavioral.test.ts` | Vitest | 6 | 5 `FIXTURE-BASED`, 1 `BEHAVIORAL` | F-01 no synthetic havens, F-06 India bbox & >3000km rejection, F-02/15 offline synthetic flag, F-07 identical geometry → identical score, F-08 NASA ~500m disclaimer, F-11 request count ≤6 | Yes |
| `tests/mappls_step2_routing.test.ts` | Vitest | 2 | `FIXTURE-BASED` | Mappls 200 primary routing + 503/429 OSRM fallback via mocked `fetch` | Yes |
| `tests/mappls_step3_havens.test.ts` | Vitest | 2 | `FIXTURE-BASED` | Mappls Nearby + spatial store merge, 50m/name dedup, `hoursConfidence`, `coordinates: null`, 429 fallback | Yes |
| `tests/mappls_step4_autosuggest.test.ts` | Vitest | 2 | `FIXTURE-BASED` | Mappls Autosuggest first for 4 Indian queries, foreign-address filtering, 503 Photon fallback | Yes |
| `tests/test_f05_f10_f12_api_security.py` | unittest | 4 | `BEHAVIORAL` | FastAPI `TestClient`: CORS evil origin, `/api/health`, audit fuzz cases (partial!), report HTML escape/rate-limit/quorum | Yes |
| `tests/test_f14_spatial_store_and_coverage.py` | unittest | 2 | `BEHAVIORAL` | FastAPI `TestClient` non-Pune `/api/safe-havens` + `ingest_geofabrik_india.py` on temp OSM XML | Yes |
| `tests/test_mappls_step1_proxy.py` | unittest | 4 | `BEHAVIORAL` (mocked upstream) | FastAPI `TestClient`: 503 missing creds, 422 validation, 401/429/timeout error mapping, 80% daily quota cutoff | Yes |
| `tests/test_mappls_step5_cache_dedup.py` | unittest | 2 | `BEHAVIORAL` (mocked upstream) | 10 concurrent identical `/route` & `/nearby` requests → exactly 1 upstream call + RAM cache hit | Yes |
| `tests/test_mappls_step6_ui_honesty.py` | unittest + Playwright | 2 | `FIXTURE-BASED` (real Chromium + Vite, stubbed API) | Mappls down → zero `"Mappls"` in DOM + OSRM note; Mappls mixed → pill only on Mappls card | Yes (needs local port) |
| `tests/smoke/live_network_smoke.test.mjs` | `node:test` | 3 | `BEHAVIORAL` (live net) | Live HTTP 200 checks to OSRM DE, Photon, NASA GIBS PNG | **NO** (fails offline) |
| `tests/f01_safe_havens_honesty.test.mjs` | `node:test` | 1 | `STRUCTURAL` + `FIXTURE-BASED` | Legacy duplicate of `behavioral.test.ts`; breaks bare `vitest run` | Yes |
| `tests/f02_f15_offline_synthetic.test.mjs` | `node:test` | 1 | `FIXTURE-BASED` | Legacy duplicate of `behavioral.test.ts` | Yes |
| `tests/f03_no_false_mappls_claims.test.mjs` | `node:test` | 1 | `STRUCTURAL` (**BROKEN**) | `fs.readFileSync` substring check forbidding `"Mappls"` in `RouteComparisonCard.tsx` — **currently FAILS** | Yes (fails) |
| `tests/f04_no_secret_leaks.test.mjs` | `node:test` | 1 | `STRUCTURAL` | Substring grep for old key prefixes in `src/` and `dist/` | Yes |
| `tests/f06_india_bounds_geocoding.test.mjs` | `node:test` | 1 | `STRUCTURAL` / `FIXTURE-BASED` | Legacy duplicate of `behavioral.test.ts` | Yes |
| `tests/f07_geometry_scoring.test.mjs` | `node:test` | 1 | `FIXTURE-BASED` | Legacy duplicate of `behavioral.test.ts` | Yes |
| `tests/f08_nasa_footfall_honesty.test.mjs` | `node:test` | 1 | `STRUCTURAL` | Checks static return object of `getNasaNightRadianceLux()` (which is `DEAD` in app!) | Yes |
| `tests/f09_f13_layers_and_modal.test.mjs` | `node:test` | 1 | `STRUCTURAL` | `fs.readFileSync` checks string `'nasa_night'` in `MapCockpit.tsx` & file absence of `AISettingsModal.tsx` | Yes |
| `tests/f11_request_storm_control.test.mjs` | `node:test` | 1 | `FIXTURE-BASED` | Legacy duplicate of `behavioral.test.ts` | Yes |

**Counts per Class (38 total tests across 19 files):**
- `BEHAVIORAL`: **16** (42%) — 13 backend `TestClient`/ASGI + 3 live network smoke
- `FIXTURE-BASED`: **17** (45%) — Vitest + Playwright + legacy `node:test` duplicates
- `STRUCTURAL`: **5** (13%) — source-file substring greps (`f03`, `f04`, `f08`, `f09_f13`, part of `f01`)
- `VACUOUS`: **0** (though `f08` tests a dead helper unimported by the app)

### 6.2 Ten Weakest Tests
1. `tests/f03_no_false_mappls_claims.test.mjs` — Obsolete `readFileSync` grep; fails today and breaks `node --test`.
2. `tests/f09_f13_layers_and_modal.test.mjs` — Pure regex on `MapCockpit.tsx` text; cannot detect broken tile loading or `<div onClick>` a11y bugs.
3. `tests/f08_nasa_footfall_honesty.test.mjs` — Tests `getNasaNightRadianceLux()` in `nasaBlackMarbleService.ts`, which is **DEAD code** never imported by `src/`.
4. `tests/behavioral.test.ts` (F-08 test) — Same: asserts static return value of dead `nasaBlackMarbleService.ts`.
5. `tests/f04_no_secret_leaks.test.mjs` — Checks only known past prefixes; missed hardcoded Firebase `"AIza..."` in `src/config/firebase.ts` & `dist/`.
6. `tests/test_f05_f10_f12_api_security.py` (`test_all_audit_fuzz_cases_return_4xx_never_500`) — Missed 3 real HTTP 500s (`/api/routes/calculate` valid request, `/api/ride/session` NaN, `/api/safety/analyze-hazard-risk` null) because it didn't fuzz those endpoints!
7. `tests/f01_safe_havens_honesty.test.mjs` — Legacy duplicate of `behavioral.test.ts` that crashes bare `pnpm exec vitest run`.
8. `tests/f02_f15_offline_synthetic.test.mjs` — Legacy duplicate; never checks `route_transit.safetyScore` (missed `score=79` offline bug!).
9. `tests/f07_geometry_scoring.test.mjs` — Legacy duplicate; never checks `transitRouteEngine.ts` (missed hardcoded 79 score!) or `analyzeRouteDivergence` on identical 537-pt polylines.
10. `tests/f11_request_storm_control.test.mjs` — Legacy duplicate; tested OSRM-only count (`<=6`), missed that real browser startup fires **107 requests** (including 10 `/api/mappls/route` calls that blow the backend's 30/60s per-IP rate limit!).

### 6.3 Critical Coverage Gaps & Offline-Pass Check
- **No tests exist for:** (1) offline fallback UI rendering in Playwright; (2) mixed-engine route comparison (`mappls`/`osrm`/`offline_fallback` in one `RouteCollection`); (3) `transitRouteEngine.ts` scoring & offline score; (4) `analyzeRouteDivergence` on dense (>500 pt) identical polylines; (5) `POST /api/routes/calculate`, `POST /api/ride/session`, `POST /api/location-share/update`, `POST /api/safety/analyze-hazard-risk`; (6) frontend-to-backend report submission & single-IP quorum bypass; (7) Mappls OAuth2 live token refresh against `outpost.mappls.com`; (8) `realtimeTelemetryBridge.ts` privacy/encryption.
- **Tests passing with network unplugged despite claiming network coverage:** Only `tests/smoke/live_network_smoke.test.mjs` truly requires live network (fails offline). All Vitest & Python tests mock `fetch`/`_http_get` and pass offline — honest in their test names, except `f11` does not test real live browser request volume.

---

## PART 7: SECURITY AND OPERATIONS

### 7.1 Secret Scan Results (Masked to First 4 Chars Only)

| Scope | Findings | Details |
|---|---|---|
| `src/` | **1** | `src/config/firebase.ts:14` — hardcoded fallback `AIza...` (len 39, demo Firebase Web key) |
| `dist/` (fresh `pnpm run build`) | **1** | `dist/assets/index-DkKIdkrB.js:2` — same fallback `AIza...` bundled by Vite (`check_dist_secrets.mjs` passes because it excludes Firebase web demo key; 0 Mappls/xAI/Groq keys in `dist/`) |
| `tests/fixtures/` | **0** | Clean |
| `api/` & `scripts/` | **0** | Clean (reads `.env` at runtime only) |
| `git diff master..HEAD` | **0** | Clean (`.env` untracked) |
| **Full Git History (34 commits)** | **2 commits** | `89201a1` (`.env.example`, `src/config/firebase.ts`) & `eaebc59` (`src/config/firebase.ts`) contain `AIza...`. Earlier audit remediation commit `2c0e746` also removed a hardcoded Mappls key from history — **exact commit `eaebc59`/`6b4f3de` prior to `2c0e746` should be treated as compromised; rotate the old key if not already revoked**, and rotate active `dxzt...` because it was pasted in chat during development. |

### 7.2 Upstream Query-String Token Leakage Check (`api/mappls.py`)
- `api/mappls.py:262,266` appends `?access_token={cred_a}` to `full_url` before calling `_http_get(full_url)`.
- **Explicit HTTPException & catch blocks (`api/mappls.py:224-299`):** SAFE — every `except httpx.HTTPError as exc` returns only `exc.__class__.__name__` (never `str(exc)` or `full_url`), and no `print()`/`logger` statements print `full_url`.
- **Residual Risk (`MEDIUM`):** If `httpx` or `uvicorn` is ever run with `LOG_LEVEL=debug`, `httpx`'s built-in `INFO`/`DEBUG` logger logs full outbound request URLs (`HTTP Request: GET https://route.mappls.com/...?access_token=...`), which would leak the static key into server logs!

### 7.3 CORS, Auth, Validation, Rate Limits & Multi-Worker Reality
- **CORS (`api/main.py:69-78`):** `allow_origins` defaults to `localhost:5173, 127.0.0.1:5173`, `allow_credentials=False`, wildcard `*` stripped. (`WORKS`)
- **Authentication:** **ZERO authentication** on ALL 20 backend endpoints (including write endpoints `/api/reports`, `/api/location-share/update`, `/api/ride/session`).
- **Rate Limits:**
  - `/api/reports`: 5/60s per IP in RAM (`_REPORT_IP_HITS`). Resets on restart; fails across multiple workers; bypassable behind reverse proxy (`request.client.host` sees proxy IP unless `X-Forwarded-For` trusted).
  - `/api/mappls/{route,nearby,autosuggest}`: 30/60s per IP in RAM (`_ip_hits`) — **checked BEFORE RAM cache (`api/mappls.py:432,501,589`), causing self-DoS after ~6 searches/min!**
  - All other endpoints: **unrated**.
- **Privacy Blocker (`src/services/realtimeTelemetryBridge.ts:44-53,112`):** Broadcasts live GPS coordinates, commuter name, battery, vehicle number, and route in **unencrypted plaintext** to public `https://ntfy.sh/sp_<fnv1a32>_<tripId>` with a hardcoded salt. Anyone who guesses or observes `tripId` (default `tr_89f2a41d`) can track the user in real time!

### 7.4 Quota Controls
- Configured daily limit: `MAPPLS_DAILY_QUOTA=1000` (80% hard cutoff = `800` → HTTP 429 `MAPPLS_DAILY_QUOTA_CUTOFF`).
- **Actual provider limit:** **UNKNOWN / UNVERIFIED.** Mappls returns zero `X-RateLimit-*` or quota headers; the true daily/monthly cap depends on the account's Mappls Cloud Console plan and is not visible via API.
- **Failure behavior at 80% cutoff:** Tested in `test_mappls_step1_proxy.py` → returns HTTP 429; frontend falls back to OSRM. **Risk:** Counter is in-memory per worker (resets on restart; multiplied by worker count).

### 7.5 Dependency & Data License Audit
- **npm Production Vulnerabilities (`pnpm audit --prod` — 6 vulnerabilities: 2 HIGH, 3 MODERATE, 1 LOW):**
  - `HIGH`: `@grpc/grpc-js <1.13.6` (via `firebase`) — `GHSA-m9gg-hp2v-232j` (auth context bypass)
  - `HIGH`: `re2js >=2.2.0 <2.8.7` (via `firebase`) — `GHSA-gg6h-894w-4m9c` (quadratic-time ReDoS)
  - `MODERATE`: `uuid <11.1.1`, `glob <=14.0.1`, `minimatch <11.0.1` (all via `@capacitor/cli` — mistakenly listed in `dependencies` instead of `devDependencies`!)
  - `LOW`: `@grpc/grpc-js <1.13.6` — `GHSA-f596-whhp-79r4`
- **Outdated npm packages (`pnpm outdated`):** `firebase` (`13.0.0`→`13.4.0`), `vite` (`6.4.4`→`8.3.8`), `typescript` (`5.7.3`→`7.0.2`), `lucide-react` (`1.55.0`→`1.74.0`), `@capacitor/*` (`8.5.3`→`8.6.2`).
- **Outdated Python backend packages (`pip list --outdated`):** `fastapi` (`0.141.1`→`0.164.0`), `uvicorn` (`0.52.1`→`0.54.0`), `pydantic` (`2.13.4`→`2.14.3`), `starlette` (`1.6.0`→`1.10.0`), `playwright` (`1.64.0`→`1.65.2`). Note: `api/requirements.txt` declares unused `sqlalchemy` and `aiosqlite` (neither installed).
- **Data Licensing & ToS Audit:**
  - **Google Maps Tiles (`mt{0-3}.google.com/vt/lyrs=...`):** **DIRECT ToS VIOLATION.** Scraping Google tile servers without Maps JavaScript API / Map Tiles API key violates Google Maps Platform Terms of Service §3.2.3.
  - **OpenStreetMap / OSRM / Overpass / Nominatim (ODbL):** Requires `© OpenStreetMap contributors` attribution (present on OSM layers, missing when Google basemap + OSRM routing are combined) and prohibits heavy production traffic on public demo servers (`router.project-osrm.org`, `overpass-api.de`, `nominatim.openstreetmap.org`).
  - **NASA GIBS Black Marble:** Public domain (NASA EOSDIS), attribution present (`MapCockpit.tsx:193`).
  - **Mappls (MapmyIndia) Terms:** **UNVERIFIED (full legal text not fetched/reviewed in this audit).** Current implementation assumes standard commercial restrictions (RAM-only short-TTL cache, no persistent storage of raw JSON, visible `Powered by Mappls (MapmyIndia)` attribution), which must be verified against the signed Mappls Cloud Terms before launch.

---

## PART 8: KNOWN ISSUES AND TECHNICAL DEBT

| ID | Severity | Area | Problem | Evidence (`file:line` or command) | Suggested Fix | Effort |
|---|---|---|---|---|---|---|
| **ISS-01** | **BLOCKER** | Security / Privacy | Live commuter GPS, name, route & vehicle number are broadcast in **unencrypted plaintext** to public `https://ntfy.sh/sp_<fnv1a>_<tripId>` with hardcoded salt; contradicts "Zero-Tracker / DPDPA 2023" claims | `src/services/realtimeTelemetryBridge.ts:44-53,112`; `src/App.tsx:179,785-801` | Remove `ntfy.sh`; implement authenticated backend WebSocket/SSE relay with random 128-bit tokens, TLS, and TTL expiry | M |
| **ISS-02** | **BLOCKER** | Legal / Maps | Default basemap scrapes unofficial `mt{0-3}.google.com/vt` tiles without a Google Maps API key (ToS violation; breaks if Google blocks) | `src/components/Map/MapCockpit.tsx:185,199,206`; `EnterpriseCockpit.tsx:155`; `ZeroInstallGuardianView.tsx:92` | Switch default basemap to licensed MapTiler / Protomaps / self-hosted OSM vector tiles with proper ODbL attribution | M |
| **ISS-03** | **BLOCKER** | Routing / Honesty | `route_transit` hardcodes `safetyScore = 79` (`lighting=0.76, activity=0.88, transit=0.94`), **beating Safe (`45`) by +34 pts** on Delhi CP→IGI and displaying **`79/100` even on an offline 3-point straight line!** | `src/engine/routing/transitRouteEngine.ts:16-23`; Part 4 live output (`Delhi` & `Offline`) | Replace with `evaluateCorridorFactors()`, set `safetyScore=0` when offline, and wire `engineSource` honestly (or hide Transit until real GTFS data exists) | S |
| **ISS-04** | **BLOCKER** | Backend Stability | 3 live **HTTP 500s**: (a) `POST /api/routes/calculate` crashes with `KeyError: 'lat'` on every valid request; (b) `POST /api/ride/session` crashes on `NaN`; (c) `POST /api/safety/analyze-hazard-risk` crashes on `null` | `api/main.py:417,578,638`; Part 4 fuzz log (`api_8000.log:6-62,84,202-205`) | Fix `h["coordinates"][0/1]` in `api/main.py:417`; add `Field(..., allow_inf_nan=False)` & India bounds to `LocationUpdateRequest`, `RideSessionModel`, `HazardRiskRequest` | S |
| **ISS-05** | **BLOCKER** | Safe Havens / Mappls | Mappls static-key Nearby returns **`coordinates: null` (0% lat/lon)** → 0 map pins plotted, 0 corridor shelter math contribution, and hides `"Limited data here"` banner once 30 null-coord Mappls POIs load! | `api/mappls.py:467-476`; Part 4/Step 7 live runs (`with_lat_lon=0%`); `RouteComparisonCard.tsx:136` | Either ingest Geofabrik India OSM into `spatial_pois` (gives exact coords Pan-India) OR upgrade Mappls to OAuth2 + Place Details; count only located havens in coverage banner | M |
| **ISS-06** | **HIGH** | Rate Limit / Perf | Per-IP rate limit (`30/60s`) runs **before** RAM cache check, while 1 route load fires **10 `/api/mappls/route` calls** (5 solver calls × StrictMode double-mount) → self-DoS HTTP 429 after ~3–6 searches! | `api/mappls.py:432`; `api_8000.log:217-291`; Part 4B audit (`107` total reqs, `10x /api/mappls/route`) | Check RAM cache before incrementing IP/quota counters; deduplicate direct route fetch once in `routeOrchestrator.ts` and pass candidates to solvers | S |
| **ISS-07** | **HIGH** | Routing / Divergence | `analyzeRouteDivergence` strides `coordsB` by `len/50` (`stepB=10` on 537 pts) and falsely reports **169m divergence on two identical routes**; also Safe/Swift/Fastest can mix `mappls`/`osrm`/`offline_fallback` in one comparison | `src/engine/routing/routeHelpers.ts:520-539`; Part 4 live output (`Delhi 169m`, `Mumbai Run 2` mixed `osrm`+`offline_fallback`) | Compute exact point-to-segment distance (or check `coordsA === coordsB` / dense check) before declaring divergence; enforce single engine per comparison or badge non-comparable ETAs | M |
| **ISS-08** | **HIGH** | Data Coverage | Geofabrik India ingest has **never been run** (`spatial_pois = 0` rows); `panIndiaOpenData.json` has only **3 lighting polygons** and **0 verified PMBJP pharmacies**; outside Pune `activity/transit/emergency` hit default floors (`0.35/0.40/0.20`) | `api/surakshit_local.db` inspection; `src/data/panIndiaOpenData.json`; Part 4 Delhi factors | Run `scripts/ingest_geofabrik_india.py` on India PBF (or state extracts) and seed `spatial_pois`; surface real per-factor data availability (`unknown` vs floor defaults) | L |
| **ISS-09** | **HIGH** | UI Honesty / Disclaimers | Unbacked UI claims: Fastest always shows `"4 High-Risk Unlit Cuts"` & `"Generic GPS Default"` even when identical to Safe; Safe claims `"Continuous Lighting"` & `"verified police shelters"` with 0 local data; `"Maximum Shield"` is **not empirically validated as safer**; navigation disclaimer is buried in footer modal | `src/components/Sidebar/RouteComparisonCard.tsx:58,64,316,520`; `TermsOfServiceModal.tsx:122` | Derive badges strictly from actual factor deltas; show concise inline advisory disclaimer on route panel; remove hardcoded `"4 High-Risk Unlit Cuts"` copy | S |
| **ISS-10** | **HIGH** | Reports / Security | Frontend `handleNewCitizenReport` **never calls `POST /api/reports`** (client-only React state, snaps to `PUNE_EDGES` even in Delhi, bypasses quorum/rate-limit/HTML-escape). Backend quorum (3 reports) is also bypassable by 1 IP in 1s (rate limit is 5/min) | `src/App.tsx:894-899`; `src/services/hazardService.ts:18`; `api/main.py:82-83,227-259` | Wire frontend to `POST /api/reports` & `GET /api/reports`; enforce 1 vote per IP/user per 200m cluster; persist quorum/expiry in SQLite instead of RAM | M |
| **ISS-11** | **HIGH** | Overpass / Silent Errors | `liveClosureService.ts` and `liveTransitService.ts` still fire unthrottled Overpass requests on every page load, triggering **HTTP 429 & 502 console errors** and silently falling back to `PUNE_VERIFIED_ROADWORKS` | Part 4B Playwright (`429/502` on `overpass-api.de`, `lz4.overpass-api.de`); `src/services/liveClosureService.ts:102` | Stop runtime Overpass calls on page load; move closures/transit to backend spatial store or disable outside covered cities | M |
| **ISS-12** | **HIGH** | Operations / State | Backend quota (`_quota_used`), rate limits, report quorum, ride sessions & location shares live in process RAM (reset on restart, broken on multi-worker, unbounded dict growth); `DATABASE_URL=postgres://` lies in `/api/health` while opening SQLite | `api/mappls.py:67-73`; `api/main.py:85-86,180,564-565`; `api/database.py:13-15,30` | Move counters/sessions/quorum to SQLite or Redis with TTL cleanup; fix `/api/health` to report actual SQLite engine until real Postgres driver exists | M |
| **ISS-13** | **MED** | Pune Hardcoding | Leftover Pune/Maharashtra coupling: `PUNE_DARK_SPOTS` used in `calculateHazardPenalty`, `PUNE_EDGES` in `hazardService.ts`, `PUNE_VERIFIED_ROADWORKS` in closures, `LocationSearchBox.tsx:108-115` synthetic `±0.0028°` fallback haven, `weatherService.ts:33` single unkeyed cache serving Pune weather in Delhi, `/api/weather/pune` | `routeHelpers.ts:155`; `hazardService.ts:18`; `weatherService.ts:33,131`; `LocationSearchBox.tsx:108-115` | Key weather cache by rounded `(lat, lon)`; remove synthetic `fallbackHaven` in `LocationSearchBox`; scope Pune-only datasets strictly to Pune bbox | S |
| **ISS-14** | **MED** | Dead Code & Repo Hygiene | **14 dead/unimported files** in `src/` (`apiClient.ts`, `nasaBlackMarbleService.ts`, `nativeWatchdog.ts`, `overpassService.ts`, `roadCurvatureService.ts`, `RoleDropdown.tsx`, `GuardianCockpit.tsx`, `DiscreetEscortModal.tsx`, `MobileBottomSheet.tsx`, `MobileFloatingHud.tsx`, `MobileSearchModal.tsx`, `EmergencyRefugeModal.tsx`, `CommuterTelemetrySimulator.tsx`, `EventSimulator.tsx`), 17 `scratch/*.cjs` scripts, committed `.apk`/`.pdf` binaries, and 40 dirty uncommitted files | `inspect_repo_data.py` + `git status -s` | Delete dead files & `scratch/`; remove committed APK/PDFs; triage or revert the 40 dirty files on a clean branch | M |
| **ISS-15** | **MED** | Tests & Tooling | Bare `pnpm exec vitest run` fails on 10 `.test.mjs` files; `tests/f03_no_false_mappls_claims.test.mjs` fails; `package.json` `"test"` only runs `behavioral.test.ts` (skips `mappls_step2/3/4`); `api/requirements.txt` lists unused `sqlalchemy`/`aiosqlite` | `package.json:10`; `pnpm exec vitest run`; `node --test tests/f03*` | Delete obsolete `tests/f*.test.mjs` duplicates (already ported to Vitest), point `"test"` to `vitest run tests/*.test.ts`, clean `api/requirements.txt` | S |
| **ISS-16** | **MED** | Accessibility & Mobile | All 6 map layer options in `MapCockpit.tsx:1033` are `<div onClick>` (unreachable by keyboard); `navigator.vibrate` triggers 2 console errors before user gesture; `tel:181` missing from main screen; main JS chunk is `574 kB` (`145 kB` gzip) | `MapCockpit.tsx:1033`; Part 4B Playwright (`2x vibrate errors`, `index-*.js 574 kB`) | Convert layer options to `<button role="menuitem">`; gate `navigator.vibrate` behind user gesture; expose `tel:181` alongside `tel:112` in emergency bar; lazy-load heavy modals | S |
| **ISS-17** | **MED** | Dependencies / Secrets | 6 npm production CVEs (`2 high` in Firebase `@grpc/grpc-js` & `re2js`; `3 mod` via `@capacitor/cli` in `dependencies`); hardcoded demo Firebase `AIza...` ships in `dist/`; `httpx` debug logs could expose Mappls `?access_token=` | `pnpm audit --prod`; `src/config/firebase.ts:14`; `api/mappls.py:266` | Upgrade `firebase >=13.4.0`, move `@capacitor/cli` to `devDependencies`, remove hardcoded `AIza...` fallback, ensure `httpx` logger stays `WARNING+` | S |
| **ISS-18** | **LOW** | Offline UX | `route_fastest` offline fallback still attaches `"Caution: Reduced nighttime illumination... interior cuts"` instead of offline straight-line warning; `liveShelterService.ts:468` reads `localStorage` without TTL expiry check | `src/engine/routing/fastestRouteEngine.ts:103`; `src/services/liveShelterService.ts:468` | Make `fastestRouteEngine` `warningNotice` conditional on `isOfflineSynthetic`; enforce `CACHE_TTL_MS` when reading `localStorage` shelters | S |

---

## PART 9: DECISIONS AND NEXT STEPS

### 9.1 Decisions Only the Product Owner Can Make
1. **Mappls Commercial Tier & Credentials:** Upgrade to Mappls OAuth2 + Place Details (for Nearby/Autosuggest lat/lon & verified hours) OR stay on static-key Routing-only and source all map-pinned havens from a Geofabrik India OSM spatial store? Also confirm contracted daily quota & legal Mappls ToS terms.
2. **Licensed Basemap Provider:** Choose a ToS-compliant tile provider to replace scraped `mt*.google.com` tiles (e.g., MapTiler, Protomaps/PMTiles self-hosted on Cloudflare R2, or paid Google Maps Platform).
3. **Launch Geography Scope:** Launch **Pune + Mumbai only** (where curated data exists today) or invest in **Pan-India** Geofabrik OSM + municipal open-data ingestion across top 10–20 metros first?
4. **Safety Claims & Legal Liability:** Approve plain-language advisory framing (replacing `"Maximum Shield"` / `"4 High-Risk Unlit Cuts"` unvalidated claims) and verify DPDPA 2023 compliance before enabling any cross-device guardian tracking.
5. **Dirty Worktree Triage:** Decide whether to keep or discard the 40 uncommitted pre-audit modifications (`EnterpriseCockpit`, `directActionService`, `realtimeTelemetryBridge`, Android/firmware edits) currently sitting on `fix/audit-remediation`.

### 9.2 Proposed 3-Tier Roadmap

| Tier | Item | Issue IDs | Effort | Dependency |
|---|---|---|---|---|
| **Tier 1: Before ANY User Sees This** | 1. Remove `ntfy.sh` plaintext GPS broadcast & disable unauthenticated tracking | ISS-01 | S (disable) / M (replace) | None |
| | 2. Replace scraped `mt*.google.com` tiles with licensed/OSM basemap | ISS-02 | M | PO basemap decision |
| | 3. Fix 3 backend HTTP 500s (`/api/routes/calculate`, `/api/ride/session`, `/api/safety/analyze-hazard-risk`) + validate `/api/location-share/update` | ISS-04 | S | None |
| | 4. Fix `transitRouteEngine.ts` hardcoded `79` score (incl. offline `79`) & remove false `"4 High-Risk Unlit Cuts"` / unbacked claims + add inline advisory disclaimer | ISS-03, ISS-09, ISS-18 | S | PO copy sign-off |
| | 5. Fix Mappls per-IP rate limit ordering (cache-before-limit) + orchestrator direct-route dedup (cuts 10 → 2–3 calls/load) | ISS-06 | S | None |
| | 6. Fix `analyzeRouteDivergence` false divergence on identical routes + prevent mixed-engine/offline comparisons | ISS-07 | M | None |
| **Tier 2: Before Broad Launch** | 7. Run Geofabrik India OSM ingest into `spatial_pois` (or upgrade Mappls Place Details) so non-Pune cities have real coordinate-bearing havens & accurate coverage banner | ISS-05, ISS-08 | L | PO scope/tier decision |
| | 8. Wire `ReportHazardModal` to `POST /api/reports`, enforce 1-vote-per-IP/user quorum in SQLite, eliminate runtime Overpass 429/502 calls | ISS-10, ISS-11 | M | Item 7 |
| | 9. Move backend quota/rate-limits/sessions to SQLite/Redis for restart & multi-worker safety; rotate exposed Mappls key & remove hardcoded Firebase demo key; patch npm CVEs | ISS-12, ISS-17 | M | Production infra |
| | 10. Clean up Pune hardcoding (`weatherService` cache key, `LocationSearchBox` fallback), keyboard a11y (`<button>` layer switcher, `tel:181`), and broken/duplicate `.mjs` tests | ISS-13, ISS-15, ISS-16 | S–M | None |
| **Tier 3: Later** | 11. Prune 14 dead `src/` files, `scratch/`, committed APK/PDFs, and triage 40 dirty files | ISS-14 | M | PO branch decision |
| | 12. Real night lighting & transit data (municipal streetlight GIS / GTFS feeds) + empirical field validation of safety weights | ISS-08, ISS-09 | L | Civic partnerships |
| | 13. Authenticated guardian WebSocket relay, Capacitor Android verification & CI matrix (Vitest + unittest + Playwright) | ISS-01, ISS-15 | L | Tier 1 & 2 |

### 9.3 Ship Readiness Verdict
**DO NOT SHIP.** While the Mappls backend proxy (`api/mappls.py`), India-bounded geocoding, and zero-synthetic-haven guarantees work as tested, **5 live blockers** prevent exposing SurakshitPath to real night commuters: (1) live commuter GPS is leaked unencrypted to public `ntfy.sh`; (2) the default map scrapes unofficial `mt*.google.com` tiles in violation of Google ToS; (3) `route_transit` hardcodes a `79/100` safety score even on offline straight lines, outscoring the real Safe route (`45/100`) on Delhi CP→IGI; (4) three backend endpoints return unhandled HTTP 500s (including `/api/routes/calculate` on valid inputs), while Mappls rate-limiting runs before cache and self-DoSes users after ~6 searches/min; and (5) outside Pune/Mumbai, the backend spatial store has `0` ingested OSM POIs and Mappls static-key Nearby returns `coordinates: null`, leaving routing safety factors stuck at default floors while displaying unbacked `"Continuous Lighting"` / `"4 High-Risk Unlit Cuts"` copy.
