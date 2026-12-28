# Pan-India Mission Progress (`panindia/v1`)

Base: `fix/browser-data-and-gps` (`9fd3f90`) · Jugnu hardware: **ON HOLD**

- [x] **Stage 0 — Orient** (`docs/panindia/STATE.md`)
- [x] **Stage 1 — Discover** (`docs/panindia/DATA_CATALOG.md`)
- [x] **Stage 2 — Problems & Legal Audit** (`docs/panindia/ISSUES.md`)
- [x] **Stage 3 — Architecture, Plan & Hostile Review** (`docs/panindia/PLAN.md`)
- [ ] **Stage 4 — Build (High-Priority Batches)**
  - [ ] Batch 4A (`I2` CRITICAL): Gate hazard-report routing impact behind admin approval by default (`REPORT_REQUIRE_ADMIN_APPROVAL=true`) + fail-closed Sybil test
  - [ ] Batch 4B (`I4` HIGH): Add `api/sachet_alerts.py` (`/api/alerts/sachet`) — official NDMA SACHET CAP 1.2 live disaster/weather-warning feed w/ caching, timeout, safe XML parsing & tests
  - [ ] Batch 4C (`I5` MEDIUM): Add pure offline India Post **DIGIPIN** encoder/decoder (`src/utils/digipin.ts`, Apache-2.0) + tests
  - [ ] Batch 4D (`I6` MEDIUM): Add sourced national & state helpline registry (`src/data/indiaHelplines.ts`: `112`, `181`, `1091`, `14490`, `1098`, `108`) + tests
- [ ] **Stage 5 — 25-Place Matrix & Report** (`docs/panindia/REPORT.md`)
