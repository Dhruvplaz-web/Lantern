"""
Civic Admin: a municipality's staff work through citizen hazard reports in their service area.

Statuses: pending (new) -> acknowledged -> in_progress -> fixed
          or not_reproducible / duplicate (closed). Any status can move to any other, with a
          logged reason, so mistakes can be corrected.
Every change is recorded in report_events (who, when, from -> to, internal note). An optional
public note is shown to everyone on the report. Closed reports (fixed / not_reproducible /
duplicate) stop affecting routing.
"""
import csv
import io
import math
import sqlite3
import time
from typing import Any, Dict, List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from api.accounts import CurrentUser, audit, current_user, db, require_role
from api.database import haversine_distance_meters

router = APIRouter(prefix="/api/civic", tags=["civic"])

Status = Literal["pending", "acknowledged", "in_progress", "fixed", "not_reproducible", "duplicate"]
OPEN_STATUSES = ("pending", "acknowledged", "in_progress")
CLOSED_STATUSES = ("fixed", "not_reproducible", "duplicate")

_SCHEMA = """
CREATE TABLE IF NOT EXISTS report_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    report_id TEXT NOT NULL,
    org_id TEXT NOT NULL,
    uid TEXT NOT NULL,
    from_status TEXT,
    to_status TEXT NOT NULL,
    note TEXT,
    public_note TEXT,
    created_at REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_report_events_report ON report_events (report_id, created_at);
"""


def _conn() -> sqlite3.Connection:
    conn = db()  # init_database() (via db) adds status_updated_at / public_note to citizen_reports
    conn.executescript(_SCHEMA)
    return conn


def _municipality(conn: sqlite3.Connection, org_id: str, user: CurrentUser, roles: List[str]) -> sqlite3.Row:
    org = require_role(conn, org_id, user, roles, org_type="municipality")
    if org["area_lat"] is None or org["area_radius_km"] is None:
        raise HTTPException(status_code=409, detail="Set the organisation's service area first.")
    return org


def _reports_in_area(conn: sqlite3.Connection, org: sqlite3.Row, since_ts: float) -> List[sqlite3.Row]:
    lat, lon, radius_m = org["area_lat"], org["area_lon"], org["area_radius_km"] * 1000.0
    d_lat = radius_m / 111320.0
    d_lon = radius_m / max(1.0, 111320.0 * math.cos(math.radians(lat)))
    rows = conn.execute(
        "SELECT * FROM citizen_reports WHERE COALESCE(created_ts, 0) >= ? AND lat BETWEEN ? AND ? AND lon BETWEEN ? AND ? "
        "ORDER BY COALESCE(created_ts, 0) DESC",
        (since_ts, lat - d_lat, lat + d_lat, lon - d_lon, lon + d_lon),
    ).fetchall()
    return [r for r in rows if haversine_distance_meters(lat, lon, r["lat"], r["lon"]) <= radius_m]


def _distinct_reporters_near(conn: sqlite3.Connection, lat: float, lon: float, since_ts: float) -> int:
    d = 200.0 / 111320.0
    rows = conn.execute(
        "SELECT reporter_hash, lat, lon FROM citizen_reports WHERE created_ts >= ? AND reporter_hash IS NOT NULL "
        "AND COALESCE(verified_account, 0) = 1 "
        "AND COALESCE(status, 'pending') NOT IN ('fixed', 'not_reproducible', 'duplicate') "
        "AND lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?",
        (since_ts, lat - d, lat + d, lon - d * 1.2, lon + d * 1.2),
    ).fetchall()
    return len({r["reporter_hash"] for r in rows if haversine_distance_meters(lat, lon, r["lat"], r["lon"]) <= 200.0})


def _report_dict(conn: sqlite3.Connection, r: sqlite3.Row) -> Dict[str, Any]:
    created = r["created_ts"]
    return {
        "id": r["id"],
        "title": r["title"],
        "category": r["category"],
        "urgency": r["urgency"],
        "description": r["description"],
        "has_photo": bool(r["photo_url"]),
        "coordinates": [r["lat"], r["lon"]],
        "status": r["status"] or "pending",
        "status_updated_at": r["status_updated_at"],
        "public_note": r["public_note"],
        "reported_at": created,
        "reporters_nearby": _distinct_reporters_near(conn, r["lat"], r["lon"], (created or time.time()) - 6 * 3600),
    }


class StatusChange(BaseModel):
    status: Status
    note: Optional[str] = Field(default=None, max_length=500)
    public_note: Optional[str] = Field(default=None, max_length=280)


@router.get("/{org_id}/reports")
async def list_reports(
    org_id: str,
    status: str = Query("open", pattern=r"^(open|closed|all|pending|acknowledged|in_progress|fixed|not_reproducible|duplicate)$"),
    days: int = Query(30, ge=1, le=365),
    user: CurrentUser = Depends(current_user),
) -> Dict[str, Any]:
    conn = _conn()
    try:
        org = _municipality(conn, org_id, user, ["owner", "admin", "member"])
        rows = _reports_in_area(conn, org, time.time() - days * 86400)
        items = [_report_dict(conn, r) for r in rows]
    finally:
        conn.close()
    if status == "open":
        items = [i for i in items if i["status"] in OPEN_STATUSES]
    elif status == "closed":
        items = [i for i in items if i["status"] in CLOSED_STATUSES]
    elif status != "all":
        items = [i for i in items if i["status"] == status]
    return {"count": len(items), "reports": items}


@router.get("/{org_id}/reports/{report_id}")
async def report_detail(org_id: str, report_id: str, user: CurrentUser = Depends(current_user)) -> Dict[str, Any]:
    conn = _conn()
    try:
        org = _municipality(conn, org_id, user, ["owner", "admin", "member"])
        row = next((r for r in _reports_in_area(conn, org, 0) if r["id"] == report_id), None)
        if row is None:
            raise HTTPException(status_code=404, detail="Report not found in your service area.")
        events = conn.execute(
            "SELECT e.created_at, e.from_status, e.to_status, e.note, e.public_note, e.uid, u.email, u.display_name "
            "FROM report_events e LEFT JOIN users u ON u.uid = e.uid WHERE e.report_id = ? ORDER BY e.created_at",
            (report_id,),
        ).fetchall()
        detail = _report_dict(conn, row)
        detail["photo_url"] = row["photo_url"]
    finally:
        conn.close()
    return {"report": detail, "history": [dict(e) for e in events]}


@router.post("/{org_id}/reports/{report_id}/status")
async def change_status(org_id: str, report_id: str, req: StatusChange, user: CurrentUser = Depends(current_user)) -> Dict[str, Any]:
    conn = _conn()
    try:
        org = _municipality(conn, org_id, user, ["owner", "admin", "member"])
        row = next((r for r in _reports_in_area(conn, org, 0) if r["id"] == report_id), None)
        if row is None:
            raise HTTPException(status_code=404, detail="Report not found in your service area.")
        prev = row["status"] or "pending"
        if prev == req.status and not req.public_note and not req.note:
            raise HTTPException(status_code=409, detail="The report already has this status.")
        if req.status in CLOSED_STATUSES and not (req.note or "").strip():
            raise HTTPException(status_code=422, detail="Add a short internal note when closing a report.")
        now = time.time()
        public_note = req.public_note.strip() if req.public_note and req.public_note.strip() else row["public_note"]
        conn.execute(
            "UPDATE citizen_reports SET status = ?, status_updated_at = ?, public_note = ? WHERE id = ?",
            (req.status, now, public_note, report_id),
        )
        conn.execute(
            "INSERT INTO report_events (report_id, org_id, uid, from_status, to_status, note, public_note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            (report_id, org_id, user.uid, prev, req.status, (req.note or "").strip() or None, (req.public_note or "").strip() or None, now),
        )
        audit(conn, org_id, user.uid, "report.status", report_id, {"from": prev, "to": req.status})
        conn.commit()
    finally:
        conn.close()
    return {"ok": True, "status": req.status, "status_updated_at": now}


@router.get("/{org_id}/summary")
async def summary(org_id: str, days: int = Query(30, ge=1, le=365), user: CurrentUser = Depends(current_user)) -> Dict[str, Any]:
    conn = _conn()
    try:
        org = _municipality(conn, org_id, user, ["owner", "admin", "member"])
        since = time.time() - days * 86400
        rows = _reports_in_area(conn, org, since)
        counts: Dict[str, int] = {}
        for r in rows:
            counts[r["status"] or "pending"] = counts.get(r["status"] or "pending", 0) + 1
        ids = [r["id"] for r in rows]
        ack_hours: List[float] = []
        if ids:
            q = "SELECT report_id, MIN(created_at) AS first_at FROM report_events WHERE report_id IN (%s) GROUP BY report_id" % ",".join("?" * len(ids))
            first = {e["report_id"]: e["first_at"] for e in conn.execute(q, ids).fetchall()}
            for r in rows:
                if r["id"] in first and r["created_ts"]:
                    ack_hours.append((first[r["id"]] - r["created_ts"]) / 3600.0)
    finally:
        conn.close()
    ack_hours.sort()
    median = ack_hours[len(ack_hours) // 2] if ack_hours else None
    return {
        "days": days,
        "total": len(rows),
        "by_status": counts,
        "open": sum(counts.get(s, 0) for s in OPEN_STATUSES),
        "median_hours_to_first_response": round(median, 1) if median is not None else None,
        "responded": len(ack_hours),
    }


@router.get("/{org_id}/reports.csv")
async def export_csv(org_id: str, days: int = Query(90, ge=1, le=365), user: CurrentUser = Depends(current_user)):
    conn = _conn()
    try:
        org = _municipality(conn, org_id, user, ["owner", "admin", "member"])
        rows = [_report_dict(conn, r) for r in _reports_in_area(conn, org, time.time() - days * 86400)]
        audit(conn, org_id, user.uid, "report.export", None, {"days": days, "rows": len(rows)})
        conn.commit()
    finally:
        conn.close()
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["report_id", "reported_at_utc", "category", "urgency", "title", "description", "lat", "lon", "status", "status_updated_at_utc", "public_note", "reporters_nearby"])
    fmt = lambda ts: time.strftime("%Y-%m-%d %H:%M", time.gmtime(ts)) if ts else ""
    for r in rows:
        # Neutralise spreadsheet formula injection in user-written text
        safe = lambda v: ("'" + v) if isinstance(v, str) and v[:1] in ("=", "+", "-", "@") else v
        w.writerow([r["id"], fmt(r["reported_at"]), r["category"], r["urgency"], safe(r["title"]), safe(r["description"]),
                    r["coordinates"][0], r["coordinates"][1], r["status"], fmt(r["status_updated_at"]), safe(r["public_note"] or ""), r["reporters_nearby"]])
    return StreamingResponse(iter([buf.getvalue()]), media_type="text/csv",
                             headers={"Content-Disposition": f'attachment; filename="lantern-reports-{time.strftime("%Y-%m-%d")}.csv"'})
