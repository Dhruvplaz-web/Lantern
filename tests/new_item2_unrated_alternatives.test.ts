import { describe, it, expect, vi, afterEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { getOrchestratedRoutes, clearOrchestratorCache } from '../src/engine/routing/routeOrchestrator';
import { getRoadAlignedRoutes } from '../src/services/roadRoutingService';
import { RouteComparisonCard } from '../src/components/Sidebar/RouteComparisonCard';

const ORIGIN: [number, number] = [18.5913, 73.7389];
const DEST: [number, number] = [18.5289, 73.8744];

const CORRIDOR_A: [number, number][] = [
  ORIGIN,
  [18.5780, 73.7700],
  [18.5500, 73.8200],
  DEST,
];

const CORRIDOR_B: [number, number][] = [
  ORIGIN,
  [18.6050, 73.7900],
  [18.5750, 73.8450],
  DEST,
];

describe('New Item 2: Show Distinct Alternative Routes & Candidate Rejections When Safety Unknown', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    clearOrchestratorCache();
  });

  it('keeps distinct real alternative corridors in routes.alternatives and renders multiple cards with Safety unknown', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const u = String(input);
      if (u.includes('/api/mappls/route')) {
        return new Response(
          JSON.stringify({
            source: 'mappls',
            routes: [
              { coordinates: CORRIDOR_A, distanceMeters: 17500, durationMinutes: 26, maneuvers: [], source: 'mappls' },
              { coordinates: CORRIDOR_B, distanceMeters: 19200, durationMinutes: 31, maneuvers: [], source: 'mappls' },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (u.includes('/api/safety/osm-context')) {
        // Under 50% lit coverage -> Safety unknown
        return new Response(
          JSON.stringify({
            available: true,
            source: 'OpenStreetMap (cached)',
            ways: [
              { lit: 'unknown', highway: 'primary', coords: CORRIDOR_A },
              { lit: 'unknown', highway: 'secondary', coords: CORRIDOR_B },
            ],
            places: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await getRoadAlignedRoutes(ORIGIN, DEST, 0.8, [], 'two_wheeler', new Date(), 'en');
    expect(res.safe.noSafetySelection).toBe(true);
    expect(res.alternatives && res.alternatives.length).toBeGreaterThanOrEqual(1);
    expect(res.candidateSummary?.totalFound).toBe(2);
    expect(res.candidateSummary?.distinctCorridors).toBe(2);

    const html = renderToStaticMarkup(
      React.createElement(RouteComparisonCard, {
        routes: res,
        activeRouteId: res.balanced.id,
        onSelectRoute: () => {},
      })
    );

    const cardCount = (html.match(/data-testid="route-card-/g) || []).length;
    expect(cardCount).toBe(2);
    expect(html).toContain('31');
    expect(html).toContain('19.2 km');
    expect(html).toContain('Safety unknown');
    expect(html).not.toContain('Safety-weighted');
    expect(html).toContain('data-testid="candidate-audit-summary"');
  });

  it('shows exact candidate counts and why candidates were rejected when only 1 permitted road remains', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const u = String(input);
      if (u.includes('/api/mappls/route')) {
        return new Response(
          JSON.stringify({
            source: 'mappls',
            routes: [
              { coordinates: CORRIDOR_A, distanceMeters: 17600, durationMinutes: 261, maneuvers: [], source: 'mappls' },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (u.includes('routing.openstreetmap.de/routed-foot')) {
        return new Response(
          JSON.stringify({
            code: 'Ok',
            routes: [
              {
                distance: 21000,
                duration: 16800,
                geometry: { coordinates: CORRIDOR_B.map(([lat, lon]) => [lon, lat]) },
                legs: [{ steps: [] }],
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (u.includes('/api/safety/osm-context')) {
        return new Response(
          JSON.stringify({
            available: true,
            source: 'OpenStreetMap',
            ways: [
              { lit: 'unknown', highway: 'primary', foot: 'no', coords: [[18.5780, 73.7700], [18.5500, 73.8200]] },
              { lit: 'unknown', highway: 'tertiary', sidewalk: 'both', coords: CORRIDOR_B },
            ],
            places: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await getOrchestratedRoutes(ORIGIN, DEST, 'pedestrian', [], new Date(), 'en', 0.8);
    expect(res.candidateSummary?.totalFound).toBe(2);
    expect(res.candidateSummary?.distinctCorridors).toBe(1);
    expect(res.candidateSummary?.rejected.some((r) => /walking prohibited/i.test(r.reason))).toBe(true);

    const html = renderToStaticMarkup(
      React.createElement(RouteComparisonCard, {
        routes: res,
        activeRouteId: res.balanced.id,
        onSelectRoute: () => {},
      })
    );
    expect(html).toContain('2 candidates found');
    expect(html).toContain('walking prohibited');
  });
});
