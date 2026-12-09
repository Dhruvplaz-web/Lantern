"""
Behavioral TDD tests for Step 5: Mappls RAM-Only Cache & In-Flight Deduplication.
- 10 identical concurrent requests to /api/mappls/route -> EXACTLY 1 upstream call.
- 10 identical concurrent requests to /api/mappls/nearby -> EXACTLY 1 upstream call.
- Sequential request within TTL hits RAM cache (0 new upstream calls, 0 extra quota).
"""
import sys

import asyncio
import os
import unittest
from unittest.mock import patch

import httpx

from api.main import app
from api import mappls


sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from db_sandbox import TempDatabase  # noqa: E402

def _mock_route_response() -> httpx.Response:
    return httpx.Response(
        200,
        json={
            "routes": [
                {
                    "distance": 19818.4,
                    "duration": 1570.2,
                    "geometry": {
                        "type": "LineString",
                        "coordinates": [
                            [77.21672, 28.63151],
                            [77.18740, 28.60685],
                            [77.10000, 28.55620],
                        ],
                    },
                    "legs": [{"steps": []}],
                }
            ]
        },
    )


def _mock_nearby_response() -> httpx.Response:
    return httpx.Response(
        200,
        json={
            "suggestedLocations": [
                {
                    "eLoc": "DELPOL",
                    "placeName": "Connaught Place Police Station",
                    "placeAddress": "Connaught Place, New Delhi",
                    "distance": 240,
                    "keywords": ["POLSTN"],
                }
            ]
        },
    )



_MODULE_DB = None


def setUpModule():
    """Use a throwaway database for this whole file (never api/lantern_local.db)."""
    global _MODULE_DB
    _MODULE_DB = TempDatabase()
    _MODULE_DB.start()


def tearDownModule():
    _MODULE_DB.stop()

class TestMapplsStep5CacheAndDedup(unittest.TestCase):
    def setUp(self):
        mappls.reset_state_for_tests()

    def tearDown(self):
        mappls.reset_state_for_tests()

    def test_ten_concurrent_identical_route_requests_make_exactly_one_upstream_call(self):
        async def _run():
            upstream_calls = 0

            async def _slow_upstream(url, headers=None):
                nonlocal upstream_calls
                upstream_calls += 1
                await asyncio.sleep(0.05)
                return _mock_route_response()

            with patch.dict(os.environ, {"MAPPLS_API_KEY": "test_key_step5_route", "MAPPLS_DAILY_QUOTA": "1000"}):
                with patch.object(mappls, "_http_get", side_effect=_slow_upstream):
                    transport = httpx.ASGITransport(app=app)
                    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
                        url = "/api/mappls/route?locations=77.2167,28.6315;77.1000,28.5562&profile=driving"
                        responses = await asyncio.gather(*[client.get(url) for _ in range(10)])

                        for r in responses:
                            self.assertEqual(r.status_code, 200, r.text)
                            self.assertEqual(r.json()["source"], "mappls")

                        # 10 concurrent identical requests MUST coalesce into exactly 1 upstream HTTP call
                        self.assertEqual(
                            upstream_calls,
                            1,
                            f"Expected exactly 1 upstream call for 10 concurrent identical requests, got {upstream_calls}",
                        )

                        # Subsequent sequential call within TTL must hit RAM cache (0 new upstream calls)
                        seq = await client.get(url)
                        self.assertEqual(seq.status_code, 200)
                        self.assertEqual(upstream_calls, 1)

                        # Quota counter must reflect only 1 upstream call, NOT 11
                        self.assertEqual(mappls.quota_used(), 1)

        asyncio.run(_run())

    def test_ten_concurrent_identical_nearby_requests_make_exactly_one_upstream_call(self):
        async def _run():
            upstream_calls = 0

            async def _slow_upstream(url, headers=None):
                nonlocal upstream_calls
                upstream_calls += 1
                await asyncio.sleep(0.05)
                return _mock_nearby_response()

            with patch.dict(os.environ, {"MAPPLS_API_KEY": "test_key_step5_nearby", "MAPPLS_DAILY_QUOTA": "1000"}):
                with patch.object(mappls, "_http_get", side_effect=_slow_upstream):
                    transport = httpx.ASGITransport(app=app)
                    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
                        url = "/api/mappls/nearby?lat=28.63151&lon=77.21672&category=police&radius=2500"
                        responses = await asyncio.gather(*[client.get(url) for _ in range(10)])

                        for r in responses:
                            self.assertEqual(r.status_code, 200, r.text)
                            self.assertEqual(r.json()["count"], 1)

                        self.assertEqual(
                            upstream_calls,
                            1,
                            f"Expected exactly 1 upstream call for 10 concurrent nearby requests, got {upstream_calls}",
                        )

                        # Slightly jittered coordinate within ~10m rounding bucket also hits cache
                        near_url = "/api/mappls/nearby?lat=28.63152&lon=77.21671&category=police&radius=2500"
                        near_res = await client.get(near_url)
                        self.assertEqual(near_res.status_code, 200)
                        self.assertEqual(upstream_calls, 1)

        asyncio.run(_run())


if __name__ == "__main__":
    unittest.main()
