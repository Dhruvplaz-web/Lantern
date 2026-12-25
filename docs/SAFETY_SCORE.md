# Lantern Safety Score (v1.4)

## Important Notice
The weights and thresholds below are a **starting design choice**, not proven safety science.  
No automated score can guarantee personal safety. Always stay alert and dial **112** in an emergency.

---

## How Candidate Routes Are Scored

1. **Preloaded Metro Extract, SQLite Tile Cache & Single Overpass Query (`POST /api/safety/osm-context`)**
   - Uses a preloaded Pune & PCMC OpenStreetMap extract (`api/data/pune_osm_context.json.gz`, ODbL, `84,548` highways and `1,228` emergency/open amenity POIs) indexed in memory for sub-50 ms responses without depending on a live Overpass call that can time out at 12 s.
   - Outside the preloaded extract, caches normalized `0.05° × 0.05°` Overpass tiles in SQLite (`osm_context_tiles`, 24 h fresh TTL, stale fallback on upstream timeout/rate limit) and rate-limits per IP. Fails explicitly (`available=false`) without inventing data if neither cache nor Overpass has data.

2. **25 m Sampling & 15 m Way Matching**
   - Each candidate route is resampled every **25 m**.
   - Each sample is matched to the closest OSM way within **15 m** whose direction is within **45°** (modulo 180°, so perpendicular side streets do not hijack the match).

3. **Three-State Lighting (`yes` / `no` / `unknown`)**
   - Only explicit `lit=yes` (or `automatic`/`24/7`/`sunset-sunrise`/`dusk-dawn`/`limited`/`interval`) counts as lit.
   - Only explicit `lit=no` (or `disused`/`broken`) counts as unlit.
   - Missing or unrecognised `lit` values stay **`unknown`** and are **never** counted as lit or unlit.
   - Road names (e.g. `"Unnamed Road"`, `"Connecting Road"`) are **never** used.
   - Hand-entered lighting circles, unsourced municipal dark spots, and coarse ~500 m satellite radiance pixels (NASA VIIRS Black Marble `VNP46A2`) are **not** used as street-level lighting.

4. **Minimum Data Threshold (`50%`) & Honest Fallback**
   - If `lit` status (`yes` or `no`) is known for less than **50%** of the route's sampled length (or if Overpass data is unavailable), Lantern does **not** emit a numeric score, marks the route **"Safety unknown — Not enough data to rate"**, omits **"Safest"** with an explicit explanation, and still lists whichever real factors *are* known (road types, police/hospital within 500 m, open places within 120 m, indexed shelters).

5. **Starting Formula (`src/config/safetyScoreConfig.ts`)**
   When `litCoverage >= 50%`:
   - **45%** — share of known-lit length that is `lit=yes` (`litYes / (litYes + litNo)`)
   - **25%** — share of route within **120 m** of an OSM `police` / `hospital` / `pharmacy` / `fuel` place open at departure time (`opening_hours` in IST; unparseable/missing hours are not guessed as open)
   - **20%** — share of route within **500 m** of a `police` station or `hospital`
   - **10%** — share of route on main road types (`motorway`, `trunk`, `primary`, `secondary`, `tertiary` and links)
   - Verified active hazard reports (corroborated by quorum) subtract up to `0.25 * incidentPenalty`.

6. **Weather Consistency**
   - Weather adjustments (`applyWeatherAdjustment`) apply the exact same rule and penalty to **every** route (`Safe`, `Balanced`, `Fastest`), never penalizing `Fastest` extra (`1.4x` removed).
