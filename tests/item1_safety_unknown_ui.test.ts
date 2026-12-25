import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { evaluateRouteWithOsmContext, OsmSafetyContext } from '../src/engine/routing/safetyScoring';
import { calculateSafestRoute } from '../src/engine/routing/safestRouteEngine';
import { calculateFastestRoute } from '../src/engine/routing/fastestRouteEngine';
import { RouteComparisonCard } from '../src/components/Sidebar/RouteComparisonCard';

function makeEastSegment(lengthMeters: number): [number, number][] {
  const baseLat = 18.52;
  const mLon = 111320 * Math.cos((baseLat * Math.PI) / 180);
  return [
    [baseLat, 73.85],
    [baseLat, 73.85 + lengthMeters / mLon],
  ];
}

describe('Item 1: safety unknown UI + known-factor breakdown when lit data is insufficient', () => {
  it('marks overall score "Safety unknown" while preserving known factor shares', () => {
    const route = makeEastSegment(1000);
    const midLon = (route[0][1] + route[1][1]) / 2;
    const ctx: OsmSafetyContext = {
      available: true,
      source: 'OpenStreetMap (preloaded extract, ODbL)',
      ways: [{ lit: 'unknown', highway: 'primary', coords: route }],
      places: [{ amenity: 'hospital', lat: 18.52, lon: midLon, opening_hours: '24/7' }],
    };
    const res = evaluateRouteWithOsmContext(route, ctx, new Date('2026-12-25T16:30:00Z'));
    expect(res.hasSafetyScore).toBe(false);
    expect(res.score).toBeNull();
    expect(res.reason).toMatch(/safety unknown/i);
    expect(res.reason).toMatch(/not enough data to rate/i);
    expect(res.mainRoadShare).toBe(1);
    expect(res.emergencyShare).toBe(1);
    expect(res.factors.transit).toBe(1);
    expect(res.factors.emergency).toBe(1);
  });

  it('displays "Safety unknown", missing-Safest explanation, and known factors in RouteComparisonCard', () => {
    const coords = makeEastSegment(1000);
    const safe = {
      ...calculateSafestRoute(coords, 1000, 'pedestrian', [], 12, [], 'osrm', false),
      hasSafetyScore: false,
      noSafetySelection: true,
      osmContextAvailable: true,
      litCoveragePct: 1,
      scoreUnavailableReason: 'Safety unknown — Not enough data to rate (street lighting known for 1% of route; 50% required).',
    };
    const fastest = {
      ...calculateFastestRoute(coords, 1000, 'pedestrian', [], 12, [], 'osrm', false),
      hasSafetyScore: false,
      osmContextAvailable: true,
      litCoveragePct: 1,
      dataSourceLabel: 'OpenStreetMap (preloaded extract, ODbL)',
      scoreUnavailableReason: 'Safety unknown — Not enough data to rate (street lighting known for 1% of route; 50% required).',
      factors: {
        lighting: 0,
        activity: 0.06,
        transit: 0.99,
        emergency: 0.73,
        incidentPenalty: 0,
        compositeScore: 0,
      },
    };
    const balanced = { ...fastest, id: 'route_balanced', routeType: 'balanced' as const };

    const html = renderToStaticMarkup(
      React.createElement(RouteComparisonCard, {
        routes: {
          safe,
          balanced,
          fastest,
          safeUnavailableReason: 'Safety unknown: fewer than 50% of roads have street-lighting data, so no Safest option was picked.',
        },
        activeRouteId: 'route_balanced',
        onSelectRoute: () => {},
      })
    );

    expect(html).toContain('Safety unknown');
    expect(html).toContain('No Safest route selected');
    expect(html).toContain('99%'); // Main roads
    expect(html).toContain('73%'); // Police/hospital within 500 m
    expect(html).toContain('6%');  // Open places nearby
    expect(html).toContain('Unknown (1% lit-tagged)');
  });
});
