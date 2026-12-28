# Items Requiring Your Input (`NEEDS_FROM_ME.md`)

Only items that require **money, keys, accounts, legal sign-off, pushing, deploying, or physical testing**:

1. **Lawyer Review (Before Public India Launch):**
   - **India map boundary compliance** (Criminal Law Amendment Act, 1961, Sec 2(2)) — confirm Survey of India-compliant tile provider replacing default global `tile.openstreetmap.org` / `basemaps.cartocdn.com`.
   - **Open-Meteo commercial licence** — free tier is non-commercial only (`CC BY 4.0`).
   - **DPDP Act 2023 compliance** — privacy policy wording, Grievance Officer contact, breach reporting, account/backup deletion retention.
   - **TRAI DLT** — required only if adding server-sent A2P SMS later (current `sms:` intents don't need DLT).
2. **Push / Merge Approval:**
   - Local branches not yet pushed: `fix/browser-data-and-gps` (`9fd3f90`) and `panindia/v1`. Confirm when you want them pushed or merged to `main`.
3. **Optional API Keys / Accounts (Server-only env vars):**
   - `MAPPLS_*` keys (traffic-aware routing / autosuggest).
   - Free `data.gov.in` API key (for National Hospital Directory).
   - VAPID Web Push keys (`scripts/make_vapid_keys.py`).
   - `VITE_TILE_URL` + `VITE_TILE_ATTRIBUTION` for production-licensed India-compliant tiles.
   - `ADMIN_TOKEN` / Firebase Admin credentials for Civic Admin moderation.
4. **Heavy Data Downloads (Run on your host machine):**
   - Fresh Maharashtra `.osm.pbf` → rebuild `api/data/pune_osm_context.json.gz` with `scripts/preload_osm_context.py` (adds `barriers` + `data_date`).
   - Pan-India safe havens → `bash scripts/refresh_safe_havens.sh` (~`1.6 GB` Geofabrik India `.osm.pbf`, or set `REGION=asia/india/western-zone` etc.).
5. **Production Infrastructure:**
   - Mount persistent disk + set `LANTERN_DB_PATH` + schedule `scripts/backup_sqlite.py --keep 7 --verify-restore`.
   - Set `ALLOWED_ORIGINS` and Firebase Auth authorized domains.
6. **Hardware (On Hold):**
   - Jugnu concept stays **ON HOLD** per your instruction.
