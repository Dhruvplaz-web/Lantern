import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { decodeCityGraph } from '../src/engine/cityGraph/format';
import { scoreEdges, radianceToLight } from '../src/engine/cityGraph/scoring';
import { planCityRoutes } from '../src/engine/cityGraph/planner';

// Updated under G5 Safety Data Rules (improve/v2):
// Previously asserted that VIIRS satellite night light, GHSL built-up data, and unverified
// Mapillary lamp poles altered safety scores. Per Safety Data Rules, unknown lighting must
// stay unknown, satellite night light and built-up rasters never enter safety ratings, and
// detected poles never prove a working lamp.
function load(name: string) {
  const b = readFileSync(`tests/fixtures/${name}`);
  return decodeCityGraph(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
}
const NIGHT = new Date('2026-12-09T23:00:00+05:30');
const edge = (g: ReturnType<typeof load>, name: string) => Array.from(g.edgeName).indexOf(g.header.names.indexOf(name));

describe('Satellite night light, built-up area, extra streetlights (Safety Data Rules)', () => {
  it('keeps radianceToLight helper pure and bounded', () => {
    expect(radianceToLight(0)).toBe(0);
    expect(radianceToLight(1)).toBe(0);
    expect(radianceToLight(40)).toBeCloseTo(1, 5);
    expect(radianceToLight(500)).toBe(1);
  });

  it('does NOT let satellite night light, built-up area, or unverified lamp poles alter safety ratings', () => {
    const plain = load('sample_city.lsg');
    const rich = load('sample_enriched.lsg');
    const sp = scoreEdges(plain, 'pedestrian', NIGHT);
    const sr = scoreEdges(rich, 'pedestrian', NIGHT);
    const south = edge(rich, 'South Street');
    const southPlain = edge(plain, 'South Street');
    expect(sr.satelliteDark[south]).toBe(0);
    expect(sr.openCountry[south]).toBe(0);
    expect(sr.lightingMapped[south]).toBe(0);
    expect(Number.isNaN(sr.lighting[south])).toBe(true);
    expect(sr.safety[south]).toBeCloseTo(sp.safety[southPlain], 5);
    // Mapped lighting is never overridden by satellite or poles.
    expect(sr.lighting[edge(rich, 'Main Road')]).toBeCloseTo(0.95, 2);
    expect(sr.lighting[edge(rich, 'Shortcut Lane')]).toBeCloseTo(0.1, 2);
  });

  it('does not claim NASA night-light, GHSL built-up, or Mapillary as rating inputs', () => {
    const r = planCityRoutes(load('sample_enriched.lsg'), [18.52, 73.85], [18.52, 73.8557], 'pedestrian', { departure: NIGHT });
    const note = r.safe.reasons[r.safe.reasons.length - 1];
    expect(note).toMatch(/OpenStreetMap/);
    expect(note).not.toMatch(/NASA night-light/);
    expect(note).not.toMatch(/built-up/);
    expect(note).not.toMatch(/Mapillary/);
  });
});
