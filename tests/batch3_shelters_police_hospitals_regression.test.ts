import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { extractDirectPhoneNumber } from '../src/services/directActionService';
import {
  fetchLiveSafeHavens,
  getNearestHavensByFilter,
  isDoubtfulHospitalName,
  isValidRealHospital,
  isEligibleSafetyShelter,
  isOpenPlaceNearby,
  dedupeHavens
} from '../src/services/liveShelterService';
import { PUNE_SAFE_HAVENS } from '../src/data/safeHavens';
import { PUNE_CATEGORIZED_POIS } from '../src/data/punePois';
import { NearestPoliceCard } from '../src/components/Sidebar/NearestPoliceCard';
import { QuickSafeHavenButton } from '../src/components/Sidebar/QuickSafeHavenButton';
import { SafeSheltersModal } from '../src/components/Sidebar/SafeSheltersModal';
import { SafeHaven } from '../src/types/routing';

function makeHaven(overrides: Partial<SafeHaven>): SafeHaven {
  return {
    id: 'test-id',
    name: 'Test Haven',
    type: 'police',
    coordinates: [18.532, 73.852],
    distanceMeters: 0,
    address: 'Pune',
    timing: '24/7 Open',
    trustScore: 95,
    verifiedBy: 'Test Source',
    ...overrides
  };
}

describe('Batch 3 — Shelters, 5 nearest police & hospitals, radius widening, honest phones', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    (globalThis as any).localStorage = {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => store.set(k, String(v)),
      removeItem: (k: string) => store.delete(k),
      clear: () => store.clear()
    };
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('extractDirectPhoneNumber never treats emergency shortcodes (112/108/181) as station numbers', () => {
    expect(extractDirectPhoneNumber(undefined)).toBeNull();
    expect(extractDirectPhoneNumber('')).toBeNull();
    expect(extractDirectPhoneNumber('112')).toBeNull();
    expect(extractDirectPhoneNumber('108')).toBeNull();
    expect(extractDirectPhoneNumber('181 / 112')).toBeNull();
    expect(extractDirectPhoneNumber('020-25651345 / 112')).toBe('02025651345');
    expect(extractDirectPhoneNumber('+91 20 2612 8000')).toBe('+912026128000');
  });

  it('getNearestHavensByFilter sorts by distance ascending and limits to 5', () => {
    const origin: [number, number] = [18.532, 73.852];
    const items: SafeHaven[] = [1, 2, 3, 4, 5, 6, 7].map((i) =>
      makeHaven({
        id: `pol-${i}`,
        name: `Station ${8 - i}`,
        type: 'police',
        coordinates: [origin[0] + (8 - i) * 0.01, origin[1]]
      })
    );

    const top5 = getNearestHavensByFilter(items, origin, (h) => h.type === 'police', 5);
    expect(top5).toHaveLength(5);
    expect(top5.map((h) => h.name)).toEqual([
      'Station 1',
      'Station 2',
      'Station 3',
      'Station 4',
      'Station 5'
    ]);
    for (let i = 1; i < top5.length; i++) {
      expect(top5[i].computedDistanceMeters).toBeGreaterThanOrEqual(top5[i - 1].computedDistanceMeters);
    }
  });

  it('fetchLiveSafeHavens widens search radius in steps when backend results are sparse', async () => {
    const requestedRadii: number[] = [];
    const origin: [number, number] = [28.6139, 77.209];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/safe-havens')) {
          const match = url.match(/radius_meters=(\d+)/);
          const radius = match ? Number(match[1]) : 0;
          requestedRadii.push(radius);

          if (radius <= 6500) {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                havens: [
                  {
                    id: 'p1',
                    name: 'Delhi PS 1',
                    type: 'police',
                    latitude: 28.614,
                    longitude: 77.21,
                    address: 'CP'
                  }
                ]
              })
            } as any;
          }

          if (radius <= 12000) {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                havens: [
                  ...[1, 2, 3].map((n) => ({
                    id: `p${n}`,
                    name: `Delhi PS ${n}`,
                    type: 'police',
                    latitude: 28.614 + n * 0.01,
                    longitude: 77.21,
                    address: 'New Delhi'
                  })),
                  {
                    id: 'h1',
                    name: 'Delhi Hosp 1',
                    type: 'hospital',
                    latitude: 28.62,
                    longitude: 77.215,
                    address: 'New Delhi'
                  }
                ]
              })
            } as any;
          }

          return {
            ok: true,
            status: 200,
            json: async () => ({
              havens: [
                ...[1, 2, 3, 4, 5].map((n) => ({
                  id: `p${n}`,
                  name: `Delhi PS ${n}`,
                  type: 'police',
                  latitude: 28.614 + n * 0.01,
                  longitude: 77.21,
                  address: 'New Delhi'
                })),
                ...[1, 2, 3, 4, 5].map((n) => ({
                  id: `h${n}`,
                  name: `Delhi Hosp ${n}`,
                  type: 'hospital',
                  latitude: 28.62 + n * 0.01,
                  longitude: 77.215,
                  address: 'New Delhi'
                }))
              ]
            })
          } as any;
        }

        return {
          ok: true,
          status: 200,
          json: async () => ({ elements: [] })
        } as any;
      })
    );

    const havens = await fetchLiveSafeHavens(origin, 6500);
    expect(requestedRadii).toEqual([6500, 12000, 25000]);
    expect(havens.filter((h) => h.type === 'police').length).toBe(5);
    expect(havens.filter((h) => h.type === 'hospital').length).toBe(5);
  });

  it('NearestPoliceCard renders up to 5 police stations and 5 sourced hospitals, denied GPS banner, over-3km notice, and no duplicate Chatushrungi', () => {
    const html = renderToStaticMarkup(
      React.createElement(NearestPoliceCard, {
        currentCoordinates: [18.5158, 73.9272],
        onRerouteToPolice: () => {},
        isGpsDenied: true
      })
    );

    expect(html).toContain('Nearest Police Stations (5/5)');
    expect(html).toContain('Nearest Hospitals (5/5)');
    expect(html).toContain('GPS denied');
    expect(html).toContain('Emergency 112');
    expect(html).toContain('over 3 km away');
    expect(html).toContain('OpenStreetMap contributors');
    expect(html).toContain('tel:020');
    // Chatushrungi Police Station must not appear twice in top 5 (1 Direct Call title = 1 row)
    expect(html.match(/Direct Call: Chatushrungi Police Station/g)?.length).toBe(1);
  });

  it('NearestPoliceCard renders Emergency Line (112) when a cached/OSM station lacks a direct phone number, shows Source instead of Verified, and keeps OSM attribution', () => {
    const coords: [number, number] = [19.076, 72.8777];
    const cacheKey = `${coords[0].toFixed(2)}_${coords[1].toFixed(2)}_6500`;
    globalThis.localStorage.setItem(
      `surakshit_shelters_${cacheKey}`,
      JSON.stringify({
        timestamp: Date.now(),
        havens: [
          makeHaven({
            id: 'osm_no_phone',
            name: 'Kurla Beat Chowki',
            type: 'police',
            coordinates: [19.0762, 72.8779],
            contact: undefined,
            verifiedBy: undefined,
            source: 'overpass',
            sourceLabel: 'OpenStreetMap'
          }),
          makeHaven({
            id: 'hosp_no_phone',
            name: 'Sion General Trauma',
            type: 'hospital',
            coordinates: [19.077, 72.878],
            contact: '108',
            verifiedBy: undefined,
            source: 'spatial_store',
            sourceLabel: 'OpenStreetMap (Pune & PCMC)'
          })
        ]
      })
    );

    const html = renderToStaticMarkup(
      React.createElement(NearestPoliceCard, {
        currentCoordinates: coords,
        onRerouteToPolice: () => {},
        isGpsDenied: false
      })
    );

    expect(html).toContain('Kurla Beat Chowki');
    expect(html).toContain('Sion General Trauma');
    expect(html).toContain('Nearest Police Stations (1/5)');
    expect(html).toContain('Nearest Hospitals (1/5)');
    expect(html).toContain('fewer than 5 indexed');
    expect(html).toContain('Source: OpenStreetMap');
    expect(html).not.toContain('Verified by');
    expect(html).toContain('Emergency Line (112)');
    expect(html).toContain('OpenStreetMap contributors');
    expect(html).not.toContain('Call 108');
    expect(html).not.toContain('Call 112');
  });

  it('QuickSafeHavenButton shows multiple nearby shelters sorted by distance plus denied GPS notice without blank list', () => {
    const html = renderToStaticMarkup(
      React.createElement(QuickSafeHavenButton, {
        currentCoordinates: [18.5158, 73.9272],
        onLockSafeHaven: () => {},
        isGpsDenied: true
      })
    );

    expect(html).toContain('More Nearby Shelters');
    expect(html).toContain('GPS denied');
  });

  it('SafeSheltersModal defaults to all shelters even with activeRoute and labels missing numbers as Emergency Line (112)', () => {
    const html = renderToStaticMarkup(
      React.createElement(SafeSheltersModal, {
        isOpen: true,
        onClose: () => {},
        currentCoordinates: [18.532, 73.852],
        activeRoute: {
          id: 'safe-1',
          type: 'safest',
          label: 'Safe Corridor',
          coordinates: [
            [18.532, 73.852],
            [18.52, 73.856]
          ],
          distanceKm: 2,
          durationMinutes: 10,
          safetyScore: 80,
          safetyGrade: 'B',
          factors: {
            lighting: 80,
            crowdDensity: 75,
            policeProximity: 80,
            incidentHistory: 85
          },
          summary: 'test',
          color: '#10b981'
        },
        onLockSafeHaven: () => {},
        isGpsDenied: true
      })
    );

    expect(html).toContain('GPS permission denied');
    expect(html).toContain('Shivajinagar Police Station');
    expect(html).toContain('tel:02025536263');
    expect(html).toContain('Open Places Nearby (24h');

    // When an OSM entry has no phone number, SafeSheltersModal must show Emergency Line (112)
    const cacheKey = `${(19.076).toFixed(2)}_${(72.8777).toFixed(2)}_6500`;
    globalThis.localStorage.setItem(
      `surakshit_shelters_${cacheKey}`,
      JSON.stringify({
        timestamp: Date.now(),
        havens: [
          makeHaven({
            id: 'osm_no_phone_shelter',
            name: 'Unnamed police point',
            type: 'police',
            coordinates: [19.0762, 72.8779],
            contact: undefined,
            verifiedBy: undefined,
            source: 'overpass',
            sourceLabel: 'OpenStreetMap'
          })
        ]
      })
    );
    const noPhoneHtml = renderToStaticMarkup(
      React.createElement(SafeSheltersModal, {
        isOpen: true,
        onClose: () => {},
        currentCoordinates: [19.076, 72.8777],
        activeRoute: null,
        onLockSafeHaven: () => {},
        isGpsDenied: false
      })
    );
    expect(noPhoneHtml).toContain('Emergency Line (112)');
  });

  it('Batch 3c: excludes clinics, dentists, skin/hair/specialist practices from hospitals using exact Batch 3b bad names and ranks emergency=yes first without dropping untagged hospitals', () => {
    const badHospitalNames = [
      'Someshwar Clinic',
      'Dr. Ranjeet Clinic',
      'Healing Touch Clinic',
      'Dr. Sanjay Deo',
      'Reborn Skin and Hair Clinic',
      'Dr. Gadkari Cardiac clinic',
      'Noble Polyclinic',
      "Chorion Women's Clinic",
      'Uprise Clinic',
      'Priime Nephrocare, Nutrition and Wellness Clinic',
      'Racemous Polyclinics',
      'Dr. Hrushikesh Mehata',
      'Dr. Dinesh Zirpe | Liver Transplant | Pancreatic & Gall bladder specialist Surgeon',
      'Dr. Siddharth Bhandari',
      'Sai Clinic',
      'Suyash Clinic',
      'Happy Dent',
      'Dr. Khabia Clinic',
      'White Shine Multispeciality Dental Clinic',
      'Clove:) Dental'
    ];
    for (const bad of badHospitalNames) {
      expect(isDoubtfulHospitalName(bad), `Should reject doubtful practice: ${bad}`).toBe(true);
      expect(isValidRealHospital(makeHaven({ name: bad, type: 'hospital' }))).toBe(false);
    }

    const origin: [number, number] = [18.532, 73.852];
    const untaggedHospital = makeHaven({
      id: 'h-untagged',
      name: 'Sancheti Hospital',
      type: 'hospital',
      coordinates: [18.5325, 73.8525],
      isEmergency: false
    });
    const taggedEmergencyHospital = makeHaven({
      id: 'h-emergency',
      name: 'Jupiter Hospital',
      type: 'hospital',
      coordinates: [18.55, 73.85],
      isEmergency: true
    });
    const clinicMisTagged = makeHaven({
      id: 'h-bad',
      name: 'Reborn Skin and Hair Clinic',
      type: 'hospital',
      coordinates: [18.5321, 73.8521],
      isEmergency: true
    });

    const ranked = getNearestHavensByFilter(
      [untaggedHospital, taggedEmergencyHospital, clinicMisTagged],
      origin,
      isValidRealHospital,
      5,
      true
    );

    expect(ranked.map((h) => h.name)).toEqual(['Jupiter Hospital', 'Sancheti Hospital']);
  });

  it('Batch 3c: safety shelters allow only walk-in help (police, real hospitals, women/crisis centres, confirmed 24h) and reject Batch 3b non-shelter entries', () => {
    const rejectedShelters: SafeHaven[] = [
      makeHaven({ name: 'Slum Area', type: 'crisis_shelter' }),
      makeHaven({ name: 'SPPU Guest Houe', type: 'crisis_shelter' }),
      makeHaven({ name: 'Ranwara Katta', type: 'crisis_shelter' }),
      makeHaven({ name: 'आदिवासी मुलांचे शासकिय वसतिगृह', type: 'women_shelter' }),
      makeHaven({ name: 'Nivara', type: 'women_shelter' }),
      makeHaven({ name: 'Matoshri Vruddhashram', type: 'women_shelter' }),
      makeHaven({ name: 'sancheti bhavan', type: 'women_shelter' }),
      makeHaven({ name: 'Jivhala Balsangopan Sanstha', type: 'women_shelter' }),
      makeHaven({ name: 'Crisis Shelter (OSM)', type: 'crisis_shelter', hoursConfidence: 'likely' }),
      makeHaven({ name: 'Starbucks Baner High Street', type: 'commercial_refuge', hoursConfidence: 'unknown', is24x7: false }),
      makeHaven({ name: 'Vanaz Metro Station', type: 'transit_hub', hoursConfidence: 'unknown', is24x7: false }),
      makeHaven({ name: 'Daytime Chemist', type: 'pharmacy', hoursConfidence: 'unknown', is24x7: false })
    ];

    for (const s of rejectedShelters) {
      expect(isEligibleSafetyShelter(s), `Should reject non-shelter: ${s.name}`).toBe(false);
    }

    expect(isEligibleSafetyShelter(makeHaven({ name: 'Sakhi One Stop Centre', type: 'women_shelter' }))).toBe(true);
    expect(isEligibleSafetyShelter(makeHaven({ name: 'Unnamed police point', type: 'police' }))).toBe(true);
    // Batch 3d: pharmacies & fuel stations are NOT safety shelters even when 24/7
    const wellness24 = makeHaven({
      name: 'Wellness Forever 24/7',
      type: 'pharmacy_247',
      hoursConfidence: 'verified_24_7',
      is24x7: true,
      source: 'overpass'
    });
    expect(isEligibleSafetyShelter(wellness24)).toBe(false);
    expect(isOpenPlaceNearby(wellness24)).toBe(true);
    expect(isOpenPlaceNearby(makeHaven({ name: 'Daytime Medical', type: 'pharmacy', hoursConfidence: 'unknown', is24x7: false }))).toBe(false);
    expect(isOpenPlaceNearby(makeHaven({ name: 'HP Petrol Pump 24/7', type: 'fuel', hoursConfidence: 'verified_24_7', is24x7: true, source: 'overpass' }))).toBe(true);
    expect(isOpenPlaceNearby(makeHaven({ name: 'HP Petrol Pump', type: 'fuel', hoursConfidence: 'unknown', is24x7: false, source: 'overpass' }))).toBe(false);
  });

  it('Batch 3d: removes unproven labels/fake data from static sets, separates 24h open places in QuickSafeHavenButton, and merges duplicate Jupiter/Hinjawadi entries', () => {
    const joinedStatic = JSON.stringify([...PUNE_SAFE_HAVENS, ...PUNE_CATEGORIZED_POIS]);
    expect(joinedStatic).not.toMatch(/NABH|Level-1 Trauma|Level-2 Trauma|Ask for Angela|27999999|22934200|67676767|67112233/i);
    for (const h of PUNE_SAFE_HAVENS) {
      expect(h.sourceUrl).toBeTruthy();
      expect(h.verifiedBy).toBeUndefined();
      expect(['confirmed', 'unconfirmed']).toContain(h.confirmationStatus);
    }
    const hinjawadi = PUNE_SAFE_HAVENS.find((h) => h.id === 'haven_police_hinjawadi');
    expect(hinjawadi?.confirmationStatus).toBe('unconfirmed');
    expect(hinjawadi?.sourceUrl).toBe('https://pcpc.gov.in');
    const jupiter = PUNE_SAFE_HAVENS.find((h) => h.id === 'haven_hosp_jupiter_baner');
    expect(jupiter?.confirmationStatus).toBe('confirmed');
    expect(jupiter?.sourceUrl).toBe('https://www.jupiterhospital.com/pune/contact/');

    const cardHtmlWithUnconfirmed = renderToStaticMarkup(
      React.createElement(NearestPoliceCard, {
        currentCoordinates: [18.5912, 73.7389],
        onRerouteToPolice: () => {},
        isGpsDenied: false
      })
    );
    expect(cardHtmlWithUnconfirmed).toContain('Unconfirmed');

    const merged = dedupeHavens(
      [
        makeHaven({
          id: 'curated_jupiter',
          name: 'Jupiter Hospital',
          type: 'hospital',
          coordinates: [18.5657, 73.786],
          contact: '020-27992799',
          isEmergency: false,
          source: 'spatial_store',
          sourceLabel: 'Jupiter Hospital Pune',
          sourceUrl: 'https://www.jupiterhospital.com/pune/'
        }),
        makeHaven({
          id: 'curated_hinjawadi',
          name: 'Hinjawadi Police Station',
          type: 'police',
          coordinates: [18.591, 73.738],
          contact: '020-22934622',
          source: 'spatial_store'
        })
      ],
      [
        makeHaven({
          id: 'osm_jupiter_1',
          name: 'Jupiter Hospital',
          type: 'hospital',
          coordinates: [18.5655, 73.7859],
          isEmergency: true,
          source: 'overpass'
        }),
        makeHaven({
          id: 'osm_jupiter_2',
          name: 'Jupiter Hospital Baner',
          type: 'hospital',
          coordinates: [18.5662, 73.7862],
          isEmergency: true,
          source: 'overpass'
        }),
        makeHaven({
          id: 'osm_hinjawadi_var',
          name: 'Hinjawadi Police Station, Hinjawadi Phase 1',
          type: 'police',
          coordinates: [18.5914, 73.7384],
          source: 'overpass'
        })
      ]
    );

    const jupiters = merged.filter((h) => h.name.toLowerCase().includes('jupiter'));
    const hinjawadis = merged.filter((h) => h.name.toLowerCase().includes('hinjawadi police'));
    expect(jupiters.length).toBe(1);
    expect(jupiters[0].isEmergency).toBe(true);
    expect(jupiters[0].contact).toBe('020-27992799');
    expect(hinjawadis.length).toBe(1);
    expect(hinjawadis[0].contact).toBe('020-22934622');

    // QuickSafeHavenButton renders 24h sourced pharmacy in separate "Open places nearby" list, not as a shelter
    const coords: [number, number] = [18.565, 73.786];
    const cacheKey = `${coords[0].toFixed(2)}_${coords[1].toFixed(2)}_6500`;
    globalThis.localStorage.setItem(
      `surakshit_shelters_${cacheKey}`,
      JSON.stringify({
        timestamp: Date.now(),
        havens: [
          makeHaven({
            id: 'osm_pharm_24',
            name: 'Lifeline 24x7 Pharmacy',
            type: 'pharmacy_247',
            coordinates: [18.5652, 73.7861],
            hoursConfidence: 'verified_24_7',
            is24x7: true,
            source: 'OpenStreetMap',
            sourceLabel: 'OpenStreetMap'
          }),
          makeHaven({
            id: 'osm_fuel_unknown',
            name: 'Unknown Hours Petrol Pump',
            type: 'fuel',
            coordinates: [18.5653, 73.7862],
            hoursConfidence: 'unknown',
            is24x7: false,
            source: 'OpenStreetMap'
          })
        ]
      })
    );
    const quickHtml = renderToStaticMarkup(
      React.createElement(QuickSafeHavenButton, {
        currentCoordinates: coords,
        onLockSafeHaven: () => {},
        isGpsDenied: false
      })
    );
    expect(quickHtml).toContain('Open places nearby (24h sourced');
    expect(quickHtml).toContain('Lifeline 24x7 Pharmacy');
    expect(quickHtml).not.toContain('Unknown Hours Petrol Pump');
  });

  it('Batch 3c: labels unnamed Overpass police points and "Police (OSM)" backend rows as "Unnamed police point"', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/safe-havens')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              havens: [
                {
                  id: 'osm_999',
                  name: 'Police (OSM)',
                  type: 'police',
                  coordinates: [19.076, 72.8777],
                  address: 'Mumbai',
                  timing: 'Hours unverified (likely open)',
                  hoursConfidence: 'likely',
                  source: 'OpenStreetMap'
                }
              ]
            })
          } as any;
        }
        return { ok: false, status: 404 } as any;
      })
    );

    const fromBackend = await fetchLiveSafeHavens([19.076, 72.8777], 6500);
    expect(fromBackend.some((h) => h.name === 'Unnamed police point')).toBe(true);
    expect(fromBackend.some((h) => h.name === 'Police (OSM)')).toBe(false);

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('overpass')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              elements: [
                { type: 'node', id: 888, lat: 19.1, lon: 72.9, tags: { amenity: 'police' } },
                { type: 'node', id: 889, lat: 19.101, lon: 72.901, tags: { amenity: 'hospital', name: 'Happy Dent' } },
                { type: 'node', id: 890, lat: 19.102, lon: 72.902, tags: { amenity: 'hospital', name: 'Noble Hospital', emergency: 'yes' } }
              ]
            })
          } as any;
        }
        return { ok: false, status: 404 } as any;
      })
    );

    const fromOverpass = await fetchLiveSafeHavens([19.1, 72.9], 6500);
    expect(fromOverpass.some((h) => h.name === 'Unnamed police point')).toBe(true);
    expect(fromOverpass.some((h) => h.name === 'Happy Dent')).toBe(false);
    const noble = fromOverpass.find((h) => h.name === 'Noble Hospital');
    expect(noble?.isEmergency).toBe(true);
  });

  it('Overpass fallback sends User-Agent in script runtime (avoiding 406) and respects Retry-After on 429', async () => {
    const seenHeaders: Array<Record<string, string>> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/api/safe-havens') || url.includes('/api/mappls/')) {
          return { ok: false, status: 404 } as any;
        }
        seenHeaders.push((init?.headers as Record<string, string>) || {});
        return {
          status: 429,
          ok: false,
          headers: new Headers({ 'Retry-After': '5' })
        } as any;
      })
    );

    await fetchLiveSafeHavens([12.9716, 77.5946], 6500);
    expect(seenHeaders.length).toBe(1);
    expect(seenHeaders[0]['User-Agent']).toContain('SurakshitPath');
  });
});
