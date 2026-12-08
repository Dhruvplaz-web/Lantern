"""Batch 5B: the per-IP Mappls rate limit counts only real upstream calls, never cache hits."""
import asyncio
import os
import unittest
from unittest.mock import patch

import httpx

from api.main import app
from api import mappls


def _route_response() -> httpx.Response:
    return httpx.Response(200, json={"routes": [{
        "distance": 1000, "duration": 120,
        "geometry": {"type": "LineString", "coordinates": [[77.2167, 28.6315], [77.21, 28.62]]},
        "legs": [{"steps": []}],
    }]})


class TestBatch5BRateLimitAfterCache(unittest.TestCase):
    def setUp(self):
        mappls.reset_state_for_tests()

    def tearDown(self):
        mappls.reset_state_for_tests()

    def _run(self, coro):
        return asyncio.run(coro)

    def test_repeated_cached_route_requests_never_hit_rate_limit(self):
        async def go():
            calls = 0
            async def upstream(url, headers=None):
                nonlocal calls
                calls += 1
                return _route_response()
            with patch.dict(os.environ, {"MAPPLS_API_KEY": "k", "MAPPLS_DAILY_QUOTA": "1000"}):
                with patch.object(mappls, "_http_get", side_effect=upstream):
                    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as c:
                        url = "/api/mappls/route?locations=77.2167,28.6315;77.1000,28.5562&profile=driving"
                        n = mappls.PER_IP_MAX_REQUESTS * 3
                        for _ in range(n):
                            r = await c.get(url)
                            self.assertEqual(r.status_code, 200, r.text)
                        self.assertEqual(calls, 1)
                        self.assertEqual(sum(len(v) for v in mappls._ip_hits.values()), 1)
        self._run(go())

    def test_distinct_uncached_requests_are_still_rate_limited(self):
        async def go():
            async def upstream(url, headers=None):
                return _route_response()
            with patch.dict(os.environ, {"MAPPLS_API_KEY": "k", "MAPPLS_DAILY_QUOTA": "100000"}):
                with patch.object(mappls, "_http_get", side_effect=upstream):
                    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as c:
                        statuses = []
                        for i in range(mappls.PER_IP_MAX_REQUESTS + 2):
                            lon = 77.2000 + i * 0.01
                            r = await c.get(f"/api/mappls/route?locations={lon:.4f},28.6315;77.1000,28.5562&profile=driving")
                            statuses.append(r.status_code)
                        self.assertEqual(statuses[:mappls.PER_IP_MAX_REQUESTS], [200] * mappls.PER_IP_MAX_REQUESTS)
                        self.assertEqual(statuses[-1], 429)
        self._run(go())

    def test_invalid_requests_do_not_consume_rate_limit(self):
        async def go():
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as c:
                for _ in range(mappls.PER_IP_MAX_REQUESTS + 5):
                    r = await c.get("/api/mappls/route?locations=not-a-location&profile=driving")
                    self.assertIn(r.status_code, (400, 422))
                self.assertEqual(sum(len(v) for v in mappls._ip_hits.values()), 0)
        self._run(go())


if __name__ == "__main__":
    unittest.main()
