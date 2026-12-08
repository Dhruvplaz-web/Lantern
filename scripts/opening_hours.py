"""
Small, strict parser for the common forms of OpenStreetMap `opening_hours`.

It turns a value into a 168-hour week map (Monday 00:00 = hour 0), where an hour counts as
open when the place is open for at least half of it. Anything it does not fully understand
returns None, so callers can treat the hours as unknown instead of guessing.

Understood:
  24/7
  09:00-21:00                      (every day)
  Mo-Fr 09:00-18:00; Sa 10:00-14:00
  Mo,We,Fr 10:00-13:00,16:00-20:00
  Mo-Su 18:00-02:00                (past midnight spills into the next day)
  Su off / Su closed
  PH ... rules are ignored (public holidays are not modelled)
"""
import re
from typing import List, Optional

DAYS = ["mo", "tu", "we", "th", "fr", "sa", "su"]
HOURS_IN_WEEK = 168

_TIME = r"(\d{1,2}):(\d{2})"
_RANGE_RE = re.compile(rf"^{_TIME}\s*-\s*{_TIME}\+?$")
_DAY_PART_RE = re.compile(r"^[A-Za-z]{2}(\s*-\s*[A-Za-z]{2})?(\s*,\s*[A-Za-z]{2}(\s*-\s*[A-Za-z]{2})?)*$")


def _parse_days(spec: str) -> Optional[List[int]]:
    days: List[int] = []
    for part in spec.split(","):
        part = part.strip().lower()
        if "-" in part:
            a, b = [p.strip() for p in part.split("-", 1)]
            if a not in DAYS or b not in DAYS:
                return None
            i, j = DAYS.index(a), DAYS.index(b)
            k = i
            while True:
                days.append(k)
                if k == j:
                    break
                k = (k + 1) % 7
        else:
            if part not in DAYS:
                return None
            days.append(DAYS.index(part))
    return days


def _parse_ranges(spec: str) -> Optional[List[tuple]]:
    out = []
    for part in spec.split(","):
        m = _RANGE_RE.match(part.strip())
        if not m:
            return None
        h1, m1, h2, m2 = (int(x) for x in m.groups())
        if h1 > 24 or h2 > 48 or m1 > 59 or m2 > 59:
            return None
        start = h1 * 60 + m1
        end = h2 * 60 + m2
        if end <= start:
            end += 24 * 60  # e.g. 18:00-02:00
        out.append((start, end))
    return out


def parse_opening_hours(value: Optional[str]) -> Optional[List[bool]]:
    """Return a list of 168 booleans, or None when the value is missing or not understood."""
    if not value:
        return None
    text = value.strip()
    if not text:
        return None
    if text.lower() in ("24/7", "mo-su 00:00-24:00", "00:00-24:00"):
        return [True] * HOURS_IN_WEEK

    week = [False] * HOURS_IN_WEEK
    any_rule = False
    for raw_rule in text.split(";"):
        rule = raw_rule.strip()
        if not rule:
            continue
        lower = rule.lower()
        if lower.startswith("ph") or lower.startswith("sh"):
            continue  # public/school holidays: not modelled
        tokens = rule.split(None, 1)
        if _DAY_PART_RE.match(tokens[0]) and tokens[0].lower()[:2] in DAYS:
            days = _parse_days(tokens[0])
            rest = tokens[1].strip() if len(tokens) > 1 else ""
        else:
            days = list(range(7))
            rest = rule
        if days is None:
            return None
        if rest.lower() in ("off", "closed"):
            for d in days:
                for h in range(24):
                    week[d * 24 + h] = False
            any_rule = True
            continue
        if rest == "":
            return None
        ranges = _parse_ranges(rest)
        if ranges is None:
            return None
        # A later rule for the same day replaces earlier ones (OSM semantics).
        for d in days:
            for h in range(24):
                week[d * 24 + h] = False
        for d in days:
            for start, end in ranges:
                for h in range(48):
                    overlap = min(end, h * 60 + 60) - max(start, h * 60)
                    if overlap >= 30:
                        week[(d * 24 + h) % HOURS_IN_WEEK] = True
        any_rule = True
    return week if any_rule else None


def week_to_bytes(week: List[bool]) -> bytes:
    out = bytearray(21)
    for i, is_open in enumerate(week):
        if is_open:
            out[i >> 3] |= 1 << (i & 7)
    return bytes(out)


def hours_between(start_hour: int, end_hour: int) -> List[bool]:
    """Assumed daily opening hours (end may be 24 or past midnight)."""
    week = [False] * HOURS_IN_WEEK
    for d in range(7):
        for h in range(start_hour, end_hour):
            week[(d * 24 + h) % HOURS_IN_WEEK] = True
    return week
