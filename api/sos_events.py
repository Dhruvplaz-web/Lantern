"""
Anonymous, device-scoped emergency event log (SOS actions & manual incident posts).

Design:
  - Works logged out (emergencies must never be gated by login).
  - Privacy: stores only a SHA-256 hash of a random per-device token (`X-Device-Token`).
    `GET /api/sos/events` returns ONLY that device's own records — never anyone else's location.
  - Honesty: NEVER claims police or anyone else was automatically alerted.
  - Persistence: writes to local SQLite immediately, and mirrors to Supabase Postgres
    when `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` are configured on the server.
"""
import hashlib
import html
import logging
import os
import secrets
import sqlite3
import time
from typing import Any, Dict, List, Literal, Optional

import httpx
from fastapi import APIRouter, Header, HTTPException, Request
from pydantic import BaseModel, Field

from api import database as _database
from api import state_store
from api.database import init_database

router = APIRouter(prefix="/api/sos", tags=["sos-events"])
_log = logging.getLogger("lantern.sos_events")

Channel = Literal[
    "call_112",
    "call_station",
    "sms",
    "whatsapp",
    "police_draft",
    "live_share",
    "manual_post",
]

RETENTION_SEC = 30 * 24 * 3600.0
MAX_EVENTS_RETURNED = 50
RATE_WINDOW_SEC = 3600.0
RATE_MAX_PER_IP = 30

_SCHEMA = """
CREATE TABLE IF NOT EXISTS sos_events (
    event_id TEXT PRIMARY KEY,
    device_hash TEXT NOT NULL,
    channel TEXT NOT NULL,
    lat REAL,
    lon REAL,
    accuracy_m REAL,
    digipin TEXT,
    station_name TEXT,
    route_name TEXT,
    note TEXT,
    created_at REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sos_events_device_time ON sos_events (device_hash, created_at DESC);
"""
_schema_ready_for: Optional[str] = None


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def _conn() -> sqlite3.Connection:
    global _schema_ready_for
    if _schema_ready_for != _database.db_path():
        init_database()
        c = sqlite3.connect(_database.db_path(), timeout=10)
        c.executescript(_SCHEMA)
        c.commit()
        c.close()
        _schema_ready_for = _database.db_path()
    c = sqlite3.connect(_database.db_path(), timeout=10)
    c.row_factory = sqlite3.Row
    return c


def reset_for_tests() -> None:
    global _schema_ready_for
    _schema_ready_for = None


async def _mirror_to_supabase(row: Dict[str, Any]) -> bool:
    url = os.getenv("SUPABASE_URL", "").strip().rstrip("/")
    key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not url or not key:
        return False
    try:
        async with httpx.AsyncClient(timeout=6.0) as client:
            res = await client.post(
                f"{url}/rest/v1/sos_events",
                headers={
                    "apikey": key,
                    "Authorization": f"Bearer {key}",
                    "Content-Type": "application/json",
                    "Prefer": "return=minimal",
                },
                json=row,
            )
            return 200 <= res.status_code < 300
    except Exception as exc:
        _log.warning("Supabase sos_events mirror failed (%s)", type(exc).__name__)
        return False


class SosEventCreate(BaseModel):
    channel: Channel
    lat: Optional[float] = Field(default=None, ge=-90.0, le=90.0, allow_inf_nan=False)
    lon: Optional[float] = Field(default=None, ge=-180.0, le=180.0, allow_inf_nan=False)
    accuracy_m: Optional[float] = Field(default=None, ge=0.0, le=50000.0, allow_inf_nan=False)
    digipin: Optional[str] = Field(default=None, max_length=20)
    station_name: Optional[str] = Field(default=None, max_length=120)
    route_name: Optional[str] = Field(default=None, max_length=140)
    note: Optional[str] = Field(default=None, max_length=300)


@router.post("/events")
async def create_sos_event(
    payload: SosEventCreate,
    request: Request,
    x_device_token: Optional[str] = Header(default=None, alias="X-Device-Token"),
):
    token = (x_device_token or "").strip()
    if len(token) < 16 or len(token) > 128:
        raise HTTPException(status_code=422, detail="Valid X-Device-Token header (16-128 chars) is required.")

    client_ip = state_store.get_client_ip(request)
    if not state_store.rate_limit_hit("sos_events_ip", client_ip, RATE_WINDOW_SEC, RATE_MAX_PER_IP):
        raise HTTPException(status_code=429, detail="Too many emergency log posts from this connection. Call 112 directly.")

    now = time.time()
    event_id = f"sos_{secrets.token_urlsafe(12)}"
    device_hash = _hash_token(token)
    row = {
        "event_id": event_id,
        "device_hash": device_hash,
        "channel": payload.channel,
        "lat": payload.lat,
        "lon": payload.lon,
        "accuracy_m": payload.accuracy_m,
        "digipin": html.escape(payload.digipin.strip()) if payload.digipin else None,
        "station_name": html.escape(payload.station_name.strip()) if payload.station_name else None,
        "route_name": html.escape(payload.route_name.strip()) if payload.route_name else None,
        "note": html.escape(payload.note.strip()) if payload.note else None,
        "created_at": now,
    }

    conn = _conn()
    try:
        conn.execute("DELETE FROM sos_events WHERE created_at < ?", (now - RETENTION_SEC,))
        conn.execute(
            """
            INSERT INTO sos_events
              (event_id, device_hash, channel, lat, lon, accuracy_m, digipin, station_name, route_name, note, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                row["event_id"],
                row["device_hash"],
                row["channel"],
                row["lat"],
                row["lon"],
                row["accuracy_m"],
                row["digipin"],
                row["station_name"],
                row["route_name"],
                row["note"],
                row["created_at"],
            ),
        )
        conn.commit()
    finally:
        conn.close()

    mirrored = await _mirror_to_supabase(row)
    return {
        "saved": True,
        "event_id": event_id,
        "created_at": now,
        "storage": "sqlite+supabase" if mirrored else "sqlite",
        "police_notified": False,
        "message": "Saved to emergency log only. Surakshit Path does not alert police automatically — call 112.",
    }


@router.get("/events")
async def list_my_sos_events(
    x_device_token: Optional[str] = Header(default=None, alias="X-Device-Token"),
):
    token = (x_device_token or "").strip()
    if len(token) < 16 or len(token) > 128:
        raise HTTPException(status_code=422, detail="Valid X-Device-Token header (16-128 chars) is required.")

    device_hash = _hash_token(token)
    cutoff = time.time() - RETENTION_SEC
    conn = _conn()
    try:
        rows = conn.execute(
            """
            SELECT event_id, channel, lat, lon, accuracy_m, digipin, station_name, route_name, note, created_at
            FROM sos_events
            WHERE device_hash = ? AND created_at >= ?
            ORDER BY created_at DESC
            LIMIT ?
            """,
            (device_hash, cutoff, MAX_EVENTS_RETURNED),
        ).fetchall()
    finally:
        conn.close()

    return {
        "count": len(rows),
        "events": [dict(r) for r in rows],
        "police_notified": False,
    }
