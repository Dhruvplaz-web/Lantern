"""Batch 7E: optional server-side AI photo check - consent required, key stays on server, advisory only."""
import json, os, sys, shutil, unittest
from unittest import mock

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, REPO)
import httpx
from fastapi.testclient import TestClient
import api.main as main
from api import state_store
from api.database import LOCAL_DB_PATH

PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
BODY = {"category": "broken_lamp", "description": "Lamp out near gate", "photo": PNG, "consent": True}


class _Resp:
    def __init__(self, status, payload):
        self.status_code = status
        self._p = payload
    def json(self):
        return self._p


class TestBatch7EAiAssess(unittest.TestCase):
    def setUp(self):
        self.bak = LOCAL_DB_PATH + ".b7ebak"
        self.had = os.path.exists(LOCAL_DB_PATH)
        if self.had:
            shutil.move(LOCAL_DB_PATH, self.bak)
        state_store.reset_for_tests(bucket_prefix="ai_assess")
        self.c = TestClient(main.app)
        self.c.__enter__()

    def tearDown(self):
        self.c.__exit__(None, None, None)
        state_store.reset_for_tests()
        if os.path.exists(LOCAL_DB_PATH):
            os.remove(LOCAL_DB_PATH)
        if self.had:
            shutil.move(self.bak, LOCAL_DB_PATH)

    def test_without_key_feature_is_off(self):
        with mock.patch.dict(os.environ, {"GEMINI_API_KEY": ""}):
            self.assertEqual(self.c.get("/api/reports/assess/status").json()["available"], False)
            self.assertEqual(self.c.post("/api/reports/assess", json=BODY).status_code, 503)

    def test_consent_and_photo_validation(self):
        with mock.patch.dict(os.environ, {"GEMINI_API_KEY": "k"}):
            self.assertEqual(self.c.post("/api/reports/assess", json={**BODY, "consent": False}).status_code, 400)
            self.assertEqual(self.c.post("/api/reports/assess", json={**BODY, "photo": "https://x/y.png"}).status_code, 422)
            self.assertEqual(self.c.post("/api/reports/assess", json={**BODY, "photo": "data:image/svg+xml;base64,AAAA"}).status_code, 422)

    def test_successful_check_key_in_header_and_result_sanitised(self):
        seen = {}
        async def fake_post(self, url, json=None, headers=None):
            seen.update(url=url, headers=headers, body=json)
            text = '{"matches_report": true, "lighting": "pitch", "visible_issue": "Unlit pole", "confidence": 7}'
            return _Resp(200, {"candidates": [{"content": {"parts": [{"text": text}]}}]})
        with mock.patch.dict(os.environ, {"GEMINI_API_KEY": "secret-key", "GEMINI_MODEL": ""}), \
             mock.patch.object(httpx.AsyncClient, "post", fake_post):
            r = self.c.post("/api/reports/assess", json=BODY)
        self.assertEqual(r.status_code, 200, r.text)
        a = r.json()["assessment"]
        self.assertEqual(a, {"matches_report": True, "lighting": "unclear", "visible_issue": "Unlit pole", "confidence": 1.0})
        self.assertNotIn("secret-key", seen["url"])
        self.assertEqual(seen["headers"]["x-goog-api-key"], "secret-key")
        self.assertIn("gemini-2.5-flash", seen["url"])
        prompt = seen["body"]["contents"][0]["parts"][0]["text"]
        self.assertIn("Do NOT identify", prompt)
        self.assertIn("advisory", r.json())

    def test_upstream_failure_is_reported(self):
        async def fail_post(self, url, json=None, headers=None):
            return _Resp(500, {})
        with mock.patch.dict(os.environ, {"GEMINI_API_KEY": "k"}), mock.patch.object(httpx.AsyncClient, "post", fail_post):
            self.assertEqual(self.c.post("/api/reports/assess", json=BODY).status_code, 502)

    def test_rate_limited(self):
        async def ok_post(self, url, json=None, headers=None):
            return _Resp(200, {"candidates": [{"content": {"parts": [{"text": '{"matches_report": null, "lighting": "dim", "visible_issue": "", "confidence": 0.3}'}]}}]})
        with mock.patch.dict(os.environ, {"GEMINI_API_KEY": "k"}), mock.patch.object(httpx.AsyncClient, "post", ok_post):
            codes = [self.c.post("/api/reports/assess", json=BODY).status_code for _ in range(11)]
        self.assertEqual(codes[:10], [200] * 10)
        self.assertEqual(codes[10], 429)


if __name__ == "__main__":
    unittest.main()
