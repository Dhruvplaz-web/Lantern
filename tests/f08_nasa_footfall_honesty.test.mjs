import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

test('F-08: NASA helper never claims street-level satellite sampling and explicitly notes ~500m macro resolution limit', async () => {
  const vite = await createServer({ logLevel: 'silent', server: { middlewareMode: true } });
  try {
    const nasaMod = await vite.ssrLoadModule('/src/services/nasaBlackMarbleService.ts');
    const res = nasaMod.getNasaNightRadianceLux(23.0277, 72.5074);

    assert.notEqual(
      res.source,
      'NASA Black Marble VIIRS',
      'Heuristic function must NOT claim source="NASA Black Marble VIIRS" without real pixel sampling'
    );
    assert.equal(res.isStreetLevel, false, 'Must explicitly set isStreetLevel=false');
    assert.ok(
      /500\s*m|560\s*m/i.test(res.resolutionNote || ''),
      `Must state ~500m macro resolution limit (got "${res.resolutionNote}")`
    );
  } finally {
    await vite.close();
  }
});
