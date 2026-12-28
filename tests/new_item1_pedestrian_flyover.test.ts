import { describe, it, expect, vi, afterEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { auditPedestrianRoute, type OsmSafetyContext } from '../src/engine/routing/safetyScoring';
import { getOrchestratedRoutes, clearOrchestratorCache } from '../src/engine/routing/routeOrchestrator';
import { calculateFastestRoute } from '../src/engine/routing/fastestRouteEngine';
import { calculateSafestRoute } from '../src/engine/routing/safestRouteEngine';
import { calculateSwiftSafeRoute } from '../src/engine/routing/swiftSafeRouteEngine';
import { RouteComparisonCard } from '../src/components/Sidebar/RouteComparisonCard';

const ORIGIN: [number, number] = [18.5913, 73.7389];
const DEST: [number, number] = [18.5289, 73.8744];

const FLYOVER_ROUTE: [number, number][] = [
  ORIGIN,
  [18.5950, 73.7600], // matches flyover bridge + foot=no underpass
  [18.5600, 73.8150],
  DEST,
];

const SERVICE_FOOT_ROUTE: [number, number][] = [
  ORIGIN,
  [18.5750, 73.7650], // different corridor ~2km south, legal footway/tertiary
  [18.5450, 73.8250],
  DEST,
];

describe('New Item 1: Pedestrian Flyover & OSM Access Audit', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    clearOrchestratorCache();
  });

  it('detects prohibited segments (foot=no, motorroad, motorway) and unverified flyover bridges', () => {
    const ctxWithUnderpassAndBridge: OsmSafetyContext = {
      available: true,
      source: 'OpenStreetMap',
      ways: [
        {
          lit: 'unknown',
          highway: 'primary',
          bridge: true,
          coords: [[18.5913, 73.7389], [18.5950, 73.7600]],
        },
        {
          lit: 'yes',
          highway: 'primary',
          foot: 'no',
          coords: [[18.5950, 73.7600], [18.5600, 73.8150]],
        },
        {
          lit: 'unknown',
          highway: 'primary',
          coords: [[18.5600, 73.8150], DEST],
        },
      ],
      places: [],
    };

    const audit = auditPedestrianRoute(FLYOVER_ROUTE, ctxWithUnderpassAndBridge);
    expect(audit.status).toBe('prohibited');
    expect(audit.prohibitedSamples).toBeGreaterThan(0);
    expect(audit.unverifiedBridgeSamples).toBeGreaterThan(0);
    expect(audit.hasPedestrianEvidence).toBe(false);
    expect(audit.warnings.some((w) => /bridge|flyover/i.test(w))).toBe(true);

    const ctxFootway: OsmSafetyContext = {
      available: true,
      source: 'OpenStreetMap',
      ways: [
        {
          lit: 'yes',
          highway: 'footway',
          sidewalk: 'both',
          coords: SERVICE_FOOT_ROUTE,
        },
      ],
      places: [],
    };

    const legalAudit = auditPedestrianRoute(SERVICE_FOOT_ROUTE, ctxFootway);
    expect(legalAudit.status).toBe('verified');
    expect(legalAudit.prohibitedSamples).toBe(0);
    expect(legalAudit.hasPedestrianEvidence).toBe(true);
  });

  it('rejects Mappls walking route crossing foot=no tunnel/motorroad and selects legal OSRM foot corridor', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/mappls/route')) {
        return new Response(
          JSON.stringify({
            source: 'mappls',
            routes: [
              {
                coordinates: FLYOVER_ROUTE,
                distanceMeters: 17600,
                durationMinutes: 261,
                maneuvers: [],
                source: 'mappls',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('routing.openstreetmap.de/routed-foot')) {
        return new Response(
          JSON.stringify({
            code: 'Ok',
            routes: [
              {
                distance: 19800,
                duration: 15800,
                geometry: { coordinates: SERVICE_FOOT_ROUTE.map(([lat, lon]) => [lon, lat]) },
                legs: [{ steps: [] }],
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/api/safety/osm-context')) {
        return new Response(
          JSON.stringify({
            available: true,
            source: 'OpenStreetMap (cached)',
            ways: [
              { lit: 'unknown', highway: 'primary', bridge: true, coords: [[18.5913, 73.7389], [18.5950, 73.7600]] },
              { lit: 'unknown', highway: 'primary', foot: 'no', coords: [[18.5950, 73.7600], [18.5600, 73.8150]] },
              { lit: 'unknown', highway: 'tertiary', sidewalk: 'both', coords: SERVICE_FOOT_ROUTE },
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
    expect(res.fastest.engineSource).toBe('osrm');
    expect(res.balanced.engineSource).toBe('osrm');
    expect(res.balanced.pedestrianAudit?.prohibitedSamples).toBe(0);
    expect(res.balanced.pedestrianAudit?.hasPedestrianEvidence).toBe(true);
  });

  it('rejects all candidates and throws an honest error when every candidate crosses a prohibited walking segment', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('routing.openstreetmap.de/routed-foot')) {
        return new Response(
          JSON.stringify({
            code: 'Ok',
            routes: [
              {
                distance: 17600,
                duration: 15660,
                geometry: { coordinates: FLYOVER_ROUTE.map(([lat, lon]) => [lon, lat]) },
                legs: [{ steps: [] }],
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/api/safety/osm-context')) {
        return new Response(
          JSON.stringify({
            available: true,
            source: 'OpenStreetMap',
            ways: [{ lit: 'yes', highway: 'motorway', motorroad: true, coords: FLYOVER_ROUTE }],
            places: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(getOrchestratedRoutes(ORIGIN, DEST, 'pedestrian', [])).rejects.toThrow(/prohibited|walking/i);
  });

  it('displays explicit flyover/unverified-access warnings on pedestrian route cards without false safety claims', () => {
    const fastest = {
      ...calculateFastestRoute(SERVICE_FOOT_ROUTE, 5000, 'pedestrian', [], 60, [], 'osrm', false),
      hasSafetyScore: false,
      litCoveragePct: 0,
      pedestrianAudit: {
        status: 'partial' as const,
        prohibitedSamples: 0,
        unverifiedBridgeSamples: 4,
        verifiedPedestrianSamples: 10,
        unknownAccessSamples: 90,
        totalSamples: 100,
        verifiedPedestrianPct: 10,
        unknownAccessPct: 90,
        prohibitedReasons: [],
        warnings: [
          'Crosses bridge/flyover segments (~100 m) without OSM footway or sidewalk tags — verify footpath access.',
          'Pedestrian access & sidewalks unverified on 90% of this route in OpenStreetMap.',
        ],
        hasPedestrianEvidence: false,
      },
    };
    const balanced = { ...calculateSwiftSafeRoute(SERVICE_FOOT_ROUTE, 5000, 'pedestrian', [], 60, [], 'osrm', false), ...fastest, id: 'route_balanced', routeType: 'balanced' as const };
    const safe = { ...calculateSafestRoute(SERVICE_FOOT_ROUTE, 5000, 'pedestrian', [], 60, [], 'osrm', false), ...fastest, id: 'route_safe', routeType: 'safe' as const, noSafetySelection: true };

    const html = renderToStaticMarkup(
      React.createElement(RouteComparisonCard, {
        routes: { fastest, balanced, safe, safeUnavailableReason: 'Safety unknown' },
        activeRouteId: 'route_balanced',
        onSelectRoute: () => {},
      })
    );

    expect(html).toContain('flyover');
    expect(html).toContain('unverified on 90%');
    expect(html.toLowerCase()).not.toContain('pedestrian-safe');
  });
});
