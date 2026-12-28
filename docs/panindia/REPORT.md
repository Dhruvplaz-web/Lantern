# Pan-India Mission Report (`panindia/v1`)

Date: `2026-12-28` · Branch: `panindia/v1` (branched from local `fix/browser-data-and-gps` `9fd3f90`)  
Jugnu hardware: **ON HOLD** (untouched) · Push / merge / deploy: **NOT performed** (awaiting user approval)

> Evidence tags used below: **CONFIRMED** (verified in code or run here), **SOURCED** (official URL & date), **GUESS** (estimate), **NEEDS LIVE TEST** (not exercised against live upstream/real phone).

---

## 1. What Was Delivered on `panindia/v1`

| Commit | Issue / Stage | Problem | Solution | Verification | Status |
|---|---|---|---|---|---|
| `723ffd4` | Stage 0–3 Docs | Missing pan-India baseline, dataset catalog, legal/abuse audit, and scaling plan | Added `STATE.md`, `DATA_CATALOG.md`, `ISSUES.md`, `PLAN.md`, `NEEDS_FROM_ME.md`, `PROGRESS.md` | Committed cleanly | **CONFIRMED** |
| `bbe36ee` | **I2** (CRITICAL) | 3 free verified Firebase accounts could set `affects_routing = true` without municipality approval | Flipped default in `api/main.py` (`_require_admin_approval()`) to `REPORT_REQUIRE_ADMIN_APPROVAL=true`; only civic-admin `acknowledged`/`in_progress` reports affect routing by default. Exposed `admin_approved` and `requires_admin_approval` on `/api/reports`. Updated 3 legacy quorum tests to opt into `REPORT_REQUIRE_ADMIN_APPROVAL=false` with explicit comments (no weakened assertions). | `tests/test_panindia_i2_admin_gate.py` (2/2 OK) + legacy quorum tests (20/20 OK) | **FIXED (CONFIRMED)** |
| `78a69ad` | **I4** (HIGH) | Official disaster / severe-weather alerts (NDMA SACHET) not connected | Added `api/sachet_alerts.py` (`GET /api/alerts/sachet?state=india`) with strict state-slug allowlist (SSRF guard), `8 s` timeout, `512 KB` body limit, `<!DOCTYPE`/`<!ENTITY` rejection (XXE guard), `https://sachet.ndma.gov.in/` link filter, `10 min` bounded cache (40 states max), stale cache fallback (`stale: true`), and honest cold-failure response (`available: false`, never claims "all clear"). | `tests/test_panindia_i4_sachet.py` (6/6 OK, mocked RSS & failure modes) | **FIXED (mocked; live feed NEEDS LIVE TEST)** |
| `0bd48e0` | **I5** (MEDIUM) | No offline precision address code for rural/unnamed-road SOS sharing | Added `src/utils/digipin.ts` implementing the official India Post DIGIPIN 10-char `4×4` hierarchical grid (`lat 2.5..38.5, lon 63.5..99.5`, ~3.8 m × 3.8 m cell, Apache-2.0 spec, zero network calls). | `tests/panindia_i5_digipin.test.ts` (3/3 OK, matches official Dak Bhawan vector `39J-49L-L8T4`) | **FIXED (CONFIRMED)** |
| `0c17d97` | **I6** (MEDIUM) | No structured sourced pan-India helpline registry | Added `src/data/indiaHelplines.ts` containing 8 verified national numbers (`112`, `181`, `1091`, `14490`, `7827170170`, `1098`, `108`, `1930`) with official `sourceUrl` and `verifiedDate: 2026-12-28`. `getHelplinesForState()` explicitly sets `stateSpecificVerified: false` rather than inventing unverified state numbers. | `tests/panindia_i6_helplines.test.ts` (2/2 OK) | **PARTLY (national CONFIRMED; state-specific omitted until sourced)** |
| `5863aa8` | **I8** helper | Pan-India `spatial_pois` DB is empty until imported on host machine | Added `scripts/ingest_overture_places.py` (optional host-only DuckDB script aligned to exact `spatial_pois` schema in `api/database.py`, tagging imported rows `hours_confidence='unknown'`). | `python -m py_compile` OK (**NEEDS LIVE TEST** with DuckDB + network) | **ADDED (script only; NOT run)** |

---

## 2. Final Verification Results (`panindia/v1`)

| Check | Command | Result | Status |
|---|---|---|---|
| TypeScript | `fnm exec --using=22 pnpm.cmd typecheck` | `tsc --noEmit` — **0 errors** | **CONFIRMED** |
| Vitest | `fnm exec --using=22 pnpm.cmd test` | **62/62 files, 260/260 tests passed** (`24.43s`) | **CONFIRMED** |
| Node tests | `fnm exec --using=22 pnpm.cmd test` (`node --test`) | **9/9 passed, 0 failed** (`29.45s`) | **CONFIRMED** |
| Production build + secret scan | `fnm exec --using=22 pnpm.cmd build` | **2392 modules transformed**, `[SECRET-CHECK] PASS — Zero forbidden secrets detected in dist/.` (`39.06s`) | **CONFIRMED** |
| Full Python API + E2E | `fnm exec --using=22 pnpm.cmd test:api` | **146 ran: 145 passed (5 skipped), 1 error** — cold-start Playwright timeout in `test_batch7d_live_share_e2e.py` (`[data-testid='live-share-link']` 20s timeout) | **CONFIRMED (1 flake)** |
| Standalone E2E rerun | `python -m unittest tests/test_batch7d_live_share_e2e.py -v` | **3/3 OK** (`47.74s`) — confirms flake under parallel/cold load, not a code regression | **CONFIRMED** |

---

## 3. 27-Place Pan-India Test Matrix

Executed against a fresh sandbox SQLite database (`TempDatabase` + `database.init_database()`, no `spatial_pois` loaded) via FastAPI `TestClient(main.app)`.

- **Safe-havens API (`GET /api/safe-havens?radius_meters=5000`)** — checks zero Pune leakage outside Pune and honest `coverage.level`.
- **DIGIPIN (`encodeDigipin` / `decodeDigipin`)** — unit-tested on Dak Bhawan (`39J-49L-L8T4`), Pune, Srinagar, Kanyakumari, Guwahati, Port Blair, Kavaratti, Leh (`tests/panindia_i5_digipin.test.ts`).
- **NDMA SACHET (`GET /api/alerts/sachet?state=india`)** — verified offline failure returns `available: false, count: 0` (never fakes "all clear").
- **Live routing / Overpass / Mappls / real phone GPS** — **NOT RUN** in this matrix (requires live network / API keys / physical device).

| # | Place | Region / Type | State / UT | Coords | `/api/safe-havens` Count | Coverage Level | Mode Run |
|---|---|---|---|---|---:|---|---|
| 1 | Mumbai | Metro | Maharashtra | `19.0760, 72.8777` | `0` | `none` | Sandbox API |
| 2 | Delhi | Metro | Delhi | `28.6139, 77.2090` | `0` | `none` | Sandbox API (Dak Bhawan DIGIPIN unit-tested) |
| 3 | Bengaluru | Metro | Karnataka | `12.9716, 77.5946` | `0` | `none` | Sandbox API |
| 4 | Chennai | Metro | Tamil Nadu | `13.0827, 80.2707` | `0` | `none` | Sandbox API |
| 5 | Kolkata | Metro | West Bengal | `22.5726, 88.3639` | `0` | `none` | Sandbox API |
| 6 | Hyderabad | Metro | Telangana | `17.3850, 78.4867` | `0` | `none` | Sandbox API |
| 7 | Pune | Metro (preloaded) | Maharashtra | `18.5204, 73.8567` | `3` | `limited` | Sandbox API + DIGIPIN unit-tested |
| 8 | Ahmedabad | Metro | Gujarat | `23.0225, 72.5714` | `0` | `none` | Sandbox API |
| 9 | Jaipur | Tier-2 | Rajasthan | `26.9124, 75.7873` | `0` | `none` | Sandbox API |
| 10 | Lucknow | Tier-2 | Uttar Pradesh | `26.8467, 80.9462` | `0` | `none` | Sandbox API |
| 11 | Kochi | Tier-2 / Coast | Kerala | `9.9312, 76.2673` | `0` | `none` | Sandbox API |
| 12 | Chandigarh | Tier-2 | Chandigarh | `30.7333, 76.7794` | `0` | `none` | Sandbox API |
| 13 | Indore | Tier-2 | Madhya Pradesh | `22.7196, 75.8577` | `0` | `none` | Sandbox API |
| 14 | Patna | Tier-2 | Bihar | `25.5941, 85.1376` | `0` | `none` | Sandbox API |
| 15 | Bhubaneswar | Tier-2 | Odisha | `20.2961, 85.8245` | `0` | `none` | Sandbox API |
| 16 | Leh | Hill / High-Alt | Ladakh | `34.1526, 77.5771` | `0` | `none` | Sandbox API + DIGIPIN unit-tested |
| 17 | Shimla | Hill | Himachal Pradesh | `31.1048, 77.1734` | `0` | `none` | Sandbox API |
| 18 | Darjeeling | Hill | West Bengal | `27.0410, 88.2663` | `0` | `none` | Sandbox API |
| 19 | Guwahati | North-East | Assam | `26.1445, 91.7362` | `0` | `none` | Sandbox API + DIGIPIN unit-tested |
| 20 | Shillong | North-East / Hill | Meghalaya | `25.5788, 91.8933` | `0` | `none` | Sandbox API |
| 21 | Imphal | North-East | Manipur | `24.8170, 93.9368` | `0` | `none` | Sandbox API |
| 22 | Panaji | Coast / Tier-3 | Goa | `15.4909, 73.8278` | `0` | `none` | Sandbox API |
| 23 | Puri | Coast / Tier-3 | Odisha | `19.8135, 85.8312` | `0` | `none` | Sandbox API |
| 24 | Port Blair | Island | Andaman & Nicobar | `11.6234, 92.7265` | `0` | `none` | Sandbox API + DIGIPIN unit-tested |
| 25 | Kavaratti | Island | Lakshadweep | `10.5669, 72.6420` | `0` | `none` | Sandbox API + DIGIPIN unit-tested |
| 26 | Bhiwani Village | Village / Rural | Haryana | `28.7975, 76.1322` | `0` | `none` | Sandbox API |
| 27 | Rameswaram | Coast / Village | Tamil Nadu | `9.2876, 79.3129` | `0` | `none` | Sandbox API |

**Key takeaway:** Zero Pune data leaks to any of the other 26 locations, and SACHET offline reports `available: false` (`0` alerts) rather than falsely reassuring users. Cold first request took `2161.53 ms` (extract load/init); subsequent queries averaged `2–5 ms`.

---

## 4. What Still Makes This App Unsafe / Incomplete for Pan-India Launch

1. **CRITICAL — India map boundary law (`I1`):** `src/config/mapTiles.ts` defaults to global OSM/CARTO tiles that do not guarantee official Survey of India external borders (Criminal Law Amendment Act 1961, Sec 2(2)). Must configure an India-compliant tile provider via `VITE_TILE_URL` after lawyer sign-off.
2. **CRITICAL — Missing street-lighting data across India (`G1`):** Only ~0.64% of Pune OSM ways carry `lit` tags, and no pan-India street-level lighting dataset exists. Most routes across India remain `Safety unknown`.
3. **HIGH — Empty pan-India `spatial_pois` DB (`I8`):** Until `scripts/refresh_safe_havens.sh` (~1.6 GB Geofabrik India `.osm.pbf`) or `scripts/ingest_overture_places.py` is run on the production host, cities outside Pune return `0` preloaded havens.
4. **HIGH — Stale `pune_osm_context.json.gz` (`I7`):** Predates barrier/gate extraction; must be rebuilt from a fresh Maharashtra `.osm.pbf`.
5. **HIGH — Open-Meteo non-commercial free tier (`I3`):** Commercial deployment requires a paid plan or licensed weather provider.
6. **HIGH — Web background limits (`I9`):** Mobile browsers pause GPS tracking when locked/backgrounded; WhatsApp/SMS require a manual Send tap. Real-phone night tests and full Android foreground-service build are still **NEEDS LIVE TEST**.
7. **MEDIUM — UI wiring not yet done:** `digipin.ts`, `indiaHelplines.ts`, and `/api/alerts/sachet` are built, tested, and ready — wiring them into the SOS screen, Emergency modal, and Alert banner is the next UI batch.
8. **MEDIUM — Legal reviews pending (`I10`, `I12`):** DPDP Act 2023 privacy/retention/Grievance Officer review; TRAI DLT registration if server-sent A2P SMS is ever added.

---

## 5. Host Commands for Large Pan-India Data Imports

Run on your machine (not inside the sandbox):

```bash
# Option A: Geofabrik India OSM safe havens (~1.6 GB PBF, atomic swap into spatial_pois)
bash scripts/refresh_safe_havens.sh
# Or smaller regional extract:
REGION=asia/india/western-zone bash scripts/refresh_safe_havens.sh

# Option B: Overture Maps Places (requires host-only duckdb)
pip install duckdb
python scripts/ingest_overture_places.py --release 2026-03-18.0 --dry-run
python scripts/ingest_overture_places.py --release 2026-03-18.0 --db api/lantern_local.db
```

---

## 6. Local Branches Ready for Push (When Approved)

- `fix/browser-data-and-gps` (`9fd3f90`) — local only (not on `origin`)
- `panindia/v1` — local only (branched from `9fd3f90`, contains Stage 0–5 commits)
- `main` (`7b08bcf`) — untouched
- Untracked pre-existing paths left untouched: `.agents/`, `audit/`, `docs/AUDIT_REPORT.md`
