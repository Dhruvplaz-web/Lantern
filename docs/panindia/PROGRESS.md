# Pan-India Mission Progress (`panindia/v1`)

Base: `fix/browser-data-and-gps` (`9fd3f90`) · Jugnu hardware: **ON HOLD**

- [x] **Stage 0 — Orient** (`docs/panindia/STATE.md`, `723ffd4`)
- [x] **Stage 1 — Discover** (`docs/panindia/DATA_CATALOG.md`, `723ffd4`)
- [x] **Stage 2 — Problems & Legal Audit** (`docs/panindia/ISSUES.md`, `723ffd4`)
- [x] **Stage 3 — Architecture, Plan & Hostile Review** (`docs/panindia/PLAN.md`, `723ffd4`)
- [x] **Stage 4 — Build (High-Priority Batches)**
  - [x] Batch 4A (`I2` CRITICAL): Gate hazard-report routing impact behind admin approval by default (`REPORT_REQUIRE_ADMIN_APPROVAL=true`) + fail-closed Sybil test (`bbe36ee`)
  - [x] Batch 4B (`I4` HIGH): Add `api/sachet_alerts.py` (`/api/alerts/sachet`) — official NDMA SACHET CAP 1.2 live disaster/weather-warning feed w/ caching, timeout, SSRF & XXE guards (`78a69ad`)
  - [x] Batch 4C (`I5` MEDIUM): Add pure offline India Post **DIGIPIN** encoder/decoder (`src/utils/digipin.ts`, Apache-2.0, verified against Dak Bhawan `39J-49L-L8T4`) (`0bd48e0`)
  - [x] Batch 4D (`I6` MEDIUM): Add sourced national helpline registry (`src/data/indiaHelplines.ts`: `112`, `181`, `1091`, `14490`, `7827170170`, `1098`, `108`, `1930`) (`0c17d97`)
  - [x] Batch 4E (`I8` helper): Add host-side `scripts/ingest_overture_places.py` matching `spatial_pois` schema (`5863aa8`)
- [x] **Stage 5 — 27-Place Matrix & Report** (`docs/panindia/REPORT.md`)

**Open gaps requiring user action / next UI batch:** see `docs/panindia/NEEDS_FROM_ME.md` and `docs/panindia/REPORT.md` §4 (UI wiring of DIGIPIN/helplines/SACHET, lawyer reviews for `I1`/`I3`/`I12`, host-side PBF/Overture imports, push/merge approval).
