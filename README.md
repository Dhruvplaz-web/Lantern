# SurakshitPath

> **Safer Routes • Smarter Choices • Infrastructure-Based Night Navigation**

**SurakshitPath** is a night-time safety navigation web and Android (Capacitor) application focused on Indian cities (with a Pune / PCMC dataset and Pan-India routing bounds). Instead of scoring streets using crime statistics, SurakshitPath scores corridors using physical infrastructure and OpenStreetMap signals: street-lighting tags and road-class priors, nearby night activity, transit access, police and hospital proximity, and hazard reports.

It ships as a **React 19 + TypeScript + Vite** web application, a **Capacitor Android** app (`in.lantern.app`), a **FastAPI + SQLite/PostGIS** backend (`api/`), and a companion **BLE 5.3 hardware charm** specification (`hardware/`).

---

## Table of Contents

- [Key Features](#key-features)
- [How Safety Scoring Works](#how-safety-scoring-works)
- [Routing Architecture & Provider Waterfall](#routing-architecture--provider-waterfall)
- [User Roles & Views](#user-roles--views)
- [Project Structure](#project-structure)
- [Backend REST API](#backend-rest-api)
- [Database & OSM Spatial Ingestion](#database--osm-spatial-ingestion)
- [Hardware Companion (Surakshit-Kavach)](#hardware-companion-surakshit-kavach)
- [Getting Started (Local Development)](#getting-started-local-development)
- [Testing & Production Build](#testing--production-build)
- [Security & Secrets Policy](#security--secrets-policy)
- [References](#references)
- [License](#license)

---

## Key Features

- **Multi-Route Comparison**: Evaluates **Fastest**, **High-Visibility Safe**, **Balanced (Swift & Safe)**, and **Transit-Corridor** candidates along the whole route geometry with distance weighting. When candidates share the same physical road or differ by fewer than 3 safety points, the UI labels them honestly (combined card or similar safety).
- **Multi-Modal Travel Profiles**: Supports **Walking** (`pedestrian`), **Two-Wheeler** (`two_wheeler`), **Four-Wheeler** (`four_wheeler`), and **Transit-Corridor** (`transit`) modes.
- **Explainability**: Includes a **4-Factor Radar**, **TreeSHAP Waterfall** breakdown, and a per-segment inspector showing road-factor scores.
- **Dynamic Safety Preference Slider ($\beta$)**: Adjusts how strongly safety outweighs shortest distance in route impedance.
- **Nearby Police, Hospitals & Safety Shelters**:
  - Shows up to the 5 nearest police stations and 5 nearest hospitals (`amenity=hospital`, emergency-tagged ranked first), widening the search radius in steps when sparse, and listing police stations, hospitals, and Sakhi One Stop Centres under Safety Shelters.
  - 24-hour pharmacies and fuel stations with confirmed opening hours appear in a separate **Open places nearby** list (not safety shelters).
  - Direct-dial numbers link to verified official contact pages; homepage-only or unverified sources are labeled **Unconfirmed**, and entries without a direct station phone link to **Emergency Line (112)**.
  - Uses local OpenStreetMap data ingested into `api/surakshit_local.db` first, with Overpass API as fallback.
- **Emergency Tools**: Includes `tel:112` / `tel:108` dialing, an **SOS Modal** (with ErrorBoundary `tel:112` fallback, siren, screen strobe, duress PIN, and WhatsApp distress message), **Fake Call**, **Ride Shield** (Uber / Ola / Rapido handoffs + checklist), and one-time GPS coordinate sharing (`locationShareService.ts`; live cross-device telemetry pub/sub is currently disabled).
- **Live Clock & Weather**: Displays a live device clock and fetches Open-Meteo weather (refreshed every 10 minutes, on moves `> 500 m`, and when returning to foreground), marking cached data as old or unavailable when offline rather than fabricating weather numbers.
- **Multilingual Interface**: Supports **English (`en`)**, **Marathi (`mr`)**, and **Hindi (`hi`)**.

---

## How Safety Scoring Works

Segment safety is computed in [`src/engine/safetyScorer.ts`](src/engine/safetyScorer.ts) (and mirrored in [`api/main.py`](api/main.py)):

$$
S_e = \mathrm{clamp}\bigl(0.35\,L_e + 0.25\,A_e + 0.20\,T_e + 0.15\,E_e - 0.25\,R_e,\; 0.0,\; 1.0\bigr)
$$

Where each normalized factor in $[0.0, 1.0]$ represents:

| Factor | Symbol | Definition |
| :--- | :---: | :--- |
| **Illumination** | $L_e$ | Direct OSM `lit` tag when present, active streetlight outage override ($0.10$), or road-class baseline + commercial spillover POI proxy. |
| **Public Activity** | $A_e$ | $\min\bigl(1.0,\; \ln(1 + \text{ActiveNightPOIs}) / \ln(1 + 8)\bigr)$ from nearby active POI counts. |
| **Transit Proximity** | $T_e$ | $\exp(-d_{\text{transit}} / 300\text{m})$ measuring closeness to metro/bus nodes. |
| **Emergency Access** | $E_e$ | $\exp(-d_{\text{emergency}} / 1000\text{m})$ measuring closeness to police stations and hospitals. |
| **Incident Penalty** | $R_e$ | Time-decayed severity penalty ($\tau = 14\text{ days}$) from active crowd/civic hazard reports. |

Route search applies parametric edge traversal impedance using the user's safety slider $\beta$:

$$
C(e) = \mathrm{Length}(e) \cdot \bigl(1 + \beta \cdot (1 - S_e)^{1.5}\bigr)
$$

---

## Routing Architecture & Provider Waterfall

The route orchestrator ([`src/engine/routing/routeOrchestrator.ts`](src/engine/routing/routeOrchestrator.ts)) validates India geographic bounds (`lat 6.5–37.5`, `lon 68.0–97.5`, max `3000 km`) and queries available providers:

1. **Mappls (Backend Proxy via `/api/mappls/*`)**: Used only when `MAPPLS_API_KEY` or OAuth2 `MAPPLS_CLIENT_ID` / `MAPPLS_CLIENT_SECRET` are configured on the backend. Enforces an **80% daily quota cutoff** (`MAPPLS_DAILY_QUOTA`, returning `HTTP 429` once reached) and RAM-only TTL caching.
2. **OpenStreetMap / OSRM Mirrors**:
   - Primary mirror: `https://routing.openstreetmap.de/` (`routed-foot`, `routed-bike`, `routed-car`)
   - Secondary fallback: `https://router.project-osrm.org/`
   - Requests full geometry and turn-by-turn maneuvers (`steps=true`).
3. **Local Corridor Graph & Offline Fallback**: Uses the Pune corridor graph ([`src/engine/graphRouter.ts`](src/engine/graphRouter.ts)) and IndexedDB cache ([`src/services/offlineRoutingStore.ts`](src/services/offlineRoutingStore.ts)), or falls back to an explicitly labeled offline straight-line estimate (`isOfflineSynthetic: true`) if routing providers are unreachable.

---

## User Roles & Views

| Role | Component | Purpose |
| :--- | :--- | :--- |
| **Commuter** | `src/App.tsx`, `src/components/Sidebar/*` | Route comparison, voice guidance, weather card, nearby emergency services, Ride Shield, and SOS tools. |
| **Civic Admin** | `src/components/Admin/CivicAdminDashboard.tsx` | Dark-spot prioritization, citizen hazard triage, and SCADA streetlight feeder status & grievance dispatch. |
| **Guardian** | `src/components/Guardian/GuardianCockpit.tsx`, `ZeroInstallGuardianView.tsx` | Companion tracking UI (live cloud relay is currently disabled pending authenticated backend relay). |
| **Volunteer** | `src/components/Volunteer/VolunteerCockpit.tsx` | *Suraksha Sahayak* community responder UI view. |
| **Enterprise** | `src/components/Enterprise/EnterpriseCockpit.tsx` | Corporate night-shift demo fleet monitor, CSV roster import, and printable trip summary (demo data; not a legal certificate). |

---

## Project Structure

```text
Lantern/
├── api/                        # FastAPI backend (Python)
│   ├── main.py                 # Core REST endpoints (routes, safety, telemetry, SCADA, weather, havens)
│   ├── mappls.py               # Mappls proxy, OAuth2 token handling, quota cutoff & RAM cache
│   ├── database.py             # PostgreSQL/PostGIS & automatic SQLite (surakshit_local.db) persistence
│   ├── requirements.txt        # Python dependencies
│   └── Dockerfile              # Container image for backend service
├── db/
│   └── schema.sql              # PostGIS schema + Pune/PCMC seed data (safe havens, dark spots, SCADA)
├── src/                        # React 19 + TypeScript + Vite frontend
│   ├── components/             # UI modules (Admin, Auth, Common, Commuter, Emergency, Enterprise, Guardian, Hardware, Legal, Map, Mobile, Navigation, Pages, Sidebar, Simulation, Volunteer)
│   ├── config/                 # API base resolver (apiBase.ts) & Firebase client config (firebase.ts)
│   ├── context/                # AuthContext
│   ├── data/                   # Curated Pune/PCMC POIs, boundaries, safe havens & corridor graph
│   ├── engine/                 # Graph router, safety scorer, Kalman filter, watchdog, ML safety model & routing engines
│   ├── services/               # Geocoding, OSRM/Mappls/Overpass routing, weather, BLE bridge, Ride Shield, localization
│   ├── types/                  # Shared TypeScript interfaces (routing.ts)
│   ├── utils/                  # Movement-threshold & spatial helpers
│   └── App.tsx                 # Main application cockpit
├── hardware/                   # Surakshit-Kavach BLE 5.3 smart safety charm
│   ├── firmware/main.c         # Zephyr RTOS C firmware
│   ├── BOM_SURAKSHIT_KAVACH.csv
│   ├── KAVACH_CIRCUIT_DESIGN.md
│   └── README.md
├── android/                    # Capacitor Android native project (in.lantern.app)
├── scripts/
│   ├── check_dist_secrets.mjs  # Post-build secret leak scanner for dist/
│   └── ingest_geofabrik_india.py # OSM (.osm.pbf / .osm) POI importer into SQLite spatial_pois
├── tests/                      # Vitest (.test.ts), Node (.test.mjs), and Python (test_*.py) suites
├── docs/                       # Architecture report, Firebase/secrets guide, fix rules
├── patent/                     # IPO Form 1 & 2 draft documentation
├── docker-compose.yml          # PostGIS 16 + FastAPI orchestration
├── capacitor.config.ts         # Capacitor configuration (appId: in.lantern.app, appName: SurakshitPath)
├── vite.config.ts              # Vite build, manual chunks & /api dev proxy
└── .env.example                # Environment variable template
```

---

## Backend REST API

Interactive Swagger documentation is available at `http://localhost:8000/docs` when the backend is running.

### Core Endpoints (`api/main.py`)

| Method | Endpoint | Description |
| :---: | :--- | :--- |
| `GET` | `/api/health` | Service health check and database backend status (`postgres` or `sqlite`). |
| `GET` | `/api/safe-havens` | Lists nearby facilities (`spatial_pois` + curated `safe_havens`) with `lat`/`lon`/`radius_meters` filtering and duplicate merging. |
| `GET` | `/api/reports` | Lists crowdsourced citizen hazard reports. |
| `POST` | `/api/reports` | Submits a new hazard report (rate-limited per IP with input sanitization). |
| `GET` | `/api/dark-spots` | Lists municipal dark spots (`civic_dark_spots`). |
| `GET` | `/api/scada/feeders` | Returns streetlight feeder status (`ONLINE` / `FAULT` / `OFFLINE`, amps, volts, lamp counts). |
| `POST` | `/api/scada/grievance` | Submits a streetlight grievance payload. |
| `POST` | `/api/safety/score` | Computes segment safety factors ($L_e, A_e, T_e, E_e, R_e$) and composite score. |
| `POST` | `/api/routes/calculate` | Calculates safety-scored route options server-side. |
| `POST` | `/api/telemetry/check` | Evaluates commuter GPS telemetry for corridor deviation or stationary anomalies. |
| `GET` | `/api/weather/pune` | Server-side weather proxy endpoint for Pune coordinates. |
| `POST` | `/api/location-share/update` | Updates a location-sharing session payload. |
| `POST` | `/api/location-share/stop` | Stops a location-sharing session. |
| `POST` | `/api/ride/session` | Creates a Ride Shield trip session record. |
| `POST` | `/api/ride/{ride_id}/monitoring` | Updates monitoring state for an active Ride Shield session. |
| `POST` | `/api/safety/analyze-hazard-risk` | Evaluates hazard risk metadata for a report/location. |
| `GET` | `/api/footfall/live` | Returns footfall/activity estimation signals. |

### Mappls Proxy Endpoints (`api/mappls.py`)

| Method | Endpoint | Description |
| :---: | :--- | :--- |
| `GET` | `/api/mappls/status` | Reports whether Mappls credentials are configured and remaining daily quota. |
| `GET` | `/api/mappls/route` | Proxies Mappls routing with RAM-only caching (90s TTL) and in-flight deduplication. |
| `GET` | `/api/mappls/nearby` | Proxies Mappls nearby POI/safe-haven search (120s TTL RAM cache). |
| `GET` | `/api/mappls/autosuggest` | Proxies Mappls place autocomplete (90s TTL RAM cache). |

---

## Database & OSM Spatial Ingestion

- **PostgreSQL + PostGIS (Production / Docker)**: Defined in [`db/schema.sql`](db/schema.sql) with tables `safe_havens`, `citizen_reports`, `civic_dark_spots`, `scada_feeders`, and `road_edges` (pgRouting-ready).
- **SQLite Fallback (Local Dev)**: When `DATABASE_URL` is not set, [`api/database.py`](api/database.py) creates and seeds `api/surakshit_local.db`, importing [`data/pune_pcmc_osm.osm`](data/pune_pcmc_osm.osm) into `spatial_pois` if present.
- **Pan-India OSM POI Ingestion**: Populate `spatial_pois` from a Geofabrik OpenStreetMap extract using [`scripts/ingest_geofabrik_india.py`](scripts/ingest_geofabrik_india.py):
  ```bash
  python scripts/ingest_geofabrik_india.py path/to/india-latest.osm.pbf
  # or XML extract:
  python scripts/ingest_geofabrik_india.py path/to/sample_city.osm
  ```

---

## Hardware Companion (Surakshit-Kavach / Lantern Cockpit)

The [`hardware/`](hardware/README.md) directory and [`src/components/Hardware/LanternHardwareCockpit.tsx`](src/components/Hardware/LanternHardwareCockpit.tsx) define the **Surakshit-Kavach** (`KAVACH-` BLE device name prefix, service UUID `0000fa10-...`) companion wearable (`nRF52840` + Zephyr RTOS in [`hardware/firmware/main.c`](hardware/firmware/main.c)), supporting Web Bluetooth pairing in [`src/services/bleHardwareBridge.ts`](src/services/bleHardwareBridge.ts) plus an explicit opt-in simulation mode.

---

## Getting Started (Local Development)

### Prerequisites

- **Node.js** (v20+ recommended) and **pnpm**
- **Python** (3.12+) and **pip**
- *(Optional)* **Docker & Docker Compose** for PostGIS + containerized API
- *(Optional)* **Android Studio / Gradle** for Capacitor Android builds

### 1. Clone the Repository

```bash
git clone https://github.com/Dhruvplaz-web/Lantern.git
cd Lantern
```

### 2. Install Dependencies

```bash
# Frontend dependencies
pnpm install

# Backend dependencies
pip install -r api/requirements.txt
```

### 3. Configure Environment Variables

```bash
cp .env.example .env
```

Key variables in `.env`:

- `VITE_API_BASE_URL` — Leave empty for local `vite` dev (Vite proxies `/api` to `http://127.0.0.1:8000`). Set to your deployed HTTPS backend URL when hosting separately or building for Capacitor Android.
- `MAPPLS_API_KEY` or `MAPPLS_CLIENT_ID` / `MAPPLS_CLIENT_SECRET` — *(Optional, backend-only)* Enables Mappls routing/autosuggest/nearby.
- `MAPPLS_DAILY_QUOTA` — Daily upstream Mappls call budget (default `1000`; hard cutoff at 80%).
- `ALLOWED_ORIGINS` — Comma-separated CORS allowlist (e.g., `http://localhost:5173,http://127.0.0.1:5173`).

### 4. Run Locally

```bash
# Terminal 1: Start FastAPI backend (port 8000)
uvicorn api.main:app --reload --port 8000 --env-file .env

# Terminal 2: Start Vite frontend (port 5173)
pnpm dev
```

Open **http://localhost:5173** in your browser (or pass `--port <port>` to `pnpm exec vite --port <port>` and add that origin to `ALLOWED_ORIGINS` in `.env`).

### 5. Run with Docker Compose (Backend + PostGIS)

```bash
docker compose up --build
```

---

## Testing & Production Build

### Automated Tests

```bash
# Behavioral Vitest suite
pnpm test

# All Vitest TypeScript test files
pnpm exec vitest run tests/batch*.test.ts tests/mappls_*.test.ts tests/behavioral.test.ts

# TypeScript type-check
pnpm exec tsc --noEmit

# Backend Python unit tests (test_mappls_step6_ui_honesty.py requires Playwright)
pnpm test:api

# Standalone Node verification checks
node --test tests/f*.test.mjs
```

### Production Build

```bash
pnpm build
```

Runs `tsc`, `vite build` (`dist/`), and [`scripts/check_dist_secrets.mjs`](scripts/check_dist_secrets.mjs) to check `dist/` for leaked secret patterns.

### Android (Capacitor)

```bash
pnpm build
npx cap sync android
npx cap open android
```

---

## Security & Secrets Policy

See [`docs/FIREBASE_AND_SECRETS.md`](docs/FIREBASE_AND_SECRETS.md):

- Never prefix backend secrets with `VITE_`.
- Mappls responses are cached only in memory (`90s`/`120s`, max 256 entries) and attributed when used.
- Wildcard `*` CORS is disabled and malformed numeric inputs return HTTP `422`.

---

## References

### Methodologies & Standards
- **SafetiPin Urban Safety Audits & Tree-Ensemble / TreeSHAP Attribution**: [`src/engine/mlSafetyModel.ts`](src/engine/mlSafetyModel.ts) and [`src/components/Sidebar/TreeShapWaterfall.tsx`](src/components/Sidebar/TreeShapWaterfall.tsx).
- **Dijkstra Shortest-Path & Parametric Impedance Routing**: [`src/engine/graphRouter.ts`](src/engine/graphRouter.ts) and [`src/engine/safetyScorer.ts`](src/engine/safetyScorer.ts).
- **Extended Kalman Filter (EKF)**: [`src/engine/kalmanFilter.ts`](src/engine/kalmanFilter.ts).
- **UN SDGs 5 & 11 (Design Reference)**: [`src/components/Common/Footer.tsx`](src/components/Common/Footer.tsx) and [`src/components/Pages/AboutUsModal.tsx`](src/components/Pages/AboutUsModal.tsx).
- **India DPDPA 2023 (Data Notice Reference)**: [`src/components/Common/Footer.tsx`](src/components/Common/Footer.tsx) and [`src/components/Legal/PrivacyPolicyModal.tsx`](src/components/Legal/PrivacyPolicyModal.tsx).
- **The Patents Act, 1970 (39 of 1970) & Rules, 2003**: Draft application text in [`patent/IPO_FORM_1_AND_2_APPLICATION.md`](patent/IPO_FORM_1_AND_2_APPLICATION.md).

### Geospatial, Routing & Map APIs
- **Mappls (MapmyIndia) APIs** (`route.mappls.com`, `search.mappls.com`, `outpost.mappls.com`): [`api/mappls.py`](api/mappls.py).
- **OpenStreetMap (OSM) & OSRM** (`routing.openstreetmap.de`, `router.project-osrm.org`, `{s}.tile.openstreetmap.org`): [`src/engine/routing/routeOrchestrator.ts`](src/engine/routing/routeOrchestrator.ts) and [`src/services/roadCurvatureService.ts`](src/services/roadCurvatureService.ts).
- **Overpass API** (`overpass-api.de`, `lz4.overpass-api.de`, `overpass.kumi.systems`): [`src/services/liveShelterService.ts`](src/services/liveShelterService.ts), [`src/services/liveClosureService.ts`](src/services/liveClosureService.ts), and [`src/services/liveTransitService.ts`](src/services/liveTransitService.ts).
- **Komoot Photon & OSM Nominatim** (`photon.komoot.io`, `nominatim.openstreetmap.org`): [`src/services/geocodingService.ts`](src/services/geocodingService.ts).
- **NASA GIBS Black Marble (`VIIRS_Black_Marble`)** (`gibs.earthdata.nasa.gov`): [`src/services/nasaBlackMarbleService.ts`](src/services/nasaBlackMarbleService.ts).
- **Google Map Tiles & Google Maps Links** (`mt{0-3}.google.com`, `www.google.com/maps`): [`src/components/Map/MapCockpit.tsx`](src/components/Map/MapCockpit.tsx) and [`src/services/locationShareService.ts`](src/services/locationShareService.ts).

### Official Local Directories & Public Datasets
- **Pune City Police (`punepolice.gov.in`) & Pimpri-Chinchwad Police (`pcpc.gov.in`)**: Station entries in [`src/data/safeHavens.ts`](src/data/safeHavens.ts) and [`api/database.py`](api/database.py).
- **Official Hospital Contact Pages** (`yellowfeverbjgmc.org/contact_us.html`, `jupiterhospital.com/pune/contact/`, `manipalhospitals.com/baner/contact-us/`, `hinjawadi.rubyhall.com/contact-us/`, `lifepointhospital.in/contact/`, `sahyadrihospital.com`): [`src/data/safeHavens.ts`](src/data/safeHavens.ts).
- **Ministry of WCD Sakhi One Stop Centre Directory (`wcd.gov.in`)**: [`src/data/safeHavens.ts`](src/data/safeHavens.ts) and [`api/database.py`](api/database.py).
- **Geofabrik India OpenStreetMap Extracts**: [`scripts/ingest_geofabrik_india.py`](scripts/ingest_geofabrik_india.py).
- **OpenCity.in & PMBJP Reference Data**: [`src/data/panIndiaOpenData.json`](src/data/panIndiaOpenData.json).

### Weather, Geolocation, AI, Messaging & Ride Integrations
- **Open-Meteo API** (`api.open-meteo.com`): [`src/services/weatherService.ts`](src/services/weatherService.ts) and [`api/main.py`](api/main.py).
- **IP Geolocation Fallbacks** (`freeipapi.com`, `ipwho.is`, `ipapi.co`): [`src/services/geocodingService.ts`](src/services/geocodingService.ts).
- **Firebase Auth & Firestore**: Client configuration in [`src/config/firebase.ts`](src/config/firebase.ts) and [`docs/FIREBASE_AND_SECRETS.md`](docs/FIREBASE_AND_SECRETS.md).
- **Google Gemini, Groq & xAI Grok APIs**: Optional user-configured AI endpoints in [`src/services/aiHubService.ts`](src/services/aiHubService.ts).
- **WhatsApp (`api.whatsapp.com` / `whatsapp://`)**: Emergency message handoff in [`src/services/directActionService.ts`](src/services/directActionService.ts).
- **Uber (`m.uber.com`), Ola (`book.olacabs.com`) & Rapido (`rapido.bike`)**: Ride Shield deep-link handoffs in [`src/services/rideShieldService.ts`](src/services/rideShieldService.ts).
- **Unsplash (`images.unsplash.com`)**: Sample street-view photos in [`src/data/streetViewData.ts`](src/data/streetViewData.ts).

---

## License

This project is licensed under the MIT License — see the [LICENSE](LICENSE) file for details.
