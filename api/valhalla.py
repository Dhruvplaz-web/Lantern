"""
Optional Valhalla pedestrian routing proxy (/api/routes/valhalla).

Off by default: enabled ONLY when the VALHALLA_URL environment variable is set.
Requests pedestrian costing with use_lit=1 and alternates=2.

Note:
  - The public demo server (e.g. valhalla1.openstreetmap.de) is for testing only.
  - use_lit=1 biases Valhalla toward OSM ways tagged with lighting, but does NOT
    guarantee that physical street lighting exists or is currently working.
"""
from __future__ import annotations

import json
import math
import os
import urllib.error
import urllib.request
from typing import Any, Dict, List, Literal, Tuple

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

router = APIRouter(prefix="/api/routes", tags=["routing-valhalla"])

_PUBLIC_DEMO_HOSTS = ("valhalla1.openstreetmap.de", "valhalla.openstreetmap.de")
_HONEST_CAVEAT = (
    "Valhalla pedestrian route with use_lit=1 (biases toward lit-tagged OSM ways; "
    "use_lit does not guarantee street lighting is present or working)."
)


class ValhallaRouteRequest(BaseModel):
    origin: Tuple[float, float]
    destination: Tuple[float, float]
    profile: str = Field(default="pedestrian")


def decode_polyline6(encoded: str) -> List[List[float]]:
    """Decode Valhalla's 1e6-precision polyline string into [lat, lon] pairs."""
    coords: List[List[float]] = []
    index = 0
    lat = 0
    lon = 0
    length = len(encoded)

    while index < length:
        for is_lon in (False, True):
            shift = 0
            result = 0
            while index < length:
                b = ord(encoded[index]) - 63
                index += 1
                result |= (b & 0x1F) << shift
                shift += 5
                if b < 0x20:
                    break
            delta = ~(result >> 1) if (result & 1) else (result >> 1)
            if is_lon:
                lon += delta
            else:
                lat += delta
        coords.append([round(lat / 1e6, 6), round(lon / 1e6, 6)])

    return coords


def _parse_trip(trip: Dict[str, Any]) -> Dict[str, Any] | None:
    legs = trip.get("legs") or []
    if not legs:
        return None

    coordinates: List[List[float]] = []
    maneuvers: List[Dict[str, Any]] = []
    m_idx = 0

    for leg in legs:
        shape = leg.get("shape") or ""
        leg_coords = decode_polyline6(shape) if shape else []
        if coordinates and leg_coords and coordinates[-1] == leg_coords[0]:
            coordinates.extend(leg_coords[1:])
        else:
            coordinates.extend(leg_coords)

        for raw_m in leg.get("maneuvers") or []:
            begin_idx = int(raw_m.get("begin_shape_index") or 0)
            pt = leg_coords[begin_idx] if 0 <= begin_idx < len(leg_coords) else (coordinates[0] if coordinates else [0.0, 0.0])
            maneuvers.append({
                "id": f"valhalla-m-{m_idx}",
                "type": "turn",
                "instruction": str(raw_m.get("instruction") or "Continue"),
                "roadName": ", ".join(raw_m.get("street_names") or []) or "Path",
                "coordinates": pt,
                "distanceMeters": round(float(raw_m.get("length") or 0.0) * 1000.0),
                "durationSeconds": round(float(raw_m.get("time") or 0.0)),
                "safetyScore": 0,
                "lightingLux": 0,
                "isRecommended": False,
            })
            m_idx += 1

    if len(coordinates) < 2:
        return None

    summary = trip.get("summary") or {}
    distance_meters = max(1, round(float(summary.get("length") or 0.0) * 1000.0))
    duration_minutes = max(0.1, round(float(summary.get("time") or 0.0) / 60.0, 2))

    return {
        "coordinates": coordinates,
        "distanceMeters": distance_meters,
        "durationMinutes": duration_minutes,
        "maneuvers": maneuvers,
        "source": "valhalla",
    }


@router.get("/valhalla/status")
async def valhalla_status():
    """Returns whether optional Valhalla pedestrian routing is configured without triggering 503."""
    valhalla_url = os.environ.get("VALHALLA_URL", "").strip().rstrip("/")
    is_public_demo = bool(valhalla_url) and any(host in valhalla_url.lower() for host in _PUBLIC_DEMO_HOSTS)
    return {
        "available": bool(valhalla_url),
        "is_public_demo": is_public_demo,
    }


@router.post("/valhalla")
async def route_via_valhalla(req: ValhallaRouteRequest):
    valhalla_url = os.environ.get("VALHALLA_URL", "").strip().rstrip("/")
    if not valhalla_url:
        raise HTTPException(
            status_code=503,
            detail="Valhalla routing is disabled (VALHALLA_URL is not configured).",
        )

    if req.profile != "pedestrian":
        raise HTTPException(
            status_code=400,
            detail="Optional Valhalla integration only supports pedestrian routing.",
        )

    for lat, lon in (req.origin, req.destination):
        if not (math.isfinite(lat) and math.isfinite(lon) and -90 <= lat <= 90 and -180 <= lon <= 180):
            raise HTTPException(status_code=422, detail="Invalid coordinates")

    payload = {
        "locations": [
            {"lat": req.origin[0], "lon": req.origin[1]},
            {"lat": req.destination[0], "lon": req.destination[1]},
        ],
        "costing": "pedestrian",
        "costing_options": {
            "pedestrian": {
                "use_lit": 1,
                "sidewalk_factor": 0.5,
                "walkway_factor": 0.5,
                "private_access_penalty": 600,
            }
        },
        "alternates": 2,
        "units": "kilometers",
    }

    endpoint = f"{valhalla_url}/route"
    http_req = urllib.request.Request(
        endpoint,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json", "Accept": "application/json"},
        method="POST",
    )

    try:
        with urllib.request.urlopen(http_req, timeout=15) as resp:
            raw = resp.read().decode("utf-8")
            data = json.loads(raw)
    except urllib.error.HTTPError as exc:
        raise HTTPException(status_code=502, detail=f"Valhalla upstream error ({exc.code}).")
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Valhalla request failed: {exc}")

    routes: List[Dict[str, Any]] = []
    if isinstance(data.get("trip"), dict):
        parsed = _parse_trip(data["trip"])
        if parsed:
            routes.append(parsed)

    for alt in data.get("alternates") or []:
        trip = alt.get("trip") if isinstance(alt, dict) else None
        if isinstance(trip, dict):
            parsed = _parse_trip(trip)
            if parsed:
                routes.append(parsed)

    is_public_demo = any(host in valhalla_url.lower() for host in _PUBLIC_DEMO_HOSTS)
    return {
        "routes": routes,
        "source": "valhalla",
        "is_public_demo": is_public_demo,
        "caveat": _HONEST_CAVEAT,
        "warning": (
            "Public Valhalla demo server is for testing only; do not rely on it in production."
            if is_public_demo
            else None
        ),
    }
