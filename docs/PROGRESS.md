# Lantern Progress Tracker

Active branch: `lantern-data` (branched from `panindia/v1` `ad508dd`).  
Previous logs: [docs/panindia/PROGRESS.md](file:///e:/Software/LANTERN/docs/panindia/PROGRESS.md), [docs/improve/PROGRESS.md](file:///e:/Software/LANTERN/docs/improve/PROGRESS.md), [docs/qa/BRUTAL_QA_REPORT.md](file:///e:/Software/LANTERN/docs/qa/BRUTAL_QA_REPORT.md).

## Founding-Engineer Reset (Stages 1–4)
- [x] **Verify starting material** — all 5 files (`PROMPT.md`, `DATA_FINDINGS.md`, `QA_FIX_RULES.md`, `scripts/data/fetch_india.py`, `scripts/data/requirements.txt`) confirmed present + `docs/qa/BRUTAL_QA_REPORT.md`.
- [x] **Part A — Clean up Stage 1** (branch `lantern-data`, `data/` in `.gitignore`):
  - [x] [docs/SOURCES.csv](file:///e:/Software/LANTERN/docs/SOURCES.csv) (strict `DOWNLOADED` with file, rows, SHA-256)
  - [x] [docs/RESEARCH_LOG.md](file:///e:/Software/LANTERN/docs/RESEARCH_LOG.md)
  - [x] [docs/COVERAGE_MATRIX.md](file:///e:/Software/LANTERN/docs/COVERAGE_MATRIX.md) (strict `NOT RESEARCHED` unless state source opened; SACHET `DL` only for Punjab sample)
- [x] **Part B — Stage 2 Data Build (`scripts/data/fetch_india.py` extended)**:
  - [x] `osmium 4.4.0` installed; `E:` has `101.83 GB` free
  - [x] `--gov`, `--alerts`, `--report`, `--spot-check` run on real data (`bprd_police_2019`: `16,459` rows excluded from prod; `nic_health`: `147,957` rows w/ `10.16%` duplicate spike caught loudly; `sachet_json`: `28`; `sachet_cap_xml`: `5/100`; `imd_rss`: `0` active)
  - [x] `tests/test_fetch_india_quality.py`: **9/9 OK** (0 warnings)
  - [x] `data/COVERAGE.md` & `data/spot_check.json` generated (20/20 match per source across 20 states/UTs)
  - [ ] `--osm` (~`1,646.5 MB` PBF) — host command documented in `docs/RESEARCH_REPORT.md` §6
- [x] **Stage 3 — [docs/RESEARCH_REPORT.md](file:///e:/Software/LANTERN/docs/RESEARCH_REPORT.md) — STOPPING for user OK before app code**
- [ ] **Stage 4 — App Fixes on `lantern-data`** (waiting for user OK)
