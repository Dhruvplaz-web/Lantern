import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { searchPanIndiaLocations, isWithinIndia } from '../src/services/geocodingService';

const autosuggestFixture = JSON.parse(
  readFileSync(resolve(__dirname, 'fixtures/mappls_autosuggest_india.json'), 'utf-8')
);

describe('Step 4: Mappls Autosuggest + India-Bounded Geocoding', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('queries /api/mappls/autosuggest first for Lal Qila Dilli and 3 Indian queries, preserves eLoc, and enforces India bounds', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/mappls/autosuggest')) {
        const parsed = new URL(url, 'http://localhost');
        const q = (parsed.searchParams.get('query') || '').toLowerCase().trim();
        const hit = autosuggestFixture[q];
        if (hit) {
          return new Response(JSON.stringify(hit), {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
          });
        }
        return new Response(JSON.stringify({ suggestions: [] }), { status: 200 });
      }
      if (url.includes('photon.komoot.io')) {
        // Used when static-key Mappls returns coordinates: null (e.g. Connaught Place)
        return new Response(
          JSON.stringify({
            features: [
              {
                geometry: { coordinates: [77.21672, 28.63151] },
                properties: {
                  name: 'Connaught Place',
                  city: 'New Delhi',
                  state: 'Delhi',
                  country: 'India',
                  countrycode: 'IN'
                }
              }
            ]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    // 1. "Lal Qila Dilli" — Mappls returns Red Fort Delhi (plus an out-of-India Lahore decoy that MUST be rejected)
    const lalQila = await searchPanIndiaLocations('Lal Qila Dilli');
    expect(lalQila.length).toBeGreaterThanOrEqual(1);
    expect(lalQila[0].name).toContain('Red Fort');
    expect(lalQila[0].eLoc).toBe('REDFRT');
    expect(lalQila[0].source).toBe('mappls');
    expect(lalQila.every(r => isWithinIndia(r.coordinates))).toBe(true);
    expect(lalQila.some(r => r.subtitle.toLowerCase().includes('pakistan'))).toBe(false);

    // 2. "Connaught Place Delhi" — Mappls returns eLoc with coordinates: null -> resolved cleanly inside India with eLoc preserved
    const cp = await searchPanIndiaLocations('Connaught Place Delhi');
    expect(cp.length).toBeGreaterThanOrEqual(1);
    expect(cp.some(r => r.eLoc === 'DELCP1')).toBe(true);
    expect(cp.every(r => isWithinIndia(r.coordinates))).toBe(true);

    // 3. "SG Highway Ahmedabad"
    const sgh = await searchPanIndiaLocations('SG Highway Ahmedabad');
    expect(sgh.length).toBeGreaterThanOrEqual(1);
    expect(sgh[0].eLoc).toBe('AHMSGH');
    expect(sgh[0].source).toBe('mappls');
    expect(isWithinIndia(sgh[0].coordinates)).toBe(true);

    // 4. "Koramangala Bengaluru"
    const kor = await searchPanIndiaLocations('Koramangala Bengaluru');
    expect(kor.length).toBeGreaterThanOrEqual(1);
    expect(kor[0].eLoc).toBe('BLRKOR');
    expect(kor[0].source).toBe('mappls');
    expect(isWithinIndia(kor[0].coordinates)).toBe(true);

    const mapplsCalls = fetchMock.mock.calls.filter(([u]) => String(u).includes('/api/mappls/autosuggest'));
    expect(mapplsCalls.length).toBe(4);
  });

  it('falls back to India-bounded Photon/Nominatim cleanly when /api/mappls/autosuggest returns 503', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/mappls/autosuggest')) {
        return new Response(JSON.stringify({ detail: 'MAPPLS_CREDENTIALS_MISSING' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' }
        });
      }
      if (url.includes('photon.komoot.io')) {
        return new Response(
          JSON.stringify({
            features: [
              {
                // Foreign match must be filtered out
                geometry: { coordinates: [-0.1276, 51.5072] },
                properties: { name: 'London Victoria', country: 'United Kingdom', countrycode: 'GB' }
              },
              {
                // Valid Indian match
                geometry: { coordinates: [72.8353, 18.9400] },
                properties: { name: 'Victoria Terminus (CSMT)', city: 'Mumbai', state: 'Maharashtra', country: 'India', countrycode: 'IN' }
              }
            ]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await searchPanIndiaLocations('Victoria Terminus Mumbai');
    expect(res.length).toBeGreaterThanOrEqual(1);
    expect(res.every(r => isWithinIndia(r.coordinates))).toBe(true);
    expect(res.some(r => r.name.includes('London'))).toBe(false);
    expect(res.some(r => r.source === 'mappls')).toBe(false);
  });
});
