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

test('F-02/F-15: offline/failed routing marks isOfflineSynthetic=true, engineSource=offline_fallback, no road-aligned lie, no fake isIdentical', async () => {
  const vite = await createServer({ logLevel: 'silent', server: { middlewareMode: true } });
  const origFetch = globalThis.fetch;
  try {
    const orchMod = await vite.ssrLoadModule('/src/engine/routing/routeOrchestrator.ts');

    // Kill network completely
    globalThis.fetch = async () => {
      throw new TypeError('Simulated offline network failure');
    };

    const res = await orchMod.getOrchestratedRoutes([22.5839, 88.3426], [22.5865, 88.3525], 'four_wheeler', []);

    for (const r of [res.safe, res.swiftSafe, res.fastest]) {
      assert.equal(r.isOfflineSynthetic, true, `${r.id} must have isOfflineSynthetic=true when offline`);
      assert.equal(r.engineSource, 'offline_fallback', `${r.id} must have engineSource='offline_fallback', got '${r.engineSource}'`);
      assert.ok(!/road-aligned/i.test(r.tagline), `${r.id} must not claim road-aligned when offline (tagline: "${r.tagline}")`);
      assert.equal(r.isIdenticalToOtherRoutes, undefined, `${r.id} must NOT report isIdenticalToOtherRoutes from synthetic geometry`);
      assert.equal(r.divergentDistanceMeters, undefined, `${r.id} must NOT report divergentDistanceMeters from synthetic geometry`);
    }
    assert.equal(res.divergenceAnalysis, undefined, 'Orchestrator must not emit divergenceAnalysis from synthetic geometry');
  } finally {
    globalThis.fetch = origFetch;
    await vite.close();
  }
});
