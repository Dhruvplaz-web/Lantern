import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  searchPuneLocations,
  reverseGeocode,
  clearGeocodingCachesForTests,
  getGeocodingCacheSizesForTests,
} from '../src/services/geocodingService';
import {
  fetchOsrmRoutes,
  findCorridorWaypoints,
  clearOsrmRouteCache,
  getOsrmRouteCacheSizeForTests,
} from '../src/engine/routing/routeHelpers';
import {
  fetchLiveSafeHavens,
  clearLiveShelterCacheForTests,
  getLiveShelterCacheSizeForTests,
} from '../src/services/liveShelterService';
import {
  fetchLiveTransitNodes,
  clearLiveTransitCacheForTests,
  getLiveTransitCacheSizeForTests,
} from '../src/services/liveTransitService';
import * as overpassClient from '../src/services/overpassClient';
import { PUNE_SAFE_HAVENS } from '../src/data/safeHavens';
import type { SafeHaven } from '../src/types/routing';

describe('Item 6: Bounded Client Caches & Unverified trustScore Removal', () => {
  beforeEach(() => {
    clearGeocodingCachesForTests();
    clearOsrmRouteCache();
    clearLiveShelterCacheForTests();
    clearLiveTransitCacheForTests();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('bounds searchMemoryCache to 100 entries with LRU eviction', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        features: [
          {
            geometry: { coordinates: [73.8567, 18.5204] },
            properties: { name: 'Mock Spot', countrycode: 'IN', country: 'India', city: 'Pune' },
          },
        ],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    for (let i = 0; i < 105; i++) {
      await searchPuneLocations(`qqq_unique_query_${i}`, 'all');
    }

    const sizes = getGeocodingCacheSizesForTests();
    expect(sizes.search).toBeLessThanOrEqual(100);
    expect(sizes.search).toBe(100);

    // Query 0 should have been evicted as oldest; fetching it again must call network
    const callsBefore = fetchMock.mock.calls.length;
    await searchPuneLocations('qqq_unique_query_0', 'all');
    expect(fetchMock.mock.calls.length).toBeGreaterThan(callsBefore);

    // Query 104 should still be cached (no network call)
    const callsBeforeRecent = fetchMock.mock.calls.length;
    await searchPuneLocations('qqq_unique_query_104', 'all');
    expect(fetchMock.mock.calls.length).toBe(callsBeforeRecent);
  });

  it('bounds reverseMemoryCache to 200 entries and expires entries after TTL', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T20:00:00Z'));

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        features: [
          {
            geometry: { coordinates: [73.85, 18.52] },
            properties: { name: 'Reverse Place', countrycode: 'IN', city: 'Pune' },
          },
        ],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    for (let i = 0; i < 205; i++) {
      await reverseGeocode([18.5 + i * 0.001, 73.8]);
    }

    expect(getGeocodingCacheSizesForTests().reverse).toBeLessThanOrEqual(200);
    expect(getGeocodingCacheSizesForTests().reverse).toBe(200);

    // Recent coordinate should hit cache immediately
    const callsBeforeHit = fetchMock.mock.calls.length;
    await reverseGeocode([18.5 + 204 * 0.001, 73.8]);
    expect(fetchMock.mock.calls.length).toBe(callsBeforeHit);

    // Advancing past 30-minute TTL must expire reverseMemoryCache entry
    vi.advanceTimersByTime(31 * 60 * 1000);
    await reverseGeocode([18.5 + 204 * 0.001, 73.8]);
    expect(fetchMock.mock.calls.length).toBeGreaterThan(callsBeforeHit);
  });

  it('bounds OSRM_ROUTE_CACHE to 64 entries', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        code: 'Ok',
        routes: [
          {
            geometry: { coordinates: [[73.8, 18.5], [73.85, 18.52]] },
            distance: 5000,
            duration: 900,
            legs: [],
          },
        ],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    for (let i = 0; i < 70; i++) {
      await fetchOsrmRoutes([[18.5 + i * 0.002, 73.8], [18.55, 73.85]], 'walking');
    }

    expect(getOsrmRouteCacheSizeForTests()).toBeLessThanOrEqual(64);
    expect(getOsrmRouteCacheSizeForTests()).toBe(64);
  });

  it('bounds shelterMemoryCache to 40 entries and does not synthesize trustScore', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, json: async () => ({}) }));
    vi.spyOn(overpassClient, 'overpassQuery').mockResolvedValue({
      ok: true,
      fromCache: false,
      elements: [
        {
          id: 9001,
          lat: 18.52,
          lon: 73.85,
          tags: {
            amenity: 'hospital',
            name: 'Civic Night Hospital',
            opening_hours: '24/7',
          },
        },
      ],
    });

    for (let i = 0; i < 45; i++) {
      const havens = await fetchLiveSafeHavens([18.0 + i * 0.05, 73.8]);
      if (i === 0) {
        const osmHospital = havens.find((h) => h.id === 'osm_9001');
        expect(osmHospital).toBeDefined();
        expect(osmHospital?.trustScore).toBeUndefined();
      }
    }

    expect(getLiveShelterCacheSizeForTests()).toBeLessThanOrEqual(40);
    expect(getLiveShelterCacheSizeForTests()).toBe(40);
  });

  it('bounds transitCache to 40 entries', async () => {
    vi.spyOn(overpassClient, 'overpassQuery').mockResolvedValue({
      ok: true,
      fromCache: false,
      elements: [
        {
          id: 1001,
          lat: 18.52,
          lon: 73.85,
          tags: { name: 'Central Bus Stop', highway: 'bus_stop' },
        },
      ],
    });

    for (let i = 0; i < 45; i++) {
      await fetchLiveTransitNodes([18.0 + i * 0.05, 73.8]);
    }

    expect(getLiveTransitCacheSizeForTests()).toBeLessThanOrEqual(40);
    expect(getLiveTransitCacheSizeForTests()).toBe(40);
  });

  it('ignores trustScore when ranking corridor waypoints and omits fabricated curated trustScores', () => {
    const origin: [number, number] = [18.5204, 73.8567];
    const dest: [number, number] = [18.5604, 73.8567];

    const makeHavens = (scoreA: number, scoreB: number): SafeHaven[] => [
      {
        id: 'h_closer',
        name: 'Closer Police Chowki',
        type: 'police',
        coordinates: [18.5404, 73.8640],
        address: 'Road 1',
        timing: '24/7',
        is24x7: true,
        trustScore: scoreA,
        verifiedBy: 'OSM',
      },
      {
        id: 'h_farther',
        name: 'Farther Police Chowki',
        type: 'police',
        coordinates: [18.5404, 73.8720],
        address: 'Road 2',
        timing: '24/7',
        is24x7: true,
        trustScore: scoreB,
        verifiedBy: 'OSM',
      },
    ];

    const firstRun = findCorridorWaypoints(origin, dest, 2, makeHavens(10, 100));
    const swappedRun = findCorridorWaypoints(origin, dest, 2, makeHavens(100, 10));

    expect(firstRun).toEqual(swappedRun);
    expect(firstRun[0]).toEqual([18.5404, 73.8640]);

    for (const h of PUNE_SAFE_HAVENS) {
      expect(h.trustScore).toBeUndefined();
    }
  });
});
