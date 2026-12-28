"""
Official NDMA SACHET (CAP 1.2) live disaster & severe-weather alert feed proxy.

Source: National Disaster Management Authority (NDMA), Government of India
        https://sachet.ndma.gov.in/cap_public_website/rss/rss_india.xml
        (No API key required; free public alert feed.)

Security & Honesty:
- Strictly allowlists state slugs to prevent SSRF.
- 8 s upstream timeout and 512 KB body limit.
- Rejects XML containing <!DOCTYPE or <!ENTITY (guards against XXE / billion laughs).
- 10-minute in-memory bounded cache; serves stale cached alerts with stale=True on transient failure.
- If unreachable with no cache, returns available=False and alerts=[] (never claims "all clear").
"""
from __future__ import annotations

import html
import re
import time
import xml.etree.ElementTree as ET
from typing import Any, Dict, List, Optional, Tuple

import httpx
from fastapi import APIRouter, HTTPException, Query

router = APIRouter(prefix="/api/alerts", tags=["alerts"])

_BASE_RSS_URL = "https://sachet.ndma.gov.in/cap_public_website/rss"
_LINK_PREFIX = "https://sachet.ndma.gov.in/"
_TIMEOUT_SEC = 8.0
_MAX_BYTES = 512 * 1024
_CACHE_TTL_SEC = 600.0
_MAX_CACHE_ENTRIES = 40
_MAX_ITEMS = 30

ALLOWED_STATES = frozenset({
    "india",
    "andhra_pradesh",
    "arunachal_pradesh",
    "assam",
    "bihar",
    "chhattisgarh",
    "goa",
    "gujarat",
    "haryana",
    "himachal_pradesh",
    "jharkhand",
    "karnataka",
    "kerala",
    "madhya_pradesh",
    "maharashtra",
    "manipur",
    "meghalaya",
    "mizoram",
    "nagaland",
    "odisha",
    "punjab",
    "rajasthan",
    "sikkim",
    "tamil_nadu",
    "telangana",
    "tripura",
    "uttar_pradesh",
    "uttarakhand",
    "west_bengal",
    "andaman_and_nicobar_islands",
    "chandigarh",
    "dadra_and_nagar_haveli_and_daman_and_diu",
    "delhi",
    "jammu_and_kashmir",
    "ladakh",
    "lakshadweep",
    "puducherry",
})

_TAG_RE = re.compile(r"<[^>]+>")
_FORBIDDEN_XML_RE = re.compile(rb"<!\s*(DOCTYPE|ENTITY)", re.IGNORECASE)

# state -> (fetched_at_epoch, parsed_alerts)
_CACHE: Dict[str, Tuple[float, List[Dict[str, Any]]]] = {}


def reset_cache_for_tests() -> None:
    _CACHE.clear()


def _clean_text(raw: Optional[str], max_len: int) -> str:
    if not raw:
        return ""
    stripped = _TAG_RE.sub(" ", html.unescape(raw))
    return " ".join(stripped.split())[:max_len]


def _safe_link(raw: Optional[str]) -> Optional[str]:
    if not raw:
        return None
    link = raw.strip()
    if link.startswith(_LINK_PREFIX):
        return link[:500]
    return None


def parse_sachet_rss(xml_bytes: bytes) -> List[Dict[str, Any]]:
    """Safely parse NDMA SACHET RSS XML bytes into normalized alert dicts."""
    if len(xml_bytes) > _MAX_BYTES:
        raise ValueError("Feed exceeds 512 KB limit")
    if _FORBIDDEN_XML_RE.search(xml_bytes):
        raise ValueError("Rejected unsafe XML declaration (DOCTYPE/ENTITY)")

    root = ET.fromstring(xml_bytes)
    channel = root.find("channel")
    items = channel.findall("item") if channel is not None else root.findall(".//item")

    alerts: List[Dict[str, Any]] = []
    for item in items[:_MAX_ITEMS]:
        title = _clean_text(item.findtext("title"), 240)
        if not title:
            continue
        alerts.append({
            "id": _clean_text(item.findtext("guid"), 160) or None,
            "title": title,
            "summary": _clean_text(item.findtext("description"), 500) or None,
            "published_at": _clean_text(item.findtext("pubDate"), 80) or None,
            "link": _safe_link(item.findtext("link")),
        })
    return alerts


def _fetch_rss_bytes(url: str) -> bytes:
    with httpx.Client(timeout=_TIMEOUT_SEC, follow_redirects=False) as client:
        with client.stream("GET", url, headers={"Accept": "application/rss+xml, application/xml, text/xml"}) as resp:
            resp.raise_for_status()
            chunks: List[bytes] = []
            total = 0
            for chunk in resp.iter_bytes():
                total += len(chunk)
                if total > _MAX_BYTES:
                    raise ValueError("Upstream SACHET feed exceeded 512 KB limit")
                chunks.append(chunk)
            return b"".join(chunks)


def _store_cache(state: str, ts: float, alerts: List[Dict[str, Any]]) -> None:
    if state not in _CACHE and len(_CACHE) >= _MAX_CACHE_ENTRIES:
        oldest_key = min(_CACHE, key=lambda k: _CACHE[k][0])
        _CACHE.pop(oldest_key, None)
    _CACHE[state] = (ts, alerts)


@router.get("/sachet")
async def get_sachet_alerts(state: str = Query(default="india", max_length=64)) -> Dict[str, Any]:
    slug = state.strip().lower().replace("-", "_").replace(" ", "_")
    if slug not in ALLOWED_STATES:
        raise HTTPException(
            status_code=400,
            detail="Unsupported state slug. Use 'india' or an official lowercase state/UT name with underscores.",
        )

    url = f"{_BASE_RSS_URL}/rss_{slug}.xml"
    now = time.time()
    cached = _CACHE.get(slug)
    if cached and (now - cached[0]) < _CACHE_TTL_SEC:
        fetched_at, alerts = cached
        return {
            "source": "NDMA SACHET (CAP 1.2)",
            "feed_url": url,
            "state": slug,
            "available": True,
            "stale": False,
            "fetched_at": fetched_at,
            "count": len(alerts),
            "alerts": alerts,
            "notice": "Official NDMA SACHET alert feed. Absence of alerts here does not guarantee local safety.",
        }

    try:
        raw = _fetch_rss_bytes(url)
        alerts = parse_sachet_rss(raw)
        _store_cache(slug, now, alerts)
        return {
            "source": "NDMA SACHET (CAP 1.2)",
            "feed_url": url,
            "state": slug,
            "available": True,
            "stale": False,
            "fetched_at": now,
            "count": len(alerts),
            "alerts": alerts,
            "notice": "Official NDMA SACHET alert feed. Absence of alerts here does not guarantee local safety.",
        }
    except Exception:
        if cached:
            fetched_at, alerts = cached
            return {
                "source": "NDMA SACHET (CAP 1.2)",
                "feed_url": url,
                "state": slug,
                "available": True,
                "stale": True,
                "fetched_at": fetched_at,
                "count": len(alerts),
                "alerts": alerts,
                "notice": "Live NDMA SACHET fetch failed; showing last cached alerts.",
            }
        return {
            "source": "NDMA SACHET (CAP 1.2)",
            "feed_url": url,
            "state": slug,
            "available": False,
            "stale": False,
            "fetched_at": None,
            "count": 0,
            "alerts": [],
            "notice": "NDMA SACHET live feed could not be reached. Alert status is unknown (not all-clear).",
        }
