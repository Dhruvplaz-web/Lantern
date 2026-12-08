import { describe, it, expect, vi, afterEach } from 'vitest';
import { fetchMapplsRoutes } from '../src/services/mapplsRoutingService';

const ROUTE_BODY = {
  source: 'mappls',
  routes: [
    {
      coordinates: [[28.6315, 77.2167], [28.5562, 77.1]],
      distanceMeters: 19818,
      durationMinutes: 26,
      maneuvers: [],
      source: 'mappls',
    },
  ],
};

describe('Batch 5B: client-side Mappls route request coalescing', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('concurrent identical requests share one network call and return independent copies', async () => {
    let resolveFetch: (v: Response) => void = () => {};
    const fetchMock = vi.fn(
      () => new Promise<Response>(r => { resolveFetch = r; })
    );
    vi.stubGlobal('fetch', fetchMock);

    const a = fetchMapplsRoutes([[28.6315, 77.2167], [28.5562, 77.1]], 'driving', true);
    const b = fetchMapplsRoutes([[28.6315, 77.2167], [28.5562, 77.1]], 'driving', true);
    resolveFetch(new Response(JSON.stringify(ROUTE_BODY), { status: 200 }));
    const [ra, rb] = await Promise.all([a, b]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(ra).toHaveLength(1);
    expect(rb).toEqual(ra);
    ra[0].coordinates[0][0] = 0;
    expect(rb[0].coordinates[0][0]).toBe(28.6315);
  });

  it('does not cache after settling: a later request fetches again', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(ROUTE_BODY), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await fetchMapplsRoutes([[18.52, 73.85], [18.56, 73.78]], 'driving', true);
    await fetchMapplsRoutes([[18.52, 73.85], [18.56, 73.78]], 'driving', true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('a failed shared request returns [] to every caller', async () => {
    const fetchMock = vi.fn(async () => new Response('{}', { status: 503 }));
    vi.stubGlobal('fetch', fetchMock);
    const [x, y] = await Promise.all([
      fetchMapplsRoutes([[19.07, 72.87], [19.06, 72.83]], 'walking', true),
      fetchMapplsRoutes([[19.07, 72.87], [19.06, 72.83]], 'walking', true),
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(x).toEqual([]);
    expect(y).toEqual([]);
  });
});
