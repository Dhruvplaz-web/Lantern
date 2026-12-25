# Progress Tracker — `improve/v2`

Branch: `improve/v2` (from `fix/master` at `9159a58`)

## Phases
- [x] **Phase 1 — Research** (`docs/improve/RESEARCH.md`)
- [x] **Phase 2 — Plan** (`docs/improve/PLAN.md`)
- [x] **Phase 3 — Critical Review** (`docs/improve/REVIEW.md`)
- [ ] **Phase 4 — Build (G1–G7)**
  - [x] `G1` — Real-only lighting + `"More help nearby"` + `TripFeedbackCreate` fix
  - [ ] `G2` — OSM `barrier=gate` / `access=private` pedestrian blocking & warnings
  - [ ] `G5` — Sanitize `src/engine/cityGraph/scoring.ts` (remove VIIRS/GHSL/`LIGHT_PRIOR`/pole-as-lamp)
  - [ ] `G3` — Android background tracking plan & web honesty check (no silent SMS)
  - [ ] `G4` — Persistent SQLite path health warning & migration idempotency
  - [ ] `G6` — Clear `"limited data here"` outside covered Pune/PCMC areas
  - [ ] `G7` — Dead prototype audit (no deletion) + non-covering `ConsentBanner`
- [ ] **Phase 5 — Hardening Checklist** (`docs/improve/CHECKLIST.md`)
  - [ ] SECURE (14–19)
  - [ ] RELIABLE (26–29)
  - [ ] FAST (1–7)
  - [ ] LOOKS GOOD (8–13 + WCAG 2.2 AA + Hindi/Marathi review flag)
  - [ ] SCALABLE (20–25: `ACTIVE_RIDE_SESSIONS` -> SQLite, `Idempotency-Key`, docs)
- [ ] **Phase 6 — Verify & Report** (`docs/improve/FINAL_REPORT.md`)
