import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { getUserCurrentLocation, watchUserLiveLocation } from '../src/services/geocodingService';
import { writeCachedGps } from '../src/services/gpsCache';

describe('Phase 2: Browser geolocation timeouts, high-accuracy retry, and accuracy transparency', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    (globalThis as any).localStorage = {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => { store.set(k, String(v)); },
      removeItem: (k: string) => { store.delete(k); },
      clear: () => store.clear(),
    };
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('uses fast network fix first (>=5 s) and falls back to high-accuracy GPS (>=20 s)', async () => {
    const seenOpts: PositionOptions[] = [];
    vi.stubGlobal('navigator', {
      geolocation: {
        getCurrentPosition: (_ok: PositionCallback, err: PositionErrorCallback, opts?: PositionOptions) => {
          seenOpts.push(opts || {});
          err({ code: 3, message: 'timeout', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 } as GeolocationPositionError);
        },
      },
    });

    await expect(getUserCurrentLocation(true)).rejects.toBeTruthy();
    expect(seenOpts.length).toBe(2);
    expect(seenOpts[0].enableHighAccuracy).toBe(false);
    expect((seenOpts[0].timeout ?? 0)).toBeGreaterThanOrEqual(5_000);
    expect(seenOpts[1].enableHighAccuracy).toBe(true);
    expect((seenOpts[1].timeout ?? 0)).toBeGreaterThanOrEqual(20_000);
  });

  it('flags coarse (>150 m) accuracy in subtitle and invokes onRefresh callback on fresh background fix', async () => {
    writeCachedGps([18.5204, 73.8567], 320, Date.now());
    const refreshed: Array<[number, number]> = [];

    vi.stubGlobal('navigator', {
      geolocation: {
        getCurrentPosition: (ok: PositionCallback) => {
          ok({
            coords: { latitude: 18.525, longitude: 73.86, accuracy: 18 } as GeolocationCoordinates,
            timestamp: Date.now(),
          } as GeolocationPosition);
        },
      },
    });

    const loc = await getUserCurrentLocation(false, (freshLoc, acc) => {
      refreshed.push(freshLoc);
      expect(acc).toBe(18);
    });
    expect(loc.subtitle).toMatch(/±320 m|low accuracy/i);
    expect(refreshed.length).toBe(1);
    expect(refreshed[0][0]).toBeCloseTo(18.525, 3);
  });

  it('retries high-accuracy GPS after coarse fallback instead of downgrading permanently', () => {
    vi.useFakeTimers();
    const watchCalls: boolean[] = [];
    const errCallbacks: Array<PositionErrorCallback | undefined> = [];
    vi.stubGlobal('navigator', {
      geolocation: {
        watchPosition: (_ok: PositionCallback, err?: PositionErrorCallback, opts?: PositionOptions) => {
          watchCalls.push(Boolean(opts?.enableHighAccuracy));
          errCallbacks.push(err);
          return watchCalls.length;
        },
        clearWatch: vi.fn(),
      },
    });

    const stop = watchUserLiveLocation(() => {});
    expect(watchCalls).toEqual([true]);

    // Trigger single timeout -> switches to coarse fallback
    errCallbacks[0]?.({ code: 3, message: 'timeout', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 } as GeolocationPositionError);
    expect(watchCalls).toEqual([true, false]);

    // After retry interval (45 s), must retry high-accuracy GPS
    vi.advanceTimersByTime(46_000);
    expect(watchCalls).toEqual([true, false, true]);
    stop();
  });
});
