"""
Optional AI check of a hazard-report photo, run on the server with the user's explicit consent.

- Needs GEMINI_API_KEY in the backend environment (never in the frontend bundle).
  GEMINI_MODEL optionally overrides the model name (default below).
- The photo is sent to Google's Gemini API for this one request and is not stored by Lantern.
- The model is told not to identify or describe people. The result is advisory only: it never
  verifies a report, changes the quorum, or affects routing.
"""
import base64
import json
import os
import re
from typing import Any, Dict, Optional

import httpx
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field, field_validator

from api import state_store

router = APIRouter(prefix="/api/reports/assess", tags=["ai-assess"])

DEFAULT_MODEL = "gemini-2.5-flash"
_PHOTO_RE = re.compile(r"^data:image/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/]+={0,2})$")

_PROMPT = (
    "You help a community safety app check a photo attached to a street hazard report in India. "
    "Report category: {category}. Reporter's description: {description!r}.\n"
    "Look only at the scene (street, lighting, road surface, objects). Do NOT identify, describe "
    "or speculate about any person, face, vehicle number plate or private property owner.\n"
    "Answer as JSON with: matches_report (true/false/null if unclear), lighting ('dark','dim','lit','unclear'), "
    "visible_issue (short plain sentence, max 20 words, or empty), confidence (0 to 1)."
)

_SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "matches_report": {"type": "BOOLEAN", "nullable": True},
        "lighting": {"type": "STRING", "enum": ["dark", "dim", "lit", "unclear"]},
        "visible_issue": {"type": "STRING"},
        "confidence": {"type": "NUMBER"},
    },
    "required": ["matches_report", "lighting", "visible_issue", "confidence"],
}


def _api_key() -> str:
    return os.getenv("GEMINI_API_KEY", "").strip()


class AssessRequest(BaseModel):
    category: str = Field(..., min_length=2, max_length=40, pattern=r"^[a-z_]+$")
    description: str = Field(default="", max_length=600)
    photo: str = Field(..., max_length=262144)
    consent: bool

    @field_validator("photo")
    @classmethod
    def check_photo(cls, v: str) -> str:
        if not _PHOTO_RE.match(v):
            raise ValueError("photo must be a base64 data:image/(png|jpeg|webp) URL")
        return v


@router.get("/status")
async def assess_status() -> Dict[str, Any]:
    return {"available": bool(_api_key()), "provider": "Google Gemini" if _api_key() else None}


def _clean(result: Dict[str, Any]) -> Dict[str, Any]:
    lighting = result.get("lighting") if result.get("lighting") in ("dark", "dim", "lit", "unclear") else "unclear"
    matches = result.get("matches_report")
    matches = matches if isinstance(matches, bool) else None
    try:
        confidence = max(0.0, min(1.0, float(result.get("confidence", 0))))
    except (TypeError, ValueError):
        confidence = 0.0
    issue = str(result.get("visible_issue") or "")[:160]
    return {"matches_report": matches, "lighting": lighting, "visible_issue": issue, "confidence": round(confidence, 2)}


async def _call_gemini(req: AssessRequest, key: str) -> Dict[str, Any]:
    m = _PHOTO_RE.match(req.photo)
    assert m is not None
    mime = "image/jpeg" if m.group(1) in ("jpeg", "jpg") else f"image/{m.group(1)}"
    base64.b64decode(m.group(2), validate=True)  # reject corrupt payloads before sending anywhere
    model = os.getenv("GEMINI_MODEL", DEFAULT_MODEL).strip() or DEFAULT_MODEL
    body = {
        "contents": [{
            "parts": [
                {"text": _PROMPT.format(category=req.category, description=req.description.strip()[:600])},
                {"inline_data": {"mime_type": mime, "data": m.group(2)}},
            ]
        }],
        "generationConfig": {"responseMimeType": "application/json", "responseSchema": _SCHEMA, "temperature": 0.1},
    }
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    async with httpx.AsyncClient(timeout=20.0) as client:
        res = await client.post(url, json=body, headers={"x-goog-api-key": key})
    if res.status_code != 200:
        raise HTTPException(status_code=502, detail="The AI service could not check this photo right now.")
    try:
        text = res.json()["candidates"][0]["content"]["parts"][0]["text"]
        return _clean(json.loads(text))
    except Exception:
        raise HTTPException(status_code=502, detail="The AI service returned an unreadable answer.")


@router.post("")
async def assess_photo(req: AssessRequest, request: Request) -> Dict[str, Any]:
    if not req.consent:
        raise HTTPException(status_code=400, detail="Consent is required before a photo is sent for an AI check.")
    key = _api_key()
    if not key:
        raise HTTPException(status_code=503, detail="AI photo checks are not set up on this server.")
    ip = request.client.host if request.client else "unknown"
    if not state_store.rate_limit_hit("ai_assess_ip", ip, 3600.0, 10):
        raise HTTPException(status_code=429, detail="Too many AI checks from this connection. Try again later.")
    result = await _call_gemini(req, key)
    return {
        "assessment": result,
        "provider": "Google Gemini",
        "advisory": "AI suggestion only. It does not verify the report or change routes.",
    }
