# Lantern
> **Safer Routes • Smarter Choices • Night-Time Safety Navigation**

Lantern is a night-time safety navigation web and Android (Capacitor) app tailored for Indian cities (starting with **Pune**), combining a React + TypeScript + Vite frontend with a FastAPI backend (`api/`).

---

## Key Features

- **Multi-Route Comparison**: Evaluates **Fastest**, **High-Visibility Safe**, **Balanced (Swift & Safe)**, and **Transit-Corridor Road Proxy** candidates using Mappls (when backend credentials are configured) or OpenStreetMap / OSRM (`routing.openstreetmap.de` for walking/cycling, `router.project-osrm.org` for driving), with explicit offline straight-line estimates when routing providers are unreachable.
- **Multi-Modal Travel Profiles**: Supports Walking, Two-Wheeler, Four-Wheeler, and Transit-Corridor Road Proxy modes.
- **24/7 Safe Havens & Emergency Dial**: Displays nearby police stations, hospitals, and shelters with direct `tel:112` / `tel:108` links and one-time GPS location sharing.
- **Multilingual UI**: English, Marathi (`मराठी`), and Hindi (`हिन्दी`).

---

## Technology Stack

- **Frontend**: React 19, TypeScript, Vite, Leaflet, Turf.js, Lucide Icons
- **Mobile**: Capacitor Android (`in.lantern.app`)
- **Backend (`api/`)**: Python FastAPI + Uvicorn + httpx + SQLAlchemy

---

## Getting Started

### 1. Clone the repository
```bash
git clone https://github.com/Dhruvplaz-web/Lantern.git
cd Lantern
```

### 2. Install dependencies
```bash
pnpm install
```

### 3. Configure Environment Variables
Copy `.env.example` to `.env`:
```bash
cp .env.example .env
```
- **Frontend (`VITE_API_BASE_URL`)**:
  - Leave empty for local `vite` dev (proxied to `http://127.0.0.1:8000`) or same-origin hosting.
  - Set to your deployed Render / Hugging Face backend URL (e.g. `https://lantern-api.onrender.com`) when hosting the frontend on Cloudflare Pages or building the Android app.
- **Backend (`api/`)**:
  - `MAPPLS_API_KEY` (or `MAPPLS_CLIENT_ID` / `MAPPLS_CLIENT_SECRET`) — server-side only, never prefix with `VITE_`.
  - `ALLOWED_ORIGINS` — comma-separated origins (include your Cloudflare Pages URL and `https://localhost` for Capacitor Android).

### 4. Run locally
```bash
# Terminal 1: FastAPI backend
uvicorn api.main:app --reload --port 8000

# Terminal 2: Vite frontend
pnpm dev
```
Open [http://localhost:5173](http://localhost:5173).

### 5. Load safe-haven data (police, hospitals, shelters)
Outside the bundled Pune data, Lantern's "nearest safe haven" features need the
OpenStreetMap import. With internet access, run once and then monthly:
```bash
bash scripts/refresh_safe_havens.sh          # all of India, ~1.5 GB download
```
`GET /api/health` shows `osm_safe_havens.places` and when the data was imported.

### 6. Run the tests
```bash
pnpm test:all      # typecheck + Vitest + node:test + backend/Playwright
```

### 7. Build for Production
```bash
pnpm build
```

---

## License
This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.
