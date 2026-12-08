import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  readCachedGps,
  writeCachedGps,
  computeDwellSeconds,
  GPS_CACHE_KEY,
  GPS_FRESH_MAX_AGE_MS,
} from '../src/services/gpsCache';
import { applyWeatherAdjustment } from '../src/engine/routing/applyWeatherAdjustment';
import { RouteOption } from '../src/types/routing';

function makeRoute(overrides: Partial<RouteOption> = {}): RouteOption {
  return {
    id: 'route_safe',
    name: 'Test Route',
    tagline: 'Test',
    routeType: 'safe',
    distanceMeters: 2000,
    durationMinutes: 10,
    safetyScore: 84,
    betaUsed: 0.85,
    factors: {
      lighting: 0.8,
      activity: 0.75,
      transit: 0.7,
      emergency: 0.85,
      incidentPenalty: 0.05,
      compositeScore: 84,
    },
    coordinates: [
      [18.5204, 73.8567],
      [18.5308, 73.8288],
    ],
    segments: [],
    reasons: [],
    ...overrides,
  };
}

describe('Batch 3 — GPS cache, wall-clock dwell, and idempotent weather adjustment', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    (globalThis as any).localStorage = {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => {
        store.set(k, String(v));
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
      clear: () => store.clear(),
    };
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('treats cache older than 2 minutes as stale', () => {
    const t0 = 1_700_000_000_000;
    writeCachedGps([18.5204, 73.8567], 12, t0);
    const res = readCachedGps(t0 + GPS_FRESH_MAX_AGE_MS + 1000);
    expect(res.entry).not.toBeNull();
    expect(res.isFresh).toBe(false);
    expect(res.isLegacy).toBe(false);
  });

  it('treats legacy [lat, lng] cache without ts as stale', () => {
    localStorage.setItem(GPS_CACHE_KEY, JSON.stringify([18.5204, 73.8567]));
    const res = readCachedGps(1_700_000_000_000);
    expect(res.entry?.coords).toEqual([18.5204, 73.8567]);
    expect(res.isFresh).toBe(false);
    expect(res.isLegacy).toBe(true);
  });

  it('treats cache younger than 2 minutes as fresh', () => {
    const t0 = 1_700_000_000_000;
    writeCachedGps([18.5912, 73.7389], 8, t0);
    const res = readCachedGps(t0 + 45_000);
    expect(res.entry?.coords).toEqual([18.5912, 73.7389]);
    expect(res.entry?.accuracy).toBe(8);
    expect(res.isFresh).toBe(true);
    expect(res.isLegacy).toBe(false);
  });

  it('applyWeatherAdjustment is idempotent across 10 runs and never mutates input objects', () => {
    const original = {
      safe: makeRoute({ id: 'route_safe', routeType: 'safe', safetyScore: 84 }),
      fastest: makeRoute({ id: 'route_fastest', routeType: 'fastest', safetyScore: 62 }),
      balanced: makeRoute({ id: 'route_balanced', routeType: 'balanced', safetyScore: 74 }),
    };
    const weather = { mode: 'rain', lightingMultiplier: 0.75, scorePenalty: 12 };

    const once = applyWeatherAdjustment(original, weather);
    let repeated = original;
    for (let i = 0; i < 10; i++) {
      repeated = applyWeatherAdjustment(repeated, weather);
    }

    expect(repeated.safe.safetyScore).toBe(once.safe.safetyScore);
    expect(repeated.fastest.safetyScore).toBe(once.fastest.safetyScore);
    expect(repeated.balanced.safetyScore).toBe(once.balanced.safetyScore);
    expect(repeated.safe.factors.lighting).toBe(once.safe.factors.lighting);

    // Original objects must remain completely unmutated
    expect(original.safe.safetyScore).toBe(84);
    expect(original.fastest.safetyScore).toBe(62);
    expect(original.balanced.safetyScore).toBe(74);
    expect(original.safe.factors.lighting).toBe(0.8);
  });

  it('does not score or penalize synthetic offline routes', () => {
    const synth = {
      safe: makeRoute({ isOfflineSynthetic: true, safetyScore: 0 }),
      fastest: makeRoute({ isOfflineSynthetic: true, safetyScore: 0 }),
      balanced: makeRoute({ isOfflineSynthetic: true, safetyScore: 0 }),
    };
    const adjusted = applyWeatherAdjustment(synth, {
      mode: 'fog',
      lightingMultiplier: 0.6,
      scorePenalty: 18,
    });

    expect(adjusted.safe.safetyScore).toBe(0);
    expect(adjusted.fastest.safetyScore).toBe(0);
    expect(adjusted.balanced.safetyScore).toBe(0);
    expect(adjusted.safe.factors.lighting).toBe(0.8);
  });

  it('computes dwellTimeSeconds from elapsed wall-clock time using Date.now', () => {
    let fakeNow = 1_700_000_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => fakeNow);

    const start = computeDwellSeconds(true, null);
    expect(start.dwellTimeSeconds).toBe(0);
    expect(start.nextStationarySince).toBe(fakeNow);

    fakeNow += 17_500;
    const later = computeDwellSeconds(true, start.nextStationarySince);
    expect(later.dwellTimeSeconds).toBe(17);

    const moving = computeDwellSeconds(false, later.nextStationarySince);
    expect(moving.dwellTimeSeconds).toBe(0);
    expect(moving.nextStationarySince).toBeNull();
  });
});
