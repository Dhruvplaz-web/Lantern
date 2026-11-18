import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { fetchLiveSafeHavens } from '../src/services/liveShelterService';

const nearbyFixture = JSON.parse(
  readFileSync(resolve(__dirname, 'fixtures/mappls_nearby_delhi.json'), 'utf-8')
);

const SPATIAL_STORE_MOCK = {
  havens: [
    {
      // Within ~25m of Mappls DELPOL1 -> must deduplicate!
      id: 'osm_9001',
      name: 'Connaught Place Police Station',
      type: 'police',
      coordinates: [28.6303, 77.2156],
      address: 'Connaught Place, New Delhi',
      timing: '24/7',
      hoursConfidence: 'verified_24_7',
      is24x7: true,
      trustScore: 92,
      verifiedBy: 'OpenStreetMap (Spatial Store)'
    },
    {
      // Distinct spatial store entry -> must be retained alongside Mappls entries!
      id: 'osm_9002',
      name: 'Lady Hardinge Medical College Hospital',
      type: 'hospital',
      coordinates: [28.6341, 77.2118],
      address: 'Shaheed Bhagat Singh Marg, New Delhi',
      timing: '24/7',
      hoursConfidence: 'verified_24_7',
      is24x7: true,
      trustScore: 92,
      verifiedBy: 'OpenStreetMap (Spatial Store)'
    }
  ]
};

describe('Step 3: Safe Havens from Mappls Nearby + Spatial Store Merge', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('merges Mappls Nearby (police/hospital/pharmacy) with spatial store, tags sources, deduplicates by ~50m & name, and never sets verified_24_7 or fabricates coords', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/safe-havens')) {
        return new Response(JSON.stringify(SPATIAL_STORE_MOCK), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        });
      }
      if (url.includes('/api/mappls/nearby')) {
        if (url.includes('category=police')) {
          return new Response(JSON.stringify(nearbyFixture.police), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        if (url.includes('category=hospital')) {
          return new Response(JSON.stringify(nearbyFixture.hospital), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        if (url.includes('category=pharmacy')) {
          return new Response(JSON.stringify(nearbyFixture.pharmacy), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    // Delhi CP
    const havens = await fetchLiveSafeHavens([28.6315, 77.2167], 2500);

    // Must have queried /api/mappls/nearby for police, hospital, pharmacy
    const mapplsCalls = fetchMock.mock.calls.filter(([u]) => String(u).includes('/api/mappls/nearby'));
    expect(mapplsCalls.length).toBeGreaterThanOrEqual(3);

    // Must contain both Mappls and spatial_store sources
    const mapplsHavens = havens.filter(h => h.source === 'mappls');
    const storeHavens = havens.filter(h => h.source === 'spatial_store');
    expect(mapplsHavens.length).toBeGreaterThanOrEqual(3); // Barakhamba PS, RML Hospital, Apollo Pharmacy
    expect(storeHavens.length).toBeGreaterThanOrEqual(1);  // Lady Hardinge + deduplicated CP PS

    // Deduplication check: "Connaught Place Police Station" must appear ONLY ONCE (not twice)
    const cpPoliceMatches = havens.filter(h => h.name.toLowerCase().includes('connaught place police station'));
    expect(cpPoliceMatches.length).toBe(1);

    // Hours honesty & zero fabricated coordinates for Mappls entries
    for (const mh of mapplsHavens) {
      expect(mh.hoursConfidence).not.toBe('verified_24_7');
      expect(mh.is24x7).toBe(false);
      if (mh.type === 'police' || mh.type === 'hospital') {
        expect(mh.hoursConfidence).toBe('likely');
      } else if (mh.type === 'pharmacy') {
        expect(mh.hoursConfidence).toBe('unknown');
      }
    }

    // Barakhamba Road PS had coordinates: null in Mappls payload -> must NOT have fabricated coordinates
    const barakhamba = mapplsHavens.find(h => h.name.includes('Barakhamba'));
    expect(barakhamba).toBeDefined();
    expect(barakhamba?.coordinates).toBeNull();
  });

  it('falls back cleanly to spatial store with zero invented entries when Mappls Nearby returns 503/429', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/safe-havens')) {
        return new Response(JSON.stringify(SPATIAL_STORE_MOCK), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        });
      }
      if (url.includes('/api/mappls/nearby')) {
        return new Response(JSON.stringify({ detail: 'MAPPLS_DAILY_QUOTA_CUTOFF' }), {
          status: 429,
          headers: { 'Content-Type': 'application/json' }
        });
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    // Slightly different grid key so memory cache doesn't hit previous test
    const havens = await fetchLiveSafeHavens([28.7015, 77.2167], 2500);
    expect(havens.length).toBe(2);
    expect(havens.every(h => h.source === 'spatial_store')).toBe(true);
    expect(havens.some(h => h.source === 'mappls')).toBe(false);
  });
});
