import { describe, it, expect, vi, afterEach } from 'vitest';
import { getOrchestratedRoutes, clearOrchestratorCache } from '../src/engine/routing/routeOrchestrator';
import { fetchMapplsRoutes } from '../src/services/mapplsRoutingService';

const CORRIDOR_A: [number, number][] = [
  [18.5913, 73.7389],
  [18.5750, 73.7680],
  [18.5550, 73.8100],
  [18.5289, 73.8744],
];

// Separate road ~1.5 km north at midpoint
const CORRIDOR_B: [number, number][] = [
  [18.5913, 73.7389],
  [18.5900, 73.7750],
  [18.5720, 73.8200],
  [18.5289, 73.8744],
];

describe('Item 4: reduce Mappls calls via conditional waypoints, pool cache, and AbortSignal cancellation', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    clearOrchestratorCache();
  });

  it('makes only 1 Mappls call when direct alternatives already return >= 2 distinct corridors, and reuses pool on beta changes', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const u = String(input);
      if (u.includes('/api/mappls/route')) {
        return new Response(
          JSON.stringify({
            source: 'mappls',
            routes: [
              { coordinates: CORRIDOR_A, distanceMeters: 17500, durationMinutes: 25, maneuvers: [], source: 'mappls' },
              { coordinates: CORRIDOR_B, distanceMeters: 19000, durationMinutes: 29, maneuvers: [], source: 'mappls' },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (u.includes('/api/safety/osm-context')) {
        return new Response(
          JSON.stringify({
            available: true,
            source: 'OpenStreetMap (cached)',
            ways: [
              { lit: 'no', highway: 'residential', coords: CORRIDOR_A },
              { lit: 'yes', highway: 'primary', coords: CORRIDOR_B },
            ],
            places: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    // 1. Direct already returns 2 distinct corridors -> 1 Mappls call (not 6!)
    const first = await getOrchestratedRoutes([18.5913, 73.7389], [18.5289, 73.8744], 'two_wheeler', [], new Date(), 'en', 0.1);
    const mapplsCountAfterFirst = fetchMock.mock.calls.filter(([u]) => String(u).includes('/api/mappls/route')).length;
    expect(mapplsCountAfterFirst).toBe(1);
    expect(first.balanced.durationMinutes).toBe(25);

    // 2. Slider (beta) change reuses raw pool cache -> 0 new Mappls calls and updates Balanced pick
    const second = await getOrchestratedRoutes([18.5913, 73.7389], [18.5289, 73.8744], 'two_wheeler', [], new Date(), 'en', 1.5);
    const mapplsCountAfterBeta = fetchMock.mock.calls.filter(([u]) => String(u).includes('/api/mappls/route')).length;
    expect(mapplsCountAfterBeta).toBe(1);
    expect(second.balanced.durationMinutes).toBe(29);
    expect(second.balanced.betaUsed).toBe(1.5);
  });

  it('caps waypoint probes to at most 2 (<= 3 Mappls calls total) when direct returns only 1 corridor', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const u = String(input);
      if (u.includes('/api/mappls/route')) {
        return new Response(
          JSON.stringify({
            source: 'mappls',
            routes: [
              { coordinates: CORRIDOR_A, distanceMeters: 17500, durationMinutes: 25, maneuvers: [], source: 'mappls' },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (u.includes('/api/safety/osm-context')) {
        return new Response(JSON.stringify({ available: false, ways: [], places: [] }), { status: 503 });
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    await getOrchestratedRoutes([18.5912, 73.7389], [18.5320, 73.8520], 'two_wheeler', [], new Date(), 'en', 0.8);
    const mapplsCalls = fetchMock.mock.calls.filter(([u]) => String(u).includes('/api/mappls/route')).length;
    expect(mapplsCalls).toBeLessThanOrEqual(3);
  });

  it('aborts pending Mappls searches via AbortSignal without issuing stale follow-up calls', async () => {
    const ac = new AbortController();
    let seenSignal: AbortSignal | undefined;
    const fetchMock = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      seenSignal = init?.signal as AbortSignal | undefined;
      return new Promise<Response>((_resolve, reject) => {
        seenSignal?.addEventListener('abort', () => {
          reject(new DOMException('Aborted', 'AbortError'));
        });
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const p = fetchMapplsRoutes([[18.59, 73.74], [18.53, 73.87]], 'driving', true, ac.signal);
    ac.abort();
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
    expect(seenSignal?.aborted).toBe(true);
  });
});
