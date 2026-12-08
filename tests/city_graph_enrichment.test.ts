import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { decodeCityGraph } from '../src/engine/cityGraph/format';
import { scoreEdges, radianceToLight } from '../src/engine/cityGraph/scoring';
import { planCityRoutes } from '../src/engine/cityGraph/planner';

// sample_enriched.lsg: the made-up sample map with sample night-light data (bright north of
// 18.5207, dark south of it), built-up area (buildings only in the north) and two extra
// streetlights on Shortcut Lane (see tests/fixtures/build_fixtures.py).
function load(name: string) {
  const b = readFileSync(`tests/fixtures/${name}`);
  return decodeCityGraph(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
}
const NIGHT = new Date('2026-12-09T23:00:00+05:30');
const edge = (g: ReturnType<typeof load>, name: string) => Array.from(g.edgeName).indexOf(g.header.names.indexOf(name));

describe('Satellite night light, built-up area, extra streetlights', () => {
  it('maps radiance to a 0-1 light level', () => {
    expect(radianceToLight(0)).toBe(0);
    expect(radianceToLight(1)).toBe(0);
    expect(radianceToLight(40)).toBeCloseTo(1, 5);
    expect(radianceToLight(500)).toBe(1);
  });

  it('a street the satellite sees as dark, in open country, scores lower at night', () => {
    const plain = load('sample_city.lsg');
    const rich = load('sample_enriched.lsg');
    const sp = scoreEdges(plain, 'pedestrian', NIGHT);
    const sr = scoreEdges(rich, 'pedestrian', NIGHT);
    const south = edge(rich, 'South Street');
    expect(sr.satelliteDark[south]).toBe(1);
    expect(sr.openCountry[south]).toBe(1);
    expect(sr.lighting[south]).toBeLessThan(sp.lighting[edge(plain, 'South Street')]);
    expect(sr.safety[south]).toBeLessThan(sp.safety[edge(plain, 'South Street')]);
    // Mapped lighting is never overridden by the satellite.
    expect(sr.lighting[edge(rich, 'Main Road')]).toBeCloseTo(0.95, 2);
    expect(sr.lighting[edge(rich, 'Shortcut Lane')]).toBeGreaterThan(0.7); // two lamps seen in photos
  });

  it('in daylight, open country matters much less', () => {
    const rich = load('sample_enriched.lsg');
    const day = scoreEdges(rich, 'pedestrian', new Date('2026-12-09T13:00:00+05:30'));
    const night = scoreEdges(rich, 'pedestrian', NIGHT);
    const south = edge(rich, 'South Street');
    expect(day.isolation[south]).toBeLessThan(night.isolation[south]);
  });

  it('explanations credit every data source used', () => {
    const r = planCityRoutes(load('sample_enriched.lsg'), [18.52, 73.85], [18.52, 73.8557], 'pedestrian', { departure: NIGHT });
    const note = r.safe.reasons[r.safe.reasons.length - 1];
    expect(note).toMatch(/OpenStreetMap/);
    expect(note).toMatch(/NASA night-light/);
    expect(note).toMatch(/built-up/);
    expect(note).toMatch(/Mapillary/);
    const plain = planCityRoutes(load('sample_city.lsg'), [18.52, 73.85], [18.52, 73.8557], 'pedestrian', { departure: NIGHT });
    expect(plain.safe.reasons[plain.safe.reasons.length - 1]).not.toMatch(/NASA/);
  });
});
