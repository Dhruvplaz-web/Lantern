import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  calculateBearing,
  parseOsrmSteps,
  fetchOsrmRoutes,
} from '../src/engine/routing/routeHelpers';
import {
  getOrchestratedRoutes,
  buildOrchestratorCacheKey,
  clearOrchestratorCache,
} from '../src/engine/routing/routeOrchestrator';
import { DynamicEvent } from '../src/types/routing';

describe('Batch 4A — Routing correctness (bearing, all-leg steps, fallback distance, cache, foot profile)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    clearOrchestratorCache();
  });

  it('calculateBearing returns ~0 (N), ~90 (E), ~180 (S), ~270 (W) near Pune within 1 degree', () => {
    const p0: [number, number] = [18.5204, 73.8567];
    const north: [number, number] = [18.6204, 73.8567];
    const east: [number, number] = [18.5204, 73.9567];
    const south: [number, number] = [18.4204, 73.8567];
    const west: [number, number] = [18.5204, 73.7567];

    const bN = calculateBearing(p0, north);
    expect(Math.min(bN, 360 - bN)).toBeLessThan(1);

    const bE = calculateBearing(p0, east);
    expect(Math.abs(bE - 90)).toBeLessThan(1);

    const bS = calculateBearing(p0, south);
    expect(Math.abs(bS - 180)).toBeLessThan(1);

    const bW = calculateBearing(p0, west);
    expect(Math.abs(bW - 270)).toBeLessThan(1);
  });

  it('parseOsrmSteps parses steps from all legs with exactly one arrive at the end', () => {
    const multiLegRoute = {
      legs: [
        {
          steps: [
            { name: 'FC Road', distance: 400, duration: 50, maneuver: { type: 'depart', location: [73.841, 18.522] } },
            { name: 'JM Road', distance: 600, duration: 70, maneuver: { type: 'turn', modifier: 'left', location: [73.845, 18.525] } },
            { name: 'JM Road', distance: 0, duration: 0, maneuver: { type: 'arrive', location: [73.848, 18.528] } },
          ],
        },
        {
          steps: [
            { name: 'JM Road', distance: 0, duration: 0, maneuver: { type: 'depart', location: [73.848, 18.528] } },
            { name: 'SB Road', distance: 800, duration: 90, maneuver: { type: 'turn', modifier: 'right', location: [73.832, 18.531] } },
            { name: 'SB Road', distance: 0, duration: 0, maneuver: { type: 'arrive', location: [73.828, 18.536] } },
          ],
        },
      ],
    };

    const maneuvers = parseOsrmSteps(multiLegRoute);
    expect(maneuvers.map(m => m.roadName)).toEqual(['FC Road', 'JM Road', 'SB Road', 'SB Road']);
    expect(maneuvers.filter(m => m.type === 'arrive')).toHaveLength(1);
    expect(maneuvers[maneuvers.length - 1].type).toBe('arrive');
  });

  it('rejects instead of drawing a straight line when network fails, and getDistanceMeters computes ~25 km accurately', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Network offline')));

    // Pune (~18.5204, 73.8567) to ~25km north (18.745, 73.8567)
    const origin: [number, number] = [18.5204, 73.8567];
    const dest: [number, number] = [18.745, 73.8567];
    // Updated for P4: when all routers fail, orchestrator rejects with an error instead of returning a straight line
    await expect(getOrchestratedRoutes(origin, dest, 'pedestrian', [])).rejects.toThrow(/routing provider|retry/i);

    const { getDistanceMeters } = await import('../src/engine/routing/routeHelpers');
    const d = getDistanceMeters(origin, dest);
    expect(d).toBeGreaterThan(20000);
    expect(d).toBeLessThan(30000);
  });

  it('produces distinct cache keys for same-length event sets with different IDs', () => {
    const origin: [number, number] = [18.5204, 73.8567];
    const dest: [number, number] = [18.56, 73.8];

    const evA: DynamicEvent[] = [{
      id: 'ev_alpha',
      title: 'Outage A',
      description: 'Test',
      type: 'streetlight_outage',
      coordinates: [18.54, 73.82],
      affectedEdgeIds: [],
      severity: 0.8,
      timestamp: 1000,
      active: true,
    }];
    const evB: DynamicEvent[] = [{
      id: 'ev_beta',
      title: 'Outage B',
      description: 'Test',
      type: 'streetlight_outage',
      coordinates: [18.54, 73.82],
      affectedEdgeIds: [],
      severity: 0.8,
      timestamp: 1000,
      active: true,
    }];

    const k1 = buildOrchestratorCacheKey(origin, dest, 'pedestrian', evA);
    const k2 = buildOrchestratorCacheKey(origin, dest, 'pedestrian', evB);
    expect(k1).not.toBe(k2);
  });

  it('returns cloned cached results so caller mutations do not corrupt subsequent calls', async () => {
    const fakeOsrm = {
      routes: [
        {
          distance: 3200,
          duration: 1800,
          geometry: {
            type: 'LineString',
            coordinates: [
              [73.8567, 18.5204],
              [73.845, 18.53],
              [73.8288, 18.5308],
            ],
          },
          legs: [
            {
              steps: [
                { name: 'Main Rd', distance: 3200, duration: 1800, maneuver: { type: 'depart', location: [73.8567, 18.5204] } },
                { name: 'End Rd', distance: 0, duration: 0, maneuver: { type: 'arrive', location: [73.8288, 18.5308] } },
              ],
            },
          ],
        },
      ],
    };

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.includes('/api/mappls/')) {
          return new Response('{}', { status: 503 });
        }
        return new Response(JSON.stringify(fakeOsrm), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      })
    );

    const origin: [number, number] = [18.5204, 73.8567];
    const dest: [number, number] = [18.5308, 73.8288];

    const first = await getOrchestratedRoutes(origin, dest, 'four_wheeler', []);
    const originalScore = first.safe.safetyScore;
    first.safe.safetyScore = 1; // mutate caller copy

    const second = await getOrchestratedRoutes(origin, dest, 'four_wheeler', []);
    expect(second.safe.safetyScore).toBe(originalScore);
  });

  it('foot profile never requests router.project-osrm.org', async () => {
    const requestedUrls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        requestedUrls.push(String(input));
        return new Response('{}', { status: 503 });
      })
    );

    await fetchOsrmRoutes(
      [
        [18.5204, 73.8567],
        [18.5308, 73.8288],
      ],
      'foot',
      true
    );

    expect(requestedUrls.some(u => u.includes('routing.openstreetmap.de/routed-foot'))).toBe(true);
    expect(requestedUrls.some(u => u.includes('router.project-osrm.org'))).toBe(false);
  });
});
