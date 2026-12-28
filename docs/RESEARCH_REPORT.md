# Lantern Research & Stage 2 Data Build Report

**Date:** `2026-12-28` · **Branch:** `lantern-data`  
**Status:** Track 1 (`fetch_india.py` hardening) **complete**. Do NOT connect data to the app yet; Track 2 (`QA_FIX_RULES.md` Phase 1 — false safety claims only, no new data) lands on its own separate commit.

---

## 1. One-Page Executive Summary

For a woman walking home at 11 pm on 18% battery and patchy data, Lantern can **only** honestly report mapped infrastructure near a route — never a safety score and never `"safe"`/`"verified"`/`"24/7"` without proof.

Running our extended `scripts/data/fetch_india.py` against **real live sources** (raw files kept untouched under gitignored `data/raw/`, SQLite built at `data/lantern_places.sqlite`, coverage table at `data/COVERAGE.md`) verified:

- **`bprd_police_2019`:** `16,459` rows (`0` rejected), SHA-256 `b6766355be02c5e0`. **EXCLUDED from `production_places` (`in_production=0`)** because its licence is `"Unspecified - ask before publishing"`.
- **`nic_health`:** `147,957` rows (`0` rejected), SHA-256 `2a9100cfa6ed33c9`, **`GODL-India`** (`in_production=1`). **Quality gate FAILED LOUDLY (`exit 1`)** with **`DUPLICATE_SPIKE: 15,028/147,957 (10.16% > 5.0%)`** — massive centroid dumps (up to **98 facilities on a single coordinate**).
- **Cross-source deduplication:** `164,416` rows → `139,042` unique groups, `25,374` merged, `20,077` flagged conflicts (all source IDs preserved in `place_sources`).
- **Live NDMA SACHET + IMD Alerts (real HTTP 200 downloads):**
  - `sachet_json` (`FetchAllAlertDetails`): **`28` active JSON alerts** (`application/json`).
  - `sachet_cap_xml` (`rss_india.xml` HTML index → `FetchXMLFile?identifier=...`): **`100` live alert IDs** indexed; **`5` real namespaced `<cap:alert>` XMLs** downloaded & parsed.
  - `imd_rss` (`in-imd-en/rss.xml`): **valid RSS 2.0 XML**, currently **`0` active items** (distinct from `"unavailable"`).
- **Real OSM `lit` & `sidewalk` tag samples (`data/samples/`):** Pune Shivajinagar **`3.55%` lit / `13.63%` sidewalk**, Delhi Connaught Place **`0.06%` lit / `7.95%` sidewalk**, Gaya (Bihar) **`0.15%` lit / `0.15%` sidewalk**.

---

## 1B. Before vs After Track 1 Hardening (`scripts/data/fetch_india.py`)

| Metric | Before Track 1 | After Track 1 | Why it changed |
|---|---:|---:|---|
| Total `places` rows | `164,416` | `164,416` | Same raw rows retained in staging |
| `production_places` rows | `147,957` | **`116,505`** | **`31,452`** `coord_shared=1` rows in `nic_health` quarantined (`in_production=0`) because source failed `DUPLICATE_SPIKE` (`10.16%`) |
| Unique `dedup_group_id`s | `139,042` | **`152,307`** | Same-source dedup no longer collapses differently named facilities sharing a centroid |
| Merged rows | `25,374` | **`12,109`** | By source pair: `bprd_police_2019+bprd_police_2019 = 323`, `nic_health+nic_health = 11,786` |
| Flagged conflicts | `20,077` | **`5,836`** | Eliminated false name-conflict merges on shared centroids |
| `coord_shared=1` rows | *(not tracked)* | **`32,905`** | Flagged honestly across BPR&D + NIC |
| `UNKNOWN` state rows | `0` (`UP` fixed earlier) | **`0`** | Both `UTTARPRADESH` (`IN-UP`) and `DADAR & NAGAR HAVELI` (`IN-DH`) fixed |
| Unified `alerts` rows | `33` (`5` XMLs + `28` JSON, split IDs) | **`103` total (`30` active, `73` inactive/expired)** | Fetched **all `100/100`** indexed CAP 1.2 XMLs (`0` failed), unified JSON+XML IDs (`sachet:<id>`), applied expiry/cancel/unseen deactivation |

## 2. What We Found Beyond `DATA_FINDINGS.md`

1. **NIC HealthGIS has catastrophic centroid dumping (not flagged before):** **`19,447`** rows share a coordinate with another facility (`15,028` sharing `(lat, lon, category)` = **`10.16%`**). Top clusters: **`98`** facilities at `(23.51876, 74.62248)`, **`83`** at `(24.04, 84.04)`, **`76`** at `(23.6, 74.1667)`.
2. **NIC HealthGIS completely omits 11 entire States/UTs:** **Delhi, Chandigarh, Himachal Pradesh, Jammu & Kashmir, Ladakh, Arunachal Pradesh, Manipur, Meghalaya, Mizoram, Nagaland, Sikkim** all have **`0` rows** (even after fixing `UTTARPRADESH` → `IN-UP` and `DADAR & NAGAR HAVELI` → `IN-DH`).
3. **BPR&D 2019 contains non-walk-in specialized units:** Random 20-row spot check caught **`PS - Anti Power Theft, Patiala`** (`IN-PB`), **`ANTI CORRUPTION`** (`IN-ML`), and **`Cyber Crime Police Station`** (`IN-NL`). Even if licence-cleared later, specialized units must be filtered out of street help points.
4. **NDMA SACHET exact live formats solved:** `rss_india.xml` returns **`text/html`** (breaking any XML RSS parser — including our own `api/sachet_alerts.py`!). The real machine-readable feeds are **`FetchAllAlertDetails` (`application/json`)** and **`FetchXMLFile?identifier=<id>` (`<cap:alert>` CAP 1.2 XML)**, plus **`cap-sources.s3.amazonaws.com/in-imd-en/rss.xml`**.
5. **CARTO Night Map tiles are dead (`API KEY REQUIRED` HTTP 200 images)** — caught in live Chromium (`docs/qa/BRUTAL_QA_REPORT.md`).
6. **10+ prior apps & 10+ papers/reports analysed** (`docs/RESEARCH_LOG.md`), including `Himmat Plus` `<2–3%` genuine SOS rate (alert fatigue) and `112 India` OTP login friction.

---

## 3. Disagreements & Corrections ("I Was Wrong")

| Topic | Previous Claim (Mine or Starting Docs) | What We Verified |
|---|---|---|
| **BPR&D shared coords** | `DATA_FINDINGS.md`: `883` rows share a coordinate | Exact `ROUND(lat,5), ROUND(lon,5)` check gave **`804`** excess rows (top cluster: `9` stations at `11.93332, 79.48102`). Difference likely raw-float vs 5-decimal rounding or counting all members of duplicated pairs. |
| **DST 2021 Guidelines clause** | Earlier `panindia/v1` doc cited `"Clause XIII"` | Official DST `F.No.SM/25/02/2020 (Part-I)` (Feb 15, 2021) puts deregulation/restrictions under **Clause 8** (`8(ii)`, `8(iii)(a)`, `8(iv)(a)`, `8(v)`, `8(viii)–(x)`). Exact external-boundary clause number is **`UNKNOWN` (pending verbatim PDF)**. |
| **Criminal Law Amendment Act, 1961** | Cited generally | Exact verified text: **Section 2(2)** (inserted by Act 9 of 1990, w.e.f. `17-4-1990`): non-SoI maps carry up to **6 months imprisonment, fine, or both**; **Section 2(3)**: cognizance only on Government complaint. |
| **Valhalla India build RAM** | Earlier doc claimed `"4–8 GB RAM"` | Official Valhalla GitHub discussions cite **`16–32 GB RAM`** for country/regional builds (runtime serving is much smaller). Exact India-only build RAM is **`UNKNOWN` until benchmarked**. |
| **SACHET `rss_india.xml`** | Earlier `api/sachet_alerts.py` assumed `<rss><channel><item>` XML | Live server returns **`text/html` (41 KB)** with `FetchXMLFile?identifier=` links to `<cap:alert>` XML. |
| **State spelling normalization** | `DATA_FINDINGS.md`: "state spellings vary" | Exact bugs caught in real data: **`UTTARPRADESH`** (`20,611` rows) and **`DADAR & NAGAR HAVELI`** (`40` rows). Both now mapped to `IN-UP` / `IN-DH`. |
| **Helplines** | Earlier UI labelled `1091` as `"Damini (1091)"` pan-India | `Damini` squads are a regional **Maharashtra** police initiative — pan-India `1091` should be labelled **Women Distress Helpline (Police)**. `wcd.gov.in` and `tnpolice.gov.in` timed out (`ConnectError`) in this environment. |

---

## 4. Spot-Check Results (Import Fidelity vs Independent Official Pages)

Full raw-match JSON saved in `data/spot_check.json` (`seed=42`, round-robin across 20 States/UTs):

- **Import fidelity (raw GeoJSON → SQLite, NOT independent truth):**
  - `bprd_police_2019`: **`20/20`** match raw GeoJSON (*note:* 3/20 rows were non-emergency units: `Anti Power Theft`, `ANTI CORRUPTION`, `Cyber Crime Police Station`).
  - `nic_health`: **`20/20`** match raw GeoJSON (*note:* **17/20** were `health_sub_center`).
- **Independent `.gov.in` corroboration (names only; coordinates NOT independently verified):**
  - `bprd_police_2019`: **`2/20`** corroborated on official police sites (`Betul Coastal Security PS` → `citizen.goapolice.gov.in`; `Sector-31` → `chandigarhpolice.gov.in`). **`18/20`: `NOT VERIFIED`**.
  - `nic_health`: **`2/20`** corroborated on official health sites (`Mannadipet CHC` → `health.py.gov.in` / `nhmpuducherry.org.in`; `SC Upper Katchal` → `andamannicobar.gov.in`). **`18/20`: `NOT VERIFIED`**.

---

## 5. Weakest Regions & Licence Blockers

- **Zero NIC health coverage (11 States/UTs):** `IN-DL`, `IN-CH`, `IN-HP`, `IN-JK`, `IN-LA`, `IN-AR`, `IN-MN`, `IN-ML`, `IN-MZ`, `IN-NL`, `IN-SK`.
- **Lowest BPR&D police counts (3 km test boxes in `data/COVERAGE.md`):** Guwahati (`1`), Kochi (`2`), Gadchiroli (`2`), Leh (`5`), Jaipur (`7`).
- **Licence / legal blockers (kept out of production):**
  1. `bprd_police_2019`: `"Unspecified - ask before publishing"` → `in_production=0` in DB.
  2. `tile.openstreetmap.org`: global borders do not guarantee SoI compliance (CLAA 1961 s.2(2)) + light-use-only tile policy.
  3. `basemaps.cartocdn.com`: commercial API key required (live watermark images).
  4. `open-meteo.com`: CC BY 4.0 **non-commercial free tier** only.
  5. `reclaimchennai/India_GTFS` & `datameet/Municipal_Spatial_Data`: missing SPDX licence (`null`).
  6. `INDIAPOST-gov/digipin`: GitHub reports `NOASSERTION` — open raw `LICENSE` file text before shipping.

---

## 6. Architecture, Costs & What Was NOT Run

### Proposed Production Data Stack
- **Primary offline POI + road/foot/lighting store:** Geofabrik India PBF (`1,646.5 MB`, ODbL-1.0) loaded via `scripts/data/fetch_india.py --osm` into `places`, `road_cells`, and `no_walk_ways`.
- **Routing:** Self-hosted **Valhalla** (`use_lit=1` pedestrian costing, low runtime RAM; needs a `16–32 GB` build box — cloud pricing **not quoted / `UNKNOWN`** without choosing vendor & region).
- **Live alerts:** `FetchAllAlertDetails` JSON + `FetchXMLFile` CAP 1.2 XML + IMD RSS 2.0 XML with ETag caching and explicit `"Alerts unavailable"` on failure.
- **Map tiles:** Replace CARTO + direct OSM with an India-compliant licensed provider (e.g. Mappls raster/vector or self-hosted SoI-boundary PMTiles) after lawyer sign-off.

### What Was **NOT** Run (Exact Host Command)
- **`python scripts/data/fetch_india.py --osm` was NOT run** because `india-latest.osm.pbf` is **`1,646.5 MB` (`1.61 GB`)** (HTTP 200 verified via `HEAD`) and downloading + parsing all of India exceeds the tool command timeout. `E:` has **`101.83 GB` free** (>= 15 GB). Run directly on your host:
  ```powershell
  # Optional: pass a licensed GeoJSON boundary file to populate OSM state & district codes
  python scripts/data/fetch_india.py --osm --report --verify
  # Or with licensed boundaries:
  python scripts/data/fetch_india.py --osm --boundaries path\to\licensed_boundaries.geojson --report --verify
  ```
- **Also not run:** `data.gov.in` National Hospital Directory (needs free API key), Bengaluru `opendata.benscl.com` CSV download, raw `INDIAPOST-gov/digipin` `LICENSE` read, and **Stage 4 app code fixes** (waiting for your OK).

### Open Questions Before Stage 4
1. Confirm whether to keep `bprd_police_2019` strictly excluded from production until written licence permission arrives, and rely on OSM (`ODbL-1.0`) police points meanwhile.
2. Confirm how to handle the `15,028` NIC HealthGIS shared-coordinate rows (recommend flagging `coord_shared=1` and showing `"Approximate location"` rather than hiding or trusting exact pins).
3. Confirm your chosen **commercial weather plan** and **SoI-compliant tile provider** before public launch.
4. Reply **OK** to begin **Stage 4** fixes on branch `lantern-data` in `QA_FIX_RULES.md` order (false claims → routing → map & mobile → a11y/i18n/noise/alerts).
