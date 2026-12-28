import { describe, it, expect, vi, afterEach } from 'vitest';
import { fetchLiveSafeHavens, getKnownSafeHavensSync, normalizeOsmNodeToSafeHaven } from '../src/services/liveShelterService';

describe('Phase 3: Safe havens hours parsing, no Pune default, and cache key fix', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('uses strict IST opening_hours parser on Overpass nodes (marks closed vs open vs 24/7)', () => {
    const night = new Date('2026-12-28T23:30:00+05:30');
    const day = new Date('2026-12-28T14:00:00+05:30');

    const dayOnlyPharmacy = {
      id: 1001,
      type: 'node' as const,
      lat: 18.52,
      lon: 73.85,
      tags: {
        amenity: 'pharmacy',
        name: 'Day Pharmacy',
        opening_hours: 'Mo-Su 09:00-21:00',
      },
    };
    const closedAtNight = normalizeOsmNodeToSafeHaven(dayOnlyPharmacy, night);
    expect(closedAtNight?.timing).toMatch(/Closed now/i);
    expect(closedAtNight?.is24x7).toBe(false);

    const openAtDay = normalizeOsmNodeToSafeHaven(dayOnlyPharmacy, day);
    expect(openAtDay?.timing).toMatch(/Open now/i);
  });

  it('does NOT silently fall back to Pune when fetchLiveSafeHavens is called without valid coordinates', async () => {
    const res = await fetchLiveSafeHavens(undefined as any);
    expect(res).toEqual([]);
  });

  it('resolves cached custom-radius havens in getKnownSafeHavensSync instead of hardcoding _6500', async () => {
    const sample = {
      id: 'spatial_p3_1',
      name: 'Test Police Post',
      type: 'police',
      coordinates: [19.076, 72.8777],
      address: 'Mumbai',
      timing: 'Hours unverified (likely open)',
      hoursConfidence: 'likely',
      source: 'spatial_store',
    };
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('/api/safe-havens')) {
        return new Response(JSON.stringify({ havens: [sample] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response('{}', { status: 404 });
    }));

    const fetched = await fetchLiveSafeHavens([19.076, 72.8777], 3000);
    expect(fetched.some(h => h.id === 'spatial_p3_1')).toBe(true);
    const sync = getKnownSafeHavensSync([19.076, 72.8777]);
    expect(sync.some(h => h.id === 'spatial_p3_1')).toBe(true);
  });
});
