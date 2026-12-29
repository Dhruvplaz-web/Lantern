"""
Lantern - FastAPI Backend Service (PS-20)
Transparent Safe-Route Planning for Night Travel
Implements Enterprise Spatial Endpoints:
  - Route Request API (/api/routes/calculate)
  - Safety Scoring API (/api/safety/score)
  - Safety Check API (/api/telemetry/check)
  - Live Night Weather & Visibility API (/api/weather/pune)
  - Indexed Safe Haven Refuges API (/api/safe-havens)
  - Citizen Crowdsourced Audit Reports API (/api/reports)
  - Municipal Dark Spots API (/api/dark-spots)
  - PMC SCADA Streetlight Feeders & Grievance Bridge (/api/scada/feeders & /api/scada/grievance)
"""

from fastapi import FastAPI, Query, HTTPException, Request, Depends, Header
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field, field_validator
from typing import List, Optional, Dict, Any, Literal
from contextlib import asynccontextmanager
import hashlib
import hmac
import html
import json as _json
import logging
import math
import re
import httpx
import os
import secrets
import time
import uuid
from api.accounts import CurrentUser, current_user as _accounts_current_user
import asyncio

_req_logger = logging.getLogger("lantern.http")
if not _req_logger.handlers:
    _handler = logging.StreamHandler()
    _handler.setFormatter(logging.Formatter("%(message)s"))
    _req_logger.addHandler(_handler)
    _req_logger.setLevel(logging.INFO)
    _req_logger.propagate = False

from api.database import (
    get_db_connection,
    init_database,
    get_all_safe_havens,
    query_spatial_havens,
    insert_citizen_report,
    get_citizen_reports,
    count_distinct_reporters_nearby,
    reporter_has_recent_report_nearby,
    get_or_create_meta_secret,
    insert_trip_feedback,
    insert_lighting_observation,
    get_lighting_observations,
    get_all_dark_spots,
    get_all_scada_feeders,
    get_ride_session,
    upsert_ride_session
)

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Initialize database tables and seed verified safe havens on startup
    init_database()
    # Guardian "late" alerts (only when web push keys are configured).
    from api import live_share as _live_share, push as _push
    task = asyncio.create_task(_live_share.late_alert_loop()) if _push.config() else None
    try:
        yield
    finally:
        if task:
            task.cancel()

app = FastAPI(
    title="Lantern Safe-Route Planning Engine",
    description="Infrastructure-driven transparent safe-route planning for night travel in India.",
    version="1.3.0",
    lifespan=lifespan
)

@app.exception_handler(RequestValidationError)
async def safe_validation_exception_handler(_request: Request, exc: RequestValidationError):
    """Sanitizes NaN/Inf from validation errors so malformed float inputs always return HTTP 422, never 500."""
    def _clean(obj):
        if isinstance(obj, float) and not math.isfinite(obj):
            return str(obj)
        if isinstance(obj, Exception):
            return str(obj)
        if isinstance(obj, dict):
            return {k: _clean(v) for k, v in obj.items()}
        if isinstance(obj, (list, tuple)):
            return [_clean(v) for v in obj]
        return obj
    return JSONResponse(status_code=422, content={"detail": _clean(exc.errors())})

# Strict CORS allowlist (never wildcard '*' combined with allow_credentials=True)
_raw_origins = os.getenv("ALLOWED_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173")
ALLOWED_ORIGINS = [o.strip() for o in _raw_origins.split(",") if o.strip() and o.strip() != "*"]

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization", "Idempotency-Key", "X-Ride-Token", "X-View-Key", "X-Device-Token"],
)

# Opt-in OpenTelemetry hook (Checklist #28): off by default, zero required dependency, zero PII.
if os.getenv("OTEL_ENABLED", "false").strip().lower() == "true":
    try:
        from opentelemetry.instrumentation.fastapi import FastAPIInstrumentor  # type: ignore
        FastAPIInstrumentor.instrument_app(app)
    except Exception:
        _req_logger.info(_json.dumps({"level": "warning", "event": "otel_unavailable"}))


@app.middleware("http")
async def structured_request_logging(request: Request, call_next):
    """Structured JSON logs (Checklist #27): request_id, method, path (NO query string), status, duration_ms.
    Never logs coordinates, headers, bodies, tokens, IPs, names, or phone numbers."""
    req_id = uuid.uuid4().hex[:16]
    start = time.perf_counter()
    err_type: Optional[str] = None
    status_code = 500
    try:
        response = await call_next(request)
        status_code = response.status_code
        response.headers["X-Request-ID"] = req_id
        # OWASP hardening headers (do NOT block geolocation — Lantern requires it).
        if request.method != "OPTIONS":
            response.headers.setdefault("X-Content-Type-Options", "nosniff")
            response.headers.setdefault("X-Frame-Options", "DENY")
            response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
            response.headers.setdefault("Permissions-Policy", "camera=(), microphone=()")
        return response
    except Exception as exc:
        err_type = type(exc).__name__
        raise
    finally:
        duration_ms = round((time.perf_counter() - start) * 1000.0, 2)
        entry: Dict[str, Any] = {
            "ts": round(time.time(), 3),
            "level": "error" if status_code >= 500 else "info",
            "request_id": req_id,
            "method": request.method,
            "path": request.url.path,  # intentionally omits query params (lat/lon PII)
            "status_code": status_code,
            "duration_ms": duration_ms,
        }
        if err_type:
            entry["error"] = err_type
        _req_logger.info(_json.dumps(entry, separators=(",", ":")))

# Per-account + per-IP rate limiter & verified-account quorum for crowdsourced reports
_REPORT_RATE_WINDOW_SEC = 60.0
_REPORT_RATE_MAX_PER_IP = 5
_REPORT_ACCOUNT_RATE_WINDOW_SEC = 3600.0
_REPORT_ACCOUNT_RATE_MAX = 5
_REPORT_QUORUM_REQUIRED = 3
_REPORT_EXPIRY_SEC = 6 * 3600.0
_REPORT_CLUSTER_RADIUS_M = 200.0
_REPORT_LIST_WINDOW_SEC = 24 * 3600.0
_REPORTER_SALT: Optional[str] = None

def _reporter_hash(uid: str) -> str:
    """Keyed hash of the server-verified account UID for distinct-account quorum counting."""
    global _REPORTER_SALT
    if _REPORTER_SALT is None:
        _REPORTER_SALT = os.getenv("REPORT_HASH_SALT") or get_or_create_meta_secret("report_hash_salt")
    return hmac.new(_REPORTER_SALT.encode(), f"uid:{uid}".encode(), hashlib.sha256).hexdigest()

# Photos must be small inline raster images; anything else could inject markup or point at trackers.
_PHOTO_DATA_URL_RE = re.compile(r"^data:image/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/]+={0,2}$")

def _validate_india_pair(coords: List[float]) -> List[float]:
    if len(coords) != 2:
        raise ValueError("coordinates must contain exactly [lat, lon]")
    lat, lon = coords[0], coords[1]
    if not (math.isfinite(lat) and math.isfinite(lon)):
        raise ValueError("coordinates must be finite numbers")
    if not (6.0 <= lat <= 38.0 and 68.0 <= lon <= 98.0):
        raise ValueError("coordinates must be within India bounds (lat 6..38, lon 68..98)")
    return coords

# ------------------------------------------------------------------------------
# Data Models
# ------------------------------------------------------------------------------

class LocationPoint(BaseModel):
    lat: float = Field(..., ge=6.0, le=38.0, allow_inf_nan=False)
    lon: float = Field(..., ge=68.0, le=98.0, allow_inf_nan=False)
    name: Optional[str] = Field(default="Selected Point", max_length=150)

class RouteRequest(BaseModel):
    origin: LocationPoint
    destination: LocationPoint
    safety_beta: float = Field(default=0.8, ge=0.0, le=1.5, allow_inf_nan=False, description="Safety preference trade-off weight")
    mode: Literal["pedestrian", "two_wheeler", "four_wheeler"] = Field(default="pedestrian")

class SafetyScoreRequest(BaseModel):
    length_meters: float = Field(..., gt=0.0, le=3000000.0, allow_inf_nan=False)
    lighting_lux: float = Field(default=0.7, ge=0.0, le=1.0, allow_inf_nan=False)
    active_commercial_pois: int = Field(default=4, ge=0, le=10000)
    nearest_transit_meters: float = Field(default=150.0, ge=0.0, le=500000.0, allow_inf_nan=False)
    nearest_emergency_meters: float = Field(default=280.0, ge=0.0, le=500000.0, allow_inf_nan=False)
    incident_penalty: float = Field(default=0.0, ge=0.0, le=1.0, allow_inf_nan=False)

class TelemetryCheckRequest(BaseModel):
    current_position: List[float] = Field(..., min_length=2, max_length=2)
    corridor_coordinates: List[List[float]] = Field(..., min_length=1, max_length=5000)
    stationary_duration_seconds: float = Field(default=0.0, ge=0.0, allow_inf_nan=False)
    speed_mps: float = Field(default=1.2, ge=0.0, le=100.0, allow_inf_nan=False)

    @field_validator("current_position")
    @classmethod
    def check_current_pos(cls, v: List[float]) -> List[float]:
        return _validate_india_pair(v)

    @field_validator("corridor_coordinates")
    @classmethod
    def check_corridor_coords(cls, v: List[List[float]]) -> List[List[float]]:
        for pt in v:
            if len(pt) != 2 or not (math.isfinite(pt[0]) and math.isfinite(pt[1])):
                raise ValueError("each corridor coordinate must be a finite [lat, lon] pair")
        return v

class CitizenReportCreate(BaseModel):
    title: str = Field(..., min_length=3, max_length=150)
    # Frontend categories plus the original API set (kept for compatibility)
    category: Literal[
        "broken_lamp", "deserted_stretch", "harassment_crowd", "cctv_blindspot", "pothole_hazard", "other",
        "harassment_loitering", "dark_stretch", "road_hazard",
    ]
    urgency: Literal["low", "medium", "high"] = "medium"
    description: str = Field(..., min_length=5, max_length=1000)
    photoUrl: Optional[str] = Field(default=None, max_length=262144)
    coordinates: List[float] = Field(..., min_length=2, max_length=2)

    @field_validator("photoUrl")
    @classmethod
    def check_photo(cls, v: Optional[str]) -> Optional[str]:
        if v is None or v == "":
            return None
        if not _PHOTO_DATA_URL_RE.match(v):
            raise ValueError("photoUrl must be a base64 data:image/(png|jpeg|webp) URL")
        return v

    @field_validator("coordinates")
    @classmethod
    def check_coords(cls, v: List[float]) -> List[float]:
        return _validate_india_pair(v)

    @field_validator("title", "description")
    @classmethod
    def escape_html_fields(cls, v: str) -> str:
        return html.escape(v.strip(), quote=True)

class GrievanceRequest(BaseModel):
    feeder_id: Optional[str] = Field(default=None, max_length=80)
    category: str = Field(..., min_length=2, max_length=80)
    description: str = Field(..., min_length=3, max_length=1000)
    coordinates: List[float] = Field(..., min_length=2, max_length=2)
    citizen_report_id: Optional[str] = Field(default=None, max_length=80)

    @field_validator("coordinates")
    @classmethod
    def check_grievance_coords(cls, v: List[float]) -> List[float]:
        return _validate_india_pair(v)

# ------------------------------------------------------------------------------
# Core Endpoints
# ------------------------------------------------------------------------------

def _osm_import_status() -> Dict[str, Any]:
    """When the OpenStreetMap safe-haven snapshot was imported, and how many places it holds."""
    try:
        conn = get_db_connection()
        meta = dict(conn.execute("SELECT key, value FROM app_meta WHERE key LIKE 'osm_pois_%'").fetchall())
        (count,) = conn.execute("SELECT COUNT(*) FROM spatial_pois WHERE source = 'Geofabrik India OSM'").fetchone()
        conn.close()
    except Exception:
        return {"imported": False, "places": 0}
    imported_at = float(meta["osm_pois_imported_at"]) if meta.get("osm_pois_imported_at") else None
    return {
        "imported": imported_at is not None,
        "places": int(count),
        "imported_at": imported_at,
        "source_file": meta.get("osm_pois_source_file"),
    }


def _db_persistence_status() -> Dict[str, Any]:
    """Reports SQLite persistence config honestly without leaking host paths or secrets."""
    custom_path = bool(os.getenv("LANTERN_DB_PATH", "").strip())
    db_url_set = bool(os.getenv("DATABASE_URL", "").strip())
    journal_mode = "unknown"
    try:
        conn = get_db_connection()
        row = conn.execute("PRAGMA journal_mode;").fetchone()
        conn.close()
        if row and row[0]:
            journal_mode = str(row[0]).lower()
    except Exception:
        pass
    return {
        "engine": "sqlite",
        "mode": "custom_path" if custom_path else "default_local",
        "ephemeral_warning": not custom_path,
        "database_url_ignored": db_url_set,
        "journal_mode": journal_mode,
    }


@app.get("/api/data/coverage")
async def area_data_coverage(
    lat: float = Query(..., ge=6.0, le=38.0, allow_inf_nan=False),
    lon: float = Query(..., ge=68.0, le=98.0, allow_inf_nan=False),
    radius_meters: int = Query(5000, ge=1000, le=25000),
):
    """Real OpenStreetMap road lighting & sidewalk coverage from Lantern's pan-India road_cells table."""
    from api.places_db import query_area_road_stats
    return query_area_road_stats(lat=lat, lon=lon, radius_meters=radius_meters)


@app.get("/api/health")
async def health_check():
    from api.places_db import places_db_status
    pdb = places_db_status()
    fb_configured = bool(
        os.getenv("FIREBASE_SERVICE_ACCOUNT_JSON", "").strip()
        or os.getenv("FIREBASE_SERVICE_ACCOUNT_FILE", "").strip()
        or os.getenv("GOOGLE_APPLICATION_CREDENTIALS", "").strip()
    )
    return {
        "status": "online",
        "system": "Lantern Routing Engine",
        "version": "1.3.0",
        "database": "SQLite (api/lantern_local.db)",  # Postgres is not implemented; DATABASE_URL is ignored
        "db_persistence": _db_persistence_status(),
        "osm_safe_havens": _osm_import_status(),
        "places_db": pdb,
        "readiness": {
            "firebase_admin_configured": fb_configured,
            "mappls_configured": bool(os.getenv("MAPPLS_REST_KEY", "").strip() or os.getenv("MAPPLS_API_KEY", "").strip()),
            "valhalla_configured": bool(os.getenv("VALHALLA_URL", "").strip()),
            "places_db_connected": bool(pdb.get("connected")),
            "allowed_origins_count": len(ALLOWED_ORIGINS),
            "report_admin_approval_required": _require_admin_approval(),
        },
        "anti_redlining": True,
        "un_sdgs": ["SDG-5 Gender Equality", "SDG-11 Sustainable Cities"]
    }

# ------------------------------------------------------------------------------
# Indexed Safe Haven Refuges API
# ------------------------------------------------------------------------------

@app.get("/api/safe-havens")
async def list_safe_havens(
    lat: Optional[float] = Query(None, ge=6.0, le=38.0, allow_inf_nan=False),
    lon: Optional[float] = Query(None, ge=68.0, le=98.0, allow_inf_nan=False),
    radius_meters: int = Query(6500, ge=250, le=50000),
    type: Optional[str] = Query(None, description="Filter by category")
):
    """
    Queries the backend Geofabrik/spatial safe-haven store strictly within radius_meters.
    Returns per-city coverage metadata ('good', 'limited', 'none') instead of leaking Pune records.
    """
    if lat is not None and lon is not None:
        # 1. Primary: licence-cleared read-only pan-India places DB when available on disk
        from api.places_db import query_places_db_havens
        db_havens = query_places_db_havens(lat=lat, lon=lon, radius_meters=radius_meters, haven_type=type)
        if db_havens:
            return {
                "count": len(db_havens),
                "havens": db_havens,
                "coverage": {
                    "level": "good" if len(db_havens) >= 10 else "limited",
                    "count": len(db_havens),
                    "source": "Curated pan-India SQLite places DB (licence-cleared sources)",
                    "notice": "Opening hours shown only when present in source data; unverified rows marked 'Hours unknown'.",
                },
            }

        res = query_spatial_havens(lat=lat, lon=lon, radius_meters=radius_meters, haven_type=type)
        havens = res["havens"]
        coverage = res["coverage"]
        # Phase 5: On fresh DBs with 0 spatial_pois rows inside Pune/PCMC, fall back to real POIs
        # shipped in api/data/pune_osm_context.json.gz (zero browser Overpass calls, honest timing).
        if len(havens) == 0:
            from api.safety_overpass import lookup_preloaded_safe_havens
            preloaded = lookup_preloaded_safe_havens(lat=lat, lon=lon, radius_meters=radius_meters, haven_type=type)
            if preloaded:
                havens = preloaded
                coverage = {
                    "level": "good" if len(preloaded) >= 10 else "limited",
                    "count": len(preloaded),
                    "source": "OpenStreetMap (preloaded Pune/PCMC extract, ODbL)",
                    "notice": "Served from preloaded Pune/PCMC OSM extract (opening hours unverified unless marked 24/7).",
                }
        return {
            "count": len(havens),
            "havens": havens,
            "coverage": coverage
        }
    havens = get_all_safe_havens(haven_type=type)
    return {
        "count": len(havens),
        "havens": havens,
        "coverage": {"level": "limited", "count": len(havens), "notice": "Provide lat & lon for local coverage check."}
    }

# ------------------------------------------------------------------------------
# Citizen Incident Reports API
# ------------------------------------------------------------------------------

def _require_admin_approval() -> bool:
    """Fail-closed default (I2): citizen reports never affect routing until municipality staff approve them."""
    return os.getenv("REPORT_REQUIRE_ADMIN_APPROVAL", "true").strip().lower() not in ("false", "0", "no")

def _with_quorum(report: Dict[str, Any], now: float) -> Dict[str, Any]:
    lat, lon = report["coordinates"]
    verified = bool(report.get("verified_account"))
    count = count_distinct_reporters_nearby(lat, lon, _REPORT_CLUSTER_RADIUS_M, now - _REPORT_EXPIRY_SEC)
    created_ms = report.get("reportedAt")
    within_window = isinstance(created_ms, (int, float)) and (now - created_ms / 1000.0) <= _REPORT_EXPIRY_SEC
    status = report.get("status") or "pending"
    closed = status in ("fixed", "not_reproducible", "duplicate")
    admin_approved = status in ("acknowledged", "in_progress")
    require_admin = _require_admin_approval()
    report["quorum_count"] = count
    report["quorum_required"] = _REPORT_QUORUM_REQUIRED
    report["admin_approved"] = admin_approved
    report["requires_admin_approval"] = require_admin
    if require_admin:
        report["affects_routing"] = bool(verified and within_window and not closed and admin_approved)
    else:
        report["affects_routing"] = bool(verified and within_window and not closed and count >= _REPORT_QUORUM_REQUIRED)
    return report

@app.get("/api/reports")
async def list_citizen_reports(
    lat: Optional[float] = Query(None, ge=6.0, le=38.0, allow_inf_nan=False),
    lon: Optional[float] = Query(None, ge=68.0, le=98.0, allow_inf_nan=False),
    radius_meters: int = Query(10000, ge=200, le=50000),
):
    """
    Recent (24 h) crowdsourced reports, optionally near (lat, lon). Each carries its corroboration
    status: affects_routing is true only when >= quorum DISTINCT reporters reported within 200 m in 6 h.
    """
    now = time.time()
    reports = get_citizen_reports(lat=lat, lon=lon, radius_m=float(radius_meters), since_ts=now - _REPORT_LIST_WINDOW_SEC)
    reports = [_with_quorum(r, now) for r in reports]
    return {
        "count": len(reports),
        "reports": reports,
        "quorum_required": _REPORT_QUORUM_REQUIRED,
        "quorum_radius_meters": _REPORT_CLUSTER_RADIUS_M,
        "quorum_window_hours": _REPORT_EXPIRY_SEC / 3600.0,
        "requires_admin_approval": _require_admin_approval(),
    }

@app.post("/api/reports")
async def create_report(
    req: CitizenReportCreate,
    request: Request,
    user: CurrentUser = Depends(_accounts_current_user),
    idempotency_key: Optional[str] = Header(default=None, alias="Idempotency-Key"),
):
    """
    Persists a validated citizen report submitted by a server-verified, non-anonymous account.
    Rate-limits both per account UID and per IP; allows one report per account per 200 m cluster
    per 6 h; routing impact applies only once DISTINCT verified accounts reach quorum.
    Supports optional Idempotency-Key header so retries/double-taps never duplicate reports.
    """
    if user.sign_in_provider == "anonymous":
        raise HTTPException(status_code=403, detail="Sign in with a verified account (e.g. Google) to submit hazard reports.")
    if user.email is not None and not user.email_verified:
        raise HTTPException(status_code=403, detail="Verify your email address before submitting hazard reports.")

    scoped_idem = f"{user.uid}:{idempotency_key}" if idempotency_key else None
    cached_resp = state_store.get_idempotent_response("POST:/api/reports", scoped_idem)
    if cached_resp is not None:
        return cached_resp

    now = time.time()
    if not state_store.rate_limit_hit("reports_acct", user.uid, _REPORT_ACCOUNT_RATE_WINDOW_SEC, _REPORT_ACCOUNT_RATE_MAX):
        raise HTTPException(status_code=429, detail="Rate limit exceeded: too many reports from this account. Try again later.")

    client_ip = state_store.get_client_ip(request)
    if not state_store.rate_limit_hit("reports_ip", client_ip, _REPORT_RATE_WINDOW_SEC, _REPORT_RATE_MAX_PER_IP):
        raise HTTPException(status_code=429, detail="Rate limit exceeded: too many reports from this IP. Try again later.")

    reporter = _reporter_hash(user.uid)
    lat, lon = req.coordinates[0], req.coordinates[1]
    if reporter_has_recent_report_nearby(reporter, lat, lon, _REPORT_CLUSTER_RADIUS_M, now - _REPORT_EXPIRY_SEC):
        raise HTTPException(
            status_code=409,
            detail="You already reported a hazard within 200 m in the last 6 hours. It needs confirmation from other people to affect routes.",
        )

    created = insert_citizen_report(req.model_dump(), reporter_hash=reporter, created_ts=now, verified_account=True)
    created = _with_quorum(created, now)
    created["expires_at"] = now + _REPORT_EXPIRY_SEC
    affects = created["affects_routing"]
    require_admin = _require_admin_approval()
    if affects:
        msg = "Report active on routing until expiry." if require_admin else "Quorum reached; spatial penalty active until expiry."
    elif require_admin:
        msg = (
            f"Report stored as pending review ({created['quorum_count']}/{_REPORT_QUORUM_REQUIRED} nearby reports). "
            "It will not affect routes until approved by municipality staff."
        )
    else:
        msg = (
            f"Report stored. It affects routes once {_REPORT_QUORUM_REQUIRED} different verified accounts report within 200 m "
            f"({created['quorum_count']}/{_REPORT_QUORUM_REQUIRED} so far)."
        )
    resp = {
        "success": True,
        "message": msg,
        "report": created,
    }
    state_store.save_idempotent_response("POST:/api/reports", scoped_idem, resp)
    return resp

# ------------------------------------------------------------------------------
# Opt-In Crowd Street-Lighting Observations API (C1 — honest, review-gated)
# ------------------------------------------------------------------------------

class LightingObservationCreate(BaseModel):
    lat: float = Field(..., ge=6.0, le=38.0, allow_inf_nan=False)
    lon: float = Field(..., ge=68.0, le=98.0, allow_inf_nan=False)
    status: Literal["lit", "dim", "dark", "broken_lamp"]
    note: str = Field(default="", max_length=240)
    observed_ts: Optional[float] = Field(default=None, allow_inf_nan=False)


_LIGHTING_OBS_RATE_WINDOW_SEC = 3600.0
_LIGHTING_OBS_RATE_MAX_PER_ACCOUNT = 30


@app.get("/api/lighting/observations")
async def list_lighting_observations(
    lat: float = Query(..., ge=6.0, le=38.0, allow_inf_nan=False),
    lon: float = Query(..., ge=68.0, le=98.0, allow_inf_nan=False),
    radius_meters: int = Query(2000, ge=100, le=15000),
    include_pending: bool = Query(False),
):
    """Returns approved community lighting observations (and optional pending count).
    Pending observations NEVER alter route safety scores."""
    since_ts = time.time() - (180 * 24 * 3600.0)
    items = get_lighting_observations(
        lat=lat,
        lon=lon,
        radius_m=float(radius_meters),
        since_ts=since_ts,
        include_pending=include_pending,
    )
    summary: Dict[str, int] = {"lit": 0, "dim": 0, "dark": 0, "broken_lamp": 0}
    approved_count = 0
    for item in items:
        if item["admin_status"] == "approved":
            approved_count += 1
            if item["status"] in summary:
                summary[item["status"]] += 1
    return {
        "count": len(items),
        "approved_count": approved_count,
        "approved_summary": summary,
        "observations": items,
        "source": "community_observation",
        "note": "Only approved observations with coordinates and date are counted; unreviewed entries never alter route ratings.",
    }


@app.post("/api/lighting/observations")
async def create_lighting_observation(
    payload: LightingObservationCreate,
    user: CurrentUser = Depends(_accounts_current_user),
):
    """Opt-in street-lighting observation from a verified account. Stored as `pending`."""
    now = time.time()
    if not state_store.rate_limit_hit(
        "lighting_obs_account",
        f"uid:{user.uid}",
        _LIGHTING_OBS_RATE_WINDOW_SEC,
        _LIGHTING_OBS_RATE_MAX_PER_ACCOUNT,
    ):
        raise HTTPException(
            status_code=429,
            detail="Too many lighting observations submitted this hour. Please wait before submitting more.",
        )
    obs_ts = payload.observed_ts if (payload.observed_ts and payload.observed_ts <= now + 300) else now
    clean_note = html.escape(payload.note.strip())
    obs_id = f"lobs_{uuid.uuid4().hex[:16]}"
    created = insert_lighting_observation(
        obs_id=obs_id,
        lat=payload.lat,
        lon=payload.lon,
        status=payload.status,
        reporter_hash=_reporter_hash(user.uid),
        observed_ts=obs_ts,
        created_ts=now,
        note=clean_note,
        verified_account=True,
    )
    return {
        "success": True,
        "message": "Lighting observation saved as pending review. It will not affect route scores until approved.",
        "observation": created,
    }


# ------------------------------------------------------------------------------
# Municipal Dark Spots API
# ------------------------------------------------------------------------------

@app.get("/api/dark-spots")
async def list_dark_spots():
    """
    No municipal dark-spot telemetry feed is connected yet.
    Do not return seeded hardcoded rows in production.
    """
    return {
        "count": 0,
        "dark_spots": [],
        "data_available": False,
        "note": "No live municipal dark-spot audit feed is connected.",
    }

# ------------------------------------------------------------------------------
# PMC SCADA Streetlight Feeders & Grievance Bridge (Disabled — no live integration)
# ------------------------------------------------------------------------------

@app.get("/api/scada/feeders")
async def list_scada_feeders():
    """
    There is no live telemetry stream from PMC SCADA smart streetlighting feeders.
    Returns HTTP 501 instead of serving seeded placeholder rows.
    """
    raise HTTPException(
        status_code=501,
        detail="Municipal SCADA telemetry feed is not connected."
    )

@app.post("/api/scada/grievance")
async def create_scada_grievance():
    """
    There is no live integration with PMC CivicWorks. This endpoint does NOT file anything with
    the municipality; it returns HTTP 501 so no client can show a fake "dispatched" ticket.
    """
    raise HTTPException(
        status_code=501,
        detail="Not submitted: no municipal grievance integration exists. Report streetlight faults via the PMC CARE app or helpline."
    )

# ------------------------------------------------------------------------------
# Transparent Safety Scoring API
# ------------------------------------------------------------------------------

@app.post("/api/safety/score")
async def calculate_safety_score(req: SafetyScoreRequest):
    """
    Computes transparent multi-factor safety score:
    S(e) = 0.35 * L + 0.25 * A + 0.20 * T + 0.15 * E - 0.25 * R
    """
    L = req.lighting_lux
    A = min(1.0, math.log(1 + req.active_commercial_pois) / math.log(1 + 8))
    T = math.exp(-req.nearest_transit_meters / 300.0)
    E = math.exp(-req.nearest_emergency_meters / 500.0)
    R = req.incident_penalty

    raw_score = (0.35 * L) + (0.25 * A) + (0.20 * T) + (0.15 * E) - (0.25 * R)
    clamped = max(0.0, min(1.0, raw_score))
    composite = round(clamped * 100)

    return {
        "composite_safety_score": composite,
        "factor_breakdown": {
            "lighting_factor": round(L, 2),
            "commercial_activity_factor": round(A, 2),
            "transit_proximity_factor": round(T, 2),
            "emergency_haven_factor": round(E, 2),
            "incident_penalty": round(R, 2)
        },
        "explainability": {
            "primary_safety_driver": f"Input lighting factor ({round(L, 2)})" if L >= 0.7 else f"Input commercial factor ({round(A, 2)})",
            "audit_standard": "Weighted arithmetic combination of client-provided parameters (not an external safety audit)"
        }
    }

MODE_TRAVEL_CONFIG = {
    "pedestrian": {"speed_kmh": 5.0, "wait_minutes": 0.0},
    "two_wheeler": {"speed_kmh": 28.0, "wait_minutes": 0.0},
    "four_wheeler": {"speed_kmh": 24.0, "wait_minutes": 0.0},
}

MODE_SPEEDS_KMH = {k: v["speed_kmh"] for k, v in MODE_TRAVEL_CONFIG.items()}

def calculate_mode_duration_minutes(distance_meters: float, mode: str = "pedestrian") -> int:
    config = MODE_TRAVEL_CONFIG.get(mode, MODE_TRAVEL_CONFIG["pedestrian"])
    return max(1, round((distance_meters / 1000.0) / config["speed_kmh"] * 60.0 + config["wait_minutes"]))

MAX_PEDESTRIAN_DISTANCE_METERS = 50_000  # 50 km hard cap for walking requests

@app.post("/api/routes/calculate")
async def calculate_routes(req: RouteRequest):
    """
    Returns route comparison with real road geometry.
    Enforces a 50 km walking distance cap and never invents safety scores without lighting data.
    """
    d_lat = (req.destination.lat - req.origin.lat) * 111320.0
    d_lon = (req.destination.lon - req.origin.lon) * 105000.0 * max(0.2, math.cos(math.radians((req.origin.lat + req.destination.lat) / 2.0)))
    # Use proper latitude-corrected longitudinal distance
    direct_dist_m = max(100, round(math.sqrt(d_lat * d_lat + ((req.destination.lon - req.origin.lon) * 111320.0 * math.cos(math.radians((req.origin.lat + req.destination.lat) / 2.0))) ** 2)))

    if req.mode == "pedestrian" and direct_dist_m > MAX_PEDESTRIAN_DISTANCE_METERS:
        raise HTTPException(
            status_code=400,
            detail=f"Walking route distance ({direct_dist_m / 1000.0:.1f} km straight-line) exceeds the 50 km maximum. Choose two-wheeler or four-wheeler, or pick a closer destination."
        )

    coords_safe = []
    dist_safe = direct_dist_m
    dur_safe = calculate_mode_duration_minutes(dist_safe, req.mode)
    coords_fast = []
    dist_fast = direct_dist_m
    dur_fast = calculate_mode_duration_minutes(dist_fast, req.mode)

    try:
        if req.mode == "pedestrian":
            url_fast = (
                f"https://routing.openstreetmap.de/routed-foot/route/v1/foot/"
                f"{req.origin.lon:.5f},{req.origin.lat:.5f};{req.destination.lon:.5f},{req.destination.lat:.5f}"
                f"?overview=full&geometries=geojson&alternatives=true"
            )
        else:
            url_fast = (
                f"https://router.project-osrm.org/route/v1/driving/"
                f"{req.origin.lon:.5f},{req.origin.lat:.5f};{req.destination.lon:.5f},{req.destination.lat:.5f}"
                f"?overview=full&geometries=geojson&alternatives=true"
            )

        async with httpx.AsyncClient(timeout=4.5) as client:
            res_fast = await client.get(url_fast)

            if res_fast.status_code == 200:
                data_fast = res_fast.json()
                routes_fast = data_fast.get("routes", [])
                if routes_fast:
                    r_fast = routes_fast[0]
                    coords_fast = [[round(c[1], 5), round(c[0], 5)] for c in r_fast["geometry"]["coordinates"]]
                    dist_fast = round(r_fast["distance"])
                    dur_fast = calculate_mode_duration_minutes(dist_fast, req.mode)
                    if len(routes_fast) > 1:
                        r_alt = routes_fast[1]
                        coords_safe = [[round(c[1], 5), round(c[0], 5)] for c in r_alt["geometry"]["coordinates"]]
                        dist_safe = round(r_alt["distance"])
                        dur_safe = calculate_mode_duration_minutes(dist_safe, req.mode)
                    else:
                        coords_safe = coords_fast
                        dist_safe = dist_fast
                        dur_safe = dur_fast
    except Exception:
        pass

    if req.mode == "pedestrian" and dist_fast > MAX_PEDESTRIAN_DISTANCE_METERS:
        raise HTTPException(
            status_code=400,
            detail=f"Walking route distance ({dist_fast / 1000.0:.1f} km by road) exceeds the 50 km maximum. Choose two-wheeler or four-wheeler, or pick a closer destination."
        )

    # Without street-lighting coverage data, never invent a haven-only safety score or "Safe Corridor" claim.
    primary_route = {
        "id": "route_primary",
        "name": "Primary Route",
        "distance_meters": dist_fast,
        "duration_minutes": dur_fast,
        "safety_score": None,
        "data_status": "safety_unknown_insufficient_data",
        "coordinates": coords_fast,
        "factors": None,
    }

    alt_route = {
        "id": "route_alternative",
        "name": "Alternative Route",
        "distance_meters": dist_safe,
        "duration_minutes": dur_safe,
        "safety_score": None,
        "data_status": "safety_unknown_insufficient_data",
        "coordinates": coords_safe,
        "factors": None,
    }

    return {
        "origin": req.origin.name,
        "destination": req.destination.name,
        "beta_weight": req.safety_beta,
        "active_recommendation": primary_route,
        "alternative_routes": [alt_route] if coords_safe and coords_safe != coords_fast else []
    }

def point_to_segment_distance_meters(lat: float, lon: float, a_lat: float, a_lon: float, b_lat: float, b_lon: float) -> float:
    """Computes exact perpendicular point-to-segment distance in meters."""
    dx = (b_lat - a_lat) * 111320.0
    dy = (b_lon - a_lon) * 105000.0
    seg_len_sq = dx * dx + dy * dy

    if seg_len_sq == 0.0:
        px = (lat - a_lat) * 111320.0
        py = (lon - a_lon) * 105000.0
        return math.sqrt(px * px + py * py)

    px = (lat - a_lat) * 111320.0
    py = (lon - a_lon) * 105000.0
    t = max(0.0, min(1.0, (px * dx + py * dy) / seg_len_sq))

    proj_x = dx * t
    proj_y = dy * t
    dist_x = px - proj_x
    dist_y = py - proj_y
    return math.sqrt(dist_x * dist_x + dist_y * dist_y)

def point_to_corridor_distance_meters(lat: float, lon: float, corridor_coords: List[List[float]]) -> float:
    """Computes minimum cross-track distance across all road segments."""
    if not corridor_coords:
        return 0.0
    if len(corridor_coords) == 1:
        return math.sqrt(((lat - corridor_coords[0][0]) * 111320.0)**2 + ((lon - corridor_coords[0][1]) * 105000.0)**2)

    min_dist = float('inf')
    for i in range(len(corridor_coords) - 1):
        a = corridor_coords[i]
        b = corridor_coords[i + 1]
        dist = point_to_segment_distance_meters(lat, lon, a[0], a[1], b[0], b[1])
        if dist < min_dist:
            min_dist = dist
            if min_dist < 5.0: # Early exit optimization
                return min_dist
    return min_dist

@app.post("/api/telemetry/check")
async def check_telemetry(req: TelemetryCheckRequest):
    """
    Safety Watchdog API: Evaluates perpendicular corridor deviation (>85m to prevent urban multipath false alarms)
    and stationary dwell anomaly (>180s)
    """
    is_stalled = req.stationary_duration_seconds > 180.0
    is_deviated = False

    lat, lon = req.current_position[0], req.current_position[1]
    cross_track_meters = 0.0
    if req.corridor_coordinates:
        cross_track_meters = round(point_to_corridor_distance_meters(lat, lon, req.corridor_coordinates), 1)
        if cross_track_meters > 85.0:
            is_deviated = True

    has_anomaly = is_stalled or is_deviated
    reason = None
    if is_deviated and is_stalled:
        reason = f"Critical off-route deviation ({cross_track_meters}m) and stationary dwell anomaly (>3 min)"
    elif is_deviated:
        reason = f"Cross-track corridor deviation ({cross_track_meters}m > 85m buffer) from safe corridor"
    elif is_stalled:
        reason = "Stationary dwell anomaly (>3 min) detected in unmonitored segment"

    return {
        "has_anomaly": has_anomaly,
        "cross_track_meters": cross_track_meters,
        "reason": reason,
        "requires_safety_check": has_anomaly,
        "emergency_escalation_available": True
    }

_WEATHER_CACHE: Dict[str, tuple[float, Dict[str, Any]]] = {}
_WEATHER_CACHE_TTL_SEC = 600.0


@app.get("/api/weather/pune")
async def get_pune_weather(
    lat: float = Query(18.5204, ge=6.0, le=38.0, allow_inf_nan=False),
    lon: float = Query(73.8567, ge=68.0, le=98.0, allow_inf_nan=False),
):
    """
    Live night weather and visibility from Open-Meteo (no API key).
    Caches per ~11 km cell for 10 min, retries once on transient network errors.
    On upstream failure returns HTTP 503 instead of invented "Clear & Optimal" values.
    """
    cache_key = f"{round(lat, 1)},{round(lon, 1)}"
    now = time.time()
    cached = _WEATHER_CACHE.get(cache_key)
    if cached and (now - cached[0]) < _WEATHER_CACHE_TTL_SEC:
        return cached[1]

    url = (
        f"https://api.open-meteo.com/v1/forecast"
        f"?latitude={lat:.4f}&longitude={lon:.4f}"
        f"&current=temperature_2m,relative_humidity_2m,precipitation,visibility,cloud_cover"
    )
    headers = {"User-Agent": "SurakshitPath/1.3 (https://surakshit-path.onrender.com)"}
    for attempt in range(2):
        try:
            async with httpx.AsyncClient(timeout=8.0, headers=headers) as client:
                res = await client.get(url)
                if res.status_code == 200:
                    current = res.json().get("current", {}) or {}
                    visibility = current.get("visibility")
                    if visibility is None:
                        status = "Unknown"
                    elif visibility > 5000:
                        status = "Clear"
                    else:
                        status = "Reduced Visibility / Caution"
                    payload = {
                        "city": "Pune" if abs(lat - 18.5204) < 0.2 and abs(lon - 73.8567) < 0.2 else f"{lat:.2f}, {lon:.2f}",
                        "data_available": True,
                        "source": "Open-Meteo",
                        "temperature_c": current.get("temperature_2m"),
                        "visibility_meters": visibility,
                        "precipitation_mm": current.get("precipitation"),
                        "night_visibility_status": status,
                    }
                    _WEATHER_CACHE[cache_key] = (now, payload)
                    if len(_WEATHER_CACHE) > 256:
                        oldest_key = min(_WEATHER_CACHE, key=lambda k: _WEATHER_CACHE[k][0])
                        _WEATHER_CACHE.pop(oldest_key, None)
                    return payload
        except Exception:
            if attempt == 0:
                await asyncio.sleep(0.3)

    return JSONResponse(status_code=503, content={
        "city": "Pune",
        "data_available": False,
        "detail": "Weather provider unreachable; no weather data available."
    })


# Ride sessions (RAM only: resets on restart). Guardian location sharing lives in api/live_share.py.
# Bounded with TTL pruning so the dicts cannot grow without limit.
ACTIVE_RIDE_SESSIONS: Dict[str, Dict[str, Any]] = {}
_SESSION_TTL_SEC = 12 * 3600.0
_MAX_TRACKED_SESSIONS = 5000

def _prune_sessions(store: Dict[str, Dict[str, Any]], ttl_sec: float, time_key: str) -> None:
    now = time.time()
    for key in [k for k, v in store.items() if now - (v.get(time_key) or 0.0) > ttl_sec]:
        store.pop(key, None)
    if len(store) > _MAX_TRACKED_SESSIONS:
        oldest = sorted(store.items(), key=lambda kv: kv[1].get(time_key) or 0.0)
        for key, _ in oldest[: len(store) - _MAX_TRACKED_SESSIONS]:
            store.pop(key, None)

_SessionId = Field(..., min_length=4, max_length=80, pattern=r"^[A-Za-z0-9_\-]+$")

class RideSessionModel(BaseModel):
    ride_id: str = Field(..., min_length=4, max_length=80, pattern=r"^[A-Za-z0-9_\-]+$")
    user_id: Optional[str] = Field(default=None, max_length=80)
    route_id: Optional[str] = Field(default=None, max_length=80)
    route_name: Optional[str] = Field(default=None, max_length=150)
    provider: Literal["uber", "ola", "rapido", "generic"] = "generic"
    pickup_lat: float = Field(..., ge=6.0, le=38.0, allow_inf_nan=False)
    pickup_lng: float = Field(..., ge=68.0, le=98.0, allow_inf_nan=False)
    destination_lat: float = Field(..., ge=6.0, le=38.0, allow_inf_nan=False)
    destination_lng: float = Field(..., ge=68.0, le=98.0, allow_inf_nan=False)
    pickup_name: Optional[str] = Field(default=None, max_length=200)
    destination_name: Optional[str] = Field(default=None, max_length=200)
    started_at: Optional[float] = Field(default=None, ge=0.0, allow_inf_nan=False)
    provider_redirected_at: Optional[float] = Field(default=None, ge=0.0, allow_inf_nan=False)
    monitoring_enabled: bool = False
    monitoring_started_at: Optional[float] = Field(default=None, ge=0.0, allow_inf_nan=False)
    status: Literal["initiated", "provider_redirected", "monitoring_started", "completed", "cancelled"] = "initiated"
    vehicle_number: Optional[str] = Field(default=None, max_length=20)
    driver_name: Optional[str] = Field(default=None, max_length=80)
    notes: Optional[str] = Field(default=None, max_length=500)
    # No default score: a missing score stays missing (never a fabricated 85).
    safety_score: Optional[float] = Field(default=None, ge=0.0, le=100.0, allow_inf_nan=False)

class RideMonitoringRequest(BaseModel):
    monitoring_enabled: bool
    status: Literal["initiated", "provider_redirected", "monitoring_started", "completed", "cancelled"] = "monitoring_started"

def _extract_ride_token(authorization: Optional[str], x_ride_token: Optional[str]) -> Optional[str]:
    if authorization and authorization.lower().startswith("bearer "):
        tok = authorization[7:].strip()
        if tok:
            return tok
    if x_ride_token and x_ride_token.strip():
        return x_ride_token.strip()
    return None


@app.post("/api/ride/session")
async def create_or_update_ride_session(
    session: RideSessionModel,
    request: Request,
    authorization: Optional[str] = Header(default=None),
    x_ride_token: Optional[str] = Header(default=None),
):
    client_ip = state_store.get_client_ip(request)
    if not state_store.rate_limit_hit("ride_session_ip", client_ip, 3600.0, 30):
        raise HTTPException(status_code=429, detail="Rate limit exceeded for ride sessions.")
    now = time.time()
    existing = get_ride_session(session.ride_id, now, _MAX_TRACKED_SESSIONS)
    token_presented = _extract_ride_token(authorization, x_ride_token)

    if existing is not None:
        expected_hash = existing.get("_secret_hash")
        if not token_presented:
            raise HTTPException(status_code=401, detail="Ride session owner token required to update session.")
        presented_hash = hashlib.sha256(token_presented.encode()).hexdigest()
        if not expected_hash or not hmac.compare_digest(expected_hash, presented_hash):
            raise HTTPException(status_code=403, detail="Invalid ride session owner token.")
        expires_at = existing.get("_expires_at") or (now + _SESSION_TTL_SEC)
        upsert_ride_session(session.ride_id, expected_hash, session.model_dump(), now, expires_at, _MAX_TRACKED_SESSIONS)
        return {"status": "ok", "ride_id": session.ride_id, "expires_at": expires_at}

    owner_token = secrets.token_urlsafe(24)
    secret_hash = hashlib.sha256(owner_token.encode()).hexdigest()
    expires_at = now + _SESSION_TTL_SEC
    upsert_ride_session(session.ride_id, secret_hash, session.model_dump(), now, expires_at, _MAX_TRACKED_SESSIONS)
    return {
        "status": "ok",
        "ride_id": session.ride_id,
        "owner_token": owner_token,
        "expires_at": expires_at,
    }

@app.post("/api/ride/{ride_id}/monitoring")
async def update_ride_monitoring(
    ride_id: str,
    req: RideMonitoringRequest,
    authorization: Optional[str] = Header(default=None),
    x_ride_token: Optional[str] = Header(default=None),
):
    now = time.time()
    rec = get_ride_session(ride_id, now, _MAX_TRACKED_SESSIONS)
    if rec is None:
        raise HTTPException(status_code=404, detail="Unknown ride session")
    token_presented = _extract_ride_token(authorization, x_ride_token)
    if not token_presented:
        raise HTTPException(status_code=401, detail="Ride session owner token required.")
    expected_hash = rec.get("_secret_hash")
    presented_hash = hashlib.sha256(token_presented.encode()).hexdigest()
    if not expected_hash or not hmac.compare_digest(expected_hash, presented_hash):
        raise HTTPException(status_code=403, detail="Invalid ride session owner token.")
    rec["monitoring_enabled"] = req.monitoring_enabled
    rec["status"] = req.status
    upsert_ride_session(ride_id, expected_hash, rec, now, rec.get("_expires_at") or (now + _SESSION_TTL_SEC), _MAX_TRACKED_SESSIONS)
    return {"status": "ok", "ride_id": ride_id, "monitoring": req.monitoring_enabled}

class TripFeedbackCreate(BaseModel):
    route_type: Optional[Literal["safe", "balanced", "fastest", "alternative"]] = None
    rating: int = Field(..., ge=1, le=5)
    tags: List[Literal["lit", "shops", "police", "dark", "isolated", "dogs"]] = Field(default_factory=list, max_length=6)
    comment: Optional[str] = Field(default=None, max_length=500)
    # Context for checking scores against experience (optional; no identity or location).
    hour: Optional[int] = Field(default=None, ge=0, le=23)
    travel_mode: Optional[Literal["pedestrian", "two_wheeler", "four_wheeler"]] = None
    predicted_score: Optional[int] = Field(default=None, ge=0, le=100)
    engine: Optional[Literal["lantern_city_graph", "mappls", "osrm", "valhalla", "nasa_blended", "offline_fallback"]] = None


@app.post("/api/feedback")
async def create_trip_feedback(req: TripFeedbackCreate, request: Request):
    """Stores anonymous end-of-trip feedback (no user id, IP or location). Rate-limited per IP."""
    client_ip = state_store.get_client_ip(request)
    if not state_store.rate_limit_hit("feedback_ip", client_ip, 3600.0, 20):
        raise HTTPException(status_code=429, detail="Too much feedback from this connection. Please try again later.")
    comment = html.escape(req.comment.strip()) if req.comment and req.comment.strip() else None
    feedback_id = insert_trip_feedback(req.route_type, req.rating, list(req.tags), comment,
                                       req.hour, req.travel_mode, req.predicted_score, req.engine)
    return {"success": True, "id": feedback_id}


@app.get("/api/feedback/summary")
async def feedback_summary(days: int = 90, user=Depends(_accounts_current_user)):
    """Platform admins: how trips felt, by predicted safety score and by night/day.

    Used to check whether the safety scores match people's experience (e.g. during a pilot).
    Rating 5 = felt safe, 3 = OK, 1 = felt uneasy. Only aggregates are returned.
    """
    if not user.is_platform_admin:
        raise HTTPException(status_code=403, detail="Only platform admins can see feedback summaries.")
    days = max(1, min(365, int(days)))
    conn = get_db_connection()
    try:
        rows = conn.execute(
            "SELECT predicted_score, hour, rating, tags FROM trip_feedback WHERE created_ts >= ? AND predicted_score IS NOT NULL",
            (time.time() - days * 86400,),
        ).fetchall()
    finally:
        conn.close()
    buckets = {}
    for score, hour, rating, tags in rows:
        night = hour is not None and (hour >= 19 or hour < 6)
        key = (min(4, int(score) // 20), "night" if night else "day")
        b = buckets.setdefault(key, {"trips": 0, "felt_safe": 0, "felt_uneasy": 0, "rating_sum": 0, "dark_tag": 0})
        b["trips"] += 1
        b["rating_sum"] += rating
        b["felt_safe"] += 1 if rating >= 4 else 0
        b["felt_uneasy"] += 1 if rating <= 2 else 0
        b["dark_tag"] += 1 if "dark" in (tags or "") else 0
    out = []
    for (bucket, when), b in sorted(buckets.items()):
        out.append({
            "score_range": f"{bucket * 20}-{bucket * 20 + 19 if bucket < 4 else 100}",
            "time": when,
            "trips": b["trips"],
            "average_rating": round(b["rating_sum"] / b["trips"], 2),
            "share_felt_safe": round(b["felt_safe"] / b["trips"], 2),
            "share_felt_uneasy": round(b["felt_uneasy"] / b["trips"], 2),
            "share_reported_dark": round(b["dark_tag"] / b["trips"], 2),
        })
    return {"days": days, "trips": len(rows), "by_score": out}


@app.post("/api/safety/analyze-hazard-risk")
async def analyze_hazard_risk():
    """
    No server-side hazard risk model exists yet. Previously this endpoint invented a score from
    default "lighting" inputs and claimed street lighting was verified. It now refuses
    honestly so clients use their local, keyword-based assessment instead.
    """
    raise HTTPException(status_code=501, detail="Server-side hazard risk analysis is not available.")

@app.get("/api/footfall/live")
async def get_live_footfall(
    lat: float = Query(..., ge=6.0, le=38.0, allow_inf_nan=False),
    lon: float = Query(..., ge=68.0, le=98.0, allow_inf_nan=False),
    radius_meters: int = Query(600, ge=50, le=5000)
):
    """
    Honest footfall status endpoint: validates Indian coordinates and explicitly reports
    that real-time crowd telemetry is not yet connected (no fake clock-only score).
    """
    if not (math.isfinite(lat) and math.isfinite(lon)):
        raise HTTPException(status_code=422, detail="lat and lon must be finite numbers")
    return {
        "status": "unknown",
        "data_available": False,
        "coordinates": [lat, lon],
        "radius_meters": radius_meters,
        "vibrancy_score": None,
        "crowd_level": "Unknown (no live footfall sensor feed connected)",
        "timestamp": time.time()
    }

from api.mappls import router as mappls_router
from api.live_share import router as live_share_router
from api.ai_assess import router as ai_assess_router
from api.accounts import router as accounts_router
from api.civic import router as civic_router
from api.safety_overpass import router as safety_overpass_router
from api.valhalla import router as valhalla_router
from api.walk_check import router as walk_check_router
from api.sachet_alerts import router as sachet_router
from api.sos_events import router as sos_events_router
from api import state_store
app.include_router(mappls_router)
app.include_router(live_share_router)
app.include_router(ai_assess_router)
app.include_router(accounts_router)
app.include_router(civic_router)
app.include_router(safety_overpass_router)
app.include_router(valhalla_router)
app.include_router(walk_check_router)
app.include_router(sachet_router)
app.include_router(sos_events_router)

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
