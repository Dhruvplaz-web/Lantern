import { describe, it, expect, vi, afterEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import fs from 'node:fs';
import { getOrchestratedRoutes, clearOrchestratorCache } from '../src/engine/routing/routeOrchestrator';
import { calculateSafestRoute } from '../src/engine/routing/safestRouteEngine';
import { calculateSwiftSafeRoute } from '../src/engine/routing/swiftSafeRouteEngine';
import { calculateFastestRoute } from '../src/engine/routing/fastestRouteEngine';
import { calculateTransitRoute } from '../src/engine/routing/transitRouteEngine';
import { RouteComparisonCard } from '../src/components/Sidebar/RouteComparisonCard';
import { SafetySlider } from '../src/components/Sidebar/SafetySlider';

describe('P4: Wrong start, no straight-line fallback, suggest two-wheeler, hide Transit', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    clearOrchestratorCache();
  });

  it('rejects with an error instead of returning a straight-line fallback when all routers fail', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Network offline')));
    await expect(getOrchestratedRoutes([23.0, 78.0], [23.03, 78.03], 'pedestrian', [])).rejects.toThrow();
  });

  it('hides the Transit route card and preset from RouteComparisonCard and SafetySlider', () => {
    const coords: [number, number][] = [[18.52, 73.85], [18.53, 73.86]];
    const altCoords: [number, number][] = [[18.52, 73.85], [18.535, 73.855], [18.53, 73.86]];
    const safe = calculateSafestRoute(coords, 1500, 'two_wheeler', [], 5, [], 'osrm', false);
    const balanced = calculateSwiftSafeRoute(coords, 1500, 'two_wheeler', [], 5, [], 'osrm', false);
    const fastest = calculateFastestRoute(altCoords, 1400, 'two_wheeler', [], 4, [], 'osrm', false);
    const transit = calculateTransitRoute(coords, 1500, 'two_wheeler', [], 5, [], 'osrm', false);

    const cardHtml = renderToStaticMarkup(
      React.createElement(RouteComparisonCard, {
        routes: { safe, balanced, fastest, transit },
        activeRouteId: 'route_safe',
        onSelectRoute: () => {},
      })
    );
    expect(cardHtml).not.toContain('route-card-route_transit');
    expect(cardHtml).not.toContain('Transit-Corridor');

    const sliderHtml = renderToStaticMarkup(
      React.createElement(SafetySlider, { beta: 0.8, onBetaChange: () => {} })
    );
    expect(sliderHtml).not.toContain('Transit Corridor');
    expect(sliderHtml).not.toContain('Near transit corridors');
  });

  it('App.tsx blocks routing when GPS failed/pending, never auto-switches walk to two_wheeler, and offers Retry on route error', () => {
    const appSrc = fs.readFileSync('src/App.tsx', 'utf8');
    // Must not auto-switch travelProfile from pedestrian -> two_wheeler
    expect(appSrc).not.toMatch(/distKm\s*>\s*8[\s\S]{0,200}setTravelProfile\(['"]two_wheeler['"]\)/);
    // Must guard route calculation on unresolved/unavailable GPS origin
    expect(appSrc).toMatch(/gps_unavailable|gps_pending/);
    // Must offer Retry on routeError
    expect(appSrc).toMatch(/routeError[\s\S]{0,600}Retry/);
  });
});
