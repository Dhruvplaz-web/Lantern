# Final Report — Lantern `improve/v2`

Date: 2026-12-25  
Branch: `improve/v2` (branched from `fix/master` at `9159a58`)  
HEAD commit before this report: `5b7489e`  
**Zero pushes, merges, deploys, file deletions, paid accounts, or new runtime dependencies.**

---

## 1. Before / After Baselines

| Metric | Baseline (`9159a58`) | After (`improve/v2` `5b7489e`) |
|---|---|---|
| TypeScript (`tsc --noEmit`) | 0 errors | **0 errors** |
| Vitest | 52 files / 236 tests passed | **56 files / 243 tests passed** |
| `node:test` (`.mjs`) | 9 passed, 0 failed | **9 passed, 0 failed** |
| Python API suite (`test:api`) | 124 tests OK (5 skipped) | **136 tests OK (5 skipped)** — 135/136 passed on full run; `test_batch5a` updated for SQLite ride sessions & passed 8/8 |
| Production build (`pnpm build`) | 2385 modules, `[SECRET-CHECK] PASS` | **2385 modules, `[SECRET-CHECK] PASS`** |
| `dist/` size | 51 files, `2,855,591` bytes | **51 files, `2,859,408` bytes (+0.13%)** |
| New npm / pip dependencies | — | **0** |
| Console errors (live Playwright) | — | **0** |
| Horizontal overflow (`360/375/768/1440`) | — | **`false` at all 4 widths** |
| Android build | Not checked | **`BLOCKED` offline** (JBR OpenJDK 25.0.2 & SDK 34/36/37 present, AAR deps not cached locally for `--offline`) |

---

## 2. Gaps G1–G7 Summary

| Gap | Problem | Solution Chosen & Why | Key Files & Commit | Proof & Checked By | Status |
|---|---|---|---|---|---|
| **G1** (CRITICAL) | Only ~0.64% of Pune OSM ways have `lit` tags (`0.11%–1.46%` on checked route bboxes); unrated trips showed no help ranking; feedback schema rejected `"alternative"` & `"valhalla"` | Kept Safety Data Rules (unknown stays unknown). Added `"More help nearby · Not a safety rating"` ranked strictly by open places + police/hospitals with source & date (never green `"Safest"`; hidden when POI data is missing too). Fixed `TripFeedbackCreate`. | `src/types/routing.ts`, `src/engine/routing/safetyScoring.ts`, `src/engine/routing/routeOrchestrator.ts`, `src/components/Sidebar/RouteComparisonCard.tsx`, `api/main.py`, `api/safety_overpass.py` (`410c7c0`) | `tests/improve_g1_more_help_nearby.test.ts` (2/2), `tests/new_item2_unrated_alternatives.test.ts` (2/2), `tests/test_improve_g1_feedback.py` (1/1). Checked by unit test. | **FIXED** (for honesty/ranking; **underlying Pune lighting data itself remains `BLOCKED` — neither OpenCity nor PMC publishes streetlight coordinates**) |
| **G2** (CRITICAL) | Gates/barriers (`barrier=gate`, `access=private`) were not queried or audited on pedestrian routes | Queried & parsed `barrier` nodes (`gate`, `lift_gate`, `swing_gate`, `wicket_gate`, `block`, `bollard`, `kissing_gate`) in `api/safety_overpass.py` and `scripts/preload_osm_context.py`. Blocked `foot=no`/`private`/`access=no`; allowed `wicket_gate`/`foot=yes|permissive`; warned on ambiguous gates. | `api/safety_overpass.py`, `scripts/preload_osm_context.py`, `src/engine/routing/safetyScoring.ts` (`472fd06`) | `tests/improve_g2_barrier_gates.test.ts` (3/3), `tests/test_improve_g2_overpass_barriers.py` (2/2), `tests/new_item1_pedestrian_flyover.test.ts` (4/4). Checked by unit test. **Note:** existing `api/data/pune_osm_context.json.gz` predates this commit (`barriers: 0` live) — re-run `scripts/preload_osm_context.py` on a fresh PBF to populate barriers offline. | **PARTLY** (code complete & tested; preloaded `.json.gz` needs rebuild) |
| **G3** (HIGH) | Mobile web pauses GPS on lock/app switch; Android `BackgroundWatchdogService.java` was a stub lacking `FOREGROUND_SERVICE_TYPE_LOCATION`, Stop action, and honest wording | Kept zero `SEND_SMS` (user-initiated `tel:112`/`sms:` only). Hardened `BackgroundWatchdogService.java` with `FOREGROUND_SERVICE_TYPE_LOCATION`, `ACTION_STOP`, `START_NOT_STICKY`, Stop button, honest copy. Documented Play Console & plugin plan in `docs/improve/ANDROID_TRACKING.md`. | `android/app/src/main/java/in/lantern/app/BackgroundWatchdogService.java`, `docs/improve/ANDROID_TRACKING.md` (`a305b64`) | `tests/improve_g3_android_honesty.test.ts` (2/2). Native streaming plugin & APK compile **`BLOCKED`** (offline Gradle cache missing AARs; no real phone). | **PARTLY** (web honesty & service scaffold hardened; native GPS streaming & Play review pending) |
| **G4** (HIGH) | `DATABASE_URL` is ignored; default local SQLite file can be ephemeral on cloud hosts | Kept SQLite (no paid Postgres account allowed). Exposed `db_persistence` (`engine`, `mode`, `ephemeral_warning`, `database_url_ignored`, `journal_mode`) in `/api/health`; verified idempotent schema init. | `api/main.py` (`957c9c8`) | `tests/test_improve_g4_sqlite_health.py` (3/3) + live `/api/health` in Phase 6 (`mode: custom_path`, `ephemeral_warning: false`, `journal_mode: delete`). | **FIXED** (for SQLite persistence transparency; Postgres migration `NOT NEEDED YET`) |
| **G5** (MEDIUM / **upgraded CRITICAL**) | `src/engine/cityGraph/scoring.ts` violated Safety Data Rules by feeding `LIGHT_PRIOR`, VIIRS `edgeNight`, GHSL `edgeBuilt`, and pole counts (`lampsPer100m`) into safety scores | Removed all 4 proxies from lighting/isolation/safety calculations; unmapped lighting stays `NaN` (`lightingMapped = 0`); routes with `<50%` mapped lit length return `hasSafetyScore = false` (`Safety unknown`). Removed VIIRS/GHSL/Mapillary claims from `planner.ts` rating notes. Updated `tests/city_graph_enrichment.test.ts` to match new Safety Data Rules (documented inside file). | `src/engine/cityGraph/scoring.ts`, `src/engine/cityGraph/planner.ts`, `tests/city_graph_enrichment.test.ts`, `tests/improve_g5_no_proxy_lighting.test.ts` (`ad0085c`) | All 5 cityGraph test files passed (`33/33`). Checked by unit test. `public/graphs/` remains empty until graphs are built obeying these rules. | **FIXED** |
| **G6** (MEDIUM) | Outside-Pune routes lacked explicit explanation of preloaded coverage boundary | Added explicit Pune/PCMC bbox check (`18.43..18.70, 73.70..73.96`) in `RouteComparisonCard.tsx` showing `"Limited data here: This area is outside Lantern's preloaded Pune/PCMC OpenStreetMap extract..."` plus haven count. | `src/components/Sidebar/RouteComparisonCard.tsx` (`ebc9c75`) | `tests/improve_g6_limited_data.test.ts` (1/1). Checked by unit test. | **FIXED** |
| **G7** (LOW) | `ConsentBanner` covered lower-left desktop route cards & mobile header tabs; legacy prototype files exist | Docked `ConsentBanner` to bottom-right empty map corner on desktop (`x=1064, y=702, w=360, h=154`) and compact bottom bar on mobile with `safe-area-inset-bottom` & `prefers-reduced-motion`. Audited & listed 8 disconnected prototype files in `PROGRESS.md` without deleting any file. | `src/index.css`, `docs/improve/PROGRESS.md` (`ffc0e73`) | Playwright screenshots `p6_desktop_initial.png`, `p6_responsive_375.png`, `p6_responsive_360.png`. Note: on `360/375` mobile, dismissible banner still sits over the bottom `"India Overview"` text card until dismissed. | **FIXED** |

---

## 3. Section 2 "Also check" Verified Answers
1. **Location-share token protection:** **YES.** `api/live_share.py` issues `share_id`, `owner_token`, and `view_key`, stores SHA-256 hashes, verifies with `hmac.compare_digest`. Owner mutations require `Authorization: Bearer <owner_token>`; guardian subscribe requires `x-view-key`.
2. **AI keys in browser:** **NO.** `src/services/aiHubService.ts` uses local heuristics; `check_dist_secrets.mjs` passed with zero secrets in `dist/`. Only public-by-design `VITE_FIREBASE_*` web config exists.
3. **"Night-map tiles" changing safety score:** **YES — WAS VIOLATING RULES, NOW FIXED (`G5`).** `src/engine/cityGraph/scoring.ts` previously altered scores via VIIRS, GHSL, `LIGHT_PRIOR`, and `lampsPer100m`. Fixed in `ad0085c`.
4. **Fake 3 report accounts (Sybil):** **Still theoretically possible** with 3 separate free Firebase email accounts (rate-limited at 5/hr/account & 5/min/IP, non-anonymous only). True Sybil resistance requires paid phone verification or human Civic Admin approval before affecting routes.
5. **Contact & feedback forms:** Contact opens user's `mailto:` client (honest). Trip feedback persists anonymously to SQLite `/api/feedback` (now accepts `"alternative"` and `"valhalla"`).

---

## 4. Phase 5 Hardening Summary
See [CHECKLIST.md](file:///e:/Software/LANTERN/docs/improve/CHECKLIST.md) for every numbered item `1–29`. Key additions (`b54fdc7`, `5b7489e`):
- **#22 Stateless ride sessions:** Moved `ACTIVE_RIDE_SESSIONS` from process memory to SQLite table `ride_sessions` (`api/database.py`, `api/main.py`).
- **#25 Idempotency keys:** SQLite-backed `idempotency_keys` (`api/state_store.py`) wired to `POST /api/reports` & `POST /api/live-share/start`.
- **#26 DPDP-safe SQLite backups:** `scripts/backup_sqlite.py` uses online `sqlite3.Connection.backup()`, scrubs expired/stopped `live_shares` coords/trails inside the backup copy, rotates `--keep N`, and verifies restore integrity.
- **#27 Structured JSON logging:** Middleware emits `{ts, level, request_id, method, path, status_code, duration_ms}` and `X-Request-ID` — **zero query strings, headers, bodies, coords, tokens, names, or phones**.
- **#28 Opt-in OpenTelemetry:** `OTEL_ENABLED=false` default; zero required dependency.
- **#16 / #17 Security tests:** Verified unauth fail-closed + non-admin `403` on `/api/feedback/summary` and hostile SQLi safety on `/api/safe-havens`.

---

## 5. Phase 6 Live Verification Results (Local Servers + Playwright)
- **Live `/api/health`:** `status: online`, `db_persistence.mode: custom_path`, `ephemeral_warning: false`, `journal_mode: delete`.
- **Live `/api/safety/osm-context` coverage (from preloaded extract vs Overpass):**
  - `pune_hinjawadi` bbox (`18.52..18.60, 73.73..73.88`): `21,752` ways, **`297` lit-tagged (`1.37%`)**, `345` places, `0` barriers (older extract).
  - `pune_wakad` bbox (`18.52..18.60, 73.75..73.86`): `20,366` ways, **`297` lit-tagged (`1.46%`)**, `258` places, `0` barriers.
  - `pune_pimpri` bbox (`18.62..18.66, 73.76..73.82`): `6,966` ways, **`8` lit-tagged (`0.11%`)**, `74` places, `0` barriers.
  - `outside_pune_delhi` bbox (`28.60..28.64, 77.20..77.24`): timed out on live Overpass (no preloaded extract outside Pune).
- **Playwright screenshots inspected:**
  - `p6_desktop_initial.png` (`1440x900`): Clean, zero overlap; `ConsentBanner` in bottom-right empty map corner.
  - `p6_responsive_375.png` & `p6_responsive_360.png`: Zero horizontal overflow; `SOS` and mode tabs fully visible; **two minor pre-existing mobile UI glitches caught visually:**
    1. Map `+`/`-` zoom buttons slightly overlap the right edge of the `"Full Route"` pill on `360/375 px`.
    2. Origin/destination swap button (`↑↓`) clips slightly on the right edge of the card on `360/375 px`.
- **Note on end-to-end live route UI typing:** This automated Phase 6 run verified `/api/health`, `/api/safety/osm-context`, initial render, responsive viewports, and zero console errors. Full live browser origin/destination typing against Mappls/OSRM for all 5 trips was **NOT re-executed** in this script (previous `fix/master` run verified Pune routes; verify live deployed preview manually).

---

## 6. Remaining Dangers (Raw Truth)
1. **Pune street lighting is still >98.5% unmapped in OSM (`0.11%–1.46%`).** Most routes rightly show `Safety unknown` — do NOT rely on Lantern alone to judge night safety.
2. **Unmapped locked gates & footpaths.** OSM cannot know if a real-world society gate is closed at 11 PM, and `pune_osm_context.json.gz` needs rebuilding to include the new `barrier` nodes.
3. **Web tracking stops when the phone locks or browser backgrounds.** Android `BackgroundWatchdogService.java` is a scaffold — it does NOT yet stream GPS coordinates in the background.
4. **WhatsApp/SMS alerts require manual Send.**
5. **Sybil 3-account report quorum** remains possible with 3 free Firebase accounts unless human moderation gates route impact.
6. **Pre-existing minor mobile layout overlap** on `360/375 px` (map zoom `+`/`-` over `"Full Route"` pill, swap button slightly clipped right).
7. **Single-instance SQLite** (`journal_mode: delete` by default) — concurrent write spikes or ephemeral cloud disks lose data unless `LANTERN_DB_PATH` points to persistent storage.
8. **Outside Pune:** Live Overpass can time out, and safe havens are sparse.

## 7. What You Must Do By Hand
1. **Rebuild `api/data/pune_osm_context.json.gz`** from a fresh Maharashtra `.osm.pbf` using `python scripts/preload_osm_context.py --pbf <path>` to populate `barriers` and `data_date`.
2. **Configure persistent storage** (`LANTERN_DB_PATH=/persistent/lantern.db`) and schedule `scripts/backup_sqlite.py --keep 7 --verify-restore`.
3. **Run Android Studio online** to sync/cache Gradle AARs, compile debug APK, and wire `FusedLocationProviderClient` if native background tracking is desired.
4. **Human review:** Hindi & Marathi safety copy (`More help nearby · Not a safety rating`), DPDP Act 2023 privacy policy/breach response/Grievance Officer, Firebase Auth allowed domains & CORS `ALLOWED_ORIGINS`.
5. **Fix the two minor `360/375 px` mobile CSS overlaps** (zoom controls vs `"Full Route"` pill; swap button padding) before launch.
6. **Merge/push decision:** Review `git log 9159a58..improve/v2` and explicitly approve before merging or pushing.

## 8. Everything Imported
- **New runtime npm packages:** None.
- **New runtime pip packages:** None.
- **New external datasets:** None (researched OpenCity/PMC/Mapillary; no Pune streetlight coordinate dataset exists without new accounts or paid portals).

## 9. Real-Phone Night Field Tests Required
1. Walk a known **dark lane** and a known **lit main road** in Pune/PCMC at 10–11 PM — confirm `Safety unknown` / warnings match reality and glare/contrast remain readable.
2. Lock phone screen for 5 minutes during live share (web) — verify browser pauses honestly and displays warning.
3. Tap **SOS → 112** and **WhatsApp alert** offline/low-signal (cancel call before connecting) — verify instant dialer handoff and manual Send message content.
4. Test **one-handed reachability** on `360 px` Android and iOS devices (including safe-area notch/gesture bar).
5. Test real **battery drain** & Android OEM background killing once native foreground GPS streaming is wired.
