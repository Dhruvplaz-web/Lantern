"""
Shared server state in SQLite: daily quota counters and sliding-window rate limits.

Previously these lived in process memory, so a restart reset the Mappls quota (risking a
paid overrun) and each worker of a multi-worker deployment had its own limits. SQLite
transactions (BEGIN IMMEDIATE) make check-and-increment atomic across workers on one host.

Client IPs are never stored: rate-limit rows hold an HMAC of the IP keyed with a persisted
random secret (app_meta.state_ip_salt, or STATE_IP_SALT env).
"""
import datetime
import hashlib
import hmac
import ipaddress
import os
import sqlite3
import time
from typing import Any, Optional

from api import database as _database
from api.database import get_or_create_meta_secret, init_database

_SCHEMA = """
CREATE TABLE IF NOT EXISTS daily_counters (
    name TEXT NOT NULL,
    day TEXT NOT NULL,
    value INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (name, day)
);
CREATE TABLE IF NOT EXISTS rate_hits (
    bucket TEXT NOT NULL,
    client TEXT NOT NULL,
    ts REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rate_hits_lookup ON rate_hits (bucket, client, ts);
CREATE TABLE IF NOT EXISTS idempotency_keys (
    endpoint TEXT NOT NULL,
    key_hash TEXT NOT NULL,
    response_json TEXT NOT NULL,
    expires_at REAL NOT NULL,
    PRIMARY KEY (endpoint, key_hash)
);
CREATE INDEX IF NOT EXISTS idx_idempotency_expires ON idempotency_keys (expires_at);
"""

_salt: Optional[str] = None
_schema_ready_for: Optional[str] = None


def _db_path() -> str:
    return _database.db_path()


def _connect() -> sqlite3.Connection:
    global _schema_ready_for
    path = _db_path()
    if _schema_ready_for != path or not os.path.exists(path):
        init_database()
        conn = sqlite3.connect(path, timeout=10, isolation_level=None)
        conn.executescript(_SCHEMA)
        conn.close()
        _schema_ready_for = path
    conn = sqlite3.connect(path, timeout=10, isolation_level=None)
    return conn


def _today() -> str:
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d")


def _is_trusted_proxy(peer_ip: str) -> bool:
    raw = os.getenv("TRUSTED_PROXY_IPS", "").strip()
    if not raw or not peer_ip:
        return False
    try:
        peer_addr = ipaddress.ip_address(peer_ip.strip())
    except ValueError:
        return False
    for entry in raw.split(","):
        token = entry.strip()
        if not token:
            continue
        try:
            if "/" in token:
                if peer_addr in ipaddress.ip_network(token, strict=False):
                    return True
            elif peer_addr == ipaddress.ip_address(token):
                return True
        except ValueError:
            continue
    return False


def get_client_ip(request: Any) -> str:
    """
    Returns client IP for rate limiting/quorum hashing. Only trusts X-Forwarded-For
    when the direct peer is listed in TRUSTED_PROXY_IPS (IP or CIDR).
    """
    peer_ip = request.client.host if getattr(request, "client", None) and request.client.host else "unknown"
    if not _is_trusted_proxy(peer_ip):
        return peer_ip
    headers = getattr(request, "headers", None) or {}
    xff = headers.get("x-forwarded-for") or headers.get("X-Forwarded-For") or ""
    if not xff:
        return peer_ip
    parts = [p.strip() for p in xff.split(",") if p.strip()]
    for candidate in reversed(parts):
        if not _is_trusted_proxy(candidate):
            return candidate
    return parts[0] if parts else peer_ip


def client_key(ip: str) -> str:
    global _salt
    if _salt is None:
        _salt = os.getenv("STATE_IP_SALT") or get_or_create_meta_secret("state_ip_salt")
    return hmac.new(_salt.encode(), (ip or "unknown").encode(), hashlib.sha256).hexdigest()[:32]


def rate_limit_hit(bucket: str, ip: str, window_sec: float, max_hits: int) -> bool:
    """
    Records a hit for (bucket, ip) and returns True if allowed, False if the limit is exceeded
    (a refused hit is not recorded). Atomic across processes sharing the database file.
    """
    now = time.time()
    key = client_key(ip)
    conn = _connect()
    try:
        conn.execute("BEGIN IMMEDIATE")
        conn.execute("DELETE FROM rate_hits WHERE bucket = ? AND ts < ?", (bucket, now - window_sec))
        (count,) = conn.execute(
            "SELECT COUNT(*) FROM rate_hits WHERE bucket = ? AND client = ? AND ts >= ?",
            (bucket, key, now - window_sec),
        ).fetchone()
        if count >= max_hits:
            conn.execute("COMMIT")
            return False
        conn.execute("INSERT INTO rate_hits (bucket, client, ts) VALUES (?, ?, ?)", (bucket, key, now))
        conn.execute("COMMIT")
        return True
    except Exception:
        conn.execute("ROLLBACK")
        raise
    finally:
        conn.close()


def rate_hits_count(bucket: str) -> int:
    conn = _connect()
    try:
        (count,) = conn.execute("SELECT COUNT(*) FROM rate_hits WHERE bucket = ?", (bucket,)).fetchone()
        return int(count)
    finally:
        conn.close()


def consume_daily(name: str, cutoff: int) -> Optional[int]:
    """
    Atomically increments today's counter if it is below cutoff. Returns the new value, or None
    if the cutoff was already reached (counter unchanged). Counters roll over at UTC midnight.
    """
    day = _today()
    conn = _connect()
    try:
        conn.execute("BEGIN IMMEDIATE")
        row = conn.execute("SELECT value FROM daily_counters WHERE name = ? AND day = ?", (name, day)).fetchone()
        current = int(row[0]) if row else 0
        if current >= cutoff:
            conn.execute("COMMIT")
            return None
        conn.execute(
            "INSERT INTO daily_counters (name, day, value) VALUES (?, ?, 1) "
            "ON CONFLICT(name, day) DO UPDATE SET value = value + 1",
            (name, day),
        )
        conn.execute("DELETE FROM daily_counters WHERE name = ? AND day < ?", (name, day))
        conn.execute("COMMIT")
        return current + 1
    except Exception:
        conn.execute("ROLLBACK")
        raise
    finally:
        conn.close()


def get_daily(name: str) -> int:
    conn = _connect()
    try:
        row = conn.execute("SELECT value FROM daily_counters WHERE name = ? AND day = ?", (name, _today())).fetchone()
        return int(row[0]) if row else 0
    finally:
        conn.close()


def set_daily_for_tests(name: str, value: int) -> None:
    conn = _connect()
    try:
        conn.execute(
            "INSERT INTO daily_counters (name, day, value) VALUES (?, ?, ?) "
            "ON CONFLICT(name, day) DO UPDATE SET value = excluded.value",
            (name, _today(), int(value)),
        )
    finally:
        conn.close()


def reset_for_tests(bucket_prefix: str = "", counter: str = "") -> None:
    global _salt, _schema_ready_for
    conn = _connect()
    try:
        if bucket_prefix:
            conn.execute("DELETE FROM rate_hits WHERE bucket LIKE ?", (bucket_prefix + "%",))
        if counter:
            conn.execute("DELETE FROM daily_counters WHERE name = ?", (counter,))
    finally:
        conn.close()
    _salt = None
    _schema_ready_for = None


def _idempotency_hash(raw_key: str) -> str:
    return hashlib.sha256(raw_key.strip().encode("utf-8")).hexdigest()


def get_idempotent_response(endpoint: str, raw_key: Optional[str]) -> Optional[dict]:
    """Returns a cached response dict for (endpoint, Idempotency-Key) if still fresh."""
    if not raw_key or not raw_key.strip() or len(raw_key.strip()) > 128:
        return None
    import json as _json
    now = time.time()
    kh = _idempotency_hash(raw_key)
    conn = _connect()
    try:
        conn.execute("DELETE FROM idempotency_keys WHERE expires_at < ?", (now,))
        row = conn.execute(
            "SELECT response_json FROM idempotency_keys WHERE endpoint = ? AND key_hash = ? AND expires_at >= ?",
            (endpoint, kh, now),
        ).fetchone()
        return _json.loads(row[0]) if row else None
    except Exception:
        return None
    finally:
        conn.close()


def save_idempotent_response(endpoint: str, raw_key: Optional[str], payload: dict, ttl_sec: float = 86400.0) -> None:
    """Stores a response payload keyed by SHA-256(Idempotency-Key) with TTL expiry."""
    if not raw_key or not raw_key.strip() or len(raw_key.strip()) > 128:
        return
    import json as _json
    now = time.time()
    kh = _idempotency_hash(raw_key)
    conn = _connect()
    try:
        conn.execute("BEGIN IMMEDIATE")
        conn.execute("DELETE FROM idempotency_keys WHERE expires_at < ?", (now,))
        conn.execute(
            "INSERT OR REPLACE INTO idempotency_keys (endpoint, key_hash, response_json, expires_at) VALUES (?, ?, ?, ?)",
            (endpoint, kh, _json.dumps(payload, separators=(",", ":")), now + ttl_sec),
        )
        conn.execute("COMMIT")
    except Exception:
        conn.execute("ROLLBACK")
        raise
    finally:
        conn.close()
