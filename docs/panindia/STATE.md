# Stage 0 — Repo State & Branch Comparison (`panindia/v1`)

Date: 2026-12-28 · Working branch: **`panindia/v1`** (branched from `fix/browser-data-and-gps` at `9fd3f90`)  
Jugnu hardware: **ON HOLD** (untouched in `panindia/v1`).

## 1. Branch Comparison (`git ls-remote origin` + local refs)

| Branch | Commit | On `origin`? | What It Holds |
|---|---|---|---|
| `main` | `7b08bcf` | **YES** (old) | Base pre-update commit |
| `lantern-update` | `c610e14` | **YES** | 30-commit Lantern update + Windows DB/proxy test fix |
| `fix/master` | `9159a58` | **YES** | P1–P14 + Audit items 1–6 + New items 1–5 |
| `improve/v2` | `0b46076` | **YES** | Phases 1–6 docs, `G1`–`G7`, Phase 5 hardening |
| `feature/jugnu` | `002561a` | **YES** | Jugnu SCAD + preview + lazy `/jugnu` explorer (ON HOLD) |
| **`fix/browser-data-and-gps`** | **`9fd3f90`** | **NO (local only!)** | 5-phase browser/GPS/weather/safe-havens/mobile-CSS fixes + report |
| **`panindia/v1`** *(active)* | `9fd3f90`+ | NO (local only) | New working branch for Pan-India mission |

**Recommended release base:** `fix/browser-data-and-gps` (`9fd3f90`) → `panindia/v1` (strict linear fast-forward above every other branch — **`CONFIRMED`** via `git branch -vv` and `git ls-remote origin`).

## 2. Verified Baseline Checks (on `9fd3f90`, **`CONFIRMED`**)
- `typecheck` (`tsc --noEmit`): **exit `0`** (0 errors)
- `vitest`: **`60/60` files, `255/255` tests passed**
- `node:test`: **`9/9` passed, `0` failed**
- `build`: **`2392` modules**, `[SECRET-CHECK] PASS`
- Python targeted checks (on `9fd3f90`): `test_browser_fix_p5_preloaded_havens.py` + `test_f14_spatial_store_and_coverage.py` → **`4/4` OK**
- Python full suite (last run on `improve/v2` `5b7489e`): **`136/136` OK (`5` skipped)** — re-run in Stage 4/5 after backend edits.

## 3. Pre-Existing Untracked Items (Left Untouched)
- `.agents/`
- `audit/`
- `docs/AUDIT_REPORT.md`

## 4. Could Not Read / Run in Stage 0
- Full `1.6 GB` Geofabrik India `.osm.pbf` extract — not downloaded inside this workspace (**`NEEDS LIVE TEST`** on user's machine).
- Live deployed site (no deployed URL provided; local runs only — **`NEEDS LIVE TEST`**).
- OpenSCAD render of Jugnu (**ON HOLD** anyway).
- Android APK online Gradle build (AARs not cached in offline mode — **`NEEDS LIVE TEST`**).
- Real phone outdoors / night GPS & touch testing (**`NEEDS LIVE TEST`**).
