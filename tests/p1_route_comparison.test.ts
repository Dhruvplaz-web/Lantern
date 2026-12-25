import { describe, it, expect } from 'vitest';
import {
  isSameCorridor,
  areRouteCoordinatesDistinct,
  resamplePolylineMeters,
} from '../src/engine/routing/routeHelpers';

// 2 km east-west road at Pune latitude (~18.52 N)
function makeEastWestRoad(latOffsetMeters = 0, pointCount = 10): [number, number][] {
  const baseLat = 18.52 + latOffsetMeters / 111320;
  const startLon = 73.85;
  const endLon = startLon + 2000 / (111320 * Math.cos((18.52 * Math.PI) / 180));
  const pts: [number, number][] = [];
  for (let i = 0; i < pointCount; i++) {
    const t = i / (pointCount - 1);
    pts.push([baseLat, startLon + (endLon - startLon) * t]);
  }
  return pts;
}

describe('P1: Route comparison (15m resample, point-to-segment <=20m, both directions >=95%)', () => {
  it('treats the same road with very different vertex spacing as the same road', () => {
    const sparse = makeEastWestRoad(0, 2); // only 2 endpoints, 2 km apart
    const dense = makeEastWestRoad(0, 200);
    expect(isSameCorridor(sparse, dense)).toBe(true);
    expect(isSameCorridor(dense, sparse)).toBe(true);
    expect(areRouteCoordinatesDistinct(sparse, dense)).toBe(false);
  });

  it('treats a parallel road 100 m away as different', () => {
    const roadA = makeEastWestRoad(0, 40);
    const roadB = makeEastWestRoad(100, 40);
    expect(isSameCorridor(roadA, roadB)).toBe(false);
    expect(areRouteCoordinatesDistinct(roadA, roadB)).toBe(true);
  });

  it('uses 20 m threshold (23 m parallel road is different, 15 m parallel road is same)', () => {
    const roadA = makeEastWestRoad(0, 40);
    const road15 = makeEastWestRoad(15, 40);
    const road23 = makeEastWestRoad(23, 40);
    expect(isSameCorridor(roadA, road15)).toBe(true);
    expect(isSameCorridor(roadA, road23)).toBe(false);
  });

  it('checks BOTH directions so a detour on the second route is never missed', () => {
    const straight = makeEastWestRoad(0, 50);
    // Second route takes a 150 m lateral detour over the middle 20% of its points
    const detoured = straight.map((pt, i) =>
      i >= 20 && i <= 30 ? ([pt[0] + 150 / 111320, pt[1]] as [number, number]) : pt
    );
    expect(isSameCorridor(straight, detoured)).toBe(false);
    expect(isSameCorridor(detoured, straight)).toBe(false);
  });

  it('resamplePolylineMeters places sample points roughly every 15 m', () => {
    const road = makeEastWestRoad(0, 2); // 2000 m
    const resampled = resamplePolylineMeters(road, 15);
    expect(resampled.length).toBeGreaterThanOrEqual(130);
    expect(resampled.length).toBeLessThanOrEqual(140);
  });
});
