# Phase 5 — Hardening Checklist (`improve/v2`)

Every item carries one status: **`ALREADY DONE`** (with proof), **`ADDED`** (with test proof), **`NOT NEEDED YET`** (with reason and trigger), or **`BLOCKED`**.

---

## SECURE (14–19)
| # | Item | Status | Proof / Reason |
|---|---|---|---|
| 14 | Password hashing & duress PIN | `ALREADY DONE` | Passwords live exclusively in Firebase Auth (no server password table). Local duress PIN remains disabled (`DURESS_DISMISSAL_ENABLED = false` in `SafetyCheckModal.tsx`); no plain-text PIN stored in `localStorage`. |
| 15 | Keys on server only | `ALREADY DONE` | `scripts/check_dist_secrets.mjs` passes on every `pnpm build`. No Gemini/Mappls/Admin secrets in client bundle or browser storage. Only public-by-design `VITE_FIREBASE_*` web config exists client-side (requires Console allowed-domain restriction). |
| 16 | Server-side RBAC | `ADDED` + `ALREADY DONE` | `api/civic.py` calls `require_role(...)`; `api/main.py` checks `user.is_platform_admin`. Added negative test `test_16_feedback_summary_rejects_unauthenticated_and_non_admin_users` (unauth → 401/403/503 fail-closed; normal user → 403). |
| 17 | SQL injection prevention | `ADDED` + `ALREADY DONE` | Parameterized `?` SQLite queries across `api/*.py`. Added hostile-input test `test_17_hostile_sqli_input_does_not_break_queries`. |
| 18 | Rate limits (never limit SOS 112) | `ALREADY DONE` | SQLite sliding-window rate limits (`api/state_store.py`) on reports (5/hr/acct, 5/min/IP), feedback (20/hr/IP), live-share start (10/hr/IP), ride sessions (30/hr/IP), Overpass (20/min/IP), Mappls daily quota. `tel:112` and `sms:` execute client-side and are never rate limited. |
| 19 | Cookies (`Secure`, `HttpOnly`, `SameSite`) | `ALREADY DONE` | API uses Bearer tokens (`Authorization`) and custom headers (`X-Ride-Token`, `X-View-Key`) — **zero auth cookies set** (`set_cookie` absent across `api/`). |

## RELIABLE (26–29)
| # | Item | Status | Proof / Reason |
|---|---|---|---|
| 26 | Consistent SQLite backups + retention + DPDP scrub | `ADDED` | `scripts/backup_sqlite.py` uses `sqlite3.Connection.backup()`, scrubs expired/stopped `live_shares` coordinates/trails inside the backup copy, rotates `--keep N`, and verifies restore integrity. Tested in `test_26_sqlite_backup_scrubs_expired_locations_and_verifies_restore`. |
| 27 | Structured JSON logging (no PII/coords/tokens) | `ADDED` | Middleware in `api/main.py` emits JSON `{ts, level, request_id, method, path, status_code, duration_ms}` and sets `X-Request-ID`. Explicitly omits query strings (`lat`/`lon`), headers, bodies, IPs, tokens, names, phones. Tested in `test_27_structured_json_logging_omits_query_coords`. |
| 28 | OpenTelemetry opt-in | `ADDED` | `OTEL_ENABLED` env flag in `api/main.py` defaults to `false`; imports `opentelemetry` only when enabled and installed. Zero required dependency added, zero PII exported. |
| 29 | Timeouts on every provider call | `ALREADY DONE` | Overpass backend `UPSTREAM_TIMEOUT_SEC = 6.0`; client `osm-context` AbortController timeout `13000 ms`; weather/Mappls/Valhalla calls are isolated so slow weather/AI never blocks routes or SOS. |

## FAST (1–7)
| # | Item | Status | Proof / Reason |
|---|---|---|---|
| 1 | Redis | `NOT NEEDED YET` | Single-instance SQLite (`state_store.py`) + bounded in-memory caches (`BoundedTtlCache`). **Trigger:** >1 backend instance sharing live rate-limit/cache state. |
| 2 | Search debounce + cancel stale requests | `ALREADY DONE` | Search cancels in-flight requests via `AbortController`; Nominatim autocomplete ban respected (Photon/Mappls/explicit submit used). |
| 3 | Lazy-load images & heavy modals/role screens | `ALREADY DONE` | Legal modals, role dashboards (`EnterpriseCockpit`), and secondary screens use `React.lazy(...)` + `Suspense` (verified in `src/App.tsx`). |
| 4 | WebP compression of oversized logos | `NOT NEEDED YET` | Verified `public/logo.png` (615 KB) and `public/logo-icon.jpg` (302 KB) have **0 references** in `src/`, `index.html`, or `public/manifest*.json` (kept intact per no-delete rule). PWA/Android icons (`icon-192.png`, `icon-512.png`, `icon-maskable-512.png`) must stay PNG per manifest spec. |
| 5 | Pagination / max limits | `ALREADY DONE` | `api/database.py:446` (`limit: int = 200`), `get_all_citizen_reports` capped at `500`, `/api/safe-havens` bounded by radius (`250..50000 m`), feedback list capped/aggregated. |
| 6 | N+1 query check | `ALREADY DONE` | Report quorum queries use indexed bounding-box SQL aggregation (`count_distinct_reporters_nearby`); civic/org queries load filtered batches via single connections. |
| 7 | Brotli / precompressed host assets | `NOT NEEDED YET` | Static hosting (Cloudflare Pages / Nginx / Render CDN) applies Brotli automatically without adding dynamic compression risks (no secret+user-input BREACH compression). |

## LOOKS GOOD (8–13 + A11y + i18n)
| # | Item | Status | Proof / Reason |
|---|---|---|---|
| 8 | Skeletons & slow-routing progress | `ALREADY DONE` | Route/search states show loading progress; route cards display explicit unknown/unavailable reasons instead of blank spinners. |
| 9 | Optimistic UI safety rule | `ALREADY DONE` | Harmless UI prefs (language/theme/tabs) update immediately; SOS, live share, check-in, and hazard reports only confirm success after real server/action response. |
| 10 | Layout shift (CLS) & banner overlap | `ADDED` | `G7` moved `.consent-banner-card` clear of desktop route cards, `Start Navigation`, and mobile header tabs. |
| 11 | Responsive (`360`, `375`, `768`, `1440`) & safe areas | `VERIFIED IN PHASE 6` | Checked in Phase 6 Playwright run (`env(safe-area-inset-bottom)` applied on mobile consent dock). |
| 12 | Empty / error states | `ALREADY DONE` | Covers no results, GPS denied (neutral India view), no lighting data (`Safety unknown`), missing help data (`help-data-missing-note`), 1 route only (exact reason), offline, provider down (Retry), outside Pune (`Limited data here`). |
| 13 | Short transitions & reduced motion | `ADDED` | `prefers-reduced-motion: reduce` disables `ConsentBanner` animation in `src/index.css`. Transitions never delay SOS or map interaction. |
| A11y | WCAG 2.2 AA basics | `ALREADY DONE` | Semantic `<button>` / `role="button"`, `tabIndex`, `keyActivate`, `:focus-visible` rules (`src/index.css:480+`), `aria-label` on route cards and consent banner. |
| i18n | Hindi & Marathi safety text | `ADDED` (needs human review) | `"More help nearby · Not a safety rating"` added in English, Hindi, and Marathi in `RouteComparisonCard.tsx`. **Flagged for native-speaker safety review before production launch.** |

## SCALABLE (20–25)
| # | Item | Status | Proof / Reason |
|---|---|---|---|
| 20 | Horizontal scaling blockers | `NOT NEEDED YET` | Single-instance blockers documented: SQLite single-writer lock & local `pune_osm_context.json.gz` disk cache; migrate to Postgres + Redis when >1 replica is needed. |
| 21 | Job queue | `NOT NEEDED YET` | Heavy work (OSM preload & graph build) runs as offline scripts (`scripts/preload_osm_context.py`, `scripts/build_region.sh`). **Trigger:** user-uploaded photos/async moderation queues. |
| 22 | Stateless ride sessions | `ADDED` | Moved `ACTIVE_RIDE_SESSIONS` from process memory to SQLite table `ride_sessions` (`api/database.py`, `api/main.py`). Tested across simulated restart in `test_22_ride_sessions_survive_restart_and_enforce_owner_token`. |
| 23 | Load balancing & health checks | `ALREADY DONE` | `/api/health` returns DB persistence mode, journal mode, `database_url_ignored`, and OSM preload status for LB readiness probes. |
| 24 | Circuit breakers | `ALREADY DONE` | Overpass `BACKOFF_SEC = 60.0` cooldown on HTTP 429 (`api/safety_overpass.py`); Mappls daily quota cutoff (`api/mappls.py`). |
| 25 | Idempotency keys | `ADDED` | SQLite-backed `idempotency_keys` (`api/state_store.py`) wired to `POST /api/reports` (scoped per UID) and `POST /api/live-share/start`. Tested in `test_25_live_share_idempotency_key_avoids_duplicate_creation`. |
