"""
Collects streetlights detected in Mapillary street-level photos for a region and writes them as
JSON lines {lat, lon, lastSeen} for the road builder (--extra-lamps).

Mapillary (by Meta) runs object detection over its photos; "object--street-light" points are
lights it saw, which is the best open street-by-street lighting signal where photos exist
(mostly cities and highways). A detection shows a light pole exists, not that it works tonight.

Needs a free Mapillary client token:  MAPILLARY_TOKEN=... python scripts/fetch_mapillary_lamps.py \
    --region maharashtra --out data/enrich/mapillary_lamps.jsonl [--cache data/enrich/mapillary-cache]
Without a token the script says so and exits successfully. Results are cached per area for 30 days,
so weekly builds only refresh a part of the region each time.

Data: Mapillary, CC BY-SA 4.0.
"""
import argparse
import datetime as dt
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from typing import Callable, List, Optional, Tuple

HERE = os.path.dirname(os.path.abspath(__file__))
API = "https://graph.mapillary.com/map_features"
CHUNK_DEG = 0.05          # ≈ 5.5 km squares per request
MIN_CHUNK_DEG = 0.003     # stop splitting dense areas below this
PAGE_LIMIT = 2000
CACHE_DAYS = 30
MAX_AGE_YEARS = 6         # ignore detections not seen for this long

BBox = Tuple[float, float, float, float]
Fetch = Callable[[str], dict]


def http_fetch(url: str) -> dict:
    delay = 2.0
    for attempt in range(6):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "lantern-night-map"})
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.loads(r.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            if e.code in (429, 500, 502, 503, 504) and attempt < 5:
                time.sleep(delay)
                delay *= 2
                continue
            body = e.read().decode("utf-8", "replace")[:300]
            raise RuntimeError(f"Mapillary {e.code}: {body}") from None
        except urllib.error.URLError:
            if attempt < 5:
                time.sleep(delay)
                delay *= 2
                continue
            raise
    raise RuntimeError("unreachable")


def chunks(bbox: BBox, size=CHUNK_DEG) -> List[BBox]:
    out = []
    x = bbox[0]
    while x < bbox[2] - 1e-9:
        y = bbox[1]
        while y < bbox[3] - 1e-9:
            out.append((round(x, 6), round(y, 6), round(min(x + size, bbox[2]), 6), round(min(y + size, bbox[3]), 6)))
            y += size
        x += size
    return out


def fetch_box(box: BBox, token: str, fetch: Fetch) -> Optional[List[dict]]:
    """All street lights in box; None if the box is too dense and should be split."""
    params = {
        "access_token": token,
        "fields": "id,geometry,last_seen_at",
        "object_values": "object--street-light",
        "bbox": ",".join(str(v) for v in box),
        "limit": str(PAGE_LIMIT),
    }
    url = f"{API}?{urllib.parse.urlencode(params)}"
    items: List[dict] = []
    pages = 0
    while url:
        try:
            data = fetch(url)
        except RuntimeError as e:
            if "bbox" in str(e).lower() or "too large" in str(e).lower() or "reduce" in str(e).lower():
                return None
            raise
        items.extend(data.get("data", []))
        url = (data.get("paging") or {}).get("next")
        pages += 1
        if pages >= 10:
            return None  # very dense: split instead of paging forever
    if len(items) >= PAGE_LIMIT and not (data.get("paging") or {}).get("next"):
        return None  # may have been cut off
    return items


def collect(box: BBox, token: str, fetch: Fetch) -> List[dict]:
    got = fetch_box(box, token, fetch)
    if got is not None or (box[2] - box[0]) <= MIN_CHUNK_DEG:
        return got or []
    mx, my = (box[0] + box[2]) / 2, (box[1] + box[3]) / 2
    out: List[dict] = []
    for sub in ((box[0], box[1], mx, my), (mx, box[1], box[2], my), (box[0], my, mx, box[3]), (mx, my, box[2], box[3])):
        out.extend(collect(sub, token, fetch))
    return out


def to_lamps(items: List[dict], now: dt.datetime) -> List[dict]:
    cutoff_ms = (now - dt.timedelta(days=365 * MAX_AGE_YEARS)).timestamp() * 1000
    lamps, seen = [], set()
    for it in items:
        geom = it.get("geometry") or {}
        coords = geom.get("coordinates") or []
        if geom.get("type") != "Point" or len(coords) < 2 or it.get("id") in seen:
            continue
        last = it.get("last_seen_at")
        if isinstance(last, (int, float)) and last < cutoff_ms:
            continue
        seen.add(it.get("id"))
        lamps.append({"lat": round(float(coords[1]), 7), "lon": round(float(coords[0]), 7),
                      "lastSeen": int(last) if isinstance(last, (int, float)) else None})
    return lamps


def run(bbox: BBox, token: str, out_path: str, cache_dir: Optional[str], fetch: Fetch = http_fetch, workers: int = 8,
        now: Optional[dt.datetime] = None) -> int:
    now = now or dt.datetime.now(dt.timezone.utc)
    if cache_dir:
        os.makedirs(cache_dir, exist_ok=True)

    def one(box: BBox) -> List[dict]:
        cache = os.path.join(cache_dir, "_".join(f"{v:.3f}" for v in box) + ".json") if cache_dir else None
        if cache and os.path.exists(cache) and (time.time() - os.path.getmtime(cache)) < CACHE_DAYS * 86400:
            with open(cache) as f:
                return json.load(f)
        items = collect(box, token, fetch)
        if cache:
            with open(cache, "w") as f:
                json.dump(items, f)
        return items

    all_items: List[dict] = []
    boxes = chunks(bbox)
    with ThreadPoolExecutor(max_workers=workers) as pool:
        for items in pool.map(one, boxes):
            all_items.extend(items)
    lamps = to_lamps(all_items, now)
    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    with open(out_path, "w") as f:
        for l in lamps:
            f.write(json.dumps(l) + "\n")
    print(f"Wrote {out_path}: {len(lamps)} streetlights from {len(boxes)} areas")
    return len(lamps)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--region", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--cache")
    args = ap.parse_args(argv)
    token = os.environ.get("MAPILLARY_TOKEN", "").strip()
    if not token:
        print("MAPILLARY_TOKEN not set: skipping Mapillary streetlights (the map is built without them).")
        return 0
    with open(os.path.join(HERE, "regions.json")) as f:
        region = {r["region"]: r for r in json.load(f)["regions"]}[args.region]
    run(tuple(region["bbox"]), token, args.out, args.cache)
    return 0


if __name__ == "__main__":
    sys.exit(main())
