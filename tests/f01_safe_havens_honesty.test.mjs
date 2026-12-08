import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'vite';

const memStore = new Map();
globalThis.localStorage = {
  getItem: (k) => (memStore.has(k) ? memStore.get(k) : null),
  setItem: (k, v) => memStore.set(k, String(v)),
  removeItem: (k) => memStore.delete(k),
  clear: () => memStore.clear()
};

test('F-01: no synthetic havens outside Pune when Overpass fails & honest hoursConfidence', async () => {
  const vite = await createServer({ logLevel: 'silent', server: { middlewareMode: true } });
  const origFetch = globalThis.fetch;
  try {
    const mod = await vite.ssrLoadModule('/src/services/liveShelterService.ts');

    // 1. generateLocalEmergencyHavens must be deleted
    assert.equal(
      typeof mod.generateLocalEmergencyHavens,
      'undefined',
      'generateLocalEmergencyHavens must be deleted'
    );

    // 2. Outside Pune with Overpass mocked to fail -> MUST return 0 havens
    globalThis.fetch = async () => new Response('Overpass Busy', { status: 502 });
    const ahmedabad = [23.0277, 72.5074];
    const syncHavens = mod.getKnownSafeHavensSync(ahmedabad);
    assert.equal(
      syncHavens.length,
      0,
      `Expected 0 sync havens outside Pune when uncached, got ${syncHavens.length}`
    );

    const liveHavens = await mod.fetchLiveSafeHavens(ahmedabad, 6500);
    assert.equal(
      liveHavens.length,
      0,
      `Expected 0 havens outside Pune when Overpass fails, got ${liveHavens.length}`
    );

    // 3. Real Overpass response: verify hoursConfidence & no fake "24/7" default
    //    (the failure above correctly put the shared Overpass client into back-off; reset it)
    const overpassClient = await vite.ssrLoadModule('/src/services/overpassClient.ts');
    overpassClient.resetOverpassClientForTests();
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          elements: [
            {
              id: 1001,
              lat: 26.9124,
              lon: 75.7873,
              tags: { name: 'MI Road Police Station', amenity: 'police' }
            },
            {
              id: 1002,
              lat: 26.9130,
              lon: 75.7880,
              tags: { name: 'Apollo Pharmacy', amenity: 'pharmacy' }
            },
            {
              id: 1003,
              lat: 26.9140,
              lon: 75.7890,
              tags: { name: 'SMS Trauma Hospital', amenity: 'hospital', opening_hours: '24/7' }
            }
          ]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );

    const jaipurHavens = await mod.fetchLiveSafeHavens([26.9124, 75.7873], 6500);
    const police = jaipurHavens.find((h) => h.id === 'osm_1001');
    const pharmacy = jaipurHavens.find((h) => h.id === 'osm_1002');
    const hospital = jaipurHavens.find((h) => h.id === 'osm_1003');

    assert.ok(police, 'OSM police station must be parsed');
    assert.equal(police.hoursConfidence, 'likely', 'Police without opening_hours must be confidence=likely');
    assert.ok(!/^24\/7/i.test(police.timing), `Police without opening_hours must not claim 24/7 timing (got "${police.timing}")`);

    assert.ok(pharmacy, 'OSM pharmacy must be parsed');
    assert.equal(pharmacy.hoursConfidence, 'unknown', 'Pharmacy without opening_hours must be confidence=unknown');
    assert.ok(!/24\/7/i.test(pharmacy.timing), `Pharmacy without opening_hours must not claim 24/7 (got "${pharmacy.timing}")`);

    assert.ok(hospital, 'OSM hospital with 24/7 tag must be parsed');
    assert.equal(hospital.hoursConfidence, 'verified_24_7', 'Hospital with opening_hours=24/7 must be verified_24_7');

    // 4. PMBJP data must not falsely claim "24/7 Open"
    const panIndia = JSON.parse(fs.readFileSync('src/data/panIndiaOpenData.json', 'utf8'));
    for (const p of panIndia.pmbjp_247_pharmacies) {
      assert.ok(!/24\/7/i.test(p.timing || ''), `PMBJP entry ${p.id} must not claim 24/7 timing`);
      assert.equal(p.hoursConfidence, 'unknown', `PMBJP entry ${p.id} must carry hoursConfidence=unknown`);
    }
  } finally {
    globalThis.fetch = origFetch;
    await vite.close();
  }
});
