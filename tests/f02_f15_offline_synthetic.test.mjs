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

test('F-02/F-15 (updated for P4): offline/failed routing rejects instead of drawing a straight line; offline builder stays explicitly flagged', async () => {
  const vite = await createServer({ logLevel: 'silent', server: { middlewareMode: true } });
  const origFetch = globalThis.fetch;
  try {
    const orchMod = await vite.ssrLoadModule('/src/engine/routing/routeOrchestrator.ts');
    const safeMod = await vite.ssrLoadModule('/src/engine/routing/safestRouteEngine.ts');

    // Kill network completely
    globalThis.fetch = async () => {
      throw new TypeError('Simulated offline network failure');
    };

    // P4: getOrchestratedRoutes must reject so the UI shows Error + Retry rather than a straight line
    await assert.rejects(
      () => orchMod.getOrchestratedRoutes([22.5839, 88.3426], [22.5865, 88.3525], 'four_wheeler', []),
      /routing provider|retry/i
    );

    // Direct offline builder (if ever invoked) still sets isOfflineSynthetic=true and never claims road-aligned
    const synthetic = safeMod.calculateSafestRoute([ [22.5839, 88.3426], [22.5865, 88.3525] ], 1000, 'four_wheeler', [], undefined, undefined, 'offline_fallback', true);
    assert.equal(synthetic.isOfflineSynthetic, true);
    assert.equal(synthetic.engineSource, 'offline_fallback');
    assert.ok(!/road-aligned/i.test(synthetic.tagline));
    assert.equal(synthetic.isIdenticalToOtherRoutes, undefined);
    assert.equal(synthetic.divergentDistanceMeters, undefined);
    assert.equal(synthetic.divergenceSummary, undefined);
  } finally {
    globalThis.fetch = origFetch;
    await vite.close();
  }
});
