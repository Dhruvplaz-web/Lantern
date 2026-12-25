# Decisions Log — `improve/v2`

Reversible engineering decisions taken autonomously without waiting for user input, per the `improve/v2` mission rules.

## D1 — Stay on SQLite with persistent path check (do NOT migrate to Postgres yet)
- **Context:** `api/main.py:240` explicitly states `DATABASE_URL` is ignored and SQLite is used (`api/lantern_local.db` or `LANTERN_DB_PATH`).
- **Decision:** Keep SQLite as the database engine, enforce explicit `LANTERN_DB_PATH` / persistent-disk reporting in `/api/health`, and add a tested online backup script (`scripts/backup_sqlite.py`) with retention and expired-location scrubbing. Do not add a paid hosted Postgres dependency or create external accounts.
- **Trigger to revisit:** Moving to >1 backend instance or a host without a persistent disk volume.
- **Rollback:** Revert health metadata and backup script; DB schema remains unchanged.

## D2 — Do NOT auto-add VIIRS, GHSL, road-class priors, or lamp-pole counts into safety scores
- **Context:** `src/engine/cityGraph/scoring.ts` currently uses `LIGHT_PRIOR[cls]`, VIIRS satellite radiance (`edgeNight`), GHSL built-up (`edgeBuilt`), and Mapillary/OSM lamp counts (`lampsPer100m >= 1.5` → `lightingMapped = 1`, `L = 0.95`) to change edge safety scores.
- **Decision:** Treat these as direct violations of the Safety Data Rules ("Unknown stays unknown", "Road names never affect scores", "A detected streetlight pole does not prove the lamp works", "VIIRS satellite night light and GHSL built-up data never mean 'this street is lit' and never enter a safety rating"). Refactor `cityGraph/scoring.ts` so unmapped lighting remains `NaN` / unknown (`lightingMapped = 0`), VIIRS/GHSL never affect `safety` or `lighting`, and lamp poles are NOT counted as verified working lamps.
- **Trigger to revisit:** Only if an official municipal CCMS/SCADA feed provides live per-pole working status with coordinates and timestamps.
- **Rollback:** Revert the commit on `improve/v2`.

## D3 — Offer `"More help nearby"` instead of `"Safest"` when safety data is missing
- **Context:** Pune OSM `lit` tag coverage is ~0.64% of ways, so most corridors are `Safety unknown` under the honest 50% known-lighting threshold.
- **Decision:** When no route has a computed safety score, never show `"Safest"`. Offer a separate ranking labelled `"More help nearby"`, ranked strictly by count/density of currently open places + nearby police/hospitals along the route, explicitly marked `"Not a safety rating"`, showing data source and snapshot date. If help/POI data is also missing, state that honestly and show raw time/distance only.
- **Rollback:** Revert the UI/engine commit.

## D4 — Treat OSM `barrier=gate` / `access=private` carefully by pedestrian tags
- **Context:** Many Indian residential societies and campuses put gates or `access=private` on OSM ways; some block vehicles only while permitting walkers (`foot=yes`, `barrier=wicket_gate`), whereas others block everyone (`foot=no`, `foot=private`, locked gates).
- **Decision:** Extend OSM ingestion and corridor auditing to inspect `barrier` (`gate`, `lift_gate`, `swing_gate`, `block`, `bollard`) and `access`/`foot` tags. Reject routes explicitly prohibiting walking (`foot=no`/`access=no`); surface prominent `"possible closed gate / private access"` warnings on `access=private` or unannotated gates on through-routes rather than silently routing walkers to a locked gate.
- **Rollback:** Revert audit rule commit.

## D5 — Keep Capacitor Android foreground service and `SEND_SMS` changes doc/manifest-safe (no new paid plugins, no silent SMS)
- **Context:** This environment lacks `java`/`gradle`/`adb` on `PATH` (we will still double-check `ANDROID_HOME` / Android Studio JBR in Phase 6). `@capacitor/geolocation` pauses in background on Android.
- **Decision:** Never add silent SMS (`SEND_SMS`) — keep `sms:` and `tel:112` user-initiated intents to avoid Play policy violations and false assumptions. Document free/open-source Android foreground-service plugin options (`@capawesome-team` / `@capgo` / custom Capacitor plugin) and exact Play Console foreground-service declarations without installing an unverified native plugin that cannot be compiled here. Keep web tracking honest about lock-screen and background suspension.
- **Rollback:** Revert docs/manifest notes.

## D6 — Disconnect dead prototype files; do NOT delete them
- **Context:** Rules explicitly forbid deleting files. Several legacy prototype files (`mlSafetyModel.ts`, `TreeShapWaterfall.tsx`, `bleHardwareBridge.ts`, etc.) remain in `src/`.
- **Decision:** Verify none are imported in the active production bundle (except dev-flag-gated demo screens), document them in `docs/improve/PROGRESS.md` and `FINAL_REPORT.md`, and leave files intact.
- **Rollback:** N/A (read-only audit).

## D7 — Keep `ConsentBanner` in normal layout flow / slim non-overlapping dock
- **Context:** `.consent-banner-card` in `src/index.css:1872-1899` is `position: fixed` over the lower-left desktop route cards and top mobile mode tabs until dismissed.
- **Decision:** Restyle/relocate `ConsentBanner` so it never covers route cards, mode tabs, SOS, or `Start Navigation` on desktop (`1440x900`) or mobile (`360px`/`375px`).
- **Rollback:** Revert CSS/JSX commit.

## D8 — Stateless `ACTIVE_RIDE_SESSIONS` in SQLite & `Idempotency-Key` support
- **Context:** `api/main.py:723-786` stores `ACTIVE_RIDE_SESSIONS` in process memory (lost on restart).
- **Decision:** Move `ACTIVE_RIDE_SESSIONS` into a SQLite table with TTL purge, keeping the exact API contract and owner-token HMAC verification. Add optional `Idempotency-Key` deduplication backed by SQLite for report creation and live-share start (and alert/push deduplication).
- **Rollback:** Revert backend commit.

## D9 — Logo asset optimization via WebP while preserving required PNG icons
- **Context:** `public/logo.png` (615,415 B) and `public/logo-icon.jpg` (302,508 B) are oversized. Manifest and Android icons (`icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png`) require PNG.
- **Decision:** Add compressed WebP assets only if used, or note if the large files are unused by the active app and keep PNG icons intact. Do not delete original PNG/JPG files (per no-delete rule).
- **Rollback:** Revert asset addition.

## D10 — No new npm/pip runtime dependencies without strong justification
- **Context:** Almost all improvements (SQLite backup via stdlib `sqlite3`, structured JSON logging via stdlib `logging`, WebP via Python Pillow if installed or skipped if not, OpenTelemetry behind optional env flag importing only if installed) work cleanly with zero new dependencies.
- **Decision:** Prefer stdlib and existing dependencies; keep `OTEL_ENABLED=false` opt-in without forcing `opentelemetry-*` into `api/requirements.txt`.
