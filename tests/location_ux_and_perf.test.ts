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

describe('Zero-friction location UX & performance optimizations', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('throttles steady GPS ticks (<1s) unless accuracy tightens by >20%', () => {
    let watchCb: PositionCallback | null = null;
    vi.stubGlobal('navigator', {
      geolocation: {
        getCurrentPosition: vi.fn((ok: PositionCallback) => ok(mockPos(18.52, 73.85, 200))),
        watchPosition: vi.fn((ok: PositionCallback) => {
          watchCb = ok;
          return 7;
        }),
        clearWatch: vi.fn(),
      },
    });

    const updates: number[] = [];
    const stop = startProgressiveUserLocation({
      onPosition: (_c, acc) => updates.push(acc),
    });

    // Immediate steady tick with similar accuracy -> throttled out
    watchCb?.(mockPos(18.52001, 73.85001, 190));
    expect(updates).toEqual([200]);

    // Major accuracy jump (>20% tighter: 100 < 200*0.8) -> emitted immediately
    watchCb?.(mockPos(18.52002, 73.85002, 100));
    expect(updates).toEqual([200, 100]);

    stop();
  });

  it('App.tsx reflects last-known vs live location honestly, deduplicates banners, and auto-retries on resume', () => {
    const appSrc = fs.readFileSync('src/App.tsx', 'utf8');
    expect(appSrc).not.toContain('Live GPS Safety Radar Active');
    expect(appSrc).toContain('Last Known Location (Not Live)');
    expect(appSrc).toContain('gpsUnavailableMessage && !gpsBanner');
    expect(appSrc).toContain("window.addEventListener('online', maybeRetry)");
  });

  it('AndroidManifest declares POST_NOTIFICATIONS for Android 13+ foreground location tracking', () => {
    const manifest = fs.readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8');
    expect(manifest).toContain('android.permission.POST_NOTIFICATIONS');
  });
});
