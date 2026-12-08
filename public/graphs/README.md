# City night maps

Lantern plans walking and riding routes on these files, in the browser, so routing in a covered
city is fast, safety-aware for the hour of travel, and works offline once loaded.

- Built from OpenStreetMap (© OpenStreetMap contributors, ODbL) by
  `bash scripts/build_city_graphs.sh` (cities in `scripts/cities.json`).
- Rebuilt weekly by `.github/workflows/city-graphs.yml`, which attaches them to the
  `city-graphs` release.
- Not stored in git. To try locally: run the script, or download `index.json` and the
  `.lsg.gz` files from the release into this folder.
