# Stage 1 Research Log

Date: `2026-12-28` · Branch: `panindia/v1` · No app code modified.

## Starting Material Check (Honest Inventory)
None of the five named starting files (`DATA_FINDINGS.md`, `COVERAGE_government_data_2026-12-28.md`, `scripts/data/fetch_india.py`, `QA_FIX_RULES.md`, `docs/QA_REPORT.md`) exist in this workspace, any Git branch, or `git log --all`.  
What *does* exist in this repo and was read/referenced: `docs/FIX_RULES.md`, `docs/panindia/DATA_CATALOG.md`, `docs/qa/BRUTAL_QA_REPORT.md`, `scripts/ingest_geofabrik_india.py`, `scripts/ingest_overture_places.py`, `scripts/preload_osm_context.py`, `scripts/build_safety_graph.py`.

## "I Was Wrong" Notes
1. **NDMA SACHET `rss_india.xml`:** Earlier I wrote `api/sachet_alerts.py` assuming `<rss><channel><item>` XML and passed mocked unit tests. Downloading the live endpoint (`data/samples/sachet_india_feed.html`, `41,169` bytes, `sha256:454e33ca7bfbecf0`) proved it serves **`text/html`** containing **100 alert IDs** pointing to `FetchXMLFile?identifier=<id>`, which returns **namespaced CAP 1.2 XML** (`<cap:alert>`, sample `data/samples/sachet_cap_sample.xml`, `sha256:b8e19b09c66acfd2`).
2. **CARTO Night Map tiles:** `src/config/mapTiles.ts` assumed `basemaps.cartocdn.com` was a free no-key fallback. Live Chromium QA proved it returns **HTTP 200 `"API KEY REQUIRED"`** watermark tiles, so Leaflet failover never triggers.
3. **OSM `lit` coverage:** Earlier docs cited Pune's `0.64%` figure alone. Live Overpass sampling across 3 contrasting Indian boxes shows:
   - **Pune Shivajinagar (`1,071` ways):** `3.55%` `lit`, `13.63%` `sidewalk/footway`
   - **New Delhi Connaught Place (`1,560` ways):** **`0.06%`** `lit` (1 way!), `7.95%` `sidewalk/footway`
   - **Gaya, Bihar (`665` ways):** **`0.15%`** `lit`, **`0.15%`** `sidewalk/footway` (1 way!)

## Searches Run & Dead Ends
- **Help points (A):** Searched `data.gov.in` National Hospital Directory w/ Geo Code (NIHFW, GODL-India, needs free API key; sub-centre dominance risk confirmed as open gap); Sakhi One Stop Centres (`wcd.gov.in`, PIB state totals PDF, Delhi WCD PDF; no single clean pan-India CSV).
- **Light & footpaths (B):** Searched English, Hindi (`स्ट्रीट लाइट`), and Marathi (`पथदिवे`) across PMC (`opendata.pmc.gov.in`), BBMP (`opendata.benscl.com` — live HTTP 200 ward-level counts), MCD, BMC, GCC, GHMC, `smartcities.data.gov.in`, `datameet/Municipal_Spatial_Data`. Dead end: no open municipal pole-level working-lamp GIS found for Pune, Delhi, Mumbai, Chennai, or Hyderabad. **Stop check:** 3+ queries across English/Hindi/Marathi added zero new pole-level open GIS files -> halted until RTI/MoU.
- **Hazards (C):** Searched MoRTH iRAD/e-DAR blackspots (raw coords restricted), NRSC/ISRO Bhuvan flood inundation (portal/event-driven), NCRB (district-only — rejected for street scoring).
- **Alerts & weather (D):** Verified live `sachet.ndma.gov.in` HTML index -> `FetchXMLFile` CAP 1.2 XML. Verified Open-Meteo free tier is **CC BY 4.0 non-commercial only** (and threw live `503` during QA).
- **Night transport (E):** Checked GitHub API metadata for `reclaimchennai/India_GTFS` (`2026-12-28`, **no license!**), `Vonter/bmtc-gtfs` (`2026-12-28`, `ODbL-1.0`), `ungalsoththu/ChennaiGTFS` (`2026-10-04`, `MIT`), `croyla/pmpml-gtfs` (`2026-12-14`, `MIT-0`), `ONDC-Official/gtfs-poc`.
- **Routing, tiles & legal (F):** Valhalla (`2–4 GB` runtime RAM, `~10–20 GB` disk, pedestrian `use_lit=1`) vs OSRM (`16–32 GB` RAM). Verified Criminal Law Amendment Act 1961 Sec 2(1)/(2) (up to 6 mo imprisonment/fine) + DST Geospatial Guidelines 2021 Clause XIII require Survey of India-compliant external boundaries before public India launch.
- **Helplines (H):** Verified national numbers (`112`, `181`, `1091`, `14490`, `7827170170`, `1098`, `108`, `1930`) + official police portal URLs for UP, Telangana, Maharashtra, Rajasthan, Karnataka, Kerala, West Bengal, Tamil Nadu, Gujarat, Bihar, Assam, Odisha, Punjab, Haryana, MP, Jharkhand, Uttarakhand, Goa.

## Domain G — Prior Work (10+ Apps & 10+ Papers / Reports)

### Similar Apps (10) & Lessons
1. **MySafetipin / Safetipin** — Car-camera audits miss footpaths/alleys, go stale, and risk biasing against lively informal markets. *Action:* show date & source per road; never score alleys without data.
2. **112 India (ERSS)** — Poor store ratings driven by OTP/login failures and slow dispatch handoffs. *Action:* `tel:112` must work with zero login, zero network, zero loading.
3. **Himmat Plus (Delhi Police)** — Historic audit showed `<2–3%` of early SOS triggers were genuine emergencies (alert fatigue from tests/accidents). *Action:* never auto-alert police; require clear hold/confirm flow.
4. **bSafe** — Locks essential safety features behind steep paywalls. *Action:* keep core SOS, 112, and routing free with no login gate.
5. **Raksha / Raksha Shakti** — Volume-key/shake triggers caused accidental false alarms. *Action:* keep triggers deliberate; no silent shake alarms on web.
6. **Walkonomics** — Early pedestrian street-scoring pioneerr; struggled with stale/sparse open street attributes. *Action:* show `Unknown` loudly instead of smoothing stale guesses.
7. **RedZone** — Crime-heatmap routing risks redlining neighborhoods and fails outside cities with dense blotters. *Action:* reject district crime stats for street-level scores.
8. **SafeCity** — Anonymous harassment pins expose patterns, yet unverified reports risk abuse/bias. *Action:* keep citizen reports gated behind admin approval before affecting routes.
9. **Noonlight** — Hold-to-release PIN UX relies on a paid 24/7 dispatch center. *Action:* never imply automated monitoring on a static web page.
10. **UrSafe / T-Safe (Telangana)** — Voice/check-in flows depend heavily on reliable mobile OS background permissions and human response. *Action:* state web lock-screen pause honestly up front; build Android foreground service separately.

### Papers, Books & Reports (10)
1. **Borker, G. (2021)** — *"Safety First: Perceived Risk of Street Harassment and Educational Choices of Women in Delhi"*, World Bank PRWP 9731. Lesson: women actively pay longer travel costs to avoid perceived risk; route trade-offs matter.
2. **Phadke, S., Khan, S., & Ranade, S. (2011)** — *Why Loiter? Women and Risk on Mumbai Streets* (Penguin). Lesson: pure surveillance/protectionism restricts mobility; design for agency, not fear-mongering "red zones".
3. **Jagori & UN Women (2010–recent)** — *Safe Cities Free of Violence Against Women and Girls* Delhi audits. Lesson: unlit public toilets, dark stretches & last-mile gaps dominate vulnerability.
4. **Gupta, M., Ashtt, R., & Monga, A. (2025)** — *"Perceived Safety of Women in Public Spaces… NCT of Delhi"*, *Int. J. Env. Sciences*, DOI `10.64252/t4zpe440`. Lesson: lighting + last-mile transit + eyes-on-the-street drive perceived safety.
5. **Safetipin (multiple years)** — City safety audit PDFs (Delhi, Bhopal, Gwalior, Jodhpur, Mumbai). Lesson: audit coverage is patchy; visual/pole tags decay fast.
6. **Atlantis Press (Bengaluru GNN OSRM study)** — *"A Graph Neural Network Approach to Safety-Aware Routing Using OSRM"*. Lesson: ML safety weights trained on coarse crime/proxy data create false confidence.
7. **MDPI / OpenRouteService pedestrian paper** — *"A System for Generating Customized Pleasant Pedestrian Routes Based on OpenStreetMap Data"*. Lesson: OSM `lit`/`sidewalk`/`footway` tags drive pedestrian cost functions, so coverage gaps break scoring globally.
8. **Preprints.org lighting threshold study** — Minimum ~8 lux pavement illumination noted for pedestrian comfort (lamp pole presence alone ≠ 8 lux!).
9. **KSCST Bengaluru illumination routing report** — Highlights why live LDR/status monitoring is needed because inventories don't capture outages.
10. **Space Syntax urban safety literature (e.g. Ilias et al.)** — Active frontages and visual openness matter more for women's night comfort than road graph centrality alone.

*(Note: verify full bibliographic details/DOIs directly on publisher PDFs before citing publicly in Stage 3.)*
