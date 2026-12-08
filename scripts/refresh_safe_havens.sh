#!/usr/bin/env bash
# Downloads the latest OpenStreetMap India extract from Geofabrik, verifies it, and imports
# police stations, hospitals, pharmacies, shelters and 24/7 fuel stations into the database.
#
#   bash scripts/refresh_safe_havens.sh            # India (~1.5 GB download, several minutes)
#   REGION=asia/india/western-zone bash scripts/refresh_safe_havens.sh   # smaller test region
#
# Re-run monthly (e.g. from cron). Each run replaces the previous OSM snapshot atomically.
set -euo pipefail

REGION="${REGION:-asia/india}"
NAME="$(basename "$REGION")-latest.osm.pbf"
URL="https://download.geofabrik.de/${REGION}-latest.osm.pbf"
DIR="$(cd "$(dirname "$0")/.." && pwd)"
CACHE="${OSM_CACHE_DIR:-$DIR/data/osm}"
mkdir -p "$CACHE"

python3 -c "import osmium" 2>/dev/null || pip install osmium

echo "Downloading $URL"
curl -fL --retry 3 -C - -o "$CACHE/$NAME" "$URL"
curl -fsSL -o "$CACHE/$NAME.md5" "$URL.md5"

echo "Verifying checksum"
expected="$(cut -d' ' -f1 "$CACHE/$NAME.md5")"
actual="$(md5sum "$CACHE/$NAME" | cut -d' ' -f1)"
if [ "$expected" != "$actual" ]; then
  echo "Checksum mismatch (expected $expected, got $actual). Delete $CACHE/$NAME and retry." >&2
  exit 1
fi

cd "$DIR"
python3 scripts/ingest_geofabrik_india.py "$CACHE/$NAME"
