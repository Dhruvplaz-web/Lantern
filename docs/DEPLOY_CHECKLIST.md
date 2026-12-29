# Production Deployment Checklist (Lantern)

> Never paste secrets, service-role keys, or database passwords into Git or chat. Set them directly in your hosting dashboard or local gitignored `.env`.

## 1. Required Backend Environment Variables

| Variable | Required | Purpose |
|---|---|---|
| `ALLOWED_ORIGINS` | **Yes** | Comma-separated frontend origins (e.g. `https://your-site.pages.dev`). Never `*`. |
| `LANTERN_DB_PATH` | **Yes (single-node)** | Path on a **persistent volume** (e.g. `/data/lantern_local.db`). Currently SQLite only; `DATABASE_URL` is reported as ignored in `/api/health`. |
| `FIREBASE_SERVICE_ACCOUNT_JSON` (or `_FILE`) | **Yes for login/reports/civic** | Firebase Admin SDK JSON so `/api/reports`, `/api/civic/*`, and `/api/orgs` return `401` when unauthenticated instead of `503`. |
| `LANTERN_PLACES_DB` | Recommended | Path to read-only `lantern_places.sqlite` (`296k+` pan-India places). |
| `LANTERN_PLACES_DB_URL` | Recommended (fresh deploys) | HTTPS URL (e.g. Supabase Storage bucket / R2 / S3 signed URL) used by `python scripts/fetch_places_db.py`. |
| `LANTERN_PLACES_DB_SHA256` | Recommended | Expected lowercase SHA-256 hex digest verified before swapping the downloaded DB. |
| `MAPPLS_REST_KEY` | Optional (recommended for driving) | Server-only Mappls key (quota cutoff guarded at `800/1000` req/day). |
| `VALHALLA_URL` | Optional (recommended for walking) | Self-hosted Valhalla URL (e.g. `http://valhalla:8002` via `docker-compose.valhalla.yml`). |
| `REPORT_REQUIRE_ADMIN_APPROVAL` | Keep `true` | Fail-closed default so unapproved user reports never alter route scores. |
| `LANTERN_PLATFORM_ADMIN_EMAILS` | For Civic Admin setup | Comma-separated verified emails allowed to create organisations. |

## 2. Hosting `lantern_places.sqlite` (380 MB) on Supabase Storage / R2 / S3
1. Upload your local `data/lantern_places.sqlite` to a bucket (public read-only or time-limited signed URL).
2. Compute checksum locally:
   ```powershell
   (Get-FileHash data\lantern_places.sqlite -Algorithm SHA256).Hash.ToLower()
   ```
3. Set `LANTERN_PLACES_DB_URL` and `LANTERN_PLACES_DB_SHA256` on the backend host.
4. Run once on boot (or pre-start command):
   ```bash
   python scripts/fetch_places_db.py && uvicorn api.main:app --host 0.0.0.0 --port 8000 --proxy-headers
   ```
5. Verify `GET /api/health` returns:
   - `places_db.connected: true`
   - `readiness.firebase_admin_configured: true`
   - `readiness.report_admin_approval_required: true`
   - `db_persistence.ephemeral_warning: false`

## 3. Supabase Postgres Note (Future Multi-Instance Migration)
Right now `api/database.py` uses **SQLite** (reports `"database_url_ignored": true` in `/api/health` if `DATABASE_URL` is set). Moving to Supabase Postgres requires migrating SQLite `?` placeholders and `PRAGMA` calls across `database.py`, `accounts.py`, `civic.py`, `live_share.py`, `push.py`, and `state_store.py` into SQLAlchemy/psycopg2. Until that migration ships, use **Supabase Storage** for `lantern_places.sqlite` and a **persistent disk** at `LANTERN_DB_PATH` with `scripts/backup_sqlite.py` cron backups.

## 4. Self-Hosted Valhalla (Better Walking Routes)
```bash
docker compose -f docker-compose.valhalla.yml up -d
```
Then set `VALHALLA_URL=http://127.0.0.1:8002` (or your private VPC URL). Initial Maharashtra tile build needs ~2–4 GB RAM and runs once.

## 5. Pre-Launch Verification
- `GET /api/health` → all required `readiness` flags `true`
- `POST /api/reports` without token → `401` (not `503`)
- `GET /api/safe-havens?lat=18.52&lon=73.85` → `count > 0`, zero duplicates
- Real Android phone night test: GPS lock, `112` dialer offline, manual WhatsApp/SMS Send, screen-off behavior
