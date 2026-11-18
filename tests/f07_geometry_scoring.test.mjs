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

test('F-07: identical geometry produces identical safety scores across Safe/SwiftSafe/Fastest & consistent OSRM profile', async () => {
  const vite = await createServer({ logLevel: 'silent', server: { middlewareMode: true } });
  const origFetch = globalThis.fetch;
  const requestedOsrmProfiles = new Set();
  try {
    const safeMod = await vite.ssrLoadModule('/src/engine/routing/safestRouteEngine.ts');
    const swiftMod = await vite.ssrLoadModule('/src/engine/routing/swiftSafeRouteEngine.ts');
    const fastMod = await vite.ssrLoadModule('/src/engine/routing/fastestRouteEngine.ts');
    const orchMod = await vite.ssrLoadModule('/src/engine/routing/routeOrchestrator.ts');

    // 1. Direct unit/behavioral check: EXACT same geometry fed to all 3 builders MUST yield identical factor breakdown & safetyScore
    const sameCoords = [
      [12.9352, 77.6245],
      [12.9320, 77.6450],
      [12.9280, 77.6600],
      [12.9255, 77.6762]
    ];
    const rSafe = safeMod.calculateSafestRoute(sameCoords, 7333, 'four_wheeler', [], 14);
    const rSwift = swiftMod.calculateSwiftSafeRoute(sameCoords, 7333, 'four_wheeler', [], 14);
    const rFast = fastMod.calculateFastestRoute(sameCoords, 7333, 'four_wheeler', [], 14);

    assert.equal(
      rSafe.safetyScore,
      rFast.safetyScore,
      `Identical geometry must produce identical safetyScore (Safe=${rSafe.safetyScore} vs Fastest=${rFast.safetyScore})`
    );
    assert.equal(
      rSafe.safetyScore,
      rSwift.safetyScore,
      `Identical geometry must produce identical safetyScore (Safe=${rSafe.safetyScore} vs SwiftSafe=${rSwift.safetyScore})`
    );
    assert.equal(rSafe.factors.lighting, rFast.factors.lighting, 'Identical geometry must produce identical lighting factor');
    assert.equal(rSafe.factors.activity, rFast.factors.activity, 'Identical geometry must produce identical activity factor');
    assert.equal(rSafe.factors.emergency, rFast.factors.emergency, 'Identical geometry must produce identical emergency factor');

    // 2. Orchestrated check with mocked OSRM: all 3 solvers must use the SAME OSRM profile, and Fastest duration <= Safe duration + 2m
    globalThis.fetch = async (url) => {
      const u = String(url);
      if (u.includes('openstreetmap.de/routed-')) {
        const m = u.match(/routed-(foot|bike|car)/);
        if (m) requestedOsrmProfiles.add(m[1]);
        if (u.includes('/nearest/')) {
          return new Response(JSON.stringify({ code: 'Ok', waypoints: [{ location: [77.1559, 28.5972] }] }), { status: 200 });
        }
        return new Response(
          JSON.stringify({
            code: 'Ok',
            routes: [
              {
                distance: 19500,
                duration: 1500, // 25 min
                geometry: {
                  coordinates: [
                    [77.2167, 28.6315],
                    [77.1800, 28.6100],
                    [77.1400, 28.5800],
                    [77.1000, 28.5562]
                  ]
                },
                legs: [{ steps: [] }]
              }
            ]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('{}', { status: 404 });
    };

    const res = await orchMod.getOrchestratedRoutes([28.6315, 77.2167], [28.5562, 77.1000], 'two_wheeler', []);
    assert.equal(
      requestedOsrmProfiles.size,
      1,
      `All solvers must use the same OSRM profile for a given travelProfile, saw: ${JSON.stringify([...requestedOsrmProfiles])}`
    );
    assert.ok(
      res.fastest.durationMinutes <= res.safe.durationMinutes + 2,
      `Fastest duration (${res.fastest.durationMinutes}m) must not exceed Safe duration (${res.safe.durationMinutes}m)`
    );
  } finally {
    globalThis.fetch = origFetch;
    await vite.close();
  }
});
