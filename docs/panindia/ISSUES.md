# Stage 2 — Pan-India Issues & Legal Audit (`panindia/v1`)

Date: 2026-12-28 · Branch: `panindia/v1` (`9fd3f90`)  
Every issue gives: **user impact**, **cause (file:line)**, **severity**, **proof**, **options**, **chosen fix**, **how to test**.

---

## CRITICAL / LEGAL

### I1 — Map tiles do not guarantee Survey of India external boundaries (**NEEDS LAWYER**)
- **User / Legal impact:** Criminal Law Amendment Act, 1961 (Sec 2(2)) criminalizes depicting India's external borders inconsistently with Survey of India (max 6 months imprisonment / fine / both). Global OSM/CARTO tiles may show disputed boundaries (J&K, Ladakh, Arunachal Pradesh).
- **Cause:** `src/config/mapTiles.ts:31,74,88` defaults to `tile.openstreetmap.org` and `basemaps.cartocdn.com`.
- **Severity:** **CRITICAL (Legal)** · Tag: **`CONFIRMED` in code** / **`SOURCED`** (law, 2026-12-28) / **NEEDS LAWYER**.
- **Options:** (a) Use an India-compliant commercial/licensed tile provider (e.g., Mappls tiles / SoI-aligned boundaries) (b) Self-host PMTiles with official Survey of India boundary overlay (c) Document compliance review before public launch.
- **Chosen fix (for now):** Flag prominently in `NEEDS_FROM_ME.md` & `REPORT.md`; do NOT silently swap to unauthorized tiles or claim compliance. Keep `VITE_TILE_URL` configurable for compliant production tiles.

### I2 — 3 free Firebase accounts can alter routes without admin approval (**Sybil / Abuse**)
- **User impact:** A harasser or prankster can create 3 free email accounts, report a fake hazard/dark stretch along a street, and steer walkers onto a worse road!
- **Cause:** `api/main.py:100,360-385` sets `affects_routing = True` when `count >= 3` verified non-anonymous accounts (without requiring Civic Admin approval).
- **Severity:** **CRITICAL (Safety / Abuse)** · Tag: **`CONFIRMED`** in `api/main.py`.
- **Options:** (a) Keep 3-account auto-impact (Sybil vulnerable) (b) Require **Civic/platform admin approval** (`approved_by_admin`) before ANY citizen report can penalise routing scores — **still show unverified community notices clearly labelled as unverified**.
- **Chosen fix:** **BUILD IN STAGE 4!** Gate `affects_routing` behind admin approval by default (`REPORT_REQUIRE_ADMIN_APPROVAL=true` default; tests wanting quorum-only behavior explicitly toggle/document). Zero fake-report route manipulation!

### I3 — Open-Meteo free tier is NON-COMMERCIAL ONLY (**Licence**)
- **User impact / Legal:** If Lantern launches commercially (ads, paid org plans, SaaS), using `api.open-meteo.com` violates Open-Meteo's CC BY 4.0 free non-commercial terms.
- **Cause:** `src/services/weatherService.ts:165` calls `https://api.open-meteo.com/v1/forecast` directly with no commercial key.
- **Severity:** **HIGH (Legal)** · Tag: **`SOURCED`** (2026-12-28) / **NEEDS LAWYER**.
- **Chosen fix:** Add visible attribution note + list commercial-tier decision in `NEEDS_FROM_ME.md`.

### I4 — Missing live India disaster / heavy-rain / flood alerts (`NDMA SACHET`)
- **User impact:** Walkers/riders in Mumbai monsoon flooding, Chennai cyclones, Assam floods, or Delhi heatwaves get zero official NDMA/IMD emergency warnings.
- **Cause:** No `/api/alerts/sachet` endpoint or CAP 1.2 RSS parser exists anywhere in `api/`.
- **Severity:** **HIGH (Safety / Pan-India Data)** · Tag: **`CONFIRMED`** in codebase.
- **Chosen fix:** **BUILD IN STAGE 4!** Add `api/sachet_alerts.py` polling official `https://sachet.ndma.gov.in` CAP 1.2 RSS feeds (free, zero key, pan-India), cached with timeout/backoff, honest `"Alerts unavailable"` on failure, clean unit tests using mocked RSS XML!

### I5 — No offline India-wide addressing code for unnamed rural roads & SOS
- **User impact:** On rural highways, villages, hills, or unnamed lanes without street names, users sharing an emergency location over SMS/voice only get raw decimals (`18.52041, 73.85672`), easy to misread under stress.
- **Cause:** No DIGIPIN encoder/decoder in `src/`.
- **Severity:** **MEDIUM (Safety / Pan-India UX)** · Tag: **`CONFIRMED`**.
- **Chosen fix:** **BUILD IN STAGE 4!** Implement India Post's official **DIGIPIN** algorithm (`Apache-2.0`, pure offline math, zero dependencies, ~`4 m × 4 m` cell!) as `src/utils/digipin.ts` + unit tests verifying official spec vectors!

### I6 — No state-specific official women/emergency helpline directory (`112`, `181`, `1091`, `14490`, `1098`, `108`)
- **User impact:** Users outside Pune see generic `112` without quick access to India's verified national & state emergency numbers (`181`, `1091`, `14490` NCW, `1098` Childline, `108` Ambulance).
- **Cause:** Emergency numbers are scattered (`necessitiesData.ts`, `safeHavens.ts`).
- **Severity:** **MEDIUM (Pan-India Safety)** · Tag: **`CONFIRMED`**.
- **Chosen fix:** **BUILD IN STAGE 4!** Create `src/data/indiaHelplines.ts` (strictly official sourced numbers, `SOURCED 2026-12-28`, never invented) + unit tests!

### I7 — Preloaded `pune_osm_context.json.gz` lacks `barrier` nodes & `data_date`
- **User impact:** Gates (`barrier=gate`, `access=private`) in Pune are missed offline until rebuilt.
- **Cause:** Existing `.json.gz` predates `G2` (`barriers: 0`, verified live in Phase 6).
- **Severity:** **HIGH (Safety / Data)** · Tag: **`CONFIRMED`**.
- **Chosen fix:** Provide exact rebuild command for user's machine with fresh Maharashtra/India `.osm.pbf` (in `NEEDS_FROM_ME.md` & `REPORT.md`).

### I8 — Pan-India `spatial_pois` DB is empty until import script is run
- **User impact:** Outside Pune/PCMC, fresh deployments fall back to rate-limited public Overpass from user browsers.
- **Severity:** **HIGH (Pan-India Data)** · Tag: **`CONFIRMED`**.
- **Chosen fix:** Keep `scripts/refresh_safe_havens.sh` + add `scripts/ingest_overture_places.py` template (with clear CLI instructions, dry-run tested!) for Tier-2/3 cities.

### I9 — Background GPS pauses when screen locks / app switches (Web)
- **User impact:** Guardian tracking freezes when phone locks or user switches to WhatsApp.
- **Cause:** Web Geolocation API limit; Android `BackgroundWatchdogService.java` is a scaffold only.
- **Severity:** **HIGH (Safety)** · Tag: **`CONFIRMED`**.
- **Chosen fix:** Keep honest web warnings; complete native Android `FusedLocationProviderClient` in Android Studio online (out of sandbox scope).

### I10 — TRAI DLT mandatory for automated SMS (**Legal**)
- **User impact / Legal:** Unregistered A2P SMS in India is blocked by telecom scrubbing.
- **Cause:** N/A (app currently uses user-initiated `sms:` intents — compliant!).
- **Severity:** **MEDIUM (Legal)** · Tag: **`SOURCED`** (2026-12-28) / **NEEDS LAWYER**.
- **Chosen fix:** Keep `sms:` user-initiated intents; only pursue DLT PE/Header/Template registration if adding server-sent SMS later.

### I11 — Stalking / link-leak abuse on live location sharing
- **User impact:** If a user accidentally posts their guardian share URL publicly, anyone with the URL fragment can view live coordinates until expiry/stop.
- **Cause:** Design trade-off of zero-install guardian links (`#<shareId>.<viewKey>`).
- **Severity:** **MEDIUM (Privacy / Abuse)** · Tag: **`CONFIRMED`**.
- **Mitigations already present:** View key sits in URL `#fragment` (never sent to server/Referer logs), instant `"Stop sharing"` + `"I've arrived"` wipe position, hard 12-hour max expiry, DPDP-scrubbed backups. **Additional recommendation:** One-tap `"Rotate link"` option if user suspects unwanted sharing.

### I12 — DPDP Act 2023 obligations (**NEEDS LAWYER**)
- Explicit unbundled consent, Grievance Officer contact, breach reporting to DPBI, deletion/erasure flow for Firebase user accounts & feedback/reports, backup retention policy.

### I13 — Public OSM tile & Photon rate limits at scale
- `tile.openstreetmap.org` bans heavy commercial/app traffic (`operations.osmfoundation.org/policies/tiles/`). **Fix:** Self-hosted Protomaps PMTiles or licensed provider via `VITE_TILE_URL` before launching publicly.

### I14 — Regional languages & accessibility gaps
- UI currently supports `en` / `hi` / `mr` only (missing Tamil, Telugu, Bengali, Kannada, Malayalam, Gujarati, Odia, Punjabi, Assamese for true pan-India reach!). New safety strings need native-speaker review.

### I15 — Low-end Android, poor 2G/3G networks & offline resilience
- Bundle `index-*.js` is ~`520 kB` (`145 kB` gzip); acceptable on 4G, heavy on 2G/3G cold load. Recommend Brotli at CDN edge + offline city/zone safe-haven packs.
