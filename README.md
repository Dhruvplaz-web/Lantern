# Lantern

> **Safer Routes · Smarter Choices · Honest Night-Time Route Planning for India**

Lantern is a night-time route planner web app and Capacitor Android shell built for Indian cities. It compares real road routes, shows mapped lighting and nearby help points **honestly** (keeping unknown data marked as unknown), integrates live weather and NDMA SACHET alerts, and keeps emergency calling (`112` / `181` / `1091`) available without sign-in or network delays.

---

## Features

- **Multi-Mode Route Comparison (Walk, Two-Wheeler, Four-Wheeler)**
  - Evaluates distinct **Safest**, **Balanced**, and **Fastest** road candidates from Mappls (when server credentials are configured), OpenStreetMap / OSRM (`routing.openstreetmap.de` for walking, `router.project-osrm.org` for vehicles), and optional Valhalla (`VALHALLA_URL`).
  - Public transit routing has been removed because no live bus/train timetable feed is integrated.
  - Rejects routes with walking prohibitions, flags unknown pedestrian/access tags, filters out short out-and-back loops, and shows an explicit error + Retry instead of drawing fake straight-line fallbacks when all routers fail.
  - Deduplicates identical corridors so the UI never fakes three different cards for the same road.
- **Honest Safety Scoring & Coverage**
  - Uses real mapped OSM lighting (`lit`), places open at the departure time, nearby police/hospitals within 500 m, and road class — never road names and never coarse satellite night light as street-level proof.
  - When under 50% of a route has known lighting tags, Lantern displays **"Safety unknown"** instead of inventing a score and can highlight **"More help nearby"** unranked alternatives.
- **Progressive User Location**
  - Starts with a fast network/Wi-Fi fix (`enableHighAccuracy: false`, `5 s` timeout), then continuously refines via high-accuracy GPS (`watchPosition`, `20 s` timeout) with a dynamic translucent blue accuracy halo.
  - Throttles steady ticks and cache writes for smooth performance on low-end phones, auto-retries when returning to the tab or reconnecting, preserves the user's **last known location** (clearly labelled *not live*) with a dismissible **Location Fetching Failed** card on error, and falls back to approximate IP city centering (`ipapi.co`) only on timeout/unavailable (never on permission denied, never used as a route origin).
- **Live Time Sync**
  - Departure picker syncs to the user's real device clock on minute boundaries and tab focus/visibility, updating both the UI and route-scoring hour.
- **Emergency & Alerts**
  - One-tap `tel:112` / `tel:181` / `tel:1091` calling and manual WhatsApp/SMS share messages (stating clearly that users must tap Send and that browsers cannot track when locked or closed).
  - Live NDMA SACHET alerts banner with explicit unavailable state (`503`) on fetch failure.
  - Live-location share links with view key, owner token, expiry, optional check-in timer, and guardian Web Push support.
- **Role Workspaces**
  - **Commuter** (default, works as Guest or with Firebase sign-in)
  - **Civic Admin** (connected to backend `/api/civic/*` moderation, status history, and CSV export when signed in to a municipality org)
  - **Suraksha Sahayak** (`volunteer` — local browser workspace with on-duty toggle, alert filtering, drill logging, acknowledge/resolve flow, OSM links, and helpline dialing; *local demo storage until wired to live dispatch*)
  - **Enterprise** (`enterprise` — local browser workspace with CSV import/export, add/remove trips, status & escort toggles, Leaflet pin map, and commute summary; *local demo storage without live GPS*)
  - Demo bypass tabs are available in development builds only.
- **Offline & Multilingual**
  - Service worker caches the app shell, last saved route, and SOS call controls (never map tiles).
  - UI available in English, Hindi (`हिन्दी`), and Marathi (`मराठी`).

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite 6, Leaflet, Turf.js, Lucide Icons, Three.js (lazy-loaded explorer)
- **Mobile:** Capacitor 8 Android (`in.lantern.app`)
- **Backend (`api/`):** Python 3.11+, FastAPI, Uvicorn, Pydantic v2, HTTPX, SQLAlchemy, aiosqlite, Firebase Admin SDK, pywebpush
- **Testing:** Vitest, Node built-in test runner (`node:test`), Python `unittest` + Playwright

---

## Getting Started

**Requirements:** Node.js 22 LTS, `pnpm` 10+, Python 3.11+ (tested with 3.12/3.13).

### 1. Clone & install
```bash
git clone https://github.com/Dhruvplaz-web/Lantern.git
cd Lantern
pnpm install --frozen-lockfile
python -m pip install -r api/requirements.txt
```

### 2. Configure environment variables
```bash
cp .env.example .env
```
Key variables (see [`.env.example`](.env.example) for the full list — **never commit `.env`**):
- **`VITE_API_BASE_URL`** — leave empty for local Vite dev (proxied to `http://127.0.0.1:8000`); set to your backend URL for hosted/Android builds.
- **`MAPPLS_API_KEY`** (or `MAPPLS_CLIENT_ID` / `MAPPLS_CLIENT_SECRET`) — optional server-side only (never prefix with `VITE_`).
- **`ALLOWED_ORIGINS`** — comma-separated origins allowed by CORS (include `https://localhost` for Capacitor Android).
- **`VITE_FIREBASE_*`** / Firebase Admin credentials — optional, required for real Google Sign-In, account-based report quorum, and staff org dashboards.
- **`VALHALLA_URL`** — optional Valhalla endpoint for pedestrian `use_lit` alternatives (off by default).
- **`VITE_SHOW_DEMO_FEATURES`** — set to `true` only if you want Ride Shield / prototype charm demos enabled.

### 3. Run locally
```bash
# Terminal 1: FastAPI backend
python -m uvicorn api.main:app --reload --port 8000

# Terminal 2: Vite frontend
pnpm dev
```
Open [http://127.0.0.1:5173](http://127.0.0.1:5173). API health check: [http://127.0.0.1:8000/api/health](http://127.0.0.1:8000/api/health).

### 4. Tests & production build
```bash
pnpm typecheck     # TypeScript check
pnpm test          # Vitest + node:test suites
pnpm test:node     # Node honesty/security/routing suites only
pnpm test:api      # Python API + Playwright tests (uses isolated temp DB)
pnpm build         # tsc + vite build + dist/ secret scan
```

---

## Project Layout

```text
src/
  components/      UI panels, map cockpit, auth modal, role workspaces, SOS & legal modals
  config/          API base URL, tile providers, feature flags, Firebase setup
  engine/          Routing orchestrator, safety scoring, city-graph planner, Kalman filter
  services/        Geocoding/GPS, Mappls/Valhalla/Overpass clients, reports, live share, offline store
  types/           Shared TypeScript types
  utils/           URL param parsing, route visuals, caches, accessibility helpers
api/
  main.py          FastAPI entry point and core endpoints
  accounts.py      Firebase-backed users, orgs, invites, and RBAC
  civic.py         Municipality report moderation & CSV export
  live_share.py    Live location share sessions, owner tokens, view keys
  sachet_alerts.py NDMA SACHET CAP alert fetcher
  safety_overpass.py OSM safety-context loader & cache
  valhalla.py      Optional Valhalla routing proxy
scripts/           Data ingest, graph builders, SQLite backup, dist secret scanner
tests/             Unit, integration, security, and Playwright browser tests
android/           Capacitor Android project
docs/              Architecture, safety-score notes, research & audit reports
```

---

## Known Limitations (Honest Status)

- **Sparse lighting data:** Most Indian OpenStreetMap roads lack `lit` tags (~0.64% in Pune), so many routes legitimately display **"Safety unknown"** instead of a numeric score.
- **Browser tracking limits:** Mobile web browsers cannot keep tracking GPS in the background when locked or closed; WhatsApp and SMS alerts require the user to tap Send.
- **Local-only demo workspaces:** **Suraksha Sahayak** and **Enterprise** persist data in browser `localStorage` until real NGO/employer backend endpoints are added.
- **Database & ops:** Default local persistence is SQLite; Google Sign-In requires `VITE_FIREBASE_*` keys; safe-haven seed rows outside imported OSM extracts still need replacement with the curated read-only places database.

---

## License

MIT — see [LICENSE](LICENSE).
