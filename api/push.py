"""
Web push alerts for guardians (free; no SMS, no Firebase).

A guardian who opened a tracking link can tap "Alert me on this phone". Their browser gives a push
subscription, which is stored with the share. The server then sends:
  - "late"     when the reach-by time passes without "I've arrived" (checked every 30 s),
  - "SOS"      as soon as the person presses SOS,
  - "arrived"  when they confirm arrival.
Subscriptions are deleted together with the share (24 h after it ends), and when the push service
says they are gone.

Configuration (server environment, never in the app):
  LANTERN_VAPID_PUBLIC_KEY / LANTERN_VAPID_PRIVATE_KEY  (make them: python scripts/make_vapid_keys.py)
  LANTERN_VAPID_SUBJECT  e.g. mailto:you@example.com
Without keys, push is reported as unavailable and guardians get alerts only while the page is open.
"""
import asyncio
import json
import logging
import os
import sqlite3
import time
from typing import Any, Callable, Dict, List, Optional
from urllib.parse import urlparse

log = logging.getLogger("lantern.push")

# Only real browser push services: the server sends requests to these URLs, so anything else
# could be used to make it contact arbitrary sites.
ALLOWED_PUSH_HOSTS = (
    "fcm.googleapis.com",
    "updates.push.services.mozilla.com",
    "web.push.apple.com",
    ".push.apple.com",
    ".notify.windows.com",
)
MAX_SUBSCRIPTIONS_PER_SHARE = 5

SCHEMA = """
CREATE TABLE IF NOT EXISTS push_subscriptions (
    share_id TEXT NOT NULL,
    endpoint TEXT NOT NULL,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    created_at REAL NOT NULL,
    PRIMARY KEY (share_id, endpoint)
);
"""


def config() -> Optional[Dict[str, str]]:
    pub = os.environ.get("LANTERN_VAPID_PUBLIC_KEY", "").strip()
    priv = os.environ.get("LANTERN_VAPID_PRIVATE_KEY", "").strip()
    sub = os.environ.get("LANTERN_VAPID_SUBJECT", "").strip() or "mailto:admin@example.invalid"
    if not pub or not priv:
        return None
    return {"public": pub, "private": priv, "subject": sub}


def endpoint_allowed(endpoint: str) -> bool:
    try:
        u = urlparse(endpoint)
    except ValueError:
        return False
    host = (u.hostname or "").lower()
    if u.scheme != "https" or not host or len(endpoint) > 1000:
        return False
    return any(host == h or (h.startswith(".") and host.endswith(h)) for h in ALLOWED_PUSH_HOSTS)


def ensure_schema(conn: sqlite3.Connection) -> None:
    conn.executescript(SCHEMA)


def add_subscription(conn: sqlite3.Connection, share_id: str, endpoint: str, p256dh: str, auth: str) -> None:
    count = conn.execute("SELECT COUNT(*) FROM push_subscriptions WHERE share_id = ?", (share_id,)).fetchone()[0]
    exists = conn.execute("SELECT 1 FROM push_subscriptions WHERE share_id = ? AND endpoint = ?", (share_id, endpoint)).fetchone()
    if not exists and count >= MAX_SUBSCRIPTIONS_PER_SHARE:
        raise ValueError("Too many devices are already following this trip.")
    conn.execute(
        "INSERT OR REPLACE INTO push_subscriptions (share_id, endpoint, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?)",
        (share_id, endpoint, p256dh, auth, time.time()),
    )


def purge_orphans(conn: sqlite3.Connection) -> None:
    conn.execute("DELETE FROM push_subscriptions WHERE share_id NOT IN (SELECT share_id FROM live_shares)")


# --------------------------------------------------------------------------- sending

def _default_sender(sub: Dict[str, Any], payload: Dict[str, Any], cfg: Dict[str, str]) -> int:
    """Sends one push; returns the HTTP status (0 on network failure)."""
    from pywebpush import WebPushException, webpush
    try:
        resp = webpush(
            subscription_info={"endpoint": sub["endpoint"], "keys": {"p256dh": sub["p256dh"], "auth": sub["auth"]}},
            data=json.dumps(payload),
            vapid_private_key=cfg["private"],
            vapid_claims={"sub": cfg["subject"]},
            ttl=3600,
            headers={"Urgency": "high" if payload.get("urgent") else "normal"},
            timeout=10,
        )
        return getattr(resp, "status_code", 201)
    except WebPushException as e:
        return getattr(getattr(e, "response", None), "status_code", 0) or 0
    except Exception:  # network problems: try again next time
        return 0


# Replaced in tests.
sender: Callable[[Dict[str, Any], Dict[str, Any], Dict[str, str]], int] = _default_sender


def notify(db_path: str, share_id: str, payload: Dict[str, Any]) -> int:
    """Sends payload to every subscription of a share; drops dead ones. Returns how many succeeded."""
    cfg = config()
    if not cfg:
        return 0
    conn = sqlite3.connect(db_path, timeout=10)
    conn.row_factory = sqlite3.Row
    try:
        ensure_schema(conn)
        subs = [dict(r) for r in conn.execute("SELECT * FROM push_subscriptions WHERE share_id = ?", (share_id,))]
        ok = 0
        for sub in subs:
            status = sender(sub, payload, cfg)
            if 200 <= status < 300:
                ok += 1
            elif status in (404, 410):
                conn.execute("DELETE FROM push_subscriptions WHERE share_id = ? AND endpoint = ?", (share_id, sub["endpoint"]))
        conn.commit()
        return ok
    finally:
        conn.close()


async def notify_async(db_path: str, share_id: str, payload: Dict[str, Any]) -> int:
    return await asyncio.to_thread(notify, db_path, share_id, payload)


def payload_for(kind: str, share_id: str, name: str, detail: str = "") -> Dict[str, Any]:
    if kind == "sos":
        return {"title": f"🆘 {name} pressed SOS", "body": "Call them now. If you cannot reach them, call 112.",
                "tag": f"lantern-{share_id}", "shareId": share_id, "urgent": True}
    if kind == "late":
        return {"title": f"⚠️ {name} has not confirmed arriving", "body": f"{detail} Open Lantern to see their last position and call them.".strip(),
                "tag": f"lantern-{share_id}", "shareId": share_id, "urgent": True}
    if kind == "arrived":
        return {"title": f"✅ {name} arrived safely", "body": "Sharing has stopped.", "tag": f"lantern-{share_id}", "shareId": share_id}
    raise ValueError(kind)
