# Night maps

Lantern plans routes on these files in the browser: safety-aware for the hour of travel, and
working offline once an area has been loaded.

- **Maharashtra**, as 0.25° detail tiles (every road and path) plus a main-roads map for long trips.
- Built by `bash scripts/build_region.sh` from:
  - OpenStreetMap (© OpenStreetMap contributors, ODbL): roads, places, opening hours, lamps;
  - NASA Black Marble VNP46A4: measured light at night (~500 m);
  - Mapillary: streetlights detected in street photos (CC BY-SA 4.0);
  - GHSL built-up area (European Commission JRC, CC BY 4.0).
- Rebuilt weekly by `.github/workflows/city-graphs.yml` and attached to the `night-maps` release.
- Not stored in git. To try locally, run the script or download the release files into this folder.
