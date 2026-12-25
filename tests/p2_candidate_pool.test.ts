import { describe, it, expect, vi, afterEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { findCorridorWaypoints, selectRoutesFromPool } from '../src/engine/routing/routeHelpers';
import { getOrchestratedRoutes, clearOrchestratorCache } from '../src/engine/routing/routeOrchestrator';
import { getRoadAlignedRoutes } from '../src/services/roadRoutingService';
import { RouteComparisonCard } from '../src/components/Sidebar/RouteComparisonCard';

function lineAtLat(lat: number): [number, number][] {
  return [
    [lat, 78.0],
    [lat, 78.015],
    [lat, 78.03],
  ];
}

describe('P2: Unified candidate pool, beta weighting, and honest card deduplication', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    clearOrchestratorCache();
  });

  it('findCorridorWaypoints returns up to 5 distinct real places near a Pune corridor and never invents points', () => {
    // Hinjawadi Phase 1 -> Shivajinagar has multiple real indexed havens/landmarks nearby
    const wps = findCorridorWaypoints([18.5912, 73.7389], [18.5320, 73.8520], 5);
    expect(wps.length).toBeGreaterThanOrEqual(2);
    expect(wps.length).toBeLessThanOrEqual(5);

    // Remote area with no real places returns empty
    expect(findCorridorWaypoints([23.0, 78.0], [23.02, 78.02], 5)).toEqual([]);
  });

  it('selectRoutesFromPool picks Fastest, Safest (<= 1.3x fastest time), and Balanced using w = beta / 1.5', () => {
    const pool = [
      { coordinates: lineAtLat(23.00), distanceMeters: 3000, durationMinutes: 10, score: 50 },
      { coordinates: lineAtLat(23.01), distanceMeters: 3300, durationMinutes: 11, score: 75 },
      { coordinates: lineAtLat(23.02), distanceMeters: 3800, durationMinutes: 12.8, score: 80 },
      { coordinates: lineAtLat(23.03), distanceMeters: 4500, durationMinutes: 15, score: 95 }, // > 1.3x (13 min) -> too long!
    ];

    const pick0 = selectRoutesFromPool(pool, 0);
    expect(pick0.fastest.durationMinutes).toBe(10);
    expect(pick0.safest?.durationMinutes).toBe(12.8); // ignores 15 min (> 13 min)
    expect(pick0.balanced.durationMinutes).toBe(10); // beta=0 -> w=0 -> fastest

    const pickMid = selectRoutesFromPool(pool, 0.75); // w = 0.5 -> B wins (0.675 < 0.74 < 0.75)
    expect(pickMid.balanced.durationMinutes).toBe(11);

    const pickHigh = selectRoutesFromPool(pool, 1.5); // w = 1.0 -> C wins (0.20 < 0.25)
    expect(pickHigh.balanced.durationMinutes).toBe(12.8);
  });

  it('states the true reason when candidates collapse to the same road (1 road / too long / did not score higher)', () => {
    const one = selectRoutesFromPool([
      { coordinates: lineAtLat(23.0), distanceMeters: 3000, durationMinutes: 10, score: 60 },
    ], 0.8);
    expect(one.sameRoadReason).toMatch(/one road/i);

    const tooLong = selectRoutesFromPool([
      { coordinates: lineAtLat(23.0), distanceMeters: 3000, durationMinutes: 10, score: 60 },
      { coordinates: lineAtLat(23.02), distanceMeters: 5000, durationMinutes: 15, score: 90 },
    ], 0.8);
    expect(tooLong.safest?.durationMinutes).toBe(10);
    expect(tooLong.sameRoadReason).toMatch(/too long/i);

    const lowerScore = selectRoutesFromPool([
      { coordinates: lineAtLat(23.0), distanceMeters: 3000, durationMinutes: 10, score: 85 },
      { coordinates: lineAtLat(23.02), distanceMeters: 3400, durationMinutes: 11, score: 60 },
    ], 0.8);
    expect(lowerScore.safest?.durationMinutes).toBe(10);
    expect(lowerScore.sameRoadReason).toMatch(/did not score higher/i);
  });

  it('does not pick a Safest route when no candidate has a safety score', () => {
    const noScore = selectRoutesFromPool([
      { coordinates: lineAtLat(23.0), distanceMeters: 3000, durationMinutes: 10, score: null },
      { coordinates: lineAtLat(23.02), distanceMeters: 3400, durationMinutes: 11, score: null },
    ], 0.8);
    expect(noScore.safest).toBeNull();
    expect(noScore.noSafestReason).toMatch(/score|data/i);
  });

  it('passes beta from getRoadAlignedRoutes -> getOrchestratedRoutes so slider changes Balanced choice', async () => {
    const origin: [number, number] = [23.0, 78.0];
    const dest: [number, number] = [23.0, 78.03];
    const candFast = {
      distance: 3000,
      duration: 600, // 10 min
      geometry: { type: 'LineString', coordinates: [[78.0, 23.0], [78.015, 23.0], [78.03, 23.0]] },
      legs: [{ steps: [] }],
    };
    const candSafe = {
      distance: 3600,
      duration: 750, // 12.5 min (<= 1.3x)
      geometry: { type: 'LineString', coordinates: [[78.0, 23.0], [78.015, 23.01], [78.03, 23.0]] },
      legs: [{ steps: [] }],
    };

    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const u = String(input);
      if (u.includes('/api/mappls/')) return new Response('{}', { status: 503 });
      if (u.includes('/api/safety/osm-context')) {
        return new Response(JSON.stringify({
          available: true,
          source: 'OpenStreetMap Overpass',
          ways: [
            { lit: 'no', highway: 'residential', coords: [[23.0, 78.0], [23.0, 78.03]] },
            { lit: 'yes', highway: 'primary', coords: [[23.0, 78.0], [23.01, 78.015], [23.0, 78.03]] },
          ],
          places: [],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response(JSON.stringify({ routes: [candFast, candSafe] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }));

    const lowBeta = await getRoadAlignedRoutes(origin, dest, 0.0, [], 'four_wheeler');
    const highBeta = await getRoadAlignedRoutes(origin, dest, 1.5, [], 'four_wheeler');
    expect(lowBeta.balanced.durationMinutes).toBe(10);
    expect(highBeta.balanced.durationMinutes).toBe(13);
    expect(highBeta.balanced.betaUsed).toBe(1.5);

    // 1-candidate case renders a single deduplicated card in RouteComparisonCard with the true reason
    clearOrchestratorCache();
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const u = String(input);
      if (u.includes('/api/mappls/')) return new Response('{}', { status: 503 });
      if (u.includes('/api/safety/osm-context')) {
        return new Response(JSON.stringify({
          available: true,
          source: 'OpenStreetMap Overpass',
          ways: [{ lit: 'yes', highway: 'primary', coords: [[23.0, 78.0], [23.0, 78.03]] }],
          places: [],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response(JSON.stringify({ routes: [candFast] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }));
    const single = await getOrchestratedRoutes(origin, dest, 'four_wheeler', [], new Date(), 'en', 0.8);
    const html = renderToStaticMarkup(
      React.createElement(RouteComparisonCard, {
        routes: { safe: single.safe, balanced: single.balanced, fastest: single.fastest },
        activeRouteId: 'route_safe',
        onSelectRoute: () => {},
      })
    );
    const cardMatches = html.match(/data-testid="route-card-/g) || [];
    expect(cardMatches.length).toBe(1);
    expect(html.toLowerCase()).toContain('one road');
  });
});
