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

test('F-06: India bbox geocoding filter ("Lal Qila Dilli") and route bounds/3000km rejection', async () => {
  const vite = await createServer({ logLevel: 'silent', server: { middlewareMode: true } });
  const origFetch = globalThis.fetch;
  const requestedUrls = [];
  try {
    const geoMod = await vite.ssrLoadModule('/src/services/geocodingService.ts');
    const orchMod = await vite.ssrLoadModule('/src/engine/routing/routeOrchestrator.ts');

    // Mock Photon returning Lahore, Pakistan for "Lal Qila Dilli" (reproducing real audit failure)
    globalThis.fetch = async (url) => {
      const u = String(url);
      requestedUrls.push(u);
      if (u.includes('photon.komoot.io')) {
        return new Response(
          JSON.stringify({
            features: [
              {
                geometry: { coordinates: [74.323, 31.501] },
                properties: { name: 'Lal Qila', city: 'Lahore', country: 'Pakistan', countrycode: 'PK' }
              },
              {
                geometry: { coordinates: [77.2410, 28.6562] },
                properties: { name: 'Red Fort (Lal Qila)', city: 'New Delhi', state: 'Delhi', country: 'India', countrycode: 'IN' }
              }
            ]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
    };

    const results = await geoMod.searchPuneLocations('Lal Qila Dilli', 'all');
    assert.ok(requestedUrls.some((u) => u.includes('bbox=68,6.5,97.5,37.5')), `Photon URL must pass bbox=68,6.5,97.5,37.5 (saw: ${requestedUrls.join(', ')})`);
    assert.ok(results.length > 0, 'Must return Indian match for Lal Qila Dilli');
    for (const r of results) {
      assert.ok(
        !r.subtitle.toLowerCase().includes('lahore') && !r.subtitle.toLowerCase().includes('pakistan'),
        `"Lal Qila Dilli" resolved outside India: ${r.name} (${r.subtitle}) @ ${JSON.stringify(r.coordinates)}`
      );
      const [lat, lng] = r.coordinates;
      assert.ok(lat >= 6.5 && lat <= 37.5 && lng >= 68.0 && lng <= 97.5, `Coordinates outside India bbox: [${lat}, ${lng}]`);
    }

    // Route outside India (London) MUST reject
    await assert.rejects(
      () => orchMod.getOrchestratedRoutes([51.5080, -0.1281], [51.5055, -0.0754], 'four_wheeler', []),
      /outside India|India bounds/i,
      'Routes with endpoints outside India must be rejected'
    );

    // Route > 3000 km inside India bbox MUST reject
    await assert.rejects(
      () => orchMod.getOrchestratedRoutes([37.0, 74.0], [7.0, 96.0], 'four_wheeler', []),
      /3000|exceeds maximum/i,
      'Routes exceeding 3000 km must be rejected'
    );
  } finally {
    globalThis.fetch = origFetch;
    await vite.close();
  }
});
