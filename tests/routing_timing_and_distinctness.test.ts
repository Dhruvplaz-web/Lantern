import { describe, it, expect } from 'vitest';
import { normalizeProviderDurationMinutes, disambiguateRouteLabel } from '../src/engine/routing/routeHelpers';
import type { RouteManeuver } from '../src/types/routing';

function m(roadName: string, distanceMeters: number): RouteManeuver {
  return {
    id: roadName,
    type: 'continue',
    instruction: `Continue on ${roadName}`,
    roadName,
    coordinates: [18.52, 73.85],
    distanceMeters,
    durationSeconds: 60,
    safetyScore: 0,
    lightingLux: 0,
    isRecommended: false,
  };
}

describe('Routing timing realism & distinct alternative labels', () => {
  it('floors impossibly fast city speeds while preserving slower real provider ETAs', () => {
    // OSRM Wakad -> Shivajinagar fantasy speed: 12.76 km in 13 min (59 km/h) -> floored to max realistic speed
    expect(normalizeProviderDurationMinutes(12764, 13, 'two_wheeler')).toBe(16);
    expect(normalizeProviderDurationMinutes(12764, 13, 'four_wheeler')).toBe(17);
    // Real expressway ETA (~42 km/h) and slower traffic/ghat ETAs are NEVER altered
    expect(normalizeProviderDurationMinutes(17500, 25, 'four_wheeler')).toBe(25);
    expect(normalizeProviderDurationMinutes(12764, 48, 'four_wheeler')).toBe(48);
    // Walking speed capped at realistic 6.0 km/h max
    expect(normalizeProviderDurationMinutes(3847, 25, 'pedestrian')).toBe(38);
    expect(normalizeProviderDurationMinutes(3847, 51, 'pedestrian')).toBe(51);
  });

  it('disambiguates identical "via A & B" labels using the longest divergent road name', () => {
    const ref = [m('Hinjawadi Phase 1 Road', 800), m('Hinjawadi Road', 1200)];
    const alt = [m('Hinjawadi Phase 1 Road', 700), m('Wakad Bypass Road', 1500), m('Hinjawadi Road', 400)];
    const taken = new Set(['via hinjawadi phase 1 road & hinjawadi road']);
    expect(
      disambiguateRouteLabel('via Hinjawadi Phase 1 Road & Hinjawadi Road', alt, taken, ref)
    ).toBe('via Wakad Bypass Road');
  });

  it('keeps original label when already unique and falls back to "(alt corridor)" when all road names overlap', () => {
    const taken = new Set(['via main road']);
    expect(disambiguateRouteLabel('via Baner Road', [], taken, [])).toBe('via Baner Road');
    expect(
      disambiguateRouteLabel('via Main Road', [m('Main Road', 500)], taken, [m('Main Road', 500)])
    ).toBe('via Main Road (alt corridor)');
  });
});
