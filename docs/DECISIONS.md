# Lantern Decisions Log

- **2026-12-28 (Starting material gap):** Do not fabricate or assume contents of missing files (`DATA_FINDINGS.md`, `COVERAGE_government_data_2026-12-28.md`, `scripts/data/fetch_india.py`, `QA_FIX_RULES.md`, `docs/QA_REPORT.md`). Flag plainly and anchor to real files on disk (`docs/FIX_RULES.md`, `docs/panindia/DATA_CATALOG.md`, `docs/qa/BRUTAL_QA_REPORT.md`).
- **2026-12-28 (Raw sample isolation):** Keep downloaded raw samples in `data/samples/` out of Git (add `data/` to `.gitignore` before any Stage 2 commit).
- **2026-12-28 (No safety score / no proxy lighting):** Push back on keeping a 0–100 safety score when OSM `lit` coverage is `3.55%` (Pune core), `0.06%` (Delhi CP), and `0.15%` (Gaya). Show mapped lighting vs unknown lighting separately, plus help points with distance, source, and date.
- **2026-12-28 (SACHET CAP 1.2 fix queued for Stage 4):** Live `rss_india.xml` serves `text/html` linking to `FetchXMLFile?identifier=<id>`, which returns `<cap:alert>` XML. Replace mocked RSS assumptions with real HTML-index + CAP 1.2 XML parser tested against saved live fixtures.
- **2026-12-28 (CARTO Night Map removal queued for Stage 4):** Live HTTP 200 `"API KEY REQUIRED"` tiles break failover. Remove CARTO default until a real key is configured; use darkened OSM only for local dev (while flagging CLAA 1961 boundary law for production!).
- **2026-12-28 (Unlicensed repos blocked):** Do not ingest `reclaimchennai/India_GTFS` or `datameet/Municipal_Spatial_Data` into production until explicit licence is confirmed; verify `INDIAPOST-gov/digipin` `LICENSE` file text.
- **2026-12-28 (Valhalla over OSRM for India self-hosting):** Valhalla (`2–4 GB` RAM, `use_lit=1`) is far cheaper and better suited for walking than OSRM (`16–32 GB` RAM).
- **2026-12-28 (Stage 4 fixes paused until Stage 3 OK):** Follow the user's explicit stage gate — no app code changes during Stage 1.
