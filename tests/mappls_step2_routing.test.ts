import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { getOrchestratedRoutes } from '../src/engine/routing/routeOrchestrator';

const mapplsFixture = JSON.parse(
  readFileSync(resolve(__dirname, 'fixtures/mappls_delhi_cp_igi.json'), 'utf-8')
);

const OSRM_MOCK_RESPONSE = {
  code: 'Ok',
  routes: [
    {
      distance: 19200,
      duration: 1480,
      geometry: {
        type: 'LineString',
        coordinates: [
          [77.2167, 28.6315],
          [77.2050, 28.6180],
          [77.1800, 28.5980],
          [77.1500, 28.5780],
          [77.1200, 28.5630],
          [77.1000, 28.5562]
        ]
      },
      legs: [
        {
          steps: [
            {
              name: 'Sansad Marg',
              distance: 5000,
              duration: 400,
              maneuver: { type: 'depart', location: [77.2167, 28.6315] }
            },
            {
              name: 'NH-48',
              distance: 14200,
              duration: 1080,
              maneuver: { type: 'arrive', location: [77.1000, 28.5562] }
            }
          ]
        }
      ]
    }
  ]
};

describe('Step 2: Mappls Routing Integration', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('uses Mappls as primary routing engine when /api/mappls/route returns 200 and keeps decoded geometry on Delhi CP -> IGI corridor', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/mappls/route')) {
        return new Response(JSON.stringify(mapplsFixture), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        });
      }
      if (url.includes('openstreetmap.de') || url.includes('project-osrm.org')) {
        return new Response(JSON.stringify(OSRM_MOCK_RESPONSE), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        });
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const origin: [number, number] = [28.6315, 77.2167]; // Delhi CP
    const dest: [number, number] = [28.5562, 77.1000];   // IGI Airport

    const result = await getOrchestratedRoutes(origin, dest, 'two_wheeler', []);

    // All three primary solvers must source geometry from Mappls when Mappls returns 200
    expect(result.safe.engineSource).toBe('mappls');
    expect(result.fastest.engineSource).toBe('mappls');
    expect(result.swiftSafe.engineSource).toBe('mappls');
    expect(result.safe.isOfflineSynthetic).toBe(false);
    expect(result.fastest.isOfflineSynthetic).toBe(false);

    // Every decoded coordinate must land cleanly on the Delhi CP -> IGI corridor (not flipped [lng, lat])
    expect(result.safe.coordinates.length).toBeGreaterThanOrEqual(8);
    for (const [lat, lng] of result.safe.coordinates) {
      expect(lat).toBeGreaterThanOrEqual(28.55);
      expect(lat).toBeLessThanOrEqual(28.64);
      expect(lng).toBeGreaterThanOrEqual(77.09);
      expect(lng).toBeLessThanOrEqual(77.22);
    }

    // Confirm /api/mappls/route was actually called
    const mapplsCalls = fetchMock.mock.calls.filter(([u]) => String(u).includes('/api/mappls/route'));
    expect(mapplsCalls.length).toBeGreaterThanOrEqual(1);
  });

  it('falls back cleanly to OSRM with zero Mappls claims when /api/mappls/route returns 503 or 429', async () => {
    for (const failStatus of [503, 429]) {
      const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/mappls/route')) {
          return new Response(JSON.stringify({ detail: 'MAPPLS_UNAVAILABLE' }), {
            status: failStatus,
            headers: { 'Content-Type': 'application/json' }
          });
        }
        if (url.includes('/nearest/')) {
          return new Response(
            JSON.stringify({ code: 'Ok', waypoints: [{ location: [77.185, 28.595] }] }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (url.includes('openstreetmap.de') || url.includes('project-osrm.org')) {
          return new Response(JSON.stringify(OSRM_MOCK_RESPONSE), {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
          });
        }
        return new Response('{}', { status: 404 });
      });
      vi.stubGlobal('fetch', fetchMock);

      // Slightly offset origin per status code so orchestrator cache doesn't reuse previous run
      const origin: [number, number] = failStatus === 503 ? [28.6311, 77.2161] : [28.6319, 77.2169];
      const dest: [number, number] = [28.5562, 77.1000];

      const result = await getOrchestratedRoutes(origin, dest, 'two_wheeler', []);

      expect(result.safe.engineSource).toBe('osrm');
      expect(result.fastest.engineSource).toBe('osrm');
      expect(result.swiftSafe.engineSource).toBe('osrm');
      expect(result.safe.isOfflineSynthetic).toBe(false);
      expect(result.fastest.isOfflineSynthetic).toBe(false);
      // Never claim mappls anywhere on fallback (Transit is hidden in P4)
      for (const route of [result.safe, result.fastest, result.swiftSafe, ...(result.transit ? [result.transit] : [])]) {
        expect(route.engineSource).not.toBe('mappls');
      }
    }
  });
});
