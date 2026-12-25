# Progress Tracker — `improve/v2`

Branch: `improve/v2` (from `fix/master` at `9159a58`)

## Phases
- [x] **Phase 1 — Research** (`docs/improve/RESEARCH.md`)
- [x] **Phase 2 — Plan** (`docs/improve/PLAN.md`)
- [x] **Phase 3 — Critical Review** (`docs/improve/REVIEW.md`)
- [ ] **Phase 4 — Build (G1–G7)**
  - [x] `G1` — Real-only lighting + `"More help nearby"` + `TripFeedbackCreate` fix
  - [x] `G2` — OSM `barrier=gate` / `access=private` pedestrian blocking & warnings
  - [x] `G5` — Sanitize `src/engine/cityGraph/scoring.ts` (remove VIIRS/GHSL/`LIGHT_PRIOR`/pole-as-lamp)
  - [x] `G3` — Android background tracking plan & web honesty check (no silent SMS)
  - [x] `G4` — Persistent SQLite path health warning & migration idempotency
  - [x] `G6` — Clear `"limited data here"` outside covered Pune/PCMC areas
  - [x] `G7` — Dead prototype audit (no deletion) + non-covering `ConsentBanner`
- [x] **Phase 5 — Hardening Checklist** (`docs/improve/CHECKLIST.md`)
  - [x] SECURE (14–19)
  - [x] RELIABLE (26–29)
  - [x] FAST (1–7)
  - [x] LOOKS GOOD (8–13 + WCAG 2.2 AA + Hindi/Marathi review flag)
  - [x] SCALABLE (20–25: `ACTIVE_RIDE_SESSIONS` -> SQLite, `Idempotency-Key`, docs)
- [x] **Phase 6 — Verify & Report** (`docs/improve/FINAL_REPORT.md`)

## Dead / Disconnected Prototype Files (kept intact — NOT deleted per rules)
- `src/engine/mlSafetyModel.ts` (disconnected heuristic model)
- `src/engine/mlNavigationEngine.ts` (disconnected legacy routing engine)
- `src/components/Sidebar/TreeShapWaterfall.tsx` (disconnected mock SHAP panel)
- `src/data/puneCorridorGraph.ts` (imported only by legacy `graphRouter.ts` / `hazardService.ts`)
- `src/data/streetViewData.ts` (disconnected static street-view mock)
- `src/services/apiClient.ts` (legacy API client wrapper)
- `src/services/bleHardwareBridge.ts` (mock BLE charm bridge; gated behind demo flag)
- `src/components/Hardware/LanternHardwareCockpit.tsx` (gated behind `VITE_SHOW_DEMO_FEATURES=true`)
