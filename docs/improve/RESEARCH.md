# Phase 1 — Research & Baselines (`improve/v2`)

Date: 2026-12-25  
Branch: `improve/v2` (branched from `fix/master` at `9159a58`)

---

## 1. Verified Baselines (at `9159a58`)

### Toolchain & Environment
- Node.js: `v22.24.0` (via `fnm exec --using=22`)
- pnpm: `10.28.0`
- Python: `3.12.10`
- Android project: `android/` present (Gradle 8.14.3 wrapper); `java`, `gradle`, and `adb` are **not on `PATH`** (Phase 6 will also check `ANDROID_HOME` / Android Studio JBR).

### Test Baseline (verified on `9159a58` before branching)
- `fnm exec --using=22 pnpm.cmd typecheck`: exit `0` (0 errors)
- `fnm exec --using=22 pnpm.cmd test`: Vitest `52 passed (52)` / `236 passed (236)`; `node:test` `9 passed, 0 failed, 0 skipped`
- `fnm exec --using=22 pnpm.cmd build`: `2385 modules`, `[SECRET-CHECK] PASS`
- `fnm exec --using=22 pnpm.cmd test:api`: `Ran 124 tests in 92.234s — OK (skipped=5)`

### Build & Public Asset Baselines
- `dist/` total: `51` files, `2,855,591` bytes (~2.72 MB)
- Largest JS/CSS assets:
  - `index-*.js`: `514,895` B
  - `vendor-react`: `223,199` B
  - `vendor-geo`: `159,195` B
  - `vendor-firebase`: `155,932` B
  - `vendor-ui`: `61,677` B
  - `corridor-geometry`: `60,566` B
  - `cityGraph.worker`: `42,956` B
  - `index.css`: `32,976` B
  - `planner`: `32,053` B
  - `EnterpriseCockpit`: `29,801` B
- `public/` images:
  - `logo.png`: `615,415` B (no direct matches found in `src/` / `index.html` / `manifest*.json` — verify during Phase 5)
  - `logo-icon.jpg`: `302,508` B (no direct matches found in `src/` / `index.html` / `manifest*.json`)
  - `icon-512.png`: `166,134` B (manifest icon)
  - `icon-maskable-512.png`: `101,234` B (manifest maskable icon)
  - `icon-192.png`: `31,364` B (manifest icon)
  - `apple-touch-icon.png`: `26,828` B (iOS icon)
  - `og-image.svg`: `3,425` B
  - `favicon.svg`: `1,280` B
- `public/graphs/`: empty (only `.gitignore` and `README.md`)
- `api/data/pune_osm_context.json.gz`: `24,004` of `84,548` Pune ways enriched with pedestrian access/sidewalk/bridge/motorroad tags; OSM `lit` tag coverage ~`0.64%`.

---

## 2. Verification of Section 2 "Also check" Questions

1. **Are location-share sessions protected by a token?**  
   **YES.** `api/live_share.py:160,178-196` issues `share_id = secrets.token_urlsafe(12)`, `owner_token = secrets.token_urlsafe(32)`, and `view_key = secrets.token_urlsafe(18)`. Both `owner_token` and `view_key` are stored as SHA-256 hashes and verified with `hmac.compare_digest`. Owner routes (`extend`, `arrived`, etc.) require `Authorization: Bearer <owner_token>`. Guardian subscribe requires `x-view-key`.  
   *Gap noticed:* `ACTIVE_RIDE_SESSIONS` in `api/main.py:723-786` also uses owner tokens, **but lives in process memory** and is lost on restart (addressed in Checklist #22).

2. **Can AI keys be typed into or stored in the browser?**  
   **NO.** `src/services/aiHubService.ts` uses local keyword/category heuristics on-device; no Gemini/OpenAI/Anthropic key input or storage exists in client code. Only public-by-design `VITE_FIREBASE_*` web config is allowed in the client bundle, verified by `scripts/check_dist_secrets.mjs`.

3. **What are "night-map tiles" and can they change a safety score? How?**  
   **CRITICAL VIOLATION FOUND in `src/engine/cityGraph/scoring.ts`.**  
   Lines `21`, `74-78`, `215-241`, `268-278` actively alter edge `lighting` and `safety` scores using:
   - `LIGHT_PRIOR[cls]` (line `21`, `223`): guesses lighting (0.05–0.65) from road class whenever unmapped.
   - `radianceToLight(rad)` (lines `74-78`, `226-234`): converts VIIRS satellite night radiance (~500 m pixels) directly into road lighting `L` and sets `satelliteDark`.
   - `edgeBuilt` (lines `268-275`): adds GHSL built-up isolation penalty (`+0.3` foot / `+0.15` vehicle) when `builtPct < 10`.
   - `lampsPer100m` (lines `215-220`): sets `L = 0.95` and `lightingMapped = 1` when `lampsPer100m >= 1.5` (treating detected poles as guaranteed working lamps).
   Even though `public/graphs/` is currently empty so this code does not run in production yet, **it must be fixed in G5 before any city graph is built or loaded.**

4. **Can one person fake three report accounts?**  
   **YES (Sybil risk).** Server-side quorum requires 3 distinct non-anonymous Firebase UID hashes with rate limits (`5/3600s` per account), which stops IP-spoofing and single-account spam. However, a determined actor can still create 3 free Firebase email accounts to hit quorum. Without paid SMS phone attestation or human Civic Admin approval before affecting routes, Sybil accounts remain a documented limitation (mitigated by keeping unapproved reports out of route scoring unless approved or clearly flagging unverified community reports).

5. **Do contact and feedback forms really send?**  
   - **Contact form** (`src/components/Legal/ContactUsModal.tsx:31`): opens a `mailto:` link in the user's email client (honest — does not claim silent server submission).
   - **Trip feedback form** (`TripFeedbackModal.tsx:62-72`): POSTs to `/api/feedback` (`api/main.py:800`), persisted in SQLite `trip_feedback`, anonymous (no UID/IP/location stored), rate-limited 20/hr/IP.
   - **Bug found:** `api/main.py:789` `TripFeedbackCreate.route_type` only allows `Literal["safe", "balanced", "fastest", "transit"]` (rejects `"alternative"`), and `engine` omits `"valhalla"`. Fix in G1.

---

## 3. Gap-by-Gap Research (G1–G7)

### G1 — Missing Pune street-lighting data (~0.64% OSM `lit` tags)
| Option | How it works | Licence | Cost | India / Pune coverage | Limits | Verified |
|---|---|---|---|---|---|---|
| **A. OpenCity / PMC Open Data (`data.opencity.in`, `opendata.pmc.gov.in`)** | Download municipal streetlight pole coordinates | Open data (varies per portal) | Free | **None found for Pune** (only BRT stops, wards, drains; poles live in internal SCADA/CCMS) | Bengaluru has data on OpenCity; Pune does not | 2026-12-25 (web search) |
| **B. OSM `lit=yes/no` + `highway=street_lamp`** | Extract tagged ways/nodes via Geofabrik/Overpass | ODbL 1.0 | Free | **~0.64% of Pune ways** have `lit` tags | Very sparse; missing tag ≠ dark | 2026-12-25 (local extract) |
| **C. Mapillary API (`graph.mapillary.com`)** | Vector tiles / Graph API detections of `object--street-light` / `support--pole` | CC BY-SA derived; `© Mapillary` attribution | Free tier w/ Client ID | Sparse outside major arterial corridors | **Pole ≠ working lamp**; requires token/account (not allowed here); must NOT feed safety score as verified lighting | 2026-12-25 (web search) |
| **D. `"More help nearby"` fallback ranking** | Rank routes strictly by open POIs + police + hospitals from OSM with snapshot date | ODbL 1.0 | Free | Moderate–good in urban Pune/PCMC | **Not a safety or lighting rating**; must be clearly labelled as such | 2026-12-25 (local design) |

**Conclusion:** Only Option B is real dated lighting data currently usable without accounts. Pair with Option D (`"More help nearby"`) when no route reaches 50% known `lit` coverage. Never use VIIRS/GHSL or unverified poles as lighting proof.

### G2 — Pedestrian access, gates, and barriers (`access=private`, `barrier=gate`)
| Option | How it works | Licence | Cost | India coverage | Limits |
|---|---|---|---|---|---|
| **A. Ignore gates / check only way `access`** | Audit `highway`, `foot`, `sidewalk`, `bridge`, `motorroad` | ODbL 1.0 | Free | Current baseline | Misses `barrier=gate` nodes on societies/campuses; can send walker to locked gate |
| **B. Node + way barrier/access audit** | Query `barrier=gate|lift_gate|swing_gate|block|bollard` nodes and way `access`/`foot` tags; distinguish `wicket_gate`/`foot=yes|permissive` from `foot=no|private` | ODbL 1.0 | Free | Good where OSM mapped gated societies | Unmapped physical gates cannot be known from OSM |
| **C. Valhalla / GraphHopper custom costing** | Penalise `access=private` / gates in router graph | MIT / Apache-2.0 | Self-host cost | Dependent on same OSM tags | Optional provider (`VALHALLA_URL` unset by default) |

**Conclusion:** Implement Option B in `api/safety_overpass.py`, `scripts/preload_osm_context.py`, and frontend pedestrian audit warnings. Reject `foot=no`/`access=no`; warn clearly on `access=private` and unannotated gates on through-routes.

### G3 — Background tracking on mobile lock & SMS/WhatsApp limits
| Option | How it works | Licence | Cost | Play Policy / Limits |
|---|---|---|---|---|
| **A. `@capacitor/geolocation` (current)** | WebView JS watcher | MIT | Free | Pauses when Android WebView is backgrounded/locked |
| **B. Capawesome / Capgo background geolocation plugin** | Native Android `FOREGROUND_SERVICE_LOCATION` + persistent notification + `ACCESS_BACKGROUND_LOCATION` | MIT (core/OSS variants) or paid Pro tier (check licence per package) | Free OSS / paid commercial | Play Console requires core-feature justification, FGS declaration, demo video; separate runtime permission prompt |
| **C. Custom Capacitor Java/Kotlin Foreground Service** | Minimal native Android `Service` inside `android/` | Repo licence | Free | Requires JDK + Android SDK to compile/test (not installed here) |
| **D. Silent `SEND_SMS`** | Direct SMS send without user tap | Android platform | Free | **Restricted by Google Play** unless default SMS handler or approved emergency exception with Permissions Declaration |

**Conclusion:** Keep `tel:112` and `sms:` user-initiated intents (zero Play policy risk). Keep web warnings crystal clear. Document the exact free Android foreground-service architecture and Play policy requirements; mark native plugin build `BLOCKED` until JDK/Android SDK is present.

### G4 — Persistent database (`DATABASE_URL` ignored; SQLite ephemerality)
| Option | How it works | Licence | Cost | Limits |
|---|---|---|---|---|
| **A. Persistent SQLite (`LANTERN_DB_PATH` + WAL + backup script)** | Point `LANTERN_DB_PATH` to mounted persistent disk; online `sqlite3.Connection.backup` with retention | Public domain (stdlib) | Free | Single-writer / single-instance only |
| **B. Hosted PostgreSQL (Supabase/Neon/RDS)** | Replace `sqlite3` with `psycopg`/SQLAlchemy + migrations | Apache/MIT | New account / free-tier sleep / paid | **Blocked by rules** (no new accounts/paid plans) |

**Conclusion:** Option A now (plus `/api/health` exposing whether a custom persistent path is configured and warning when ephemeral/default). Document Option B migration trigger cleanly.

### G5 — Empty `public/graphs/` & Safety Data Rules violation in `cityGraph/scoring.ts`
| Option | How it works | Licence | Cost | Limits |
|---|---|---|---|---|
| **A. Load existing `cityGraph` graphs as-is** | Uses `LIGHT_PRIOR`, VIIRS `edgeNight`, GHSL `edgeBuilt`, `lampsPer100m >= 1.5` | Repo | Free | **VIOLATES Safety Data Rules** (proxy lighting + pole≠lamp) |
| **B. Sanitize `scoring.ts` first, only mark mapped OSM `lit=yes/no` as known** | Zero road-class priors, zero VIIRS/GHSL in `safety`/`lighting`, poles never set `lightingMapped = 1` | Repo | Free | With 0.64% OSM `lit`, most graph edges remain unrated (honest) |
| **C. GraphHopper custom_model** | Self-hosted Java engine w/ encoded `lit` | Apache-2.0 | Server RAM/CPU | Requires Java + extra server (out of scope) |

**Conclusion:** Option B is mandatory. Fix `src/engine/cityGraph/scoring.ts` and add regression tests proving VIIRS, GHSL, road class, and unverified poles never alter safety ratings. Keep `public/graphs/` empty unless built strictly obeying Safety Data Rules.

### G6 — Coverage outside Pune/PCMC
| Option | How it works | Licence | Cost | Limits |
|---|---|---|---|---|
| **A. Silent degradation outside Pune** | Show blank/sparse cards without explanation | — | — | Misleads users in Mumbai/Delhi/Bengaluru |
| **B. Explicit `"limited data here"` badge + bbox/haven coverage metadata** | Combine backend `coverage` (`good`/`limited`/`none`) with covered-area bbox check | Repo | Free | Relies on OSM POI counts until more cities are preloaded |

**Conclusion:** Option B — clear, honest banner/badge outside Pune/PCMC and when safe-haven coverage is `limited` or `none`.

### G7 — Dead prototype files & covering `ConsentBanner`
| Option | How it works | Risk |
|---|---|---|
| **A. Delete dead files** | Remove unused modules | **Forbidden by rules** ("No file deletion unless told") |
| **B. Audit/verify disconnected + list them** | Keep files, confirm excluded from prod bundle/routes | Zero breakage, reversible |
| **C. Reflow `ConsentBanner`** | Replace fixed overlap with non-overlapping slim bar / docked layout | Eliminates desktop route-card & mobile tab obstruction |

**Conclusion:** Option B + C.

---

## 4. Legal & Platform Notes (Summary)
- **India DPDP Act 2023:** Requires clear unbundled notice and consent (Sec 5–6), data minimization, reasonable security safeguards, breach reporting to the Data Protection Board of India, and user rights (access, correction, withdrawal, erasure). Live-share backups must NOT retain expired coordinates.
- **OSM ODbL 1.0:** Keep `© OpenStreetMap contributors` attribution visible; share-alike applies to derivative databases.
- **Mapillary (if ever enabled):** Free API with Client ID; `© Mapillary` attribution; CC BY-SA derived imagery; note pole ≠ working lamp.
- **Google Play:** Restricted permissions (`SEND_SMS`, `ACCESS_BACKGROUND_LOCATION`, `FOREGROUND_SERVICE_LOCATION`) require explicit Data Safety & Permissions Declaration forms plus demo video.

## 5. Sources Referenced
- OpenCity / PMC Open Data (`data.opencity.in`, `opendata.pmc.gov.in`) — web search, 2026-12-25.
- Mapillary Vector Tiles / Graph API (`graph.mapillary.com`, `tiles.mapillary.com`) — web search, 2026-12-25.
- Capacitor & Android Foreground Service / Play Policy (`developer.android.com`, `support.google.com/googleplay`) — web search, 2026-12-25.
- Valhalla `use_lit` & GraphHopper `custom_model` documentation — web search, 2026-12-25.
- India DPDP Act 2023 — web search, 2026-12-25.
- Local repo evidence inspected at commit `9159a58`.
