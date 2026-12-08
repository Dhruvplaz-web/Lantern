import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  findCorridorWaypoint,
  validateWaypointRoute,
  getDistanceMeters,
} from '../src/engine/routing/routeHelpers';
import {
  getOrchestratedRoutes,
  clearOrchestratorCache,
} from '../src/engine/routing/routeOrchestrator';

describe('Batch 4B — Real alternatives, no invented waypoints, honest same-corridor flag', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    clearOrchestratorCache();
  });

  it('findCorridorWaypoint returns null (not an invented lateral point) when no haven/landmark qualifies', () => {
    // Micro trip (<120m)
    expect(findCorridorWaypoint([18.5204, 73.8567], [18.5207, 73.8569], 'safe_haven')).toBeNull();
    // Remote coords with no verified haven or landmark in corridor
    expect(findCorridorWaypoint([23.0, 78.0], [23.02, 78.02], 'safe_haven')).toBeNull();
    expect(findCorridorWaypoint([23.0, 78.0], [23.02, 78.02], 'necessity')).toBeNull();
    expect(findCorridorWaypoint([23.0, 78.0], [23.02, 78.02], 'transit')).toBeNull();
  });

  it('validateWaypointRoute rejects U-turn inside 60m, rejects distance > 1.30x direct, and accepts smooth route', () => {
    const smooth = {
      distanceMeters: 1200,
      coordinates: [
        [18.5204, 73.8567],
        [18.5234, 73.8567],
        [18.5264, 73.8567],
        [18.5294, 73.8567],
      ] as [number, number][],
    };
    expect(validateWaypointRoute(smooth, { distanceMeters: 1000 })).toBe(true);

    // Distance > 1.30x direct (1350 > 1300)
    expect(validateWaypointRoute({ ...smooth, distanceMeters: 1350 }, { distanceMeters: 1000 })).toBe(false);

    // 180-degree reversal within 60m (~22m forward, then ~22m straight back)
    const uturn = {
      distanceMeters: 1100,
      coordinates: [
        [18.5204, 73.8567],
        [18.5206, 73.8567],
        [18.5204, 73.8567],
        [18.5250, 73.8567],
      ] as [number, number][],
    };
    expect(validateWaypointRoute(uturn, { distanceMeters: 1000 })).toBe(false);
  });

  it('selects Fastest (lowest duration), Safe (highest safety <= 1.30x), Balanced (best remaining) from 3 alternatives', async () => {
    // Coords in remote region where findCorridorWaypoint returns null so only the 3 direct alternatives are evaluated
    const origin: [number, number] = [23.0, 78.0];
    const dest: [number, number] = [23.03, 78.03];

    const altFast = {
      distance: 3500,
      duration: 600, // 10 min (fastest)
      geometry: {
        type: 'LineString',
        coordinates: [
          [78.0, 23.0],
          [78.015, 23.015],
          [78.03, 23.03],
        ],
      },
      legs: [{ steps: [{ name: 'Short Alley', distance: 3500, duration: 600, maneuver: { type: 'depart', location: [78.0, 23.0] } }] }],
    };

    const altSafe = {
      distance: 4200, // 1.20x <= 1.30x
      duration: 900, // 15 min
      geometry: {
        type: 'LineString',
        coordinates: [
          [78.0, 23.0],
          [78.0, 23.03],
          [78.03, 23.03],
        ],
      },
      // Main arterial road names boost lighting/activity in evaluateCorridorFactors
      legs: [{ steps: [{ name: 'FC Road Main Highway', distance: 4200, duration: 900, maneuver: { type: 'depart', location: [78.0, 23.0] } }] }],
    };

    const altMid = {
      distance: 3900,
      duration: 720, // 12 min
      geometry: {
        type: 'LineString',
        coordinates: [
          [78.0, 23.0],
          [78.03, 23.0],
          [78.03, 23.03],
        ],
      },
      legs: [{ steps: [{ name: 'Baner Road', distance: 3900, duration: 720, maneuver: { type: 'depart', location: [78.0, 23.0] } }] }],
    };

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.includes('/api/mappls/')) return new Response('{}', { status: 503 });
        return new Response(JSON.stringify({ routes: [altFast, altSafe, altMid] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      })
    );

    const routes = await getOrchestratedRoutes(origin, dest, 'four_wheeler', []);
    expect(routes.fastest.distanceMeters).toBe(3500);
    expect(routes.safe.safetyScore).toBeGreaterThanOrEqual(routes.fastest.safetyScore);
    expect(routes.safe.distanceMeters).toBeLessThanOrEqual(routes.fastest.distanceMeters * 1.30);
    expect(routes.fastest.alternativesFound).toBeGreaterThanOrEqual(2);
    expect(routes.safe.sameCorridorAsFastest).toBe(routes.safe.distanceMeters === routes.fastest.distanceMeters);
  });

  it('marks sameCorridorAsFastest=true and alternativesFound=1 when only a single corridor exists', async () => {
    const origin: [number, number] = [23.0, 78.0];
    const dest: [number, number] = [23.02, 78.02];

    const onlyRoute = {
      distance: 2800,
      duration: 500,
      geometry: {
        type: 'LineString',
        coordinates: [
          [78.0, 23.0],
          [78.01, 23.01],
          [78.02, 23.02],
        ],
      },
      legs: [{ steps: [{ name: 'Single Bridge Rd', distance: 2800, duration: 500, maneuver: { type: 'depart', location: [78.0, 23.0] } }] }],
    };

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.includes('/api/mappls/')) return new Response('{}', { status: 503 });
        return new Response(JSON.stringify({ routes: [onlyRoute] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      })
    );

    const routes = await getOrchestratedRoutes(origin, dest, 'four_wheeler', []);
    expect(routes.safe.sameCorridorAsFastest).toBe(true);
    expect(routes.balanced.sameCorridorAsFastest).toBe(true);
    expect(routes.safe.alternativesFound).toBe(1);
    expect(routes.fastest.alternativesFound).toBe(1);
  });

  it('produces exact 2-point [origin, dest] fallback routes with real haversine distance when network fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Offline')));

    const origin: [number, number] = [23.0, 78.0];
    const dest: [number, number] = [23.05, 78.05];
    const expectedDist = Math.round(getDistanceMeters(origin, dest));

    const routes = await getOrchestratedRoutes(origin, dest, 'pedestrian', []);
    for (const r of [routes.safe, routes.balanced, routes.fastest]) {
      expect(r.coordinates).toEqual([origin, dest]);
      expect(r.isOfflineSynthetic).toBe(true);
      expect(r.engineSource).toBe('offline_fallback');
      expect(Math.abs(r.distanceMeters - expectedDist)).toBeLessThanOrEqual(5);
    }
  });
});
