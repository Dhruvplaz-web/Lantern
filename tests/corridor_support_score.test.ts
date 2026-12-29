import { describe, expect, it } from 'vitest';
import {
  computeCorridorSupportScore,
  getComparableRouteScore,
  getRouteRankPalette,
} from '../src/engine/routing/corridorSupportScore';
import type { RouteOption } from '../src/types/routing';

function makeRoute(overrides: Partial<RouteOption> = {}): RouteOption {
  return {
    id: 'route_test',
    name: 'Test Route',
    routeType: 'balanced',
    tagline: 'Test',
    coordinates: [[18.52, 73.85], [18.53, 73.86]],
    distanceMeters: 1500,
    durationMinutes: 18,
    safetyScore: 0,
    hasSafetyScore: false,
    factors: {
      lighting: 0.4,
      activity: 0.5,
      emergency: 0.8,
      transit: 0.6,
      incidentPenalty: 0,
    },
    litCoveragePct: 12,
    reasons: [],
    maneuvers: [],
    ...overrides,
  };
}

describe('computeCorridorSupportScore', () => {
  it('computes a deterministic score strictly from measured factors', () => {
    const r = makeRoute();
    const first = computeCorridorSupportScore(r);
    const second = computeCorridorSupportScore(r);
    expect(first).toEqual(second);
    // 0.40*0.8 + 0.25*0.6 + 0.20*0.5 + 0.15*(0.4*0.12) = 0.32 + 0.15 + 0.10 + 0.0072 = 0.5772 -> 58
    expect(first?.score).toBe(58);
    expect(first?.litPct).toBe(12);
  });

  it('produces different scores for genuinely distinct corridors', () => {
    const mainRoad = makeRoute({
      id: 'route_a',
      factors: { lighting: 0.5, activity: 0.7, emergency: 0.9, transit: 0.8, incidentPenalty: 0 },
      litCoveragePct: 20,
    });
    const backLane = makeRoute({
      id: 'route_b',
      factors: { lighting: 0.1, activity: 0.2, emergency: 0.3, transit: 0.2, incidentPenalty: 0.2 },
      litCoveragePct: 2,
    });
    const a = computeCorridorSupportScore(mainRoad);
    const b = computeCorridorSupportScore(backLane);
    expect(a).not.toBeNull();
    expect(b).not.toBeNull();
    expect(a!.score).toBeGreaterThan(b!.score);
  });

  it('returns null for offline synthetic routes or zero measured data', () => {
    expect(computeCorridorSupportScore(makeRoute({ isOfflineSynthetic: true }))).toBeNull();
    expect(
      computeCorridorSupportScore(
        makeRoute({
          factors: { lighting: 0, activity: 0, emergency: 0, transit: 0, incidentPenalty: 0 },
          litCoveragePct: 0,
        })
      )
    ).toBeNull();
  });

  it('applies penalties for incidents and pedestrian no-walk flags', () => {
    const base = computeCorridorSupportScore(makeRoute());
    const penalized = computeCorridorSupportScore(
      makeRoute({
        travelProfile: 'pedestrian',
        factors: { lighting: 0.4, activity: 0.5, emergency: 0.8, transit: 0.6, incidentPenalty: 0.4 },
      }),
      {
        available: true,
        flaggedLengthM: 150,
        checkedLengthM: 1500,
        flaggedPct: 10,
        reasonsM: { 'highway=trunk': 150 },
        flaggedSegments: [],
      } as never
    );
    expect(penalized!.score).toBe(base!.score - 15); // -10 incident, -5 walkability
    expect(penalized!.penaltyPts).toBe(15);
  });

  it('assigns green / yellow / red rank colors across distinct routes and neutral on single or tied sets', () => {
    const scores = [63, 56, 48];
    expect(getRouteRankPalette(63, scores).color).toBe('#10b981');
    expect(getRouteRankPalette(63, scores).tier).toBe('highest');
    expect(getRouteRankPalette(56, scores).color).toBe('#f59e0b');
    expect(getRouteRankPalette(56, scores).tier).toBe('medium');
    expect(getRouteRankPalette(48, scores).color).toBe('#ef4444');
    expect(getRouteRankPalette(48, scores).tier).toBe('lowest');

    expect(getRouteRankPalette(55, [55]).tier).toBe('neutral');
    expect(getRouteRankPalette(55, [55, 55]).tier).toBe('neutral');
    expect(getComparableRouteScore(makeRoute({ hasSafetyScore: true, safetyScore: 81 }))).toBe(81);
    expect(getComparableRouteScore(makeRoute({ isOfflineSynthetic: true }))).toBeNull();
  });
});
