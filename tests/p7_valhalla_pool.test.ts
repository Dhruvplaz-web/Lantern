import { describe, expect, it, vi, beforeEach } from 'vitest';
import { getOrchestratedRoutes } from '../src/engine/routing/routeOrchestrator';
import * as routeHelpers from '../src/engine/routing/routeHelpers';
import * as safetyScoring from '../src/engine/routing/safetyScoring';
import * as mapplsRouter from '../src/services/mapplsRoutingService';
import * as valhallaRouter from '../src/services/valhallaRoutingService';

const ORIGIN: [number, number] = [18.5204, 73.8567];
const DEST: [number, number] = [18.5450, 73.8600];

describe('P7 optional Valhalla pedestrian routes in P2 candidate pool', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    routeHelpers.clearOsrmRouteCache();
  });

  it('adds Valhalla pedestrian routes to the P2 candidate pool when backend returns them', async () => {
    vi.spyOn(mapplsRouter, 'fetchMapplsRoutes').mockResolvedValue([]);
    vi.spyOn(routeHelpers, 'findCorridorWaypoints').mockReturnValue([]);
    vi.spyOn(routeHelpers, 'fetchOsrmRoutes').mockResolvedValue([
      {
        coordinates: [ORIGIN, [18.532, 73.8567], DEST],
        distanceMeters: 2800,
        durationMinutes: 30,
        maneuvers: [],
        source: 'osrm',
      },
    ]);

    const valhallaSpy = vi.spyOn(valhallaRouter, 'fetchValhallaRoutes').mockResolvedValue([
      {
        coordinates: [ORIGIN, [18.532, 73.8620], DEST], // distinct corridor ~550m east
        distanceMeters: 3100,
        durationMinutes: 33,
        maneuvers: [],
        source: 'valhalla',
      },
    ]);

    vi.spyOn(safetyScoring, 'fetchOsmSafetyContext').mockResolvedValue({
      available: true,
      source: 'osm-overpass',
      fetchedAt: Date.now(),
      ways: [
        // Unlit/minimal ways along OSRM corridor
        {
          highway: 'unclassified',
          lit: 'no',
          coords: [ORIGIN, [18.532, 73.8567], DEST],
        },
        // Lit ways along Valhalla corridor
        {
          highway: 'primary',
          lit: 'yes',
          coords: [ORIGIN, [18.532, 73.8620], DEST],
        },
      ],
      places: [],
    });

    const result = await getOrchestratedRoutes(
      ORIGIN,
      DEST,
      'pedestrian',
      [],
      new Date('2026-12-25T22:00:00+05:30'),
      'en',
      0.75
    );

    expect(valhallaSpy).toHaveBeenCalledWith(ORIGIN, DEST, 'pedestrian');
    expect(result.fastest.engineSource).toBe('osrm');
    expect(result.safe.hasSafetyScore).toBe(true);
    expect(result.safe.engineSource).toBe('valhalla');
  });
});
