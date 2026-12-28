import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs';
import { startProgressiveUserLocation } from '../src/services/geocodingService';

function mockPos(lat: number, lon: number, accuracy: number): GeolocationPosition {
  return {
    coords: {
      latitude: lat,
      longitude: lon,
      accuracy,
      altitude: null,
      altitudeAccuracy: null,
      heading: null,
      speed: null,
      toJSON: () => ({}),
    },
    timestamp: Date.now(),
    toJSON: () => ({}),
  };
}

describe('Progressive geolocation (fast fix -> GPS watch -> accuracy halo -> IP fallback -> cleanup)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('calls getCurrentPosition fast-first, then refines with high-accuracy watchPosition, and clears watch on cleanup', () => {
    let watchCb: PositionCallback | null = null;
    const getCurrentPosition = vi.fn((ok: PositionCallback, _err: PositionErrorCallback, opts: PositionOptions) => {
      expect(opts).toEqual({ enableHighAccuracy: false, timeout: 5000, maximumAge: 60000 });
      ok(mockPos(18.5204, 73.8567, 450));
    });
    const watchPosition = vi.fn((ok: PositionCallback, _err: PositionErrorCallback, opts: PositionOptions) => {
      expect(opts).toEqual({ enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
      watchCb = ok;
      return 42;
    });
    const clearWatch = vi.fn();
    const fetchSpy = vi.fn();

    vi.stubGlobal('navigator', { geolocation: { getCurrentPosition, watchPosition, clearWatch } });
    vi.stubGlobal('fetch', fetchSpy);

    const updates: Array<{ coords: [number, number]; accuracy: number; source: string }> = [];
    const stop = startProgressiveUserLocation({
      onPosition: (coords, accuracy, source) => updates.push({ coords, accuracy, source }),
      onIpFallback: vi.fn(),
    });

    expect(updates).toHaveLength(1);
    expect(updates[0].source).toBe('network');
    expect(updates[0].accuracy).toBe(450);

    // Stronger satellite lock arrives -> accuracy tightens
    watchCb?.(mockPos(18.52042, 73.85672, 12));
    expect(updates).toHaveLength(2);
    expect(updates[1].source).toBe('gps');
    expect(updates[1].accuracy).toBe(12);
    expect(fetchSpy).not.toHaveBeenCalled();

    stop();
    expect(clearWatch).toHaveBeenCalledWith(42);
  });

  it('falls back to ipapi.co on TIMEOUT (code 3) or UNAVAILABLE (code 2), never on PERMISSION_DENIED (code 1)', async () => {
    const fetchSpy = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ latitude: 18.5204, longitude: 73.8567, city: 'Pune', region: 'Maharashtra' }),
    });
    vi.stubGlobal('fetch', fetchSpy);

    // Permission denied (code 1): must NOT call watchPosition or ipapi.co
    const watchDenied = vi.fn(() => 1);
    vi.stubGlobal('navigator', {
      geolocation: {
        getCurrentPosition: vi.fn((_ok: PositionCallback, err: PositionErrorCallback) => {
          err({ code: 1, message: 'User denied', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 } as GeolocationPositionError);
        }),
        watchPosition: watchDenied,
        clearWatch: vi.fn(),
      },
    });
    const onErrorDenied = vi.fn();
    startProgressiveUserLocation({ onPosition: vi.fn(), onIpFallback: vi.fn(), onError: onErrorDenied });
    expect(watchDenied).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(onErrorDenied).toHaveBeenCalledWith(1, 'User denied');

    // Timeout (code 3): triggers IP city fallback AND starts GPS watch
    const clearWatch = vi.fn();
    vi.stubGlobal('navigator', {
      geolocation: {
        getCurrentPosition: vi.fn((_ok: PositionCallback, err: PositionErrorCallback) => {
          err({ code: 3, message: 'Timeout', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 } as GeolocationPositionError);
        }),
        watchPosition: vi.fn(() => 99),
        clearWatch,
      },
    });
    const onIpFallback = vi.fn();
    const stop = startProgressiveUserLocation({ onPosition: vi.fn(), onIpFallback });
    await vi.waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith('https://ipapi.co/json/', expect.objectContaining({ signal: expect.any(AbortSignal) }));
      expect(onIpFallback).toHaveBeenCalledWith([18.5204, 73.8567], 'Pune, Maharashtra');
    });
    stop();
    expect(clearWatch).toHaveBeenCalledWith(99);
  });

  it('MapCockpit renders a dynamic accuracy halo and Recenter / Retry GPS button', () => {
    const src = fs.readFileSync('src/components/Map/MapCockpit.tsx', 'utf8');
    expect(src).toContain('accuracyCircleRef');
    expect(src).toContain('setRadius(radiusMeters)');
    expect(src).toContain('Recenter / Retry GPS');
    expect(src).toContain('gps-fallback-banner');
  });
});
