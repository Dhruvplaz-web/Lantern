import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  overpassQuery,
  getOverpassStatus,
  subscribeOverpassStatus,
  resetOverpassClientForTests,
  OVERPASS_MIRRORS
} from '../src/services/overpassClient';
import { fetchLiveRoadClosures } from '../src/services/liveClosureService';

const ok = (elements: unknown[]) => new Response(JSON.stringify({ elements }), { status: 200 });

describe('Batch 6C: shared Overpass client', () => {
  beforeEach(() => resetOverpassClientForTests());
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('serialises requests: never more than one in flight', async () => {
    let active = 0;
    let maxActive = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      active++; maxActive = Math.max(maxActive, active);
      await new Promise(r => setTimeout(r, 5));
      active--;
      return ok([]);
    }));
    await Promise.all(['a', 'b', 'c', 'd'].map(q => overpassQuery(`[out:json];node(${q});out;`)));
    expect(maxActive).toBe(1);
  });

  it('shares identical in-flight queries and caches successes', async () => {
    const fetchMock = vi.fn(async () => ok([{ id: 1 }]));
    vi.stubGlobal('fetch', fetchMock);
    const [a, b] = await Promise.all([overpassQuery('Q1'), overpassQuery('  Q1 ')]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(a.ok && b.ok).toBe(true);
    const c = await overpassQuery('Q1');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(c.ok && c.fromCache).toBe(true);
  });

  it('429 -> stop at once (no other mirrors) and one shared back-off for all callers', async () => {
    const fetchMock = vi.fn(async () => new Response('', { status: 429 }));
    vi.stubGlobal('fetch', fetchMock);
    const seen: boolean[] = [];
    subscribeOverpassStatus(s => seen.push(s.available));
    const r = await overpassQuery('Q2');
    expect(r).toEqual({ ok: false, reason: 'rate_limited' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(getOverpassStatus().available).toBe(false);
    expect(seen).toContain(false);
    const other = await overpassQuery('A different query');
    expect(other).toEqual({ ok: false, reason: 'backoff' });
    expect(fetchMock).toHaveBeenCalledTimes(1); // no new network calls
  });

  it('tries every mirror on 5xx, then backs off; recovers after the window', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const failing = vi.fn(async () => new Response('', { status: 503 }));
    vi.stubGlobal('fetch', failing);
    expect((await overpassQuery('Q3')).ok).toBe(false);
    expect(failing).toHaveBeenCalledTimes(OVERPASS_MIRRORS.length);
    vi.setSystemTime(Date.now() + 31_000);
    vi.stubGlobal('fetch', vi.fn(async () => ok([])));
    expect((await overpassQuery('Q3')).ok).toBe(true);
    expect(getOverpassStatus()).toMatchObject({ available: true, lastError: null });
  });
});

describe('Batch 6C: roadworks come only from OpenStreetMap', () => {
  beforeEach(() => resetOverpassClientForTests());
  afterEach(() => vi.unstubAllGlobals());

  it('returns [] (not hardcoded Pune roadworks) when Overpass is down, even in Pune', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 502 })));
    expect(await fetchLiveRoadClosures([18.52, 73.85])).toEqual([]);
  });

  it('maps OSM construction ways with honest source and no city suffix; no access=no query', async () => {
    const fetchMock = vi.fn(async () => ok([
      { id: 42, timestamp: '2026-11-01T10:00:00Z', tags: { highway: 'construction', construction: 'primary', name: 'Ring Road' }, geometry: [{ lat: 28.61, lon: 77.2 }] }
    ]));
    vi.stubGlobal('fetch', fetchMock);
    const closures = await fetchLiveRoadClosures([28.61, 77.2]);
    expect(closures).toHaveLength(1);
    expect(closures[0].affectedStretch).toBe('Ring Road');
    expect(closures[0].reportedBy).toMatch(/OpenStreetMap/);
    expect(closures[0].timestamp).toBe(Date.parse('2026-11-01T10:00:00Z'));
    const body = decodeURIComponent(String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(body).not.toContain('"access"="no"');
  });
});
