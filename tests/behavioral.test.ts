import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

import * as shelterService from '../src/services/liveShelterService';
import { resetOverpassClientForTests } from '../src/services/overpassClient';
import { searchPuneLocations, isWithinIndia } from '../src/services/geocodingService';
import { getOrchestratedRoutes } from '../src/engine/routing/routeOrchestrator';
import { calculateSafestRoute } from '../src/engine/routing/safestRouteEngine';
import { calculateSwiftSafeRoute } from '../src/engine/routing/swiftSafeRouteEngine';
import { calculateFastestRoute } from '../src/engine/routing/fastestRouteEngine';
import { resolveOsrmMode } from '../src/engine/routing/routeHelpers';
import { getNasaNightRadianceLux } from '../src/services/nasaBlackMarbleService';

const fixturesDir = path.resolve(__dirname, 'fixtures');
const osrmFixture = JSON.parse(fs.readFileSync(path.join(fixturesDir, 'osrm_delhi_cp_igi.json'), 'utf8'));
const overpassFixture = JSON.parse(fs.readFileSync(path.join(fixturesDir, 'overpass_jaipur_pois.json'), 'utf8'));
const photonFixture = JSON.parse(fs.readFileSync(path.join(fixturesDir, 'photon_lal_qila.json'), 'utf8'));

const memStore = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => (memStore.has(k) ? memStore.get(k)! : null),
  setItem: (k: string, v: string) => memStore.set(k, String(v)),
  removeItem: (k: string) => memStore.delete(k),
  clear: () => memStore.clear()
};

describe('SurakshitPath Behavioral Test Suite (Real Modules + Recorded Fixtures)', () => {
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    memStore.clear();
  });

  afterEach(() => {
    globalThis.fetch = origFetch;
  });

  it('F-01: no synthetic havens exist outside Pune when Overpass fails & OSM hoursConfidence is honest', async () => {
    expect((shelterService as any).generateLocalEmergencyHavens).toBeUndefined();

    globalThis.fetch = async () => new Response('Overpass Busy', { status: 502 });
    expect(shelterService.getKnownSafeHavensSync([23.0277, 72.5074])).toHaveLength(0);
    expect(await shelterService.fetchLiveSafeHavens([23.0277, 72.5074], 6500)).toHaveLength(0);

    // The failure above correctly puts the shared Overpass client into back-off; start fresh for the next case.
    resetOverpassClientForTests();
    globalThis.fetch = async (url) => {
      if (String(url).includes('overpass')) {
        return new Response(JSON.stringify(overpassFixture), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response('{}', { status: 503 });
    };
    const jaipur = await shelterService.fetchLiveSafeHavens([26.9124, 75.7873], 6500);
    expect(jaipur.find((h) => h.id === 'osm_9101')?.hoursConfidence).toBe('likely');
    expect(jaipur.find((h) => h.id === 'osm_9102')?.hoursConfidence).toBe('verified_24_7');
    expect(jaipur.find((h) => h.id === 'osm_9103')?.hoursConfidence).toBe('unknown');
  });

  it('F-06: India bbox filters out Lahore Pakistan from Lal Qila Dilli and rejects out-of-India or >3000km routes', async () => {
    const urls: string[] = [];
    globalThis.fetch = async (url) => {
      urls.push(String(url));
      return new Response(JSON.stringify(photonFixture), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
    const results = await searchPuneLocations('Lal Qila Dilli', 'all');
    expect(urls.some((u) => u.includes('bbox=68,6.5,97.5,37.5'))).toBe(true);
    expect(results.length).toBeGreaterThan(0);
    for (const r of results) {
      expect(isWithinIndia(r.coordinates)).toBe(true);
      expect(r.subtitle.toLowerCase()).not.toContain('lahore');
    }

    await expect(getOrchestratedRoutes([51.508, -0.1281], [51.5055, -0.0754], 'four_wheeler', [])).rejects.toThrow(/India bounds/i);
    await expect(getOrchestratedRoutes([37.0, 74.0], [7.0, 96.0], 'four_wheeler', [])).rejects.toThrow(/3000/i);
  });

  it('F-02/F-15 (updated for P4): offline routing rejects instead of drawing a straight line; offline builder stays flagged', async () => {
    globalThis.fetch = async () => {
      throw new TypeError('Offline');
    };
    // P4: when all routers fail, orchestrator rejects with an error instead of returning a straight line
    await expect(getOrchestratedRoutes([22.5839, 88.3426], [22.5865, 88.3525], 'four_wheeler', [])).rejects.toThrow();

    const synthetic = calculateSafestRoute([[22.5839, 88.3426], [22.5865, 88.3525]], 1000, 'four_wheeler', [], undefined, undefined, 'offline_fallback', true);
    expect(synthetic.isOfflineSynthetic).toBe(true);
    expect(synthetic.engineSource).toBe('offline_fallback');
    expect(synthetic.tagline.toLowerCase()).not.toContain('road-aligned');
    expect(synthetic.isIdenticalToOtherRoutes).toBeUndefined();
    expect(synthetic.divergentDistanceMeters).toBeUndefined();
    expect(synthetic.divergenceSummary).toBeUndefined();
  });

  it('F-07: identical geometry yields identical scores across all 3 solvers & motorized modes share driving profile', async () => {
    expect(resolveOsrmMode('two_wheeler')).toBe('driving');
    expect(resolveOsrmMode('four_wheeler')).toBe('driving');
    expect(resolveOsrmMode('pedestrian')).toBe('foot');

    const coords: [number, number][] = [
      [12.9352, 77.6245],
      [12.9300, 77.6500],
      [12.9255, 77.6762]
    ];
    const s = calculateSafestRoute(coords, 7333, 'four_wheeler', [], 14);
    const sw = calculateSwiftSafeRoute(coords, 7333, 'four_wheeler', [], 14);
    const f = calculateFastestRoute(coords, 7333, 'four_wheeler', [], 14);
    expect(s.safetyScore).toBe(f.safetyScore);
    expect(s.safetyScore).toBe(sw.safetyScore);
    expect(s.factors).toEqual(f.factors);
  });

  it('F-08: NASA helper explicitly disclaims street-level sampling and states ~500m resolution limit', () => {
    const res = getNasaNightRadianceLux(23.0277, 72.5074);
    expect(res.source).toBe('unavailable_macro_only');
    expect(res.isStreetLevel).toBe(false);
    expect(res.radianceLux).toBeNull();
    expect(res.resolutionNote).toMatch(/500m/i);
  });

  it('F-11: recorded OSRM fixture run caps network calls to <= 6 per search', async () => {
    let osrmHits = 0;
    globalThis.fetch = async (url) => {
      if (String(url).includes('openstreetmap.de') || String(url).includes('project-osrm.org')) {
        osrmHits++;
        return new Response(JSON.stringify(osrmFixture), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response('{}', { status: 404 });
    };
    const res = await getOrchestratedRoutes([28.6315, 77.2167], [28.5562, 77.1000], 'four_wheeler', []);
    expect(osrmHits).toBeLessThanOrEqual(6);
    expect(res.safe.isOfflineSynthetic).toBe(false);
    expect(res.fastest.durationMinutes).toBeLessThanOrEqual(res.safe.durationMinutes + 2);
  });
});
