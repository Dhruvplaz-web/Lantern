"""
Accounts, organisations and roles - verified on the server.

Sign-in uses Firebase Authentication. The browser sends its Firebase ID token as
`Authorization: Bearer <token>`; the backend verifies it with firebase-admin. Roles are
NOT chosen in the UI: they come from memberships stored here.

Configuration (backend environment):
  FIREBASE_SERVICE_ACCOUNT_JSON   the service-account key JSON (string), or
  FIREBASE_SERVICE_ACCOUNT_FILE   path to that JSON file (or GOOGLE_APPLICATION_CREDENTIALS)
  LANTERN_PLATFORM_ADMIN_EMAILS   comma-separated, verified emails allowed to create organisations

Model
  organisations: municipality | employer | ngo (optional service area: centre + radius km)
  memberships:   owner | admin | member   (owner/admin manage members; member uses dashboards)
  invites:       single-use links for a specific email, 7-day expiry, only a hash stored
  audit_log:     every membership / invite / organisation change
"""
import hashlib
import json
import logging
import os
import secrets
import sqlite3
import time
from typing import Any, Dict, List, Literal, Optional

from fastapi import APIRouter, Depends, Header, HTTPException
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field

from api import database as _database
from api.database import init_database

router = APIRouter(prefix="/api", tags=["accounts"])
_log = logging.getLogger("lantern.accounts")

OrgType = Literal["municipality", "employer", "ngo"]
Role = Literal["owner", "admin", "member"]
INVITE_TTL_SEC = 7 * 24 * 3600

_SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    uid TEXT PRIMARY KEY,
    email TEXT,
    display_name TEXT,
    created_at REAL NOT NULL,
    last_seen_at REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS organisations (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('municipality', 'employer', 'ngo')),
    area_lat REAL,
    area_lon REAL,
    area_radius_km REAL,
    created_at REAL NOT NULL,
    created_by TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS memberships (
    org_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
    uid TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'member')),
    created_at REAL NOT NULL,
    PRIMARY KEY (org_id, uid)
);
CREATE TABLE IF NOT EXISTS invites (
    id TEXT PRIMARY KEY,
    org_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'member')),
    token_hash TEXT NOT NULL UNIQUE,
    created_by TEXT NOT NULL,
    created_at REAL NOT NULL,
    expires_at REAL NOT NULL,
    accepted_at REAL,
    accepted_by TEXT,
    revoked_at REAL
);
CREATE TABLE IF NOT EXISTS audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    org_id TEXT,
    uid TEXT NOT NULL,
    action TEXT NOT NULL,
    target TEXT,
    detail TEXT,
    created_at REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_org ON audit_log (org_id, created_at);
"""
_schema_ready_for: Optional[str] = None


def db() -> sqlite3.Connection:
    global _schema_ready_for
    if _schema_ready_for != _database.db_path() or not os.path.exists(_database.db_path()):
        init_database()
        c = sqlite3.connect(_database.db_path(), timeout=10)
        c.executescript(_SCHEMA)
        c.close()
        _schema_ready_for = _database.db_path()
    c = sqlite3.connect(_database.db_path(), timeout=10)
    c.row_factory = sqlite3.Row
    c.execute("PRAGMA foreign_keys = ON")
    return c


def reset_for_tests() -> None:
    global _schema_ready_for, _firebase_app
    _schema_ready_for = None
    _firebase_app = None


def audit(conn: sqlite3.Connection, org_id: Optional[str], uid: str, action: str, target: Optional[str] = None, detail: Any = None) -> None:
    conn.execute(
        "INSERT INTO audit_log (org_id, uid, action, target, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        (org_id, uid, action, target, json.dumps(detail) if detail is not None else None, time.time()),
    )


# ------------------------------------------------------------------ authentication

class CurrentUser(BaseModel):
    uid: str
    email: Optional[str] = None
    email_verified: bool = False
    name: Optional[str] = None
    sign_in_provider: Optional[str] = None

    @property
    def is_platform_admin(self) -> bool:
        allowed = {e.strip().lower() for e in os.getenv("LANTERN_PLATFORM_ADMIN_EMAILS", "").split(",") if e.strip()}
        return bool(self.email and self.email_verified and self.email.lower() in allowed)


_firebase_app = None


def _get_firebase_app():
    """Initialises firebase-admin once from the configured service account, or returns None."""
    global _firebase_app
    if _firebase_app is not None:
        return _firebase_app
    raw = os.getenv("FIREBASE_SERVICE_ACCOUNT_JSON", "").strip()
    path = os.getenv("FIREBASE_SERVICE_ACCOUNT_FILE", "").strip() or os.getenv("GOOGLE_APPLICATION_CREDENTIALS", "").strip()
    if not raw and not path:
        return None
    if len(raw) >= 2 and raw[0] == raw[-1] and raw[0] in ("'", '"'):
        raw = raw[1:-1].strip()
    import firebase_admin
    from firebase_admin import credentials
    cred = credentials.Certificate(json.loads(raw) if raw else path)
    try:
        _firebase_app = firebase_admin.get_app("lantern")
    except ValueError:
        _firebase_app = firebase_admin.initialize_app(cred, name="lantern")
    return _firebase_app


def accounts_configured() -> bool:
    try:
        return _get_firebase_app() is not None
    except Exception as exc:
        _log.warning("firebase-admin init failed (%s)", type(exc).__name__)
        return False


def _verify(token: str) -> Dict[str, Any]:
    from firebase_admin import auth as fb_auth
    return fb_auth.verify_id_token(token, app=_get_firebase_app())


async def current_user(authorization: Optional[str] = Header(default=None)) -> CurrentUser:
    if not accounts_configured():
        raise HTTPException(status_code=503, detail="Accounts are not set up on this server yet.")
    token = (authorization or "").removeprefix("Bearer ").strip()
    if not token:
        raise HTTPException(status_code=401, detail="Sign in to continue.")
    try:
        claims = await run_in_threadpool(_verify, token)
    except Exception:
        raise HTTPException(status_code=401, detail="Your sign-in has expired. Please sign in again.")
    firebase_meta = claims.get("firebase") if isinstance(claims.get("firebase"), dict) else {}
    user = CurrentUser(
        uid=claims["uid"],
        email=claims.get("email"),
        email_verified=bool(claims.get("email_verified")),
        name=claims.get("name"),
        sign_in_provider=firebase_meta.get("sign_in_provider"),
    )
    _touch_user(user)
    return user


def _touch_user(user: CurrentUser) -> None:
    now = time.time()
    conn = db()
    try:
        conn.execute(
            "INSERT INTO users (uid, email, display_name, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?) "
            "ON CONFLICT(uid) DO UPDATE SET email=excluded.email, display_name=excluded.display_name, last_seen_at=excluded.last_seen_at",
            (user.uid, user.email, user.name, now, now),
        )
        conn.commit()
    finally:
        conn.close()


# ------------------------------------------------------------------ authorisation helpers

def membership(conn: sqlite3.Connection, org_id: str, uid: str) -> Optional[sqlite3.Row]:
    return conn.execute(
        "SELECT m.role, o.* FROM memberships m JOIN organisations o ON o.id = m.org_id WHERE m.org_id = ? AND m.uid = ?",
        (org_id, uid),
    ).fetchone()


def require_role(conn: sqlite3.Connection, org_id: str, user: CurrentUser, roles: List[str], org_type: Optional[str] = None) -> sqlite3.Row:
    row = membership(conn, org_id, user.uid)
    if row is None:
        # Same answer whether the org exists or not: do not reveal organisations to outsiders.
        raise HTTPException(status_code=404, detail="Organisation not found.")
    if org_type and row["type"] != org_type:
        raise HTTPException(status_code=404, detail="Organisation not found.")
    if row["role"] not in roles:
        raise HTTPException(status_code=403, detail="Your role in this organisation does not allow this.")
    return row


def org_to_dict(row: sqlite3.Row) -> Dict[str, Any]:
    area = None
    if row["area_lat"] is not None and row["area_lon"] is not None and row["area_radius_km"] is not None:
        area = {"lat": row["area_lat"], "lon": row["area_lon"], "radius_km": row["area_radius_km"]}
    return {"id": row["id"], "name": row["name"], "type": row["type"], "area": area}


# ------------------------------------------------------------------ models

class Area(BaseModel):
    lat: float = Field(..., ge=6.0, le=38.0, allow_inf_nan=False)
    lon: float = Field(..., ge=68.0, le=98.0, allow_inf_nan=False)
    radius_km: float = Field(..., gt=0, le=100, allow_inf_nan=False)


class CreateOrg(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    type: OrgType
    area: Optional[Area] = None


class UpdateOrg(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=120)
    area: Optional[Area] = None


class CreateInvite(BaseModel):
    email: str = Field(..., min_length=3, max_length=254, pattern=r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
    role: Role = "member"


class AcceptInvite(BaseModel):
    token: str = Field(..., min_length=20, max_length=200)


class ChangeRole(BaseModel):
    role: Role


# ------------------------------------------------------------------ endpoints

@router.get("/accounts/status")
async def accounts_status() -> Dict[str, Any]:
    return {"configured": accounts_configured()}


@router.get("/me")
async def me(user: CurrentUser = Depends(current_user)) -> Dict[str, Any]:
    conn = db()
    try:
        rows = conn.execute(
            "SELECT m.role, o.* FROM memberships m JOIN organisations o ON o.id = m.org_id WHERE m.uid = ? ORDER BY o.name",
            (user.uid,),
        ).fetchall()
    finally:
        conn.close()
    return {
        "uid": user.uid,
        "email": user.email,
        "email_verified": user.email_verified,
        "name": user.name,
        "platform_admin": user.is_platform_admin,
        "memberships": [{**org_to_dict(r), "role": r["role"]} for r in rows],
    }


@router.post("/orgs")
async def create_org(req: CreateOrg, user: CurrentUser = Depends(current_user)) -> Dict[str, Any]:
    if not user.is_platform_admin:
        raise HTTPException(status_code=403, detail="Only Lantern platform admins can create organisations.")
    if req.type == "municipality" and req.area is None:
        raise HTTPException(status_code=422, detail="A municipality needs a service area (centre and radius).")
    org_id = "org_" + secrets.token_urlsafe(9)
    now = time.time()
    conn = db()
    try:
        conn.execute(
            "INSERT INTO organisations (id, name, type, area_lat, area_lon, area_radius_km, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            (org_id, req.name.strip(), req.type, req.area.lat if req.area else None, req.area.lon if req.area else None,
             req.area.radius_km if req.area else None, now, user.uid),
        )
        conn.execute("INSERT INTO memberships (org_id, uid, role, created_at) VALUES (?, ?, 'owner', ?)", (org_id, user.uid, now))
        audit(conn, org_id, user.uid, "org.create", org_id, {"name": req.name, "type": req.type})
        conn.commit()
        row = conn.execute("SELECT * FROM organisations WHERE id = ?", (org_id,)).fetchone()
    finally:
        conn.close()
    return {**org_to_dict(row), "role": "owner"}


@router.patch("/orgs/{org_id}")
async def update_org(org_id: str, req: UpdateOrg, user: CurrentUser = Depends(current_user)) -> Dict[str, Any]:
    conn = db()
    try:
        require_role(conn, org_id, user, ["owner", "admin"])
        if req.name is not None:
            conn.execute("UPDATE organisations SET name = ? WHERE id = ?", (req.name.strip(), org_id))
        if req.area is not None:
            conn.execute("UPDATE organisations SET area_lat = ?, area_lon = ?, area_radius_km = ? WHERE id = ?",
                         (req.area.lat, req.area.lon, req.area.radius_km, org_id))
        audit(conn, org_id, user.uid, "org.update", org_id, req.model_dump(exclude_none=True))
        conn.commit()
        row = conn.execute("SELECT * FROM organisations WHERE id = ?", (org_id,)).fetchone()
    finally:
        conn.close()
    return org_to_dict(row)


@router.get("/orgs/{org_id}/members")
async def list_members(org_id: str, user: CurrentUser = Depends(current_user)) -> Dict[str, Any]:
    conn = db()
    try:
        require_role(conn, org_id, user, ["owner", "admin"])
        members = conn.execute(
            "SELECT m.uid, m.role, m.created_at, u.email, u.display_name, u.last_seen_at FROM memberships m "
            "LEFT JOIN users u ON u.uid = m.uid WHERE m.org_id = ? ORDER BY m.role, u.email",
            (org_id,),
        ).fetchall()
        invites = conn.execute(
            "SELECT id, email, role, created_at, expires_at FROM invites WHERE org_id = ? AND accepted_at IS NULL "
            "AND revoked_at IS NULL AND expires_at > ? ORDER BY created_at DESC",
            (org_id, time.time()),
        ).fetchall()
    finally:
        conn.close()
    return {"members": [dict(m) for m in members], "pending_invites": [dict(i) for i in invites]}


@router.post("/orgs/{org_id}/invites")
async def create_invite(org_id: str, req: CreateInvite, user: CurrentUser = Depends(current_user)) -> Dict[str, Any]:
    conn = db()
    try:
        me_row = require_role(conn, org_id, user, ["owner", "admin"])
        if req.role == "owner" and me_row["role"] != "owner":
            raise HTTPException(status_code=403, detail="Only an owner can invite another owner.")
        token = secrets.token_urlsafe(32)
        invite_id = "inv_" + secrets.token_urlsafe(8)
        now = time.time()
        conn.execute(
            "INSERT INTO invites (id, org_id, email, role, token_hash, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            (invite_id, org_id, req.email.strip().lower(), req.role, hashlib.sha256(token.encode()).hexdigest(), user.uid, now, now + INVITE_TTL_SEC),
        )
        audit(conn, org_id, user.uid, "invite.create", req.email.strip().lower(), {"role": req.role})
        conn.commit()
    finally:
        conn.close()
    # The token is returned exactly once; only its hash is stored.
    return {"id": invite_id, "token": token, "email": req.email.strip().lower(), "role": req.role, "expires_at": now + INVITE_TTL_SEC}


@router.delete("/orgs/{org_id}/invites/{invite_id}")
async def revoke_invite(org_id: str, invite_id: str, user: CurrentUser = Depends(current_user)) -> Dict[str, Any]:
    conn = db()
    try:
        require_role(conn, org_id, user, ["owner", "admin"])
        cur = conn.execute("UPDATE invites SET revoked_at = ? WHERE id = ? AND org_id = ? AND accepted_at IS NULL", (time.time(), invite_id, org_id))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Invite not found.")
        audit(conn, org_id, user.uid, "invite.revoke", invite_id)
        conn.commit()
    finally:
        conn.close()
    return {"ok": True}


@router.post("/invites/accept")
async def accept_invite(req: AcceptInvite, user: CurrentUser = Depends(current_user)) -> Dict[str, Any]:
    conn = db()
    try:
        inv = conn.execute("SELECT * FROM invites WHERE token_hash = ?", (hashlib.sha256(req.token.encode()).hexdigest(),)).fetchone()
        if inv is None or inv["revoked_at"] is not None or inv["accepted_at"] is not None or inv["expires_at"] < time.time():
            raise HTTPException(status_code=404, detail="This invite link is not valid any more. Ask for a new one.")
        if not user.email or not user.email_verified or user.email.lower() != inv["email"]:
            raise HTTPException(status_code=403, detail=f"This invite is for a different email address. Sign in with the invited address (verified).")
        now = time.time()
        existing = conn.execute("SELECT role FROM memberships WHERE org_id = ? AND uid = ?", (inv["org_id"], user.uid)).fetchone()
        if existing is None:
            conn.execute("INSERT INTO memberships (org_id, uid, role, created_at) VALUES (?, ?, ?, ?)", (inv["org_id"], user.uid, inv["role"], now))
        conn.execute("UPDATE invites SET accepted_at = ?, accepted_by = ? WHERE id = ?", (now, user.uid, inv["id"]))
        audit(conn, inv["org_id"], user.uid, "invite.accept", inv["id"], {"role": inv["role"]})
        conn.commit()
        org = conn.execute("SELECT * FROM organisations WHERE id = ?", (inv["org_id"],)).fetchone()
        role = existing["role"] if existing else inv["role"]
    finally:
        conn.close()
    return {**org_to_dict(org), "role": role}


def _owner_count(conn: sqlite3.Connection, org_id: str) -> int:
    return conn.execute("SELECT COUNT(*) FROM memberships WHERE org_id = ? AND role = 'owner'", (org_id,)).fetchone()[0]


@router.put("/orgs/{org_id}/members/{uid}")
async def change_role(org_id: str, uid: str, req: ChangeRole, user: CurrentUser = Depends(current_user)) -> Dict[str, Any]:
    conn = db()
    try:
        me_row = require_role(conn, org_id, user, ["owner", "admin"])
        target = conn.execute("SELECT role FROM memberships WHERE org_id = ? AND uid = ?", (org_id, uid)).fetchone()
        if target is None:
            raise HTTPException(status_code=404, detail="Member not found.")
        if (req.role == "owner" or target["role"] == "owner") and me_row["role"] != "owner":
            raise HTTPException(status_code=403, detail="Only an owner can change owner roles.")
        if target["role"] == "owner" and req.role != "owner" and _owner_count(conn, org_id) <= 1:
            raise HTTPException(status_code=409, detail="An organisation needs at least one owner.")
        conn.execute("UPDATE memberships SET role = ? WHERE org_id = ? AND uid = ?", (req.role, org_id, uid))
        audit(conn, org_id, user.uid, "member.role", uid, {"from": target["role"], "to": req.role})
        conn.commit()
    finally:
        conn.close()
    return {"ok": True}


@router.delete("/orgs/{org_id}/members/{uid}")
async def remove_member(org_id: str, uid: str, user: CurrentUser = Depends(current_user)) -> Dict[str, Any]:
    conn = db()
    try:
        if uid != user.uid:
            me_row = require_role(conn, org_id, user, ["owner", "admin"])
        else:
            me_row = require_role(conn, org_id, user, ["owner", "admin", "member"])  # anyone may leave
        target = conn.execute("SELECT role FROM memberships WHERE org_id = ? AND uid = ?", (org_id, uid)).fetchone()
        if target is None:
            raise HTTPException(status_code=404, detail="Member not found.")
        if target["role"] == "owner" and uid != user.uid and me_row["role"] != "owner":
            raise HTTPException(status_code=403, detail="Only an owner can remove an owner.")
        if target["role"] == "owner" and _owner_count(conn, org_id) <= 1:
            raise HTTPException(status_code=409, detail="An organisation needs at least one owner.")
        conn.execute("DELETE FROM memberships WHERE org_id = ? AND uid = ?", (org_id, uid))
        audit(conn, org_id, user.uid, "member.remove", uid, {"role": target["role"]})
        conn.commit()
    finally:
        conn.close()
    return {"ok": True}


@router.get("/orgs/{org_id}/audit")
async def org_audit(org_id: str, user: CurrentUser = Depends(current_user)) -> Dict[str, Any]:
    conn = db()
    try:
        require_role(conn, org_id, user, ["owner", "admin"])
        rows = conn.execute(
            "SELECT a.created_at, a.action, a.target, a.detail, a.uid, u.email FROM audit_log a LEFT JOIN users u ON u.uid = a.uid "
            "WHERE a.org_id = ? ORDER BY a.created_at DESC LIMIT 200",
            (org_id,),
        ).fetchall()
    finally:
        conn.close()
    return {"entries": [{**dict(r), "detail": json.loads(r["detail"]) if r["detail"] else None} for r in rows]}
