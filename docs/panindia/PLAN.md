# Stage 3 — Pan-India Architecture, Cost Model & Adversarial Review (`panindia/v1`)

Date: 2026-12-28 · Branch: `panindia/v1`

## 1. Pan-India Coverage Tiers (What the App Shows Honestly)

| Tier | Definition | What the UI Shows |
|---|---|---|
| **`rich`** | Preloaded OSM context + ≥10 mapped safe havens within `6.5 km` + `≥50%` OSM `lit` tag coverage on route | Route scores (with source & date), pedestrian gate/bridge audit, active NDMA SACHET alerts, DIGIPIN share code |
| **`partial`** | Preloaded OSM context OR `≥3` mapped safe havens within `6.5 km`, **`<50%` `lit` coverage** *(most of urban India today, incl. Pune!)* | **`Safety unknown`** (never `"Safest"`), optional **`"More help nearby · Not a safety rating"`**, known factors list, gate/bridge audit, NDMA SACHET alerts, DIGIPIN |
| **`sparse`** | `<3` mapped safe havens within `6.5 km` OR outside preloaded zone (villages, hills, NE, islands) | Prominent **`"Limited data here"`**, raw time/distance only, NDMA SACHET alerts, DIGIPIN + `112`/`181` one-tap dialer |

## 2. Target Architecture
- **Ingestion (offline monthly/weekly scripts):**
  1. `scripts/refresh_safe_havens.sh` → Geofabrik India `.osm.pbf` (`~1.6 GB`) → atomic swap into `spatial_pois` (indexed lat/lon bbox).
  2. `scripts/preload_osm_context.py` → per-metro compressed `.json.gz` (ways + `lit`/`foot`/`sidewalk`/`bridge`/`motorroad`/`access` + `barrier` nodes + `data_date`).
  3. Optional `scripts/ingest_overture_places.py` → fills `sparse` Tier-2/3 POIs with `hoursConfidence = "unknown"`.
- **Backend (FastAPI):**
  - `/api/safe-havens` (spatial DB → preloaded metro fallback → honest `none`; zero Pune leakage).
  - `/api/safety/osm-context` (preloaded extract → persistent SQLite tiles → Overpass w/ 6s timeout & 60s 429 backoff).
  - `/api/alerts/sachet` *(Stage 4!)* — official NDMA SACHET CAP 1.2 RSS/XML poller (10-min cache, circuit breaker, honest unavailable state).
  - `/api/reports` *(Stage 4 hardened!)* — **admin approval required** by default before `affects_routing = True`.
  - `/api/live-share` — token-hashed owner/view keys, `Idempotency-Key`, Web Push, DPDP-scrubbed backups.
- **Client (React/Vite/Capacitor):**
  - Pure offline `digipin.ts` *(Stage 4!)* for ~`4 m × 4 m` SOS/location sharing codes on unnamed roads.
  - Pure offline `indiaHelplines.ts` *(Stage 4!)* for `112`, `181`, `1091`, `14490`, `1098`, `108`.
  - `BoundedTtlCache` on all caches; `AbortController` cancellation on searches/routes; strict fallback chain (Mappls → OSRM → Valhalla if set → honest error + Retry, NEVER straight lines).

## 3. Plan to CREATE Missing Street-Lighting Data (No Proxies!)
1. **Opt-in walk logging (Android app):** When user taps *"Log street light while walking"*, sample phone orientation + coarse ambient light sensor (where present) **or** quick 1-tap `Lit / Dim / Dark / Broken lamp` tag paired with GPS. Store anonymously, require confirmation across multiple distinct users/days before marking a stretch `measured_lit` / `measured_dark`.
2. **Verified community reports:** Reports stay `"unverified notice"` until **Civic Admin** (or trusted NGO/college safety-audit cohort) confirms them — **never** auto-alter routes from 3 anonymous/free accounts!
3. **Structured campus & NGO night audits:** Export simple CSV/GeoJSON audit checklist for universities/women's collectives to map local corridors honestly (avoiding Safetipin's car-camera blind spot in alleys!).
4. **Municipal / RTI partnerships:** Request ward-level LED pole GIS + CCMS outage status via RTI / IUDX MoU (PMC, PCMC, BBMP, MCD, BMC, GHMC, GCC).

## 4. Rough Monthly Cost Estimate (Engineering Planning Only — `GUESS`, verify vendor pricing!)
| Scale | Hosting / DB | Tiles / Routing | Maps / APIs | Total Est. / mo |
|---|---|---|---|---|
| **100 users (pilot)** | Free/low single VM + persistent disk (SQLite + WAL + daily backup) | Free OSM dev / Protomaps static on R2/CF Pages | Open-Meteo free (non-commercial) + NDMA SACHET free + OSRM public/self-host | **₹0 – ₹1,500** (`GUESS`) |
| **10,000 users** | 1–2 small VMs (`2–4 vCPU`, `4–8 GB RAM`) + managed Postgres + Redis | Self-hosted PMTiles (R2/CDN) + self-hosted Valhalla/OSRM India | Commercial Open-Meteo + optional Mappls starter | **₹8,000 – ₹35,000+** (`GUESS`) |
| **1,000,000 users** | Multi-AZ Postgres/PostGIS + Redis + autoscaled API replicas + queue | Multi-region Valhalla/OSRM + CDN PMTiles + SoI-compliant tiles | Commercial Mappls/tiles + SMS DLT + WAF/observability | **₹2,50,000 – ₹10,00,000+** (`GUESS`) |

## 5. Hostile Reviewer Attack & Revisions
- **Attack 1:** *"What if someone spoofs 3 free accounts to redirect a woman down a dark alley?"* → **Revised:** Stage 4 flips `REPORT_REQUIRE_ADMIN_APPROVAL` default to **`true`**. Three unapproved reports CANNOT alter routes!
- **Attack 2:** *"What if NDMA SACHET XML changes shape or hangs?"* → **Revised:** Strict `8 s` timeout, bounded XML parsing (no DTD/XXE via `defusedxml`-safe stdlib `ElementTree` rules + size cap), stale-cache fallback with explicit timestamp, never blocks SOS or routing!
- **Attack 3:** *"Does adding DIGIPIN leak user location?"* → **Revised:** DIGIPIN is **100% local pure math on-device** — zero network calls!
- **Attack 4:** *"What about global OSM/CartoDB borders?"* → **Revised:** Unresolved legal blocker for public India launch — tracked in `NEEDS_FROM_ME.md` requiring lawyer + compliant tile provider choice.
