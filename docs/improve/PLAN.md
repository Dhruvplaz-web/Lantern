# Phase 2 — Execution Plan (`improve/v2`)

Ordered strictly by: **User Safety → Security → Reliability → Speed → Looks → Scale**.  
Every item states: chosen solution, rejected option & why, files, tests, measurable done-when, risk, and rollback.

---

## Phase 4 — Gaps G1–G7 (one commit each)

### G1 — Honest lighting coverage & `"More help nearby"` + feedback schema fix (Safety)
- **Solution:** Enforce real-only dated lighting data (never VIIRS/GHSL/road-name/pole proxies). When NO route has a computed safety score, add/surface a `"More help nearby"` option ranked strictly by open places + police + hospitals along the route, explicitly labelled `"Not a safety rating"`, with source (`OpenStreetMap`) and snapshot date (`osmContextDate` / live timestamp). When help/POI data is also missing, state that explicitly. Also fix `TripFeedbackCreate` (`api/main.py:789`) to accept `route_type="alternative"` and `engine="valhalla"`.
- **Rejected:** Lowering the 50% `lit` coverage threshold or using VIIRS night light as lighting — violates Safety Data Rules and misleads users at night.
- **Files:** `src/engine/safetyScoring.ts`, `src/engine/routeHelpers.ts`, `src/components/RouteComparisonCard.tsx` (or exact card file), `api/main.py`, unit tests.
- **Tests:** Failing test first for `moreHelpNearby` ranking (no `"Safest"` label when unrated; explicit `"Not a safety rating"` + source/date; handles missing POI data); pytest for `TripFeedbackCreate` accepting `"alternative"` and `"valhalla"`.
- **Done when:** Unrated routes never show `"Safest"`, offer `"More help nearby"` when help data exists, and feedback accepts `"alternative"` + `"valhalla"`.
- **Risk:** Low. **Rollback:** `git revert <commit>`.

### G2 — OSM `barrier=gate` and `access=private` pedestrian warnings/blocking (Safety)
- **Solution:** Inspect `barrier` (`gate`, `lift_gate`, `swing_gate`, `block`, `bollard`) and `access`/`foot` tags in `api/safety_overpass.py` and `src/engine/safetyScoring.ts` (and `scripts/preload_osm_context.py`). Distinguish pedestrian-permitted gates (`wicket_gate`, `foot=yes|permissive`) from blocked (`foot=no|private`, `access=no`) and ambiguous (`access=private` without `foot=yes`). Reject `foot=no`/`access=no` ways; emit clear warning `"Possible locked gate or private access"` for `access=private` / unannotated gates on through-routes.
- **Rejected:** Silently ignoring gates (can trap walkers at locked societies at night) or rejecting every `access=private` without checking `foot=yes` (causes false dead-ends where footpath is open).
- **Files:** `api/safety_overpass.py`, `src/engine/pedestrianAudit.ts` (or existing pedestrian audit module), tests.
- **Tests:** Unit tests for `foot=no` gate (blocked), `wicket_gate`/`foot=yes` (allowed), `access=private` without `foot` (warned).
- **Done when:** All three cases pass tests and surface clear warnings in route UI.
- **Risk:** Low. **Rollback:** `git revert <commit>`.

### G5 — Sanitize `src/engine/cityGraph/scoring.ts` before any graph loads (Safety — CRITICAL)
- **Solution:** Remove `LIGHT_PRIOR`, VIIRS `radianceToLight`/`edgeNight`, GHSL `edgeBuilt`, and `lampsPer100m >= 1.5`→`lightingMapped=1` from affecting safety/lighting scores. Keep `lighting` as `NaN` (unknown) when neither `FLAG.LIT_YES` nor `FLAG.LIT_NO` (nor confirmed `streetlight_outage` report) applies, and mark `lightingMapped = 0`. Never compute a numeric safety score pretending unknown roads are lit. Keep `public/graphs/` empty unless built strictly under Safety Data Rules.
- **Rejected:** Keeping VIIRS/GHSL as "rough tie-breakers" — directly forbidden by Safety Data Rules.
- **Files:** `src/engine/cityGraph/scoring.ts`, `tests/cityGraph*.test.ts` (new or existing).
- **Tests:** Regression tests proving changing `edgeNight`, `edgeBuilt`, `edgeClass`, or `edgeLamps` never changes `lightingMapped` or invents a `lighting` score when `LIT_YES`/`LIT_NO` are absent.
- **Done when:** All new and existing tests pass; zero proxy lighting enters `safety`.
- **Risk:** Medium (check existing cityGraph tests for prior assumptions; document any test update honestly without weakening). **Rollback:** `git revert <commit>`.

### G3 — Android background tracking & SMS honesty (Safety / Platform)
- **Solution:** Verify/preserve upfront web tracking warnings (stops when screen locks or app switches; WhatsApp/SMS requires manual Send). Add `docs/improve/ANDROID_TRACKING.md` specifying the exact free foreground-service architecture (`FOREGROUND_SERVICE_LOCATION`, persistent notification, user-initiated start/stop, separate `ACCESS_BACKGROUND_LOCATION` prompt, Play Console declarations, no silent `SEND_SMS`). Mark native plugin compilation `BLOCKED` if JDK/Android SDK is unavailable.
- **Rejected:** Adding `SEND_SMS` permission (Play policy risk) or installing an uncompilable paid/native plugin blindly.
- **Files:** `docs/improve/ANDROID_TRACKING.md`, verify `src/components/*Share*` & `android/app/src/main/AndroidManifest.xml` (read-only or minimal permission doc check).
- **Tests:** Verify existing UI warning tests pass; check manifest has no `SEND_SMS`.
- **Done when:** No silent SMS permission anywhere; honest limits verified; Play-safe native plan documented.
- **Risk:** Low. **Rollback:** `git revert <commit>`.

### G4 — Persistent SQLite configuration & health check honesty (Reliability)
- **Solution:** Expose `db_path_mode` (`"custom_persistent"` vs `"default_local"`), `is_ephemeral_warning`, and `journal_mode` in `/api/health` (without leaking sensitive absolute host secrets—report relative or `"configured"` boolean + journal mode). Verify schema init/migration idempotency on fresh temp DBs. Document Postgres migration trigger (do not add paid hosted Postgres).
- **Rejected:** Adding an unconfigured Postgres adapter with zero ability to test against a live DB without new accounts.
- **Files:** `api/main.py`, `api/database.py`, `tests/test_*.py`.
- **Tests:** Test `/api/health` with default and custom `LANTERN_DB_PATH` + restart persistence check.
- **Done when:** Health check truthfully flags default/ephemeral DB config and survives restart on persistent path.
- **Risk:** Low. **Rollback:** `git revert <commit>`.

### G6 — Explicit `"limited data here"` outside covered Pune/PCMC areas (Safety / Honesty)
- **Solution:** Ensure UI surfaces clear `"Limited data here"` notice when origin/destination is outside covered Pune/PCMC bounds or backend safe-haven coverage is `limited`/`none`.
- **Rejected:** Showing generic empty state without explaining why coverage is sparse outside Pune.
- **Files:** Coverage utility + route sidebar/comparison card + tests.
- **Tests:** Unit test for Pune coords vs outside-Pune coords (Delhi/Bengaluru).
- **Done when:** Outside-Pune searches clearly display `"Limited data here"`.
- **Risk:** Low. **Rollback:** `git revert <commit>`.

### G7 — Dead prototype audit & non-covering `ConsentBanner` (Looks / Hygiene)
- **Solution:** Confirm dead prototype files are NOT imported by the active production app (list them without deleting). Reflow `.consent-banner-card` into a slim non-overlapping bottom/top bar inside safe flow that never covers route cards on `1440x900` or mode tabs on `360px`/`375px`.
- **Rejected:** Deleting dead files (forbidden by rules).
- **Files:** `src/components/Legal/ConsentBanner.tsx`, `src/index.css`, `docs/improve/PROGRESS.md`.
- **Tests:** Build succeeds; Playwright bounding-box check at `1440x900` and `375x812` confirms no overlap with route cards, mode tabs, `Start Navigation`, or SOS.
- **Done when:** Dead files catalogued; `ConsentBanner` does not cover key controls on mobile or desktop.
- **Risk:** Low. **Rollback:** `git revert <commit>`.

---

## Phase 5 — Hardening Checklist (`docs/improve/CHECKLIST.md`)

- **SECURE (14–19):** Verify duress PIN disabled/no plaintext in `localStorage` (#14); server-only keys verified by `check_dist_secrets.mjs` (#15); add RBAC negative pytest for civic/org/admin endpoints (#16); add hostile-input SQLi pytest (#17); audit rate limits & verify SOS 112 never rate-limited (#18); confirm bearer-only / no auth cookies (#19).
- **RELIABLE (26–29):** Create `scripts/backup_sqlite.py` (online backup API + retention + scrubs expired live-share coords) + restore test (#26); add structured JSON request logging middleware with `request_id`, method, path, status, latency (never coords/tokens/names/phones) (#27); add opt-in `OTEL_ENABLED=false` stub/hook without forcing deps (#28); audit/verify timeouts on all provider calls (#29).
- **FAST (1–7):** Document Redis not needed (#1); verify search debounce + `AbortController` cancellation (#2); check lazy images + lazy modals (#3); verify whether `logo.png`/`logo-icon.jpg` are referenced — create WebP only if used or keep documented (#4); audit pagination & max limits on reports/civic/feedback/safe-havens (#5); audit N+1 queries (#6); document Brotli/host precompression (#7).
- **LOOKS GOOD (8–13 + a11y + i18n):** Verify skeletons & slow-routing progress (#8); audit no optimistic UI on SOS/sharing/check-in/reports (#9); check CLS & `aspect-ratio`/reserved height (#10); test `360/375/768/1440` responsive + safe areas + one-hand SOS (#11); empty/error state audit (#12); `prefers-reduced-motion` check (#13); WCAG 2.2 AA basics, dark-mode contrast, mark Hindi/Marathi safety translations for human review.
- **SCALABLE (20–25):** Document horizontal scaling blockers (#20) & job queue trigger (#21); **move `ACTIVE_RIDE_SESSIONS` from process memory to SQLite** (#22); document load balancing / health checks (#23); audit circuit breakers (#24); add `Idempotency-Key` deduplication backed by SQLite for report creation & live-share start (#25).

---

## Phase 6 — Verify & Report (`docs/improve/FINAL_REPORT.md`)
- Full `typecheck`, `test`, `test:node`, `test:api`, `build`.
- Live Playwright check across 5 trips (Hinjawadi–Pune Station, Wakad–Shivajinagar, Pimpri–Akurdi, <2 km trip, outside Pune) × walking & two-wheeler × `1440x900` & `375x812` (+ `360` / `768` check).
- Android build attempt (or verified `BLOCKED` if no JDK/Android SDK).
- Complete honest `docs/improve/FINAL_REPORT.md` with statuses, proof, before/after metrics, remaining dangers, manual steps, imported items, and real-phone night tests.
