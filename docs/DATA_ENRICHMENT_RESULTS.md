# Data Enrichment Results — Pan-India & Pune/PCMC (2026-12-29)

> Staging sidecar built **without modifying** `data/lantern_places.sqlite`. Output: `data/enriched_havens.sqlite` (`156.3 MB`, `348,244` rows, gitignored).

## 1. Sources Merged (All Licence-Cleared & Attributed)

| Source | Date / Release | Licence | Rows Kept / Added | Notes |
|---|---|---|---|---|
| **OSM + NIC HealthGIS** (`data/lantern_places.sqlite`) | `2026-12-28` | `ODbL` + `GODL-India` | `296,527` (`180,022` `osm`, `116,505` `nic_health`) | Only `in_production=1 AND licence_cleared=1`. Sub-centres stay excluded from emergency hospitals. |
| **India District Boundaries** (`datta07/INDIAN-SHAPEFILES`) | `2026-09-19` | `MIT` | Backfilled **`179,502 / 180,022` (`99.71%`)** blank OSM `district`/`state` cols | `520` (`0.29%`) coastal/edge points flagged `boundary_review` (never guessed). `17,727` Maharashtra · `3,137` Pune district. |
| **Overture Maps Places** (`s3://overturemaps-us-west-2/release/2026-12-16.0/`, Pune/PCMC bbox) | `2026-12-16.0` (v2.1.0, incl. `meta`, `Microsoft`, `Foursquare`, `AllThePlaces`, `Uberall`) | `CDLA-Permissive-2.0` (`upstream_license` preserved per row) | **`2,428`** pulled → **`+2,105`** new, **`323`** deduped into OSM (**`+221` phones**, **`+121` websites**) | `11` corrupt non-Indian phone prefixes rejected (`sanitize_indian_phone()`). `494` dubious hospital names (doctors/clinics/laser centres) flagged `is_doubtful_hospital=1`. |
| **Swachh Bharat Mission Public & Community Toilets** (`india-public-toilets-2026-12`) | `2026-12-16` | `CC0` compilation (`indian_facilities` / DataMeet credit) | **`+48,750`** new (`7,234` deduped; urinals excluded) | `1,220` in Pune/PCMC bbox (up from `93`). Opening hours & maintenance remain `unknown`. |
| **India Urban Rail & Metro Stations** (`india-urban-rail-2026-12`) | `2026-11-17` | `ODbL` (OSM extract) | **`+862`** new (`13` deduped) | Covers 22 systems (Delhi 241, Bengaluru 88, Mumbai 77, Pune Metro 44, etc.) with Hindi names & Wikidata IDs. |

*Also downloaded locally (not yet merged into `enriched_havens.sqlite`):* `data/overture_mh_27/places-27.parquet` (`43.22 MB`, `672,631` Maharashtra POIs / `25,717` essential services from `overture-places-india-2026-11-18`, no phones/websites in that trimmed mirror).

## 2. Before vs After — Pune/PCMC Bbox (`18.40–18.75, 73.70–74.00`)

| Category | Baseline (`lantern_places.sqlite`) | Enriched (`enriched_havens.sqlite`) | Phones Before → After |
|---|---|---|---|
| `hospital` | `784` | **`2,102`** *(`494` Overture flagged doubtful)* | **`27` → `1,355` (`50×`)** |
| `toilets` | `93` | **`1,220`** *(`13×`; urinals excluded)* | `0` → `0` |
| `pharmacy` | `238` | **`658`** | **`26` → `439` (`17×`)** |
| `fuel` | `232` | **`461`** | **`8` → `211` (`26×`)** |
| `police` | `73` | **`135`** | **`6` → `70` (`11.6×`)** |
| `bus_station` | `93` | **`136`** | `0` → `18` |
| `railway_station` | `77` | **`99`** | `0` → `10` |
| `metro_station` | `37` | **`81`** *(note: check cross-language dedup)* | `0` → `1` |

## 3. Quality Gates & Spot-Check Findings (Real Issues Caught!)

- **Hard gates passed:** `bad_coords = 0`, `missing_licence = 0`, `missing_source = 0`.
- **Hospitals separated cleanly:** `49,013` real hospitals vs `8,117` flagged `is_doubtful_hospital=1` (never promoted as emergency ERs).
- **Spot-check catches (20+ rows inspected):**
  1. **Corrupt foreign STD prefix:** Meta/Overture had `+102026331150` on `Pune Junction` (`+1` prefixed onto Pune's `020` code). Fixed via `sanitize_indian_phone()` (`11` bad phones rejected across the Pune pull).
  2. **Shared/wrong police landlines in Meta/Overture:** `Lashkar Police Station, MG Road` listed `+912027472218` (Pimpri Police's number), and `Police Station-Sihagad Road` listed `+912024392733` (Haveli Rural's number). **Rule:** Overture phone numbers stay tagged unverified — never show as `"confirmed"`.
  3. **Overture `2026-12-16.0` schema change:** `categories.primary` was replaced by `taxonomy.primary` + `basic_category`; fixed in [fetch_overture_places.py](file:///e:/Software/LANTERN/scripts/fetch_overture_places.py) along with DuckDB `2.0.1` `con.execute(...).fetchone()`.
  4. **Metro station cross-script dedup:** Some OSM Pune Metro stations didn't merge with `india_urban_rail_2026` entries (`37 → 81`) due to Marathi/English name differences (`Kasba Peth कसबा पेठ`). Tighten spatial dedup for `metro_station` before serving `enriched_havens.sqlite` live.

## 4. What Still Needs External Action / Next Steps

1. **Wire `data/enriched_havens.sqlite` into `api/places_db.py`** (after tightening `metro_station` dedup & keeping `is_doubtful_hospital=0` for emergency queries, and marking Overture phones unverified).
2. **Expand Overture `2026-12-16.0` pull beyond Pune** (Mumbai, Delhi, Bengaluru, Hyderabad, Chennai, Kolkata, Guwahati, tier-2 cities) via `scripts/fetch_overture_places.py --release 2026-12-16.0 --bbox ...`.
3. **Bulk sync to Supabase Postgres:** Add `DATABASE_URL` to `.env` to run `scripts/sync_places_to_supabase.py` (`100 → 108,151+` rows).
4. **Street lighting (still the #1 gap — untouched by POI downloads):** Needs real C1 opt-in walk observations (`POST /api/lighting/observations`), Mapillary pole detections (`MAPILLARY_TOKEN`, labelled `"working status unknown"`), or municipal/RTI pole datasets.
