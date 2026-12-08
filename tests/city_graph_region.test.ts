import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { readFileSync, readdirSync } from 'fs';
import { gunzipSync } from 'zlib';
import { decodeCityGraph } from '../src/engine/cityGraph/format';
import { mergeGraphs } from '../src/engine/cityGraph/merge';
import { planCityRoutes } from '../src/engine/cityGraph/planner';
import {
  GraphStore, parseIndex, selectMapFiles, planOnCityGraph, resetCityGraphServiceForTests,
} from '../src/engine/cityGraph/cityGraphService';

// tests/fixtures/sample_region: the made-up sample map cut into 0.003° tiles plus a
// main-roads map (built by scripts/build_region.py --region sample).
const DIR = 'tests/fixtures/sample_region';
const INDEX = JSON.parse(readFileSync(`${DIR}/index.json`, 'utf-8'));
const A: [number, number] = [18.52, 73.85];
const B: [number, number] = [18.52, 73.8557];
const NIGHT = new Date('2026-12-09T23:00:00+05:30');

function buf(file: string): ArrayBuffer {
  const raw = gunzipSync(readFileSync(`${DIR}/${file}`));
  return raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer;
}
function single() {
  const b = readFileSync('tests/fixtures/sample_city.lsg');
  return decodeCityGraph(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
}
const names = (r: { segments: { name: string }[] }) => r.segments.map(s => s.name);

describe('Region index', () => {
  it('parses regions and drops unsafe entries', () => {
    const idx = parseIndex({
      ...INDEX,
      regions: [...INDEX.regions, { region: 'bad', bbox: [0, 0, 1, 1], tileSize: 1, tiles: [{ id: 'x', bbox: [0, 0, 1, 1], file: '../x', builtAt: 'z' }] }],
    });
    expect(idx.regions[0].tiles.length).toBe(5);
    expect(idx.regions[1].tiles.length).toBe(0);
    expect(parseIndex('<html>').regions).toEqual([]);
  });

  it('short trips use the detail tiles between the points', () => {
    const sel = selectMapFiles(parseIndex(INDEX), A, B)!;
    expect(sel.mode).toBe('local');
    expect(sel.files.every(f => !f.key.includes('main'))).toBe(true);
    expect(sel.files.length).toBeGreaterThanOrEqual(2);
  });

  it('long trips use tiles around each end plus the main roads', () => {
    // A pretend region 100 km wide with tiles only at the two ends.
    const idx = parseIndex({
      regions: [{
        region: 'wide', name: 'Wide', bbox: [73, 18, 74.5, 19], tileSize: 0.25, builtAt: 'x',
        main: { file: 'wide-main.lsg.gz', builtAt: 'x' },
        tiles: [
          { id: '292_72', bbox: [73, 18, 73.25, 18.25], file: 'wide-292_72.lsg.gz', builtAt: 'x' },
          { id: '297_72', bbox: [74.25, 18, 74.5, 18.25], file: 'wide-297_72.lsg.gz', builtAt: 'x' },
          { id: '295_72', bbox: [73.75, 18, 74, 18.25], file: 'wide-295_72.lsg.gz', builtAt: 'x' },
        ],
      }],
    });
    const sel = selectMapFiles(idx, [18.1, 73.1], [18.1, 74.4])!;
    expect(sel.mode).toBe('long');
    expect(sel.files.map(f => f.key).sort()).toEqual(['wide-292_72.lsg.gz', 'wide-297_72.lsg.gz', 'wide-main.lsg.gz']);
    expect(selectMapFiles(idx, [18.1, 73.1], [20, 73.1])).toBeNull(); // one end outside
  });
});

describe('Joining tiles', () => {
  it('all tiles joined give the same routes as the single-file map', () => {
    const tiles = readdirSync(DIR).filter(f => f.endsWith('.gz') && !f.includes('main')).map(f => decodeCityGraph(buf(f)));
    const merged = mergeGraphs(tiles);
    const a = planCityRoutes(merged, A, B, 'pedestrian', { departure: NIGHT });
    const b = planCityRoutes(single(), A, B, 'pedestrian', { departure: NIGHT });
    for (const k of ['fastest', 'safe'] as const) {
      expect(names(a[k]).filter(n => n)).toEqual(names(b[k]).filter(n => n));
      expect(Math.abs(a[k].distanceMeters - b[k].distanceMeters)).toBeLessThan(5);
      expect(Math.abs(a[k].safetyScore - b[k].safetyScore)).toBeLessThanOrEqual(1);
    }
  });

  it('a road kept in two tiles is not doubled', () => {
    const g = single();
    const twice = mergeGraphs([g, g]);
    expect(twice.header.edges).toBe(g.header.edges);
    expect(twice.header.nodes).toBe(g.header.nodes);
  });

  it('end tiles + main roads stitch into a working long-trip map', () => {
    const store = new GraphStore();
    for (const f of ['sample-main.lsg.gz', 'sample-24616_6173.lsg.gz', 'sample-24618_6173.lsg.gz']) store.add(f, buf(f));
    const g = store.graphFor(['sample-main.lsg.gz', 'sample-24616_6173.lsg.gz', 'sample-24618_6173.lsg.gz']);
    expect(g.header.kind).toBe('merged');
    const r = planCityRoutes(g, A, B, 'pedestrian', { departure: NIGHT });
    expect(names(r.safe)).toContain('Main Road');
    expect(names(r.fastest)).toContain('Shortcut Lane');
  });
});

describe('Region service', () => {
  beforeEach(() => resetCityGraphServiceForTests());
  afterEach(() => vi.unstubAllGlobals());

  it('downloads only the needed tiles and plans on them', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      calls.push(url);
      if (url === '/graphs/index.json') return new Response(JSON.stringify(INDEX));
      const file = url.replace('/graphs/', '');
      return new Response(readFileSync(`${DIR}/${file}`));
    }));
    const res = await planOnCityGraph(A, B, 'pedestrian', [], NIGHT);
    expect(res?.selection.mode).toBe('local');
    expect(names(res!.routes.safe)).toContain('Main Road');
    expect(calls.some(u => u.includes('main'))).toBe(false);
  });
});
