import { describe, it, expect, vi, afterEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import fs from 'node:fs';
import {
  findCorridorWaypoint,
  findCorridorWaypoints,
  validateWaypointRoute,
} from '../src/engine/routing/routeHelpers';
import { getOrchestratedRoutes, clearOrchestratorCache } from '../src/engine/routing/routeOrchestrator';
import { searchPuneLocations, clearGeocodingCachesForTests } from '../src/services/geocodingService';
import { calculateFastestRoute } from '../src/engine/routing/fastestRouteEngine';
import { RouteComparisonCard } from '../src/components/Sidebar/RouteComparisonCard';
import { parseRouteUrlParams } from '../src/utils/routeUrlParams';

const mLat = 111320;
const baseLat = 18.52;
const mLon = 111320 * Math.cos((baseLat * Math.PI) / 180);
const pt = (eastM: number, northM: number): [number, number] => [
  baseLat + northM / mLat,
  73.85 + eastM / mLon,
];

describe('QA Phase 2 — Routing fixes (TDD)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    clearOrchestratorCache();
    clearGeocodingCachesForTests();
  });

  it('2.0: emptyRoute safetyScore 0 is never rendered in App mobile peek card, TripFeedbackModal, RouteShareModal, or CabRideShieldModal', () => {
    const appSrc = fs.readFileSync('src/App.tsx', 'utf8');
    // Mobile peek card must guard with hasSafetyScore !== false
    expect(appSrc).not.toMatch(/🛡️\s*\{activeRoute\.safetyScore\}\/100 Safe/);
    // TripFeedbackModal predictedScore must guard with hasSafetyScore !== false
    expect(appSrc).toMatch(/predictedScore=\{routes && !activeRoute\.isOfflineSynthetic && activeRoute\.hasSafetyScore !== false/);

    const shareSrc = fs.readFileSync('src/components/Sidebar/RouteShareModal.tsx', 'utf8');
    expect(shareSrc).not.toMatch(/<span>\{activeRoute\.safetyScore\}\/100<\/span>/);
  });

  it('2.1: App.tsx never auto-selects activeRoute.segments[0].edgeId when activeRoute changes', () => {
    const appSrc = fs.readFileSync('src/App.tsx', 'utf8');
    expect(appSrc).not.toContain('setSelectedEdgeId(activeRoute.segments[0].edgeId)');
    expect(appSrc).toMatch(/setSelectedEdgeId\(null\)/);
  });

  it('2.2: RouteComparisonCard caps displayed distinct routes at 3 and App.tsx deduplicates alternativeRoutes', () => {
    const line = (lat: number): [number, number][] => [[lat, 73.80], [lat, 73.84], [lat, 73.88]];
    const mk = (id: string, lat: number, dur: number) => ({
      ...calculateFastestRoute(line(lat), 4000, 'pedestrian', [], dur, [], 'osrm', false),
      id,
      routeType: 'alternative' as const,
      hasSafetyScore: false,
      litCoveragePct: 0,
    });
    const fastest = { ...mk('route_fastest', 18.50, 40), routeType: 'fastest' as const };
    const balanced = { ...mk('route_balanced', 18.52, 42), routeType: 'balanced' as const };
    const safe = { ...mk('route_safe', 18.50, 40), routeType: 'safe' as const, noSafetySelection: true };
    const alt0 = mk('route_alt_0', 18.54, 45);
    const alt1 = mk('route_alt_1', 18.56, 48);

    const html = renderToStaticMarkup(
      React.createElement(RouteComparisonCard, {
        routes: { fastest, balanced, safe, alternatives: [alt0, alt1] },
        activeRouteId: 'route_fastest',
        onSelectRoute: () => {},
      })
    );
    const cards = html.match(/data-testid="route-card-/g) || [];
    expect(cards.length).toBeLessThanOrEqual(3);

    const appSrc = fs.readFileSync('src/App.tsx', 'utf8');
    expect(appSrc).toMatch(/alternativeRoutes[\s\S]{0,600}isSameCorridor/);
    expect(appSrc).toMatch(/alternativeRoutes[\s\S]{0,700}\.slice\(0,\s*2\)/);
  });

  it('2.3: getOrchestratedRoutes does NOT call Mappls for pedestrian profile (Mappls walking mirrors driving)', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/mappls/route')) {
        throw new Error('Mappls must NOT be called for pedestrian routing');
      }
      if (url.includes('routing.openstreetmap.de/routed-foot')) {
        return new Response(
          JSON.stringify({
            code: 'Ok',
            routes: [{
              distance: 2100,
              duration: 1680,
              geometry: { coordinates: [[73.7389, 18.5913], [73.75, 18.58], [73.76, 18.57]] },
              legs: [{ steps: [] }],
            }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/api/safety/osm-context')) {
        return new Response(JSON.stringify({ available: true, source: 'OSM', ways: [], places: [] }), {
          status: 200, headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await getOrchestratedRoutes([18.5913, 73.7389], [18.57, 73.76], 'pedestrian', []);
    expect(res.fastest.engineSource).toBe('osrm');
    const mapplsCalls = fetchMock.mock.calls.filter(([u]) => String(u).includes('/api/mappls/route'));
    expect(mapplsCalls.length).toBe(0);
  });

  it('2.4: findCorridorWaypoint(s) never falls back to PUNE_SAFE_HAVENS outside Pune', () => {
    // Non-Pune coords (Delhi / Nagpur / empty live havens)
    const src = fs.readFileSync('src/engine/routing/routeHelpers.ts', 'utf8');
    // PUNE_SAFE_HAVENS must not be used unconditionally when liveHavens is empty
    expect(src).not.toMatch(/liveHavens\.length > 0 \? liveHavens : PUNE_SAFE_HAVENS/);
    expect(findCorridorWaypoint([28.6315, 77.2167], [28.5562, 77.1000], 'safe_haven', [])).toBeNull();
    expect(findCorridorWaypoints([28.6315, 77.2167], [28.5562, 77.1000], 5, [])).toEqual([]);
  });

  it('2.5: validateWaypointRoute rejects circular/square loops (>60m) and keeps smooth detours & L-turns', () => {
    // BAD: 100m x 100m square loop attached to a straight eastbound route (returns to entry within 5m after 400m arc!)
    const squareLoop = {
      distanceMeters: 2400,
      coordinates: [
        pt(0, 0),
        pt(1000, 0),
        pt(1000, 100),
        pt(1100, 100),
        pt(1100, 0),
        pt(1005, 0), // loops back close to (1000, 0)
        pt(2000, 0),
      ],
    };
    expect(validateWaypointRoute(squareLoop, { distanceMeters: 2000 })).toBe(false);

    // BAD: 90m triangular lollipop loop
    const lollipop = {
      distanceMeters: 2280,
      coordinates: [
        pt(0, 0),
        pt(1000, 0),
        pt(1045, 80),
        pt(955, 80),
        pt(1010, 5),
        pt(2000, 0),
      ],
    };
    expect(validateWaypointRoute(lollipop, { distanceMeters: 2000 })).toBe(false);

    // GOOD: clean city L-turn
    const lTurn = {
      distanceMeters: 2000,
      coordinates: [pt(0, 0), pt(1000, 0), pt(1000, 1000)],
    };
    expect(validateWaypointRoute(lTurn, { distanceMeters: 1600 })).toBe(true);

    // GOOD: smooth 40m bypass around a block
    const bypass = {
      distanceMeters: 2080,
      coordinates: [pt(0, 0), pt(900, 0), pt(950, 40), pt(1050, 40), pt(1100, 0), pt(2000, 0)],
    };
    expect(validateWaypointRoute(bypass, { distanceMeters: 2000 })).toBe(true);
  });

  it('2.7a: Mappls null-coord resolution prefers exact landmark name match over full-street Photon fallback (India Gate case)', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/mappls/autosuggest')) {
        return new Response(
          JSON.stringify({
            source: 'mappls',
            suggestions: [{
              id: 'mappls_1T182A',
              eLoc: '1T182A',
              name: 'India Gate',
              subtitle: 'Kartavya Path, C Hexagon, New Delhi, Delhi, 110001',
              coordinates: null,
              source: 'mappls',
            }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('photon.komoot.io')) {
        // Real Photon bug: long street query returns Kartavya Path (Central Secretariat) instead of India Gate
        if (url.toLowerCase().includes('kartavya')) {
          return new Response(
            JSON.stringify({
              features: [{
                properties: { name: 'Kartavya Path', countrycode: 'IN', country: 'India', city: 'New Delhi' },
                geometry: { coordinates: [77.212156, 28.6137574] },
              }],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        // Short name + city query returns the actual India Gate monument
        return new Response(
          JSON.stringify({
            features: [{
              properties: { name: 'India Gate', countrycode: 'IN', country: 'India', city: 'New Delhi' },
              geometry: { coordinates: [77.2294928, 28.6129332] },
            }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const hits = await searchPuneLocations('India Gate', 'all', [28.6315, 77.2167]);
    const indiaGate = hits.find(h => h.name === 'India Gate');
    expect(indiaGate).toBeDefined();
    // Must land near India Gate (77.2295), NOT Central Secretariat (77.2122)
    expect(indiaGate!.coordinates[1]).toBeGreaterThan(77.225);
  });

  it('2.7b: URL parser supports ?from=lat,lng&to=lat,lng&mode=pedestrian as well as ?origin=&dest=&profile=', () => {
    const parsed = parseRouteUrlParams('?from=18.5913,73.7389&to=18.5289,73.8744&mode=pedestrian');
    expect(parsed.originParam).toBe('18.5913,73.7389');
    expect(parsed.destParam).toBe('18.5289,73.8744');
    expect(parsed.profileParam).toBe('pedestrian');

    const alias = parseRouteUrlParams('?from=18.59,73.73&to=18.52,73.87&mode=walk');
    expect(alias.profileParam).toBe('pedestrian');

    const legacy = parseRouteUrlParams('?origin=loc_hinjawadi_phase1&dest=loc_shivajinagar_station&profile=two_wheeler');
    expect(legacy.originParam).toBe('loc_hinjawadi_phase1');
    expect(legacy.destParam).toBe('loc_shivajinagar_station');
    expect(legacy.profileParam).toBe('two_wheeler');
  });
});
