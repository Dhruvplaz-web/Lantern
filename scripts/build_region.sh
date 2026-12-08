#!/usr/bin/env bash
# Builds the Lantern night map for a region (default: Maharashtra) into public/graphs/:
#   1. downloads the OpenStreetMap extract from Geofabrik (checksum verified) and cuts the region,
#   2. fetches extra data, each skipped if unavailable:
#        NASA Black Marble night lights   (needs EARTHDATA_TOKEN)
#        Mapillary streetlight detections (needs MAPILLARY_TOKEN; cached 30 days)
#        GHSL built-up area               (no key)
#   3. builds detail tiles + the main-roads map and writes index.json.
#
#   bash scripts/build_region.sh                  # Maharashtra
#   REGION=maharashtra JOBS=4 bash scripts/build_region.sh
#
# Needs: curl, python3, osmium-tool, and: pip install -r scripts/requirements-ingest.txt
# Runs weekly in GitHub Actions (.github/workflows/city-graphs.yml).
set -euo pipefail

REGION="${REGION:-maharashtra}"
DIR="$(cd "$(dirname "$0")/.." && pwd)"
OUT_DIR="${OUT_DIR:-$DIR/public/graphs}"
CACHE="${OSM_CACHE_DIR:-$DIR/data/osm}"
ENRICH="${ENRICH_DIR:-$DIR/data/enrich}"
JOBS="${JOBS:-$(nproc 2>/dev/null || echo 2)}"
mkdir -p "$OUT_DIR" "$CACHE" "$ENRICH"

command -v osmium >/dev/null || { echo "osmium-tool is required (apt install osmium-tool)" >&2; exit 1; }

read -r EXTRACT BBOX < <(python3 - "$DIR/scripts/regions.json" "$REGION" <<'PY'
import json, sys
r = {x["region"]: x for x in json.load(open(sys.argv[1]))["regions"]}[sys.argv[2]]
print(r["extract"], ",".join(str(v) for v in r["bbox"]))
PY
)

FILE="$(basename "$EXTRACT")-latest.osm.pbf"
URL="https://download.geofabrik.de/${EXTRACT}-latest.osm.pbf"
if [ ! -f "$CACHE/$FILE.done" ] || [ -n "${REFRESH_OSM:-}" ]; then
  echo "Downloading $URL"
  curl -fL --retry 3 -C - -o "$CACHE/$FILE" "$URL"
  curl -fsSL -o "$CACHE/$FILE.md5" "$URL.md5"
  expected="$(cut -d' ' -f1 "$CACHE/$FILE.md5")"
  actual="$(md5sum "$CACHE/$FILE" | cut -d' ' -f1)"
  [ "$expected" = "$actual" ] || { echo "Checksum mismatch for $FILE; delete it and retry" >&2; exit 1; }
  touch "$CACHE/$FILE.done"
fi

echo "Cutting $REGION ($BBOX)"
osmium extract --overwrite -b "$BBOX" --strategy complete_ways -o "$CACHE/$REGION.osm.pbf" "$CACHE/$FILE"

echo "Fetching extra data"
python3 "$DIR/scripts/fetch_night_lights.py" --region "$REGION" --out "$ENRICH/$REGION-night.lsr" || echo "night lights failed; continuing"
python3 "$DIR/scripts/fetch_mapillary_lamps.py" --region "$REGION" --out "$ENRICH/$REGION-lamps.jsonl" --cache "$ENRICH/mapillary-cache" || echo "Mapillary failed; continuing"
python3 "$DIR/scripts/fetch_built_up.py" --region "$REGION" --out "$ENRICH/$REGION-built.lsr" || echo "built-up area failed; continuing"

echo "Building tiles and main roads"
python3 "$DIR/scripts/build_region.py" "$CACHE/$REGION.osm.pbf" --region "$REGION" --out "$OUT_DIR" --jobs "$JOBS" \
  --night-lights "$ENRICH/$REGION-night.lsr" --built-up "$ENRICH/$REGION-built.lsr" --extra-lamps "$ENRICH/$REGION-lamps.jsonl"
rm -f "$OUT_DIR"/*.lsg   # only the compressed files are published
