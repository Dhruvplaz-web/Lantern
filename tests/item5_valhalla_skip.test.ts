import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  fetchValhallaRoutes,
  resetValhallaStatusCacheForTests,
} from '../src/services/valhallaRoutingService';

describe('Item 5: skip Valhalla route call when unconfigured', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    resetValhallaStatusCacheForTests();
  });

  it('skips POST /api/routes/valhalla when /api/routes/valhalla/status reports available: false, and caches decision', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const u = String(input);
      if (u.includes('/api/routes/valhalla/status')) {
        return new Response(JSON.stringify({ available: false, is_public_demo: false }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      throw new Error(`Unexpected call to ${u}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const r1 = await fetchValhallaRoutes([18.59, 73.74], [18.53, 73.87], 'pedestrian');
    const r2 = await fetchValhallaRoutes([18.60, 73.76], [18.53, 73.85], 'pedestrian');

    expect(r1).toEqual([]);
    expect(r2).toEqual([]);
    const postCalls = fetchMock.mock.calls.filter(([u]) => String(u).endsWith('/api/routes/valhalla'));
    const statusCalls = fetchMock.mock.calls.filter(([u]) => String(u).includes('/api/routes/valhalla/status'));
    expect(postCalls).toHaveLength(0);
    expect(statusCalls).toHaveLength(1);
  });

  it('calls POST /api/routes/valhalla when /api/routes/valhalla/status reports available: true', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const u = String(input);
      if (u.includes('/api/routes/valhalla/status')) {
        return new Response(JSON.stringify({ available: true, is_public_demo: false }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (u.endsWith('/api/routes/valhalla')) {
        return new Response(
          JSON.stringify({
            source: 'valhalla',
            routes: [
              {
                coordinates: [[18.59, 73.74], [18.53, 73.87]],
                distanceMeters: 2500,
                durationMinutes: 30,
                maneuvers: [],
                source: 'valhalla',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const routes = await fetchValhallaRoutes([18.59, 73.74], [18.53, 73.87], 'pedestrian');
    expect(routes).toHaveLength(1);
    expect(routes[0].source).toBe('valhalla');
  });
});
