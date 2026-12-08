import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'vite';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// F-03 (updated after the Mappls integration): the UI may credit Mappls ONLY on routes that
// actually came from Mappls. OSRM/offline routes must never carry Mappls branding, and the map
// layer switcher must not offer Mappls tiles (none are licensed).
test('F-03: Mappls is credited only on Mappls-sourced routes; never on OSRM routes or the layer switcher', async () => {
  const cockpit = fs.readFileSync('src/components/Map/MapCockpit.tsx', 'utf8');
  assert.ok(!/Mappls|MapmyIndia/i.test(cockpit), 'MapCockpit (layer switcher) must not show Mappls branding');

  const vite = await createServer({ logLevel: 'silent', server: { middlewareMode: true } });
  try {
    const { RouteComparisonCard } = await vite.ssrLoadModule('/src/components/Sidebar/RouteComparisonCard.tsx');
    const safest = await vite.ssrLoadModule('/src/engine/routing/safestRouteEngine.ts');
    const swift = await vite.ssrLoadModule('/src/engine/routing/swiftSafeRouteEngine.ts');
    const fastest = await vite.ssrLoadModule('/src/engine/routing/fastestRouteEngine.ts');
    const transit = await vite.ssrLoadModule('/src/engine/routing/transitRouteEngine.ts');

    const coords = Array.from({ length: 40 }, (_, i) => [28.6315 - i * 0.002, 77.2167 - i * 0.003]);
    const build = (src) => ({
      safe: safest.calculateSafestRoute(coords, 19800, 'two_wheeler', [], 26, [], src, false),
      balanced: swift.calculateSwiftSafeRoute(coords, 19800, 'two_wheeler', [], 26, [], src, false),
      fastest: fastest.calculateFastestRoute(coords, 19800, 'two_wheeler', [], 26, [], src, false),
      transit: transit.calculateTransitRoute(coords, 19900, 'two_wheeler', [], 25, [], 'osrm', false)
    });
    const render = (routes, mapplsStatus) =>
      renderToStaticMarkup(React.createElement(RouteComparisonCard, { routes, activeRouteId: 'route_safe', onSelectRoute: () => {}, mapplsStatus }));

    const osrmOnly = render(build('osrm'), { available: false, reason: 'MAPPLS_UNAVAILABLE' });
    assert.ok(!/Mappls|MapmyIndia/i.test(osrmOnly), 'OSRM-only results must not mention Mappls');

    const withMappls = render(build('mappls'), { available: true, reason: 'ok' });
    assert.ok(/Powered by Mappls/.test(withMappls), 'Mappls-sourced routes must carry Mappls attribution');
  } finally {
    await vite.close();
  }
});
