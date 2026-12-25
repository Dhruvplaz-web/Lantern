import { describe, it, expect, vi, afterEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { getOrchestratedRoutes, clearOrchestratorCache } from '../src/engine/routing/routeOrchestrator';
import { RouteComparisonCard } from '../src/components/Sidebar/RouteComparisonCard';

const ORIGIN: [number, number] = [18.5913, 73.7389];
const DEST: [number, number] = [18.5289, 73.8744];

const CORRIDOR_A: [number, number][] = [
  ORIGIN,
  [18.578, 73.77],
  [18.55, 73.82],
  DEST,
];

const CORRIDOR_B: [number, number][] = [
  ORIGIN,
  [18.605, 73.79],
  [18.575, 73.845],
  DEST,
];

describe('G1: More help nearby (not a safety rating) when safety is unknown', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    clearOrchestratorCache();
  });

  it('offers "More help nearby · Not a safety rating" with source and date when lit coverage < 50% and POIs differ', async () => {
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
        return new Response(
          JSON.stringify({
            available: true,
            source: 'OpenStreetMap (preloaded extract, ODbL)',
            data_date: '2026-12-01',
            ways: [
              { lit: 'unknown', highway: 'primary', coords: CORRIDOR_A },
              { lit: 'unknown', highway: 'primary', coords: CORRIDOR_B },
            ],
            places: [
              { amenity: 'police', lat: 18.605, lon: 73.79, opening_hours: '24/7' },
              { amenity: 'hospital', lat: 18.575, lon: 73.845, opening_hours: '24/7' },
              { amenity: 'pharmacy', lat: 18.59, lon: 73.817, opening_hours: '24/7' },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await getOrchestratedRoutes(ORIGIN, DEST, 'two_wheeler', [], new Date('2026-12-25T23:00:00+05:30'), 'en');
    expect(res.safe.noSafetySelection).toBe(true);
    expect(res.helpDataAvailable).toBe(true);
    expect(res.moreHelpNearbyRouteId).toBeTruthy();
    expect(res.helpDataDate).toBe('2026-12-01');

    const html = renderToStaticMarkup(
      React.createElement(RouteComparisonCard, {
        routes: res,
        activeRouteId: res.balanced.id,
        onSelectRoute: () => {},
      })
    );

    expect(html).toContain('More help nearby');
    expect(html).toContain('Not a safety rating');
    expect(html).toContain('2026-12-01');
    expect(html).not.toContain('Safety-weighted');
  });

  it('does NOT show "More help nearby" when open-place and police/hospital data is missing too', async () => {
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

    const res = await getOrchestratedRoutes(ORIGIN, DEST, 'two_wheeler', [], new Date('2026-12-25T23:00:00+05:30'), 'en');
    expect(res.safe.noSafetySelection).toBe(true);
    expect(res.helpDataAvailable).toBe(false);
    expect(res.moreHelpNearbyRouteId).toBeUndefined();

    const html = renderToStaticMarkup(
      React.createElement(RouteComparisonCard, {
        routes: res,
        activeRouteId: res.balanced.id,
        onSelectRoute: () => {},
      })
    );
    expect(html).not.toContain('data-testid="more-help-nearby-badge"');
    expect(html).toContain('help-data-missing-note');
  });
});
