# Lantern Accuracy-First Data Quality Plan

> Goal: maximize **factual accuracy, geographic completeness, and honest uncertainty** across all of India before optimizing latency. Never invent lighting, hours, safety scores, or emergency readiness.

## 1. Verified Baseline (`data/lantern_places.sqlite`, 2026-12-29)
- **Cleared safe-haven rows (`in_production=1 AND licence_cleared=1`):** `108,151` (`105,330` `osm`, `2,821` `nic_health`).
- **Missing fields (before tag enrichment):**
  - `osm`: `10.9%` unnamed (`11,439`), `94.5%` no phone (`99,583`), `96.5%` no hours (`101,684`), `100%` blank `district`/`state` columns (`50,915` had hidden `addr:city`/`addr:district` in `tags`).
  - `nic_health`: `0%` unnamed, `0%` missing district/state, `100%` no phone, `100%` no hours.
  - `coord_shared=1` (approximate/shared coordinates): `189` haven rows.
- **Road coverage (`road_cells`, `4,351,107 km` pan-India):**
  - All India: `lit_yes` `0.137%`, `lit_no` `0.147%`, `sidewalk` `0.031%`.
  - Pune 5 km core: `lit_known` `2.07%`, `sidewalk` `1.31%`.
  - Delhi 5 km core: `lit_known` `1.49%`, `sidewalk` `0.68%`.
  - Guwahati 5 km core: `lit_known` `0.34%`, `sidewalk` `0.00%`.
- **Forbidden walking ways (`no_walk_ways`):** `356,476` ways (`325,988` `access=private`, `18,416` `motorway`, `4,126` `motorway_link`, `3,684` `access=no`, `3,605` `foot=no`, `657` `busway`) — previously unindexed.

## 2. Phased Accuracy Pipeline

### Phase 1 — Pan-India No-Walk Way Verification (Done in this batch)
- Build separate read-only sidecar R-Tree index `data/no_walk_rtree.sqlite` via `scripts/index_no_walk_rtree.py` (never mutates `lantern_places.sqlite`).
- Serve `POST /api/walk/check` (`api/walk_check.py`):
  - Resample every **15 m** in local equirectangular meters.
  - Query R-Tree candidates padded by **25 m**.
  - Require **both** point-to-segment distance `<= 12 m` **and** bearing alignment `<= 45°` (so perpendicular bridge/underpass crossings do not trigger false motorway alarms).
  - Return exact flagged length (m), percentage, breakdown by reason, and up to 20 sample flagged points.

### Phase 2 — Accuracy-First Pedestrian Costing (Done in this batch)
- Tune `api/valhalla.py` pedestrian costing:
  - `use_lit: 1` (preference toward lit-tagged ways; never guarantees working bulbs)
  - `sidewalk_factor: 0.5` (favor dedicated sidewalks)
  - `walkway_factor: 0.5` (favor pedestrian-only footways)
  - `private_access_penalty: 600` (strongly avoid `access=private` gates except destination-only)

### Phase 3 — Administrative District Enrichment & Cross-Source Deduplication
- **Source:** [DataMeet India District Boundaries](https://github.com/datameet/maps) (`CC BY 2.5 India`, retain attribution).
- **Method:** Point-in-polygon assignment for every `places` row lacking `district`/`state` (`105,330` OSM rows). Flag points falling outside all polygons as `boundary_review` instead of guessing.
- **Cross-source dedup:** Match `osm` ↔ `nic_health` ↔ future `overture` rows using:
  1. Same mapped category family (e.g. `hospital` ↔ `health_taluk_hospital`).
  2. Haversine distance `<= 150 m`.
  3. Token-normalized Jaccard/substring similarity (handles `"PMC Kamala Nehru Hospital"` vs `"KAMLA NEHRU HOSPITAL"`).
  - Keep **one** canonical entry preserving all `source_ids`, best verified phone, opening hours, and `coord_shared` warning.

### Phase 4 — Overture Maps Places Enrichment (`CDLA-Permissive-2.0` / `Apache 2.0`)
- **Why:** 4.9M+ India POIs with **phone numbers, websites, confidence scores, and structured categories** and **no ODbL viral share-alike terms**.
- **Method:** Query remote GeoParquet via **DuckDB** (`theme=places/type=place/*`, India bbox, `confidence >= 0.7`, categories: `hospital`, `pharmacy`, `police`, `bus_station`, `train_station`, `gas_station`).
- **Accuracy rules:**
  - Never overwrite a curated `osm` phone/name with a lower-confidence entry.
  - Record `source="overture"`, `source_date=release_tag`, and `confidence` on every field added.
  - Require spot-checking **30 stratified rows** (10 metro, 10 tier-2/3, 5 rural, 5 North-East) before promoting `in_production=1`.

### Phase 5 — Honest Street-Lighting Ground Truth (Safetipin / StreetComplete Pattern)
- Build post-walk **C1 UI** (`Lit / Dim / Dark / Broken Lamp` + timestamp + GPS + optional note) posting to live `POST /api/lighting/observations`.
- Enforce **decay window** (`180 days`), **review gate** (Civic Admin approval before entering route ratings), and **corroboration tracking** (`distinct_observers`).
- Add one-click **OSM `lit=*` export** so verified audits improve OpenStreetMap globally.
- Never convert satellite radiance (VIIRS), built-up area (GHSL), or unlit pole counts (Mapillary) into `"lit"`.

## 3. Mandatory Quality Gates (Must Fail Loudly)
1. **Bounds gate:** reject coordinates outside India `[6..38, 68..98]` or non-finite floats.
2. **Duplicate gate:** flag any cluster with `> 1` identical normalized `(type, name)` within `150 m`.
3. **Shared-coord gate:** keep `coord_shared=1` explicitly surfaced as `"Approximate pin (shared coord)"`.
4. **Licence gate:** `licence_cleared=0` rows never leave staging or enter `/api/safe-havens` or Supabase `places`.
5. **Coverage honesty gate:** `< 50%` known `lit` length always displays `Safety unknown`.
6. **Stratified spot-check:** 30 random rows per new source cross-checked against official pages/maps before release.
