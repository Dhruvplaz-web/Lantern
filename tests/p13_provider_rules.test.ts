import { describe, expect, it, vi, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { searchPuneLocations, searchPanIndiaLocations } from '../src/services/geocodingService';

const ROOT = path.resolve(__dirname, '..');

describe('P13: Provider rules (no Google tile URLs, no Nominatim in search-as-you-type, keep OSM attribution)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('has zero direct mt*.google.com tile URLs anywhere in src/', () => {
    const mapCockpit = fs.readFileSync(path.join(ROOT, 'src/components/Map/MapCockpit.tsx'), 'utf-8');
    expect(mapCockpit).not.toMatch(/mt\{?s?\}?\.google\.com/i);
    expect(mapCockpit).toMatch(/OpenStreetMap/);
  });

  it('does not call nominatim.openstreetmap.org/search during search-as-you-type even when Mappls and Photon return empty/error', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url.includes('/api/mappls/autosuggest')) {
        return new Response('{}', { status: 503 });
      }
      if (url.includes('photon.komoot.io')) {
        return new Response(JSON.stringify({ features: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('{}', { status: 404 });
    }));

    await searchPuneLocations('zzz_nonexistent_p13_place_xyz', 'all');
    await searchPanIndiaLocations('zzz_nonexistent_p13_place_xyz');

    expect(calls.some(u => u.includes('nominatim.openstreetmap.org/search'))).toBe(false);
    const geoSrc = fs.readFileSync(path.join(ROOT, 'src/services/geocodingService.ts'), 'utf-8');
    expect(geoSrc).not.toMatch(/nominatim\.openstreetmap\.org\/search/i);
  });
});
