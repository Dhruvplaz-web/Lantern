"""
Guardian live location sharing.

Flow
  1. Commuter POSTs /api/live-share/start  -> share_id, owner_token, view_key, expires_at.
  2. Commuter's phone POSTs /update with the owner token (Authorization: Bearer ...).
  3. Guardian opens  /?mode=track#<share_id>.<view_key>  and polls GET /api/live-share/<id>
     with the view key (X-View-Key header). The key lives in the URL fragment, so it is never
     sent in Referer headers or written to server access logs.
  4. Commuter stops (POST /stop), confirms arrival (POST /arrived) or the share expires; the
     position data is wiped immediately.

Safe-arrival timer (optional)
  The commuter can say when they expect to arrive ("reach by"). If that time passes without
  "I've arrived", the guardian page shows the trip as OVERDUE. If the share then ends without
  arrival (for example the phone died), the last known position stays visible to guardians for
  up to 24 hours, because that is exactly when they need it; it is deleted after that.

Privacy
  - Only SHA-256 hashes of the owner token and view key are stored.
  - Only the latest position and a short trail (last 30 points) are kept, never full history.
  - Stopped/expired shares return no location; their rows are deleted 24 h after ending.
"""
import asyncio
import hashlib
import hmac
import json
import secrets
import sqlite3
import time
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Header, HTTPException, Request
from pydantic import BaseModel, Field

from api import push, state_store
from api import database as _database
from api.database import init_database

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
    trail TEXT NOT NULL DEFAULT '[]',
    expected_by REAL,
    arrived INTEGER NOT NULL DEFAULT 0,
    guardian_responding_at REAL,
    guardian_responding_label TEXT
);
CREATE INDEX IF NOT EXISTS idx_live_shares_expires ON live_shares (expires_at);
"""
_schema_ready_for: Optional[str] = None


def _conn() -> sqlite3.Connection:
    global _schema_ready_for
    if _schema_ready_for != _database.db_path():
        init_database()
        c = sqlite3.connect(_database.db_path(), timeout=10)
        c.executescript(_SCHEMA)
        cols = {r[1] for r in c.execute("PRAGMA table_info(live_shares)")}
        if "expected_by" not in cols:
            c.execute("ALTER TABLE live_shares ADD COLUMN expected_by REAL")
        if "arrived" not in cols:
            c.execute("ALTER TABLE live_shares ADD COLUMN arrived INTEGER NOT NULL DEFAULT 0")
        if "late_notified" not in cols:
            c.execute("ALTER TABLE live_shares ADD COLUMN late_notified INTEGER NOT NULL DEFAULT 0")
        if "guardian_responding_at" not in cols:
            c.execute("ALTER TABLE live_shares ADD COLUMN guardian_responding_at REAL")
        if "guardian_responding_label" not in cols:
            c.execute("ALTER TABLE live_shares ADD COLUMN guardian_responding_label TEXT")
        push.ensure_schema(c)
        c.commit()
        c.close()
        _schema_ready_for = _database.db_path()
    c = sqlite3.connect(_database.db_path(), timeout=10)
    c.row_factory = sqlite3.Row
    return c


def reset_for_tests() -> None:
    global _schema_ready_for
    _schema_ready_for = None


def _h(secret: str) -> str:
    return hashlib.sha256(secret.encode()).hexdigest()


MAX_SHARE_SEC = 12 * 3600.0
OVERDUE_GRACE_SEC = 3600.0  # sharing keeps running at least this long after "reach by"


def _missed(row: sqlite3.Row, now: float) -> bool:
    """Reach-by time passed with no "I've arrived" and the share was not stopped on purpose."""
    return row["expected_by"] is not None and now > row["expected_by"] and not row["arrived"] and row["stopped_at"] is None


def _purge(conn: sqlite3.Connection, now: float) -> None:
    # Wipe location data from shares that have ended, and delete rows long after they ended.
    # Exception: a share that ended after a missed reach-by time keeps its last position for
    # guardians until the row is deleted (24 h).
    conn.execute(
        "UPDATE live_shares SET last_lat=NULL, last_lon=NULL, last_accuracy=NULL, last_at=NULL, trail='[]', battery=NULL "
        "WHERE (stopped_at IS NOT NULL OR (expires_at < ? AND NOT (expected_by IS NOT NULL AND expected_by < ? AND arrived = 0))) "
        "AND last_lat IS NOT NULL",
        (now, now),
    )
    conn.execute(
        "DELETE FROM live_shares WHERE COALESCE(stopped_at, expires_at) < ?",
        (now - DELETE_AFTER_END_SEC,),
    )
    push.purge_orphans(conn)


class StartRequest(BaseModel):
    display_name: str = Field(default="Lantern user", min_length=1, max_length=40)
    expires_in_minutes: int = Field(default=120, ge=15, le=480)
    expected_in_minutes: Optional[int] = Field(default=None, ge=5, le=480)


class ExtendRequest(BaseModel):
    extra_minutes: int = Field(..., ge=5, le=240)


class PushKeys(BaseModel):
    p256dh: str = Field(..., min_length=20, max_length=200)
    auth: str = Field(..., min_length=8, max_length=100)


class SubscribeRequest(BaseModel):
    endpoint: str = Field(..., min_length=10, max_length=1000)
    keys: PushKeys


class RespondRequest(BaseModel):
    label: Optional[str] = Field(default=None, max_length=40)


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


@router.get("/push-key")
async def push_key() -> Dict[str, Any]:
    """Public key guardians' browsers need to subscribe; enabled=false when the server has none."""
    cfg = push.config()
    return {"enabled": bool(cfg), "public_key": cfg["public"] if cfg else None}


@router.post("/start")
async def start_share(
    req: StartRequest,
    request: Request,
    idempotency_key: Optional[str] = Header(default=None, alias="Idempotency-Key"),
) -> Dict[str, Any]:
    cached = state_store.get_idempotent_response("POST:/api/live-share/start", idempotency_key)
    if cached is not None:
        return cached
    ip = state_store.get_client_ip(request)
    if not state_store.rate_limit_hit("live_share_start", ip, 3600.0, 10):
        raise HTTPException(status_code=429, detail="Too many shares started from this connection. Try again later.")
    now = time.time()
    share_id = secrets.token_urlsafe(12)
    owner_token = secrets.token_urlsafe(32)
    view_key = secrets.token_urlsafe(18)
    expires_at = now + req.expires_in_minutes * 60
    expected_by = None
    if req.expected_in_minutes is not None:
        expected_by = now + req.expected_in_minutes * 60
        expires_at = min(now + MAX_SHARE_SEC, max(expires_at, expected_by + OVERDUE_GRACE_SEC))
    conn = _conn()
    try:
        _purge(conn, now)
        conn.execute(
            "INSERT INTO live_shares (share_id, owner_hash, view_hash, display_name, created_at, expires_at, expected_by) VALUES (?, ?, ?, ?, ?, ?, ?)",
            (share_id, _h(owner_token), _h(view_key), req.display_name.strip(), now, expires_at, expected_by),
        )
        conn.commit()
    finally:
        conn.close()
    resp = {"share_id": share_id, "owner_token": owner_token, "view_key": view_key, "expires_at": expires_at, "expected_by": expected_by}
    state_store.save_idempotent_response("POST:/api/live-share/start", idempotency_key, resp)
    return resp


@router.post("/{share_id}/extend")
async def extend_share(share_id: str, req: ExtendRequest, authorization: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    """Moves the reach-by time later ("I need 15 more minutes"); clears an overdue state."""
    now = time.time()
    conn = _conn()
    try:
        row = _owner_row(conn, share_id, authorization)
        if row["stopped_at"] is not None or row["expires_at"] < now:
            raise HTTPException(status_code=410, detail="This share has ended.")
        base = max(now, row["expected_by"] or now)
        expected_by = base + req.extra_minutes * 60
        # A new reach-by time: a later miss should alert again.
        expires_at = min(row["created_at"] + MAX_SHARE_SEC, max(row["expires_at"], expected_by + OVERDUE_GRACE_SEC))
        if expected_by > row["created_at"] + MAX_SHARE_SEC - 15 * 60:
            # Guardians need time after the reach-by moment to notice a missed check-in.
            raise HTTPException(status_code=400, detail="A share can last at most 12 hours. Start a new one.")
        conn.execute("UPDATE live_shares SET expected_by=?, expires_at=?, late_notified=0 WHERE share_id=?", (expected_by, expires_at, share_id))
        conn.commit()
    finally:
        conn.close()
    return {"ok": True, "expected_by": expected_by, "expires_at": expires_at}


@router.post("/{share_id}/arrived")
async def arrived_share(share_id: str, authorization: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    """'I've arrived safely': ends sharing, wipes the position, tells guardians the trip is done."""
    now = time.time()
    conn = _conn()
    try:
        row = _owner_row(conn, share_id, authorization)
        already = bool(row["arrived"])
        conn.execute(
            "UPDATE live_shares SET arrived=1, sos=0, stopped_at=COALESCE(stopped_at, ?), last_lat=NULL, last_lon=NULL, "
            "last_accuracy=NULL, last_at=NULL, trail='[]', battery=NULL WHERE share_id=?",
            (now, share_id),
        )
        conn.commit()
    finally:
        conn.close()
    if not already:
        await push.notify_async(_database.db_path(), share_id, push.payload_for("arrived", share_id, row["display_name"]))
    return {"ok": True, "arrived_at": now}


@router.post("/{share_id}/subscribe")
async def subscribe(share_id: str, req: SubscribeRequest, request: Request, x_view_key: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    """A guardian's phone asks to be alerted (late / SOS / arrived) for this share."""
    ip = state_store.get_client_ip(request)
    if not state_store.rate_limit_hit("live_share_subscribe", ip, 3600.0, 20):
        raise HTTPException(status_code=429, detail="Too many requests. Try again later.")
    if not push.config():
        raise HTTPException(status_code=503, detail="Alerts are not set up on this server.")
    if not push.endpoint_allowed(req.endpoint):
        raise HTTPException(status_code=400, detail="This browser's push service is not supported.")
    now = time.time()
    conn = _conn()
    try:
        row = conn.execute("SELECT * FROM live_shares WHERE share_id = ?", (share_id,)).fetchone()
        if row is None or not x_view_key or not hmac.compare_digest(row["view_hash"], _h(x_view_key)):
            raise HTTPException(status_code=404, detail="Share not found or link is incomplete.")
        if row["stopped_at"] is not None or row["expires_at"] < now:
            raise HTTPException(status_code=410, detail="This share has ended.")
        try:
            push.add_subscription(conn, share_id, req.endpoint, req.keys.p256dh, req.keys.auth)
        except ValueError as e:
            raise HTTPException(status_code=409, detail=str(e))
        conn.commit()
    finally:
        conn.close()
    return {"ok": True}


async def check_late_shares(now: Optional[float] = None) -> int:
    """Sends one 'late' alert per missed reach-by time. Returns how many shares were alerted."""
    now = now or time.time()
    conn = _conn()
    try:
        rows = conn.execute(
            "SELECT share_id, display_name, expected_by FROM live_shares WHERE expected_by IS NOT NULL AND expected_by < ? "
            "AND arrived = 0 AND stopped_at IS NULL AND late_notified = 0 AND expected_by > ?",
            (now, now - DELETE_AFTER_END_SEC),
        ).fetchall()
        for r in rows:
            conn.execute("UPDATE live_shares SET late_notified = 1 WHERE share_id = ?", (r["share_id"],))
        conn.commit()
    finally:
        conn.close()
    for r in rows:
        late_min = max(1, round((now - r["expected_by"]) / 60))
        await push.notify_async(_database.db_path(), r["share_id"], push.payload_for(
            "late", r["share_id"], r["display_name"], f"They planned to arrive {late_min} min ago."))
    return len(rows)


async def late_alert_loop(interval: float = 30.0) -> None:
    while True:
        await asyncio.sleep(interval)
        try:
            await check_late_shares()
        except Exception:  # never let the loop die
            pass


@router.post("/{share_id}/update")
async def update_share(share_id: str, req: UpdateRequest, authorization: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    now = time.time()
    conn = _conn()
    try:
        row = _owner_row(conn, share_id, authorization)
        if row["stopped_at"] is not None or row["expires_at"] < now:
            raise HTTPException(status_code=410, detail="This share has ended.")
        if row["last_at"] is not None and now - row["last_at"] < MIN_UPDATE_INTERVAL_SEC and req.sos is None:
            raise HTTPException(status_code=429, detail="Updates are limited to one every few seconds.")
        trail: List[List[float]] = json.loads(row["trail"] or "[]")
        trail.append([round(req.lat, 6), round(req.lon, 6), round(now, 1)])
        trail = trail[-TRAIL_MAX_POINTS:]
        sos = row["sos"] if req.sos is None else int(bool(req.sos))
        sos_started = bool(sos) and not row["sos"]
        responding_at = None if req.sos is False else row["guardian_responding_at"]
        responding_label = None if req.sos is False else row["guardian_responding_label"]
        conn.execute(
            "UPDATE live_shares SET last_lat=?, last_lon=?, last_accuracy=?, last_at=?, battery=?, route_name=?, sos=?, trail=?, "
            "guardian_responding_at=?, guardian_responding_label=? WHERE share_id=?",
            (req.lat, req.lon, req.accuracy_m, now, req.battery, req.route_name, sos, json.dumps(trail),
             responding_at, responding_label, share_id),
        )
        conn.commit()
        name = row["display_name"]
    finally:
        conn.close()
    push_accepted: Optional[int] = None
    if sos_started:
        push_accepted = await push.notify_async(_database.db_path(), share_id, push.payload_for("sos", share_id, name))
    return {
        "ok": True,
        "received_at": now,
        "push_accepted": push_accepted,
        "guardian_responding_at": responding_at,
        "guardian_responding_label": responding_label,
    }


@router.post("/{share_id}/respond")
async def guardian_respond(
    share_id: str,
    request: Request,
    req: Optional[RespondRequest] = None,
    x_view_key: Optional[str] = Header(default=None),
) -> Dict[str, Any]:
    """A guardian taps 'I'm responding'. Protected by the share view key and rate limiting."""
    ip = state_store.get_client_ip(request)
    if not state_store.rate_limit_hit("live_share_respond", ip, 60.0, 10):
        raise HTTPException(status_code=429, detail="Too many requests. Slow down.")
    now = time.time()
    clean_label = (req.label.strip()[:40] if (req and req.label and req.label.strip()) else None)
    conn = _conn()
    try:
        row = conn.execute("SELECT * FROM live_shares WHERE share_id = ?", (share_id,)).fetchone()
        if row is None or not x_view_key or not hmac.compare_digest(row["view_hash"], _h(x_view_key)):
            raise HTTPException(status_code=404, detail="Share not found or link is incomplete.")
        if row["stopped_at"] is not None or row["expires_at"] < now:
            raise HTTPException(status_code=410, detail="This share has ended.")
        if not row["sos"]:
            raise HTTPException(status_code=409, detail="No active SOS on this share.")
        conn.execute(
            "UPDATE live_shares SET guardian_responding_at=?, guardian_responding_label=? WHERE share_id=?",
            (now, clean_label, share_id),
        )
        conn.commit()
    finally:
        conn.close()
    return {"ok": True, "responding_at": now, "label": clean_label}


@router.post("/{share_id}/stop")
async def stop_share(share_id: str, authorization: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    now = time.time()
    conn = _conn()
    try:
        _owner_row(conn, share_id, authorization)
        conn.execute(
            "UPDATE live_shares SET stopped_at=COALESCE(stopped_at, ?), last_lat=NULL, last_lon=NULL, last_accuracy=NULL, "
            "last_at=NULL, trail='[]', battery=NULL, guardian_responding_at=NULL, guardian_responding_label=NULL WHERE share_id=?",
            (now, share_id),
        )
        conn.commit()
    finally:
        conn.close()
    return {"ok": True, "stopped_at": now}


@router.get("/{share_id}")
async def view_share(share_id: str, request: Request, x_view_key: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    ip = state_store.get_client_ip(request)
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

    missed = _missed(row, now)
    if row["arrived"]:
        status = "arrived"
    elif row["stopped_at"] is not None:
        status = "stopped"
    elif row["expires_at"] < now:
        status = "missed" if missed else "expired"
    else:
        status = "active"
    body: Dict[str, Any] = {
        "status": status,
        "display_name": row["display_name"],
        "started_at": row["created_at"],
        "expires_at": row["expires_at"],
        "expected_by": row["expected_by"],
        "overdue": missed,
        "overdue_seconds": round(now - row["expected_by"]) if missed else 0,
        "arrived_at": row["stopped_at"] if row["arrived"] else None,
        "server_time": now,
    }
    if status in ("active", "missed"):
        body.update({
            "sos": bool(row["sos"]),
            "route_name": row["route_name"],
            "battery": row["battery"],
            "last": None if row["last_lat"] is None else {
                "lat": row["last_lat"], "lon": row["last_lon"], "accuracy_m": row["last_accuracy"], "at": row["last_at"],
            },
            "trail": json.loads(row["trail"] or "[]"),
            "guardian_responding_at": row["guardian_responding_at"],
            "guardian_responding_label": row["guardian_responding_label"],
        })
    return body
