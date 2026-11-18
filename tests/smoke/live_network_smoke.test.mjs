import test from 'node:test';
import assert from 'node:assert/strict';

/**
 * STRICT LIVE NETWORK SMOKE SUITE
 * Unlike the deleted vacuous live_data_probe.test.mjs, every test here FAILS HARD
 * on network error, timeout, or non-200 HTTP response. Run via: pnpm run test:smoke
 */

test('SMOKE 1: OpenStreetMap DE Live OSRM returns HTTP 200 with real Delhi route geometry', async () => {
  const url = 'https://routing.openstreetmap.de/routed-car/route/v1/driving/77.2295,28.6129;77.2167,28.6315?overview=full&geometries=geojson&steps=true';
  const res = await fetch(url, {
    headers: { 'User-Agent': 'SurakshitPath-Smoke/1.0' },
    signal: AbortSignal.timeout(8000)
  });
  assert.equal(res.status, 200, `Expected HTTP 200 from OSM DE OSRM, got ${res.status}`);
  const data = await res.json();
  assert.equal(data.code, 'Ok');
  assert.ok(Array.isArray(data.routes) && data.routes.length > 0, 'Must return at least 1 route');
  assert.ok(data.routes[0].geometry.coordinates.length > 5, 'Must return real multi-point road geometry');
});

test('SMOKE 2: Photon India-bounded geocoder returns HTTP 200 with Indian coordinates', async () => {
  const url = 'https://photon.komoot.io/api/?q=Connaught+Place+Delhi&limit=3&bbox=68,6.5,97.5,37.5';
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  assert.equal(res.status, 200, `Expected HTTP 200 from Photon, got ${res.status}`);
  const data = await res.json();
  assert.ok(Array.isArray(data.features) && data.features.length > 0, 'Must return geocoding features');
  const [lng, lat] = data.features[0].geometry.coordinates;
  assert.ok(lat >= 6.5 && lat <= 37.5 && lng >= 68.0 && lng <= 97.5, `Returned coordinates [${lat}, ${lng}] outside India`);
});

test('SMOKE 3: NASA GIBS Black Marble tile returns HTTP 200 valid PNG', async () => {
  const url = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/GoogleMapsCompatible_Level8/8/111/179.png';
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  assert.equal(res.status, 200, `Expected HTTP 200 from NASA GIBS, got ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  assert.equal(buf.slice(1, 4).toString(), 'PNG', 'NASA GIBS response must be a valid PNG');
});
