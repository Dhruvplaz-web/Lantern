import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  analyzeRouteDivergence,
  areRouteCoordinatesDistinct,
  isSameCorridor,
  distanceToPolylineMeters
} from '../src/engine/routing/routeHelpers';
import { calculateFastestRoute } from '../src/engine/routing/fastestRouteEngine';
import { calculateSafestRoute } from '../src/engine/routing/safestRouteEngine';
import { calculateSwiftSafeRoute } from '../src/engine/routing/swiftSafeRouteEngine';
import { calculateTransitRoute } from '../src/engine/routing/transitRouteEngine';
import { RouteComparisonCard } from '../src/components/Sidebar/RouteComparisonCard';

// Dense straight-ish arterial polyline (Delhi CP -> IGI scale, 537 vertices like the audit case).
function densePolyline(n = 537): [number, number][] {
  const a: [number, number] = [28.6315, 77.2167];
  const b: [number, number] = [28.5562, 77.1];
  const pts: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    // gentle curve so segments are not all collinear
    const bend = Math.sin(t * Math.PI) * 0.004;
    pts.push([a[0] + (b[0] - a[0]) * t + bend, a[1] + (b[1] - a[1]) * t]);
  }
  return pts;
}

const FORBIDDEN = [
  '4 High-Risk Unlit Cuts',
  'Generic GPS Default',
  'Continuous Lighting',
  'SURAKSHIT ADVANTAGE',
  'verified police shelters',
  'GENERIC NAVIGATION DANGEROUS SHORTCUT',
  'Anti-Shortcut Shield',
  'illuminated secondary carriageway',
  'Telemetry',
  'Threat Level',
  'high-mast',
  'Ask for Angela'
];

describe('Batch 5C: exact divergence geometry', () => {
  it('identical dense polylines are reported identical (no false 169 m divergence)', () => {
    const line = densePolyline();
    const res = analyzeRouteDivergence(line, line.map(p => [p[0], p[1]] as [number, number]), 35);
    expect(res.isIdentical).toBe(true);
    expect(isSameCorridor(line, line)).toBe(true);
    expect(areRouteCoordinatesDistinct(line, line)).toBe(false);
  });

  it('same road resampled with different vertex density is still the same corridor', () => {
    const fine = densePolyline(537);
    const coarse = fine.filter((_, i) => i % 23 === 0 || i === fine.length - 1);
    expect(analyzeRouteDivergence(fine, coarse, 35).isIdentical).toBe(true);
    expect(isSameCorridor(fine, coarse)).toBe(true);
  });

  it('a real ~1 km detour is detected with a neutral summary', () => {
    const base = densePolyline(300);
    const detour = base.map((p, i) => (i > 100 && i < 160 ? [p[0] + 0.005, p[1]] : p) as [number, number]);
    const res = analyzeRouteDivergence(detour, base, 35);
    expect(res.isIdentical).toBe(false);
    expect(res.divergentDistanceMeters).toBeGreaterThan(300);
    expect(res.divergenceSummary).toMatch(/different road/i);
    expect(res.divergenceSummary).not.toMatch(/illuminated|verified/i);
  });

  it('distanceToPolylineMeters measures to segments, not just vertices', () => {
    const line: [number, number][] = [[18.5, 73.8], [18.5, 73.82]]; // ~2.1 km east-west segment
    expect(distanceToPolylineMeters([18.5, 73.81], line)).toBeLessThan(1);
    const off = distanceToPolylineMeters([18.5009, 73.81], line); // ~100 m north
    expect(off).toBeGreaterThan(90);
    expect(off).toBeLessThan(110);
  });
});

describe('Batch 5C: engine copy only states what is measured', () => {
  const coords = densePolyline(60);
  it('fastest route carries no unconditional darkness warning when online', () => {
    const r = calculateFastestRoute(coords, 19800, 'two_wheeler', [], 26, [], 'osrm', false);
    expect(r.warningNotice).toBeUndefined();
    const offline = calculateFastestRoute(coords, 19800, 'two_wheeler', [], undefined, undefined, 'offline_fallback', true);
    expect(offline.warningNotice).toMatch(/offline/i);
  });

  it('no engine text claims unmeasured lighting, traffic or verified havens', () => {
    const routes = [
      calculateSafestRoute(coords, 19800, 'two_wheeler', [], 26, [], 'osrm', false),
      calculateSwiftSafeRoute(coords, 19800, 'two_wheeler', [], 26, [], 'osrm', false),
      calculateFastestRoute(coords, 19800, 'two_wheeler', [], 26, [], 'osrm', false),
    ];
    for (const r of routes) {
      const text = [r.name, r.tagline, ...(r.reasons || []), r.warningNotice || ''].join(' | ');
      for (const bad of FORBIDDEN.concat(['Maximum Shield', 'Direct Cut', 'steady vehicular traffic', 'dark alleys'])) {
        expect(text).not.toContain(bad);
      }
    }
  });
});

describe('Batch 5C: route card renders data-derived copy', () => {
  const coords = densePolyline(60);
  const safe = calculateSafestRoute(coords, 19800, 'two_wheeler', [], 26, [], 'osrm', false);
  const balanced = calculateSwiftSafeRoute(coords, 19800, 'two_wheeler', [], 26, [], 'osrm', false);
  const fastest = calculateFastestRoute(coords, 19800, 'two_wheeler', [], 26, [], 'osrm', false);
  const transit = calculateTransitRoute(coords, 19900, 'two_wheeler', [], 25, [], 'osrm', false);

  const render = (activeRouteId: string, overrides: Partial<{ fastest: typeof fastest; safe: typeof safe }> = {}) =>
    renderToStaticMarkup(
      React.createElement(RouteComparisonCard, {
        routes: { safe: overrides.safe || safe, balanced, fastest: overrides.fastest || fastest, transit },
        activeRouteId,
        onSelectRoute: () => {}
      })
    );

  it('contains none of the removed unbacked claims, for any active card', () => {
    for (const id of ['route_safe', 'route_balanced', 'route_fastest', 'route_transit']) {
      const html = render(id);
      for (const bad of FORBIDDEN) expect(html).not.toContain(bad);
      expect(html).toContain('route-score-advisory');
    }
  });

  it('flags the fastest route only when its own estimate is materially lower', () => {
    expect(render('route_fastest')).not.toContain('fastest-score-gap-pill');
    // Distinct road corridor (~200 m north) so it renders as its own Fastest card alongside Safe
    const altCoords = coords.map(p => [p[0] + 0.002, p[1]] as [number, number]);
    const worse = { ...fastest, coordinates: altCoords, safetyScore: safe.safetyScore - 15 };
    const html = render('route_fastest', { fastest: worse });
    expect(html).toContain('fastest-score-gap-pill');
    expect(html).toContain('15 pts below');
  });

  it('offline routes show no numeric score', () => {
    const offlineSafe = calculateSafestRoute([coords[0], coords[coords.length - 1]], 15000, 'two_wheeler', [], undefined, undefined, 'offline_fallback', true);
    const html = render('route_safe', { safe: offlineSafe });
    expect(html).toContain('No score: offline straight-line estimate');
  });
});
