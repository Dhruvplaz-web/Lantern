import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { validateWaypointRoute } from '../src/engine/routing/routeHelpers';

describe('P3: Odd loops, out-and-back spurs, and faint unselected map drawing', () => {
  it('rejects a via-point route with a 100 m out-and-back spur (even when legs are 8 m apart)', () => {
    const baseLat = 18.52;
    const mLat = 111320;
    const mLon = 111320 * Math.cos((baseLat * Math.PI) / 180);
    const lon = (m: number) => 73.85 + m / mLon;
    const lat = (m: number) => baseLat + m / mLat;

    // 2000 m eastbound route with a 100 m north-and-back spur along parallel lanes 8 m apart
    // (total detour 208 m <= 1.30x, > 60 m between opposing legs, each cell visited twice)
    const withSpur = {
      distanceMeters: 2208,
      coordinates: [
        [lat(0), lon(0)],
        [lat(0), lon(1000)],
        [lat(100), lon(1000)],
        [lat(100), lon(1008)],
        [lat(0), lon(1008)],
        [lat(0), lon(2000)],
      ] as [number, number][],
    };

    expect(validateWaypointRoute(withSpur, { distanceMeters: 2000 })).toBe(false);
  });

  it('allows a clean route with a gentle 30 m bend around a plaza', () => {
    const baseLat = 18.52;
    const mLat = 111320;
    const mLon = 111320 * Math.cos((baseLat * Math.PI) / 180);
    const lon = (m: number) => 73.85 + m / mLon;
    const lat = (m: number) => baseLat + m / mLat;

    const clean = {
      distanceMeters: 2060,
      coordinates: [
        [lat(0), lon(0)],
        [lat(0), lon(950)],
        [lat(30), lon(1000)],
        [lat(0), lon(1050)],
        [lat(0), lon(2000)],
      ] as [number, number][],
    };
    expect(validateWaypointRoute(clean, { distanceMeters: 2000 })).toBe(true);
  });

  it('draws unselected alternative routes faint and underneath the active route', () => {
    const cockpit = fs.readFileSync('src/components/Map/MapCockpit.tsx', 'utf8');
    // Unselected polylines must use low opacity (<= 0.45) and sit behind active polylines
    expect(cockpit).toMatch(/altPolyline[\s\S]{0,300}opacity:\s*0\.[1-4]/);
    expect(cockpit).toContain('bringToBack');
    expect(cockpit).toContain('bringToFront');
  });
});
