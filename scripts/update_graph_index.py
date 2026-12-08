"""Writes public/graphs/index.json from the .lsg files built for each city in scripts/cities.json."""
import json
import os
import struct
import sys

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))


def read_header(path):
    with open(path, "rb") as f:
        if f.read(4) != b"LSG1":
            raise ValueError(f"{path} is not a Lantern road file")
        (n,) = struct.unpack("<I", f.read(4))
        return json.loads(f.read(n).decode("utf-8"))


def main(out_dir):
    with open(os.path.join(REPO, "scripts", "cities.json")) as f:
        cities = json.load(f)["cities"]
    entries = []
    for c in cities:
        raw = os.path.join(out_dir, f"{c['city']}.lsg")
        gz = raw + ".gz"
        if not (os.path.exists(raw) and os.path.exists(gz)):
            print(f"skip {c['city']}: not built", file=sys.stderr)
            continue
        h = read_header(raw)
        entries.append({
            "city": c["city"], "name": c["name"], "bbox": h["bbox"], "file": os.path.basename(gz),
            "bytes": os.path.getsize(gz), "builtAt": h["builtAt"], "osmDataAt": h.get("osmDataAt"),
        })
    with open(os.path.join(out_dir, "index.json"), "w") as f:
        json.dump({"cities": entries}, f, indent=1)
    print(f"index.json: {len(entries)} cities")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else os.path.join(REPO, "public", "graphs"))
