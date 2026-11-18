import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const memStore = new Map();
globalThis.localStorage = {
  getItem: (k) => (memStore.has(k) ? memStore.get(k) : null),
  setItem: (k, v) => memStore.set(k, String(v)),
  removeItem: (k) => memStore.delete(k),
  clear: () => memStore.clear()
};

test('F-11: single route search caps OSRM requests (<= 6), deduplicates concurrent Overpass calls (<= 1), and backs off on 429', async () => {
  const vite = await createServer({ logLevel: 'silent', server: { middlewareMode: true } });
  const origFetch = globalThis.fetch;
  try {
    const orchMod = await vite.ssrLoadModule('/src/engine/routing/routeOrchestrator.ts');
    const shelterMod = await vite.ssrLoadModule('/src/services/liveShelterService.ts');

    let osrmCalls = 0;
    let overpassCalls = 0;

    globalThis.fetch = async (url) => {
      const u = String(url);
      if (u.includes('openstreetmap.de') || u.includes('project-osrm.org')) {
        osrmCalls++;
        if (u.includes('/nearest/')) {
          return new Response(JSON.stringify({ code: 'Ok', waypoints: [{ location: [77.1559, 28.5972] }] }), { status: 200 });
        }
        return new Response(
          JSON.stringify({
            code: 'Ok',
            routes: [{
              distance: 15000,
              duration: 1200,
              geometry: { coordinates: [[77.2167, 28.6315], [77.1500, 28.5900], [77.1000, 28.5562]] },
              legs: [{ steps: [] }]
            }]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (u.includes('overpass')) {
        overpassCalls++;
        await new Promise((r) => setTimeout(r, 30));
        return new Response('Too Many Requests', { status: 429 });
      }
      return new Response('{}', { status: 404 });
    };

    // 1. Single orchestrated route search must deduplicate shared OSRM direct queries -> <= 6 total OSRM calls
    await orchMod.getOrchestratedRoutes([28.6315, 77.2167], [28.5562, 77.1000], 'four_wheeler', []);
    assert.ok(osrmCalls <= 6, `Single route search issued ${osrmCalls} OSRM requests (must be <= 6)`);

    // 2. Five concurrent useLiveShelters components calling fetchLiveSafeHavens simultaneously on 429 -> <= 1 Overpass hit (dedup + 429 backoff stops mirror storm)
    await Promise.all([
      shelterMod.fetchLiveSafeHavens([28.6315, 77.2167], 6500),
      shelterMod.fetchLiveSafeHavens([28.6315, 77.2167], 6500),
      shelterMod.fetchLiveSafeHavens([28.6315, 77.2167], 6500),
      shelterMod.fetchLiveSafeHavens([28.6315, 77.2167], 6500),
      shelterMod.fetchLiveSafeHavens([28.6315, 77.2167], 6500)
    ]);
    assert.ok(overpassCalls <= 1, `5 concurrent shelter lookups with HTTP 429 issued ${overpassCalls} Overpass requests (must deduplicate & backoff to <= 1)`);

    // 3. Immediate subsequent call during 429 backoff window must issue 0 new Overpass requests
    const callsBeforeBackoffCheck = overpassCalls;
    await shelterMod.fetchLiveSafeHavens([28.6400, 77.2200], 6500);
    assert.equal(overpassCalls, callsBeforeBackoffCheck, 'Overpass must respect 429 backoff cooldown window');
  } finally {
    globalThis.fetch = origFetch;
    await vite.close();
  }
});
