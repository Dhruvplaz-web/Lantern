import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { decodeCityGraph } from '../src/engine/cityGraph/format';
import { scoreEdges } from '../src/engine/cityGraph/scoring';
import { planCityRoutes } from '../src/engine/cityGraph/planner';

function load(name: string) {
  const b = readFileSync(`tests/fixtures/${name}`);
  return decodeCityGraph(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
}

const NIGHT = new Date('2026-12-09T23:00:00+05:30');
const edgeIdx = (g: ReturnType<typeof load>, name: string) =>
  Array.from(g.edgeName).indexOf(g.header.names.indexOf(name));

describe('G5: CityGraph Safety Data Rules (no VIIRS, GHSL, road-class prior, or pole-as-lamp)', () => {
  it('never alters lighting, lightingMapped, isolation, or safety from VIIRS, GHSL, or unverified lamp poles', () => {
    const plain = load('sample_city.lsg');
    const rich = load('sample_enriched.lsg');
    const sp = scoreEdges(plain, 'pedestrian', NIGHT);
    const sr = scoreEdges(rich, 'pedestrian', NIGHT);

    // South Street has NO explicit LIT_YES/LIT_NO tag; VIIRS=dark and GHSL=open must NOT alter scores.
    const southPlain = edgeIdx(plain, 'South Street');
    const southRich = edgeIdx(rich, 'South Street');
    expect(sr.satelliteDark[southRich]).toBe(0);
    expect(sr.openCountry[southRich]).toBe(0);
    expect(sr.lightingMapped[southRich]).toBe(0);
    expect(Number.isNaN(sr.lighting[southRich])).toBe(true);
    expect(sr.isolation[southRich]).toBeCloseTo(sp.isolation[southPlain], 5);
    expect(sr.safety[southRich]).toBeCloseTo(sp.safety[southPlain], 5);

    // Shortcut Lane has lit=no in OSM and 2 Mapillary poles in sample_enriched.lsg.
    // A detected pole does NOT prove the lamp works and must NEVER override lit=no.
    const lanePlain = edgeIdx(plain, 'Shortcut Lane');
    const laneRich = edgeIdx(rich, 'Shortcut Lane');
    expect(sr.lighting[laneRich]).toBeCloseTo(sp.lighting[lanePlain], 5);
    expect(sr.lighting[laneRich]).toBeCloseTo(0.1, 5);
  });

  it('keeps unmapped road lighting unknown rather than guessing from road class', () => {
    const plain = load('sample_city.lsg');
    const s = scoreEdges(plain, 'pedestrian', NIGHT);
    const link = edgeIdx(plain, 'Link Street');
    expect(s.lightingMapped[link]).toBe(0);
    expect(Number.isNaN(s.lighting[link])).toBe(true);
  });

  it('marks routes with <50% mapped lit length as Safety unknown (no Safest rating)', () => {
    const rich = load('sample_enriched.lsg');
    // Route from node 1 (18.52, 73.85) to node 4 (18.5214, 73.85) uses Link Street (0% lit-tagged).
    const r = planCityRoutes(rich, [18.52, 73.85], [18.5214, 73.85], 'pedestrian', { departure: NIGHT });
    expect(r.fastest.hasSafetyScore).toBe(false);
    expect(r.fastest.safetyScore).toBe(0);
    expect(r.safe.noSafetySelection).toBe(true);
    expect(r.fastest.scoreUnavailableReason).toMatch(/Safety unknown/i);
  });
});
