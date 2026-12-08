"""
Guardian live location sharing.

Flow
  1. Commuter POSTs /api/live-share/start  -> share_id, owner_token, view_key, expires_at.
  2. Commuter's phone POSTs /update with the owner token (Authorization: Bearer ...).
  3. Guardian opens  /?mode=track#<share_id>.<view_key>  and polls GET /api/live-share/<id>
     with the view key (X-View-Key header). The key lives in the URL fragment, so it is never
     sent in Referer headers or written to server access logs.
  4. Commuter stops (POST /stop) or the share expires; the position data is wiped immediately.

Privacy
  - Only SHA-256 hashes of the owner token and view key are stored.
  - Only the latest position and a short trail (last 30 points) are kept, never full history.
  - Stopped/expired shares return no location; their rows are deleted 24 h after ending.
"""
import hashlib
import hmac
import json
import secrets
import sqlite3
import time
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Header, HTTPException, Request
from pydantic import BaseModel, Field

from api import state_store
from api.database import LOCAL_DB_PATH, init_database

router = APIRouter(prefix="/api/live-share", tags=["live-share"])

TRAIL_MAX_POINTS = 30
MIN_UPDATE_INTERVAL_SEC = 3.0
DELETE_AFTER_END_SEC = 24 * 3600.0

_SCHEMA = """
CREATE TABLE IF NOT EXISTS live_shares (
    share_id TEXT PRIMARY KEY,
    owner_hash TEXT NOT NULL,
    view_hash TEXT NOT NULL,
    display_name TEXT NOT NULL,
    created_at REAL NOT NULL,
    expires_at REAL NOT NULL,
    stopped_at REAL,
    last_lat REAL,
    last_lon REAL,
    last_accuracy REAL,
    last_at REAL,
    battery INTEGER,
    route_name TEXT,
    sos INTEGER NOT NULL DEFAULT 0,
    trail TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX IF NOT EXISTS idx_live_shares_expires ON live_shares (expires_at);
"""
_schema_ready_for: Optional[str] = None


def _conn() -> sqlite3.Connection:
    global _schema_ready_for
    if _schema_ready_for != LOCAL_DB_PATH:
        init_database()
        c = sqlite3.connect(LOCAL_DB_PATH, timeout=10)
        c.executescript(_SCHEMA)
        c.close()
        _schema_ready_for = LOCAL_DB_PATH
    c = sqlite3.connect(LOCAL_DB_PATH, timeout=10)
    c.row_factory = sqlite3.Row
    return c


def reset_for_tests() -> None:
    global _schema_ready_for
    _schema_ready_for = None


def _h(secret: str) -> str:
    return hashlib.sha256(secret.encode()).hexdigest()


def _purge(conn: sqlite3.Connection, now: float) -> None:
    # Wipe location data from shares that have ended, and delete rows long after they ended.
    conn.execute(
        "UPDATE live_shares SET last_lat=NULL, last_lon=NULL, last_accuracy=NULL, last_at=NULL, trail='[]', battery=NULL "
        "WHERE (expires_at < ? OR stopped_at IS NOT NULL) AND last_lat IS NOT NULL",
        (now,),
    )
    conn.execute(
        "DELETE FROM live_shares WHERE COALESCE(stopped_at, expires_at) < ?",
        (now - DELETE_AFTER_END_SEC,),
    )


class StartRequest(BaseModel):
    display_name: str = Field(default="Lantern user", min_length=1, max_length=40)
    expires_in_minutes: int = Field(default=120, ge=15, le=480)


class UpdateRequest(BaseModel):
    lat: float = Field(..., ge=6.0, le=38.0, allow_inf_nan=False)
    lon: float = Field(..., ge=68.0, le=98.0, allow_inf_nan=False)
    accuracy_m: Optional[float] = Field(default=None, ge=0, le=100000, allow_inf_nan=False)
    battery: Optional[int] = Field(default=None, ge=0, le=100)
    route_name: Optional[str] = Field(default=None, max_length=120)
    sos: Optional[bool] = None


def _owner_row(conn: sqlite3.Connection, share_id: str, authorization: Optional[str]) -> sqlite3.Row:
    token = (authorization or "").removeprefix("Bearer ").strip()
    row = conn.execute("SELECT * FROM live_shares WHERE share_id = ?", (share_id,)).fetchone()
    if row is None or not token or not hmac.compare_digest(row["owner_hash"], _h(token)):
        raise HTTPException(status_code=404, detail="Share not found")
    return row


@router.post("/start")
async def start_share(req: StartRequest, request: Request) -> Dict[str, Any]:
    ip = request.client.host if request.client else "unknown"
    if not state_store.rate_limit_hit("live_share_start", ip, 3600.0, 10):
        raise HTTPException(status_code=429, detail="Too many shares started from this connection. Try again later.")
    now = time.time()
    share_id = secrets.token_urlsafe(12)
    owner_token = secrets.token_urlsafe(32)
    view_key = secrets.token_urlsafe(18)
    expires_at = now + req.expires_in_minutes * 60
    conn = _conn()
    try:
        _purge(conn, now)
        conn.execute(
            "INSERT INTO live_shares (share_id, owner_hash, view_hash, display_name, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)",
            (share_id, _h(owner_token), _h(view_key), req.display_name.strip(), now, expires_at),
        )
        conn.commit()
    finally:
        conn.close()
    return {"share_id": share_id, "owner_token": owner_token, "view_key": view_key, "expires_at": expires_at}


@router.post("/{share_id}/update")
async def update_share(share_id: str, req: UpdateRequest, authorization: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    now = time.time()
    conn = _conn()
    try:
        row = _owner_row(conn, share_id, authorization)
        if row["stopped_at"] is not None or row["expires_at"] < now:
            raise HTTPException(status_code=410, detail="This share has ended.")
        if row["last_at"] is not None and now - row["last_at"] < MIN_UPDATE_INTERVAL_SEC and not req.sos:
            raise HTTPException(status_code=429, detail="Updates are limited to one every few seconds.")
        trail: List[List[float]] = json.loads(row["trail"] or "[]")
        trail.append([round(req.lat, 6), round(req.lon, 6), round(now, 1)])
        trail = trail[-TRAIL_MAX_POINTS:]
        sos = row["sos"] if req.sos is None else int(bool(req.sos))
        conn.execute(
            "UPDATE live_shares SET last_lat=?, last_lon=?, last_accuracy=?, last_at=?, battery=?, route_name=?, sos=?, trail=? WHERE share_id=?",
            (req.lat, req.lon, req.accuracy_m, now, req.battery, req.route_name, sos, json.dumps(trail), share_id),
        )
        conn.commit()
    finally:
        conn.close()
    return {"ok": True, "received_at": now}


@router.post("/{share_id}/stop")
async def stop_share(share_id: str, authorization: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    now = time.time()
    conn = _conn()
    try:
        _owner_row(conn, share_id, authorization)
        conn.execute(
            "UPDATE live_shares SET stopped_at=COALESCE(stopped_at, ?), last_lat=NULL, last_lon=NULL, last_accuracy=NULL, "
            "last_at=NULL, trail='[]', battery=NULL WHERE share_id=?",
            (now, share_id),
        )
        conn.commit()
    finally:
        conn.close()
    return {"ok": True, "stopped_at": now}


@router.get("/{share_id}")
async def view_share(share_id: str, request: Request, x_view_key: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    ip = request.client.host if request.client else "unknown"
    if not state_store.rate_limit_hit("live_share_view", ip, 60.0, 60):
        raise HTTPException(status_code=429, detail="Too many requests. Slow down.")
    now = time.time()
    conn = _conn()
    try:
        _purge(conn, now)
        conn.commit()
        row = conn.execute("SELECT * FROM live_shares WHERE share_id = ?", (share_id,)).fetchone()
    finally:
        conn.close()
    if row is None or not x_view_key or not hmac.compare_digest(row["view_hash"], _h(x_view_key)):
        raise HTTPException(status_code=404, detail="Share not found or link is incomplete.")

    if row["stopped_at"] is not None:
        status = "stopped"
    elif row["expires_at"] < now:
        status = "expired"
    else:
        status = "active"
    body: Dict[str, Any] = {
        "status": status,
        "display_name": row["display_name"],
        "started_at": row["created_at"],
        "expires_at": row["expires_at"],
        "server_time": now,
    }
    if status == "active":
        body.update({
            "sos": bool(row["sos"]),
            "route_name": row["route_name"],
            "battery": row["battery"],
            "last": None if row["last_lat"] is None else {
                "lat": row["last_lat"], "lon": row["last_lon"], "accuracy_m": row["last_accuracy"], "at": row["last_at"],
            },
            "trail": json.loads(row["trail"] or "[]"),
        })
    return body
