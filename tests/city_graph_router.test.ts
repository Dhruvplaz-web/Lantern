import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { decodeCityGraph, containsPoint, CityGraphFormatError } from '../src/engine/cityGraph/format';
import { scoreEdges, hourOfWeekIST, darkness } from '../src/engine/cityGraph/scoring';
import { planCityRoutes, CityRouteError } from '../src/engine/cityGraph/planner';
import type { DynamicEvent } from '../src/types/routing';

// Made-up sample map (tests/fixtures/sample_city.osm): from A to B there is a short unlit
// footway ("Shortcut Lane"), a 1.5× longer lit "Main Road" with shops, a 24/7 pharmacy and a
// police station, and a route through an underpass ("Old Underpass").
function load() {
  const buf = readFileSync('tests/fixtures/sample_city.lsg');
  return decodeCityGraph(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer);
}
const A: [number, number] = [18.52, 73.85];
const B: [number, number] = [18.52, 73.8557];
const NIGHT = new Date('2026-12-09T23:00:00+05:30'); // Wednesday 11 pm IST
const AFTERNOON = new Date('2026-12-09T13:00:00+05:30');

function roadNames(route: { segments: { name: string }[] }) {
  return route.segments.map(s => s.name);
}

describe('City road file', () => {
  it('decodes the sample file', () => {
    const g = load();
    expect(g.header.nodes).toBe(6);
    expect(g.header.edges).toBe(7);
    expect(g.header.names).toContain('Main Road');
    expect(g.header.attribution).toContain('OpenStreetMap');
    expect(containsPoint(g, A)).toBe(true);
    expect(containsPoint(g, [19.0, 72.8])).toBe(false);
    // Every edge is listed twice in the adjacency.
    expect(g.adjOff[g.header.nodes]).toBe(2 * g.header.edges);
  });

  it('rejects files that are not road files', () => {
    expect(() => decodeCityGraph(new TextEncoder().encode('hello world').buffer as ArrayBuffer)).toThrow(CityGraphFormatError);
  });
});

describe('Time of day', () => {
  it('uses India time and knows night from day', () => {
    expect(hourOfWeekIST(new Date('2026-12-07T00:30:00+05:30'))).toBe(0); // Monday 00:30
    expect(hourOfWeekIST(NIGHT)).toBe(2 * 24 + 23);
    expect(darkness(23)).toBe(1);
    expect(darkness(13)).toBe(0);
    expect(darkness(18)).toBe(0.5);
  });

  it('counts only places open at the time of travel', () => {
    const g = load();
    const main = g.header.names.indexOf('Main Road');
    const edge = Array.from(g.edgeName).indexOf(main);
    const at10pm = scoreEdges(g, 'pedestrian', new Date('2026-12-09T22:00:00+05:30'));
    const at11pm = scoreEdges(g, 'pedestrian', NIGHT);
    const at3am = scoreEdges(g, 'pedestrian', new Date('2026-12-10T03:00:00+05:30'));
    // 10 pm: diner, shop, pharmacy, police. 11 pm: shop closed (07-23). 3 am: pharmacy + police.
    expect(at10pm.openPlaces[edge]).toBeCloseTo(3.8, 1);
    expect(at11pm.openPlaces[edge]).toBeCloseTo(2.8, 1);
    expect(at3am.openPlaces[edge]).toBeCloseTo(1.8, 1);
  });
});

describe('Night routing on foot', () => {
  it('fastest takes the unlit shortcut, safest takes the lit main road', () => {
    const g = load();
    const r = planCityRoutes(g, A, B, 'pedestrian', { departure: NIGHT });
    expect(roadNames(r.fastest)).toEqual(['Shortcut Lane']);
    expect(roadNames(r.safe)).toContain('Main Road');
    expect(r.safe.safetyScore).toBeGreaterThan(r.fastest.safetyScore + 15);
    expect(r.safe.durationMinutes).toBeLessThanOrEqual(Math.ceil(r.fastest.durationMinutes * 1.6));
    expect(r.safe.isRecommendedNightRoute).toBe(true);
    expect(r.safe.reasons.join(' ')).toMatch(/avoids .* likely-dark road/);
    expect(r.fastest.warningNotice).toMatch(/unlit or probably dark/);
    expect(r.safe.engineSource).toBe('lantern_city_graph');
    // Route starts and ends where the person is.
    expect(r.safe.coordinates[0][1]).toBeCloseTo(A[1], 4);
    expect(r.safe.coordinates[r.safe.coordinates.length - 1][1]).toBeCloseTo(B[1], 4);
  });

  it('never routes through the underpass when a lit road exists', () => {
    const g = load();
    const r = planCityRoutes(g, A, B, 'pedestrian', { departure: NIGHT });
    for (const route of [r.fastest, r.safe, r.balanced]) expect(roadNames(route)).not.toContain('Old Underpass');
  });

  it('balanced keeps within 1.25× of the fastest time and says when it equals the fastest', () => {
    const g = load();
    const r = planCityRoutes(g, A, B, 'pedestrian', { departure: NIGHT });
    expect(r.balanced.durationMinutes).toBeLessThanOrEqual(Math.ceil(r.fastest.durationMinutes * 1.25));
    if (r.balanced.isIdenticalToOtherRoutes) expect(r.balanced.sameRouteReason).toBeTruthy();
    expect(r.swiftSafe).toBe(r.balanced);
  });

  it('a citizen report on the main road moves the safest route away from it', () => {
    const g = load();
    const report: DynamicEvent = {
      id: 'rep1', title: 'Harassment reported', description: '', type: 'crowd_alert',
      coordinates: [18.5214, 73.8528], affectedEdgeIds: [], severity: 1, timestamp: NIGHT.getTime() - 3600_000, active: true,
    };
    const r = planCityRoutes(g, A, B, 'pedestrian', { departure: NIGHT, events: [report] });
    expect(roadNames(r.safe)).not.toContain('Main Road');
    const clean = planCityRoutes(g, A, B, 'pedestrian', { departure: NIGHT });
    expect(clean.safe.safetyScore).toBeGreaterThan(r.safe.safetyScore - 1);
  });

  it('a reported streetlight outage makes the road count as dark; roadworks slow it down', () => {
    const g = load();
    const main = Array.from(g.edgeName).indexOf(g.header.names.indexOf('Main Road'));
    const ev = (type: DynamicEvent['type']): DynamicEvent => ({
      id: type, title: type, description: '', type, coordinates: [18.5214, 73.8528], affectedEdgeIds: [], severity: 0.8,
      timestamp: NIGHT.getTime(), active: true,
    });
    const base = scoreEdges(g, 'pedestrian', NIGHT);
    const outage = scoreEdges(g, 'pedestrian', NIGHT, [ev('streetlight_outage')]);
    expect(outage.lighting[main]).toBeLessThan(0.151);
    expect(outage.safety[main]).toBeLessThan(base.safety[main]);
    const works = scoreEdges(g, 'pedestrian', NIGHT, [ev('road_closure')]);
    expect(works.seconds[main]).toBeGreaterThan(base.seconds[main] * 3);
    expect(works.safety[main]).toBeCloseTo(base.safety[main], 5);
    const inactive = scoreEdges(g, 'pedestrian', NIGHT, [{ ...ev('crowd_alert'), active: false }]);
    expect(inactive.safety[main]).toBeCloseTo(base.safety[main], 5);
  });

  it('gives turn instructions along the real roads', () => {
    const g = load();
    const r = planCityRoutes(g, A, B, 'pedestrian', { departure: NIGHT });
    const m = r.safe.maneuvers!;
    expect(m[0].type).toBe('depart');
    expect(m[m.length - 1].type).toBe('arrive');
    expect(m.filter(x => x.type === 'turn').length).toBeGreaterThanOrEqual(2);
    expect(m.some(x => x.instruction.includes('Main Road'))).toBe(true);
    const total = m.reduce((s, x) => s + x.distanceMeters, 0);
    expect(Math.abs(total - r.safe.distanceMeters)).toBeLessThan(20);
    // No made-up light meter readings.
    expect(m.every(x => x.lightingLux === 0)).toBe(true);
  });
});

describe('Two-wheelers and errors', () => {
  it('two-wheelers cannot use the footway and follow one-way rules', () => {
    const g = load();
    const r = planCityRoutes(g, A, B, 'two_wheeler', { departure: NIGHT });
    expect(roadNames(r.fastest)).not.toContain('Shortcut Lane');
    expect(roadNames(r.fastest)).toContain('Main Road');
    // Link Street East is one-way towards B, and the other ways back are footpaths.
    expect(() => planCityRoutes(g, B, A, 'two_wheeler', { departure: NIGHT })).toThrow(CityRouteError);
  });

  it('walking ignores one-way rules', () => {
    const g = load();
    const r = planCityRoutes(g, B, A, 'pedestrian', { departure: NIGHT });
    expect(roadNames(r.safe)).toContain('Main Road');
  });

  it('snaps to a nearby road but refuses points far from any road', () => {
    const g = load();
    const near: [number, number] = [18.5203, 73.8505]; // about 35 m off
    expect(() => planCityRoutes(g, near, B, 'pedestrian', { departure: NIGHT })).not.toThrow();
    const far: [number, number] = [18.54, 73.85];
    try {
      planCityRoutes(g, far, B, 'pedestrian', { departure: NIGHT });
      throw new Error('should have failed');
    } catch (e) {
      expect(e).toBeInstanceOf(CityRouteError);
      expect((e as CityRouteError).code).toBe('no_road_near_start');
    }
  });
});

describe('Daytime', () => {
  it('daylight lowers the weight of lighting', () => {
    const g = load();
    const lane = Array.from(g.edgeName).indexOf(g.header.names.indexOf('Shortcut Lane'));
    const night = scoreEdges(g, 'pedestrian', NIGHT);
    const day = scoreEdges(g, 'pedestrian', AFTERNOON);
    expect(day.safety[lane]).toBeGreaterThan(night.safety[lane]);
    const r = planCityRoutes(g, A, B, 'pedestrian', { departure: AFTERNOON });
    expect(r.fastest.warningNotice).toBeUndefined();
  });
});
