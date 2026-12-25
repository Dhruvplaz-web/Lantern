import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import fs from 'node:fs';
import { SAFETY_SCORE_CONFIG } from '../src/config/safetyScoreConfig';
import { evaluateRouteWithOsmContext, OsmSafetyContext } from '../src/engine/routing/safetyScoring';
import { evaluateCorridorFactors } from '../src/engine/routing/routeHelpers';
import { applyWeatherAdjustment } from '../src/engine/routing/applyWeatherAdjustment';
import { calculateSafestRoute } from '../src/engine/routing/safestRouteEngine';
import { calculateFastestRoute } from '../src/engine/routing/fastestRouteEngine';
import { RouteComparisonCard } from '../src/components/Sidebar/RouteComparisonCard';

function makeEastSegment(lengthMeters: number, latOffsetM = 0): [number, number][] {
  const baseLat = 18.52 + latOffsetM / 111320;
  const mLon = 111320 * Math.cos((18.52 * Math.PI) / 180);
  return [
    [baseLat, 73.85],
    [baseLat, 73.85 + lengthMeters / mLon],
  ];
}

describe('P6: OSM-backed safety scoring, 50% lit gate, same weather rule, no hardcoded circles/dark spots', () => {
  it('keeps weights 45/25/20/10 and 50% lit threshold in one config', () => {
    expect(SAFETY_SCORE_CONFIG.sampleIntervalMeters).toBe(25);
    expect(SAFETY_SCORE_CONFIG.wayMatchMaxDistanceMeters).toBe(15);
    expect(SAFETY_SCORE_CONFIG.emergencyRadiusMeters).toBe(500);
    expect(SAFETY_SCORE_CONFIG.minLitKnownShare).toBe(0.5);
    expect(SAFETY_SCORE_CONFIG.weights).toEqual({
      litKnownShare: 0.45,
      openPlaceShare: 0.25,
      emergencyShare: 0.20,
      mainRoadShare: 0.10,
    });
  });

  it('returns no score ("Not enough data to rate") when lit is known for < 50% of route length', () => {
    const route = makeEastSegment(1000);
    // Only first 300 m has lit=yes (30% < 50%), rest is lit=unknown
    const split = makeEastSegment(300);
    const restStart = split[1];
    const ctx: OsmSafetyContext = {
      available: true,
      source: 'OpenStreetMap Overpass',
      ways: [
        { lit: 'yes', highway: 'primary', coords: split },
        { lit: 'unknown', highway: 'primary', coords: [restStart, route[1]] },
      ],
      places: [],
    };
    const res = evaluateRouteWithOsmContext(route, ctx, new Date('2026-12-25T16:30:00Z')); // 22:00 IST
    expect(res.hasSafetyScore).toBe(false);
    expect(res.score).toBeNull();
    expect(res.litCoverage).toBeLessThan(0.5);
    expect(res.reason).toMatch(/Not enough data to rate/i);
  });

  it('matches ways within 15 m with similar direction and computes 45/25/20/10 score when >= 50% lit known', () => {
    const route = makeEastSegment(500);
    const midLon = (route[0][1] + route[1][1]) / 2;
    const crossStreet: [number, number][] = [
      [18.515, midLon],
      [18.525, midLon],
    ];
    const ctx: OsmSafetyContext = {
      available: true,
      source: 'OpenStreetMap Overpass',
      ways: [
        // Perpendicular cross-street is tagged lit=no, must NOT match east-west route
        { lit: 'no', highway: 'residential', coords: crossStreet },
        // Parallel aligned primary road within 5 m is lit=yes
        { lit: 'yes', highway: 'primary', coords: makeEastSegment(500, 5) },
      ],
      places: [
        // Open 24/7 hospital at midpoint -> satisfies open place (around midpoint) and within 500 m of hospital
        { amenity: 'hospital', lat: 18.52, lon: midLon, opening_hours: '24/7' },
      ],
    };

    const res = evaluateRouteWithOsmContext(route, ctx, new Date('2026-12-25T16:30:00Z'));
    expect(res.hasSafetyScore).toBe(true);
    expect(res.litCoverage).toBeGreaterThanOrEqual(0.95);
    expect(res.litShareAmongKnown).toBe(1);
    expect(res.emergencyShare).toBe(1);
    expect(res.mainRoadShare).toBe(1);
    expect(res.score).toBeGreaterThan(75);
  });

  it('applies the exact same weather rule to Fastest, Safe, and Balanced routes', () => {
    const coords = makeEastSegment(1000);
    const safe = calculateSafestRoute(coords, 1000, 'pedestrian', [], 12, [], 'osrm', false);
    const fastest = { ...calculateFastestRoute(coords, 1000, 'pedestrian', [], 12, [], 'osrm', false), safetyScore: safe.safetyScore };
    const balanced = { ...safe, id: 'route_balanced', routeType: 'balanced' as const };

    const adjusted = applyWeatherAdjustment(
      { safe, fastest, balanced },
      { mode: 'rain', lightingMultiplier: 0.75, scorePenalty: 12 }
    );
    expect(adjusted.fastest.safetyScore).toBe(adjusted.safe.safetyScore);
    expect(adjusted.balanced.safetyScore).toBe(adjusted.safe.safetyScore);
  });

  it('does not count the 3 hardcoded OpenCity circles or unsourced PUNE_DARK_SPOTS', () => {
    // Kothrud circle center [18.5074, 73.8077] and Sus Khind dark spot [18.5620, 73.7690]
    const kothrudCoords: [number, number][] = [
      [18.5074, 73.8077],
      [18.5084, 73.8087],
    ];
    const susDarkSpotCoords: [number, number][] = [
      [18.5620, 73.7690],
      [18.5410, 73.7730],
    ];
    const fKothrud = evaluateCorridorFactors(kothrudCoords, []);
    const fRemote = evaluateCorridorFactors([[23.0, 78.0], [23.001, 78.001]], []);
    expect(fKothrud.lighting).toBe(fRemote.lighting);

    const fSus = evaluateCorridorFactors(susDarkSpotCoords, []);
    expect(fSus.incidentPenalty).toBe(0);
  });

  it('displays "Not enough data to rate" plus data coverage and source on RouteComparisonCard', () => {
    const coords = makeEastSegment(1000);
    const altCoords = makeEastSegment(1000, 120);
    const safe = {
      ...calculateSafestRoute(coords, 1000, 'pedestrian', [], 12, [], 'osrm', false),
      hasSafetyScore: false,
      noSafetySelection: true,
      scoreUnavailableReason: 'Not enough data to rate',
    };
    const fastest = {
      ...calculateFastestRoute(altCoords, 1000, 'pedestrian', [], 12, [], 'osrm', false),
      hasSafetyScore: false,
      scoreUnavailableReason: 'Not enough data to rate',
      litCoveragePct: 18,
      dataSourceLabel: 'OpenStreetMap Overpass',
    };
    const balanced = { ...fastest, id: 'route_balanced', routeType: 'balanced' as const };
    const html = renderToStaticMarkup(
      React.createElement(RouteComparisonCard, {
        routes: { safe, balanced, fastest, safeUnavailableReason: 'Not enough data to rate' },
        activeRouteId: 'route_fastest',
        onSelectRoute: () => {},
      })
    );
    expect(html).toContain('Not enough data to rate');
    expect(html).toContain('18%');
    expect(html).toContain('OpenStreetMap Overpass');
  });

  it('documents the scoring formula and weights in docs/SAFETY_SCORE.md', () => {
    const doc = fs.readFileSync('docs/SAFETY_SCORE.md', 'utf8');
    expect(doc).toContain('45%');
    expect(doc).toContain('25%');
    expect(doc).toContain('20%');
    expect(doc).toContain('10%');
    expect(doc).toContain('50%');
  });
});
