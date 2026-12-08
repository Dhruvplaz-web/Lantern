import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { gzipSync } from 'zlib';
import { planOnCityGraph, resetCityGraphServiceForTests, cityCovering } from '../src/engine/cityGraph/cityGraphService';

const LSG = readFileSync('tests/fixtures/sample_city.lsg');
const ENTRY = {
  city: 'sample', name: 'Sample Town', bbox: [73.849, 18.517, 73.857, 18.522], file: 'sample.lsg.gz',
  builtAt: '2026-12-01T00:00:00+00:00',
};
const A: [number, number] = [18.52, 73.85];
const B: [number, number] = [18.52, 73.8557];
const NIGHT = new Date('2026-12-09T23:00:00+05:30');

function mockSite(index: unknown, file: Buffer | null = gzipSync(LSG)) {
  const calls: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    calls.push(url);
    if (url === '/graphs/index.json') {
      return typeof index === 'string'
        ? new Response(index, { status: 200, headers: { 'content-type': 'text/html' } })
        : new Response(JSON.stringify(index), { status: 200 });
    }
    if (url.startsWith('/graphs/') && file) return new Response(file, { status: 200 });
    return new Response('not found', { status: 404 });
  }));
  return calls;
}

describe('City road file service', () => {
  beforeEach(() => resetCityGraphServiceForTests());
  afterEach(() => vi.unstubAllGlobals());

  it('plans on the city map when it covers both points (compressed file)', async () => {
    const calls = mockSite({ cities: [ENTRY] });
    const res = await planOnCityGraph(A, B, 'pedestrian', [], NIGHT);
    expect(res).not.toBeNull();
    expect(res!.selection.label).toBe('Sample Town');
    expect(res!.selection.mode).toBe('city');
    expect(res!.routes.safe.segments.map(s => s.name)).toContain('Main Road');
    expect(res!.routes.fastest.engineSource).toBe('lantern_city_graph');
    // A second trip reuses the loaded city.
    await planOnCityGraph(B, A, 'pedestrian', [], NIGHT);
    expect(calls.filter(u => u.endsWith('.gz')).length).toBe(1);
  });

  it('returns null when no city covers the trip', async () => {
    mockSite({ cities: [ENTRY] });
    expect(await planOnCityGraph([19.07, 72.87], [19.1, 72.9], 'pedestrian', [], NIGHT)).toBeNull();
    // One end inside, the other outside: still not covered.
    expect(await planOnCityGraph(A, [19.1, 72.9], 'pedestrian', [], NIGHT)).toBeNull();
  });

  it('treats the site fallback page (HTML instead of JSON) as "no cities"', async () => {
    mockSite('<!doctype html><html></html>');
    expect(await planOnCityGraph(A, B, 'pedestrian', [], NIGHT)).toBeNull();
  });

  it('ignores index entries with unsafe file names', async () => {
    mockSite({ cities: [{ ...ENTRY, file: '../../secrets.json' }] });
    expect(await planOnCityGraph(A, B, 'pedestrian', [], NIGHT)).toBeNull();
  });

  it('falls back (null) when the road file is missing or broken', async () => {
    mockSite({ cities: [ENTRY] }, null);
    expect(await planOnCityGraph(A, B, 'pedestrian', [], NIGHT)).toBeNull();
    resetCityGraphServiceForTests();
    mockSite({ cities: [{ ...ENTRY, file: 'sample.lsg' }] }, Buffer.from('<!doctype html>'));
    expect(await planOnCityGraph(A, B, 'pedestrian', [], NIGHT)).toBeNull();
  });

  it('finds the covering city by bounding box', () => {
    expect(cityCovering([ENTRY as never], A, B)?.city).toBe('sample');
    expect(cityCovering([ENTRY as never], A, [18.6, 73.85])).toBeNull();
  });
});
