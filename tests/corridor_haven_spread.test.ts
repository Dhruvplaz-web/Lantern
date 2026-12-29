import { describe, expect, it } from 'vitest';
import { sampleCorridorPoints, selectSpreadCorridorHavens } from '../src/services/corridorShelterEngine';
import type { SafeHaven } from '../src/types/routing';

function mkHaven(id: string, lat: number, lon: number, type: SafeHaven['type'] = 'hospital'): SafeHaven {
  return {
    id,
    name: id,
    type,
    coordinates: [lat, lon],
    address: 'Pune',
    timing: 'Hours unknown',
    hoursConfidence: 'unknown',
    contact: '',
    verifiedBy: 'OSM',
  };
}

describe('corridor safe-haven spreading', () => {
  const longRoute: [number, number][] = [
    [18.500, 73.860], // start
    [18.500, 73.900], // ~4.2 km
    [18.500, 73.940], // ~8.4 km
    [18.500, 73.980], // ~12.6 km
  ];

  it('samples evenly along a long route including start and end', () => {
    const pts = sampleCorridorPoints(longRoute, 6);
    expect(pts.length).toBeGreaterThanOrEqual(4);
    expect(pts[0]).toEqual(longRoute[0]);
    expect(pts[pts.length - 1]).toEqual(longRoute[longRoute.length - 1]);
  });

  it('spreads markers from start to end instead of piling all pins at origin', () => {
    const havens: SafeHaven[] = [];
    // 20 dense havens piled near origin A
    for (let i = 0; i < 20; i++) {
      havens.push(mkHaven(`start_${i}`, 18.500 + i * 0.0002, 73.860 + i * 0.0002, 'police'));
    }
    // 3 havens spread along middle and destination B
    havens.push(mkHaven('mid_1', 18.5005, 73.900, 'police'));
    havens.push(mkHaven('mid_2', 18.4995, 73.940, 'hospital'));
    havens.push(mkHaven('end_1', 18.5002, 73.979, 'police'));

    const picked = selectSpreadCorridorHavens(longRoute, havens, 12, 650, 350);
    const ids = picked.map(h => h.id);
    expect(ids).toContain('mid_1');
    expect(ids).toContain('mid_2');
    expect(ids).toContain('end_1');
    expect(picked.length).toBeLessThanOrEqual(12);
  });

  it('excludes havens far away from the corridor', () => {
    const havens = [
      mkHaven('near', 18.501, 73.900, 'police'),
      mkHaven('far', 18.550, 73.900, 'police'),
    ];
    const picked = selectSpreadCorridorHavens(longRoute, havens, 12, 650, 350);
    expect(picked.map(h => h.id)).toEqual(['near']);
  });
});
