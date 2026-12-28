import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect, beforeEach } from 'vitest';
import {
  evaluateCorridorFactors,
  isSameCorridor,
  countDistinctCorridors,
  analyzeRouteDivergence,
  findCorridorWaypoint,
} from '../src/engine/routing/routeHelpers';
import { calculateSafestRoute } from '../src/engine/routing/safestRouteEngine';
import { calculateSwiftSafeRoute } from '../src/engine/routing/swiftSafeRouteEngine';
import { calculateFastestRoute } from '../src/engine/routing/fastestRouteEngine';
import { RouteComparisonCard } from '../src/components/Sidebar/RouteComparisonCard';
import { DynamicEvent } from '../src/types/routing';

describe('Batch 2 — Distance-weighted corridor scoring & identical-road detection', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    (globalThis as any).localStorage = {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => store.set(k, String(v)),
      removeItem: (k: string) => store.delete(k),
      clear: () => store.clear(),
    };
  });

  it('identical geometry gives identical factor scores across Safe, SwiftSafe, and Fastest', () => {
    const coords: [number, number][] = [
      [18.5308, 73.8288],
      [18.5240, 73.8210],
      [18.5160, 73.8140],
      [18.5074, 73.8077],
    ];
    const maneuvers = [
      {
        id: 'm1',
        type: 'depart' as const,
        instruction: 'Head south on Senapati Bapat Road',
        roadName: 'Senapati Bapat Road',
        coordinates: coords[0],
        distanceMeters: 2200,
        durationSeconds: 180,
        safetyScore: 80,
        lightingLux: 40,
        isRecommended: true,
      },
      {
        id: 'm2',
        type: 'arrive' as const,
        instruction: 'Arrive at Paud Road',
        roadName: 'Paud Road',
        coordinates: coords[3],
        distanceMeters: 1800,
        durationSeconds: 150,
        safetyScore: 80,
        lightingLux: 40,
        isRecommended: true,
      },
    ];

    const f1 = evaluateCorridorFactors(coords, [], maneuvers);
    const f2 = evaluateCorridorFactors([...coords], [], [...maneuvers]);
    expect(f1).toEqual(f2);

    const safe = calculateSafestRoute(coords, 4000, 'four_wheeler', [], 8, maneuvers);
    const swift = calculateSwiftSafeRoute(coords, 4000, 'four_wheeler', [], 8, maneuvers);
    const fastest = calculateFastestRoute(coords, 4000, 'four_wheeler', [], 8, maneuvers);

    expect(safe.factors).toEqual(fastest.factors);
    expect(swift.factors).toEqual(fastest.factors);
    expect(safe.safetyScore).toBe(fastest.safetyScore);
    expect(swift.safetyScore).toBe(fastest.safetyScore);
  });

  it('different geometry with different surroundings gives different factor scores', () => {
    // Route A: passes right through well-lit Kothrud / Karve Road / Shivajinagar haven & OpenCity polygon corridor
    const havenRichCoords: [number, number][] = [
      [18.5074, 73.8077], // Kothrud Stand / MedPlus / Police
      [18.5070, 73.8180],
      [18.5070, 73.8295], // Sahyadri Hospital
      [18.5310, 73.8510], // Shivajinagar Metro & Police Nexus
    ];
    const majorRoadManeuvers = [
      {
        id: 'mr1',
        type: 'depart' as const,
        instruction: 'Head along Karve Road',
        roadName: 'Karve Road',
        coordinates: havenRichCoords[0],
        distanceMeters: 5000,
        durationSeconds: 400,
        safetyScore: 85,
        lightingLux: 45,
        isRecommended: true,
      },
    ];

    // Route B: peripheral unlit track far from OpenCity streetlight polygons & havens, hitting a dark spot / outage
    const isolatedCoords: [number, number][] = [
      [18.5342, 73.7915], // Pashan Tekdi dark spot
      [18.5408, 73.7712], // Sus Road unlit underpass dark spot
      [18.5460, 73.7580],
      [18.5520, 73.7450],
    ];
    const alleyManeuvers = [
      {
        id: 'al1',
        type: 'depart' as const,
        instruction: 'Take unpaved service track',
        roadName: 'Service Track',
        coordinates: isolatedCoords[0],
        distanceMeters: 5000,
        durationSeconds: 420,
        safetyScore: 30,
        lightingLux: 4,
        isRecommended: false,
      },
    ];
    const outageEvent: DynamicEvent = {
      id: 'ev_outage_test',
      title: 'Outage',
      description: 'Streetlight outage',
      type: 'streetlight_outage',
      coordinates: isolatedCoords[2],
      affectedEdgeIds: [],
      severity: 0.9,
      timestamp: Date.now(),
      active: true,
    };

    const richFactors = evaluateCorridorFactors(havenRichCoords, [], majorRoadManeuvers);
    const isolatedFactors = evaluateCorridorFactors(isolatedCoords, [outageEvent], alleyManeuvers);

    expect(richFactors.lighting).toBeGreaterThan(isolatedFactors.lighting);
    expect(richFactors.emergency).toBeGreaterThan(isolatedFactors.emergency);
    expect(richFactors.activity).toBeGreaterThan(isolatedFactors.activity);
    expect(isolatedFactors.incidentPenalty).toBeGreaterThan(richFactors.incidentPenalty);
    expect(richFactors.compositeScore).toBeGreaterThan(isolatedFactors.compositeScore);
  });

  it('isSameCorridor, countDistinctCorridors, and analyzeRouteDivergence accurately detect identical long (>300pt) polylines', () => {
    // Build a 360-point polyline with ~40m vertex spacing (similar to a 14 km OSRM route)
    const longCoords: [number, number][] = [];
    for (let i = 0; i < 360; i++) {
      longCoords.push([18.50 + i * 0.00035, 73.80 + i * 0.0002]);
    }
    const clonedCoords: [number, number][] = longCoords.map(([lat, lng]) => [lat, lng]);

    expect(isSameCorridor(longCoords, clonedCoords)).toBe(true);
    expect(
      countDistinctCorridors([
        { coordinates: longCoords },
        { coordinates: clonedCoords },
        { coordinates: [...clonedCoords] },
      ])
    ).toBe(1);

    const div = analyzeRouteDivergence(longCoords, clonedCoords, 35);
    expect(div.isIdentical).toBe(true);
  });

  it('RouteComparisonCard combines identical routes into one clearly labeled card without fake unlit-cuts claims', () => {
    const coords: [number, number][] = [
      [18.5308, 73.8288],
      [18.5200, 73.8180],
      [18.5074, 73.8077],
    ];
    const safe = {
      ...calculateSafestRoute(coords, 5800, 'four_wheeler', [], 6),
      isIdenticalToOtherRoutes: true,
      sameCorridorAsFastest: true,
    };
    const balanced = {
      ...calculateSwiftSafeRoute(coords, 5800, 'four_wheeler', [], 6),
      isIdenticalToOtherRoutes: true,
      sameCorridorAsFastest: true,
    };
    const fastest = {
      ...calculateFastestRoute(coords, 5800, 'four_wheeler', [], 6),
      isIdenticalToOtherRoutes: true,
      warningNotice: undefined,
    };

    const html = renderToStaticMarkup(
      React.createElement(RouteComparisonCard, {
        routes: { safe, balanced, fastest },
        activeRouteId: safe.id,
        onSelectRoute: () => {},
      })
    );

    expect(html).toContain('Single Viable Corridor');
    expect(html).toContain('COMBINED CORRIDOR');
    expect(html).not.toContain('4 High-Risk Unlit Cuts');
    expect(html).not.toContain('Generic GPS Default');
    // Only 1 combined card rendered instead of 3 duplicate cards
    const cardMatches = html.match(/class="gmaps-route-card/g) || [];
    expect(cardMatches).toHaveLength(1);
  });

  it('RouteComparisonCard marks distinct equal-score routes as Equal Safety with real distance/time deltas (never labeling one safer)', () => {
    const coordsA: [number, number][] = [
      [18.6186, 73.7483],
      [18.5900, 73.7650],
      [18.5590, 73.7860],
    ];
    const coordsB: [number, number][] = [
      [18.6186, 73.7483],
      [18.5800, 73.7520],
      [18.5590, 73.7860],
    ];
    const safe = {
      ...calculateSafestRoute(coordsA, 9400, 'four_wheeler', [], 11),
      safetyScore: 38,
      isIdenticalToOtherRoutes: false,
      sameCorridorAsFastest: false,
    };
    const balanced = {
      ...calculateSwiftSafeRoute(coordsB, 9300, 'four_wheeler', [], 10),
      safetyScore: 38,
      isIdenticalToOtherRoutes: false,
      sameCorridorAsFastest: false,
    };
    const fastest = {
      ...calculateFastestRoute(coordsB, 9000, 'four_wheeler', [], 10),
      safetyScore: 38,
      isIdenticalToOtherRoutes: false,
      sameCorridorAsFastest: false,
    };

    const html = renderToStaticMarkup(
      React.createElement(RouteComparisonCard, {
        routes: { safe, balanced, fastest },
        activeRouteId: safe.id,
        onSelectRoute: () => {},
      })
    );

    expect(html).toContain('Equal Safety (38/100)');
    expect(html).toContain('+0.4 km · +1 min vs Fastest');
    expect(html).not.toContain('Higher-Safety Alternative');
    expect(html).not.toContain('Continuous Lighting');
    expect(html).not.toContain('ROUTE CAUTION');
  });

  it('RouteComparisonCard labels distinct routes differing by < 3 safety points as Similar Safety (not safer)', () => {
    const coordsA: [number, number][] = [
      [18.5320, 73.8520],
      [18.5190, 73.8490],
      [18.5018, 73.8586],
    ];
    const coordsB: [number, number][] = [
      [18.5320, 73.8520],
      [18.5180, 73.8570],
      [18.5018, 73.8586],
    ];
    const safe = {
      ...calculateSafestRoute(coordsA, 5100, 'four_wheeler', [], 6),
      safetyScore: 48,
      isIdenticalToOtherRoutes: false,
      sameCorridorAsFastest: false,
    };
    const balanced = {
      ...calculateSwiftSafeRoute(coordsB, 4640, 'four_wheeler', [], 6),
      safetyScore: 47,
      isIdenticalToOtherRoutes: false,
      sameCorridorAsFastest: false,
    };
    const fastest = {
      ...calculateFastestRoute(coordsB, 4640, 'four_wheeler', [], 6),
      safetyScore: 47,
      isIdenticalToOtherRoutes: false,
      sameCorridorAsFastest: false,
    };

    const html = renderToStaticMarkup(
      React.createElement(RouteComparisonCard, {
        routes: { safe, balanced, fastest },
        activeRouteId: safe.id,
        onSelectRoute: () => {},
      })
    );

    expect(html).toContain('Similar Safety (48 vs 47)');
    expect(html).toContain('SIMILAR SAFETY (48 VS 47)');
    expect(html).toContain('+0.5 km · same time vs Fastest');
    expect(html).not.toContain('Higher-Safety Alternative');
    expect(html).not.toContain('Continuous Lighting');
    expect(html).not.toContain('ROUTE CAUTION');
  });

  it('findCorridorWaypoint picks distinct real parallel waypoints in Pune and returns null outside covered regions', () => {
    const wpSafe = findCorridorWaypoint([18.6186, 73.7483], [18.5590, 73.7860], 'safe_haven');
    const wpNec = findCorridorWaypoint([18.6186, 73.7483], [18.5590, 73.7860], 'necessity');
    expect(wpSafe).not.toBeNull();
    expect(wpNec).not.toBeNull();
    expect(wpSafe).not.toEqual(wpNec);

    expect(findCorridorWaypoint([23.0, 78.0], [23.02, 78.02], 'safe_haven')).toBeNull();
    expect(findCorridorWaypoint([18.5204, 73.8567], [18.5207, 73.8569], 'safe_haven')).toBeNull();
  });
});
