#!/usr/bin/env bash
# Builds the Lantern night map for every city in scripts/cities.json from fresh
# OpenStreetMap data (Geofabrik) and writes them to public/graphs/ (or $OUT_DIR).
#
#   bash scripts/build_city_graphs.sh              # all cities
#   CITY=pune bash scripts/build_city_graphs.sh    # one city
#
# Needs: curl, python3, osmium-tool (apt install osmium-tool / brew install osmium-tool).
# Runs weekly in GitHub Actions (.github/workflows/city-graphs.yml); free, no server needed.
set -euo pipefail

DIR="$(cd "$(dirname "$0")/.." && pwd)"
OUT_DIR="${OUT_DIR:-$DIR/public/graphs}"
CACHE="${OSM_CACHE_DIR:-$DIR/data/osm}"
mkdir -p "$OUT_DIR" "$CACHE"

command -v osmium >/dev/null || { echo "osmium-tool is required (apt install osmium-tool)" >&2; exit 1; }
python3 -c "import osmium" 2>/dev/null || pip install -r "$DIR/scripts/requirements-ingest.txt"

python3 - "$DIR/scripts/cities.json" "${CITY:-}" > "$CACHE/cities.tsv" <<'PY'
import json, sys
want = sys.argv[2]
for c in json.load(open(sys.argv[1]))["cities"]:
    if not want or c["city"] == want:
        print("\t".join([c["city"], c["name"], ",".join(str(v) for v in c["bbox"]), c["region"]]))
PY

while IFS=$'\t' read -r city name bbox region; do
  file="$(basename "$region")-latest.osm.pbf"
  url="https://download.geofabrik.de/${region}-latest.osm.pbf"
  if [ ! -f "$CACHE/$file.done" ]; then
    echo "Downloading $url"
    curl -fL --retry 3 -C - -o "$CACHE/$file" "$url"
    curl -fsSL -o "$CACHE/$file.md5" "$url.md5"
    expected="$(cut -d' ' -f1 "$CACHE/$file.md5")"
    actual="$(md5sum "$CACHE/$file" | cut -d' ' -f1)"
    [ "$expected" = "$actual" ] || { echo "Checksum mismatch for $file; delete it and retry" >&2; exit 1; }
    touch "$CACHE/$file.done"
  fi
  echo "Cutting $name ($bbox)"
  osmium extract --overwrite -b "$bbox" --strategy complete_ways -o "$CACHE/$city.osm.pbf" "$CACHE/$file"
  echo "Building $name night map"
  python3 "$DIR/scripts/build_safety_graph.py" "$CACHE/$city.osm.pbf" "$OUT_DIR/$city.lsg" --city "$city" --name "$name" --bbox "$bbox"
  gzip -9 -k -f "$OUT_DIR/$city.lsg"
done < "$CACHE/cities.tsv"

python3 "$DIR/scripts/update_graph_index.py" "$OUT_DIR"
