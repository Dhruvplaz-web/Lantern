import { describe, it, expect, afterEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  isDoubtfulHospitalName,
  isValidRealHospital,
  isEligibleSafetyShelter,
  isOpenPlaceNearby,
  normalizeOsmNodeToSafeHaven,
  dedupeHavens,
  countEligibleByType,
  RADIUS_WIDEN_STEPS,
  clearLiveShelterCacheForTests
} from '../src/services/liveShelterService';
import { PUNE_SAFE_HAVENS } from '../src/data/safeHavens';
import { PUNE_CATEGORIZED_POIS } from '../src/data/punePois';
import { NearestPoliceCard } from '../src/components/Sidebar/NearestPoliceCard';
import { RouteComparisonCard } from '../src/components/Sidebar/RouteComparisonCard';
import { SafeHaven } from '../src/types/routing';

describe('Integrated audit ports — Batch 3/3b/3c/3d & Batch 2c edge cases', () => {
  afterEach(() => {
    clearLiveShelterCacheForTests();
  });

  it('rejects clinics, dentists, skin/hair, eye clinics, diagnostic labs, and Ayurveda from hospitals', () => {
    const badNames = [
      'Smile Dental Clinic',
      'Kaya Skin & Hair Clinic',
      'Dr. Deshmukh PolyClinic',
      'Vision Eye Care Clinic',
      'City Diagnostics',
      'Shree Ayurved Dispensary',
      'XYZ Hospital',
      'Lotus Wellness Medical'
    ];
    for (const name of badNames) {
      expect(isDoubtfulHospitalName(name), `${name} must be rejected`).toBe(true);
      expect(
        isValidRealHospital({
          id: 'h',
          name,
          type: 'hospital',
          coordinates: [18.55, 73.79],
          address: 'Pune',
          timing: 'Unknown'
        })
      ).toBe(false);
    }

    expect(isDoubtfulHospitalName('Ruby Hall Clinic Hinjawadi')).toBe(false);
    expect(isDoubtfulHospitalName('Jupiter Hospital')).toBe(false);
    expect(isDoubtfulHospitalName('Sassoon General Hospital')).toBe(false);
  });

  it('excludes slums, katta, hostels, guest houses, old-age homes, pharmacies & fuel from safety shelters', () => {
    const nonShelters: SafeHaven[] = [
      { id: '1', name: 'Katta Sitting Spot', type: 'women_shelter', coordinates: [18.5, 73.8], address: 'Pune', timing: 'Unknown' },
      { id: '2', name: 'Boys Hostel PG', type: 'women_shelter', coordinates: [18.5, 73.8], address: 'Pune', timing: 'Unknown' },
      { id: '3', name: 'Shanti Vruddhashram', type: 'women_shelter', coordinates: [18.5, 73.8], address: 'Pune', timing: 'Unknown' },
      { id: '4', name: 'Apollo Pharmacy', type: 'pharmacy', coordinates: [18.5, 73.8], address: 'Pune', timing: '24/7', is24x7: true, sourceUrl: 'https://example.com' },
      { id: '5', name: 'HP Petrol Pump', type: 'supermart_247', coordinates: [18.5, 73.8], address: 'Pune', timing: '24/7', is24x7: true, sourceUrl: 'https://example.com' },
      { id: '6', name: 'City Bus Stand', type: 'transit_hub', coordinates: [18.5, 73.8], address: 'Pune', timing: 'Unknown' },
      { id: '7', name: 'Temple Complex', type: 'temple_sanctuary', coordinates: [18.5, 73.8], address: 'Pune', timing: 'Unknown' }
    ];
    for (const h of nonShelters) {
      expect(isEligibleSafetyShelter(h), `${h.name} must not be a safety shelter`).toBe(false);
    }

    // Valid shelters
    expect(isEligibleSafetyShelter({ id: 'p', name: 'Shivajinagar Police Station', type: 'police', coordinates: [18.53, 73.84], address: 'Pune', timing: 'Open 24 hours' })).toBe(true);
    expect(isEligibleSafetyShelter({ id: 'h', name: 'Jupiter Hospital', type: 'hospital', coordinates: [18.56, 73.78], address: 'Pune', timing: 'Open 24 hours' })).toBe(true);
    expect(isEligibleSafetyShelter({ id: 'w', name: 'Sakhi One Stop Centre', type: 'women_shelter', coordinates: [18.53, 73.84], address: 'Pune', timing: 'Unknown' })).toBe(true);

    // Open places nearby requires sourced 24/7
    expect(isOpenPlaceNearby(nonShelters[3])).toBe(true);
    expect(isOpenPlaceNearby({ id: 'p2', name: 'No Hours Pharmacy', type: 'pharmacy', coordinates: [18.5, 73.8], address: 'Pune', timing: 'Unknown', hoursConfidence: 'unknown' })).toBe(false);
  });

  it('normalizes OSM nodes honestly: drops clinics/bus_stations/worship, labels unnamed points, never invents 112 as contact', () => {
    expect(normalizeOsmNodeToSafeHaven({ id: 1, lat: 18.5, lon: 73.8, tags: { amenity: 'clinic', name: 'Day Clinic' } })).toBeNull();
    expect(normalizeOsmNodeToSafeHaven({ id: 2, lat: 18.5, lon: 73.8, tags: { amenity: 'doctors', name: 'Dr A' } })).toBeNull();
    expect(normalizeOsmNodeToSafeHaven({ id: 3, lat: 18.5, lon: 73.8, tags: { amenity: 'bus_station', name: 'Stand' } })).toBeNull();
    expect(normalizeOsmNodeToSafeHaven({ id: 4, lat: 18.5, lon: 73.8, tags: { amenity: 'place_of_worship', name: 'Temple' } })).toBeNull();

    const unnamedPolice = normalizeOsmNodeToSafeHaven({ id: 5, lat: 18.55, lon: 73.78, tags: { amenity: 'police' } });
    expect(unnamedPolice?.name).toBe('Unnamed police point');
    expect(unnamedPolice?.contact).toBeUndefined();
    expect(unnamedPolice?.isPhoneFallback).toBe(true);

    const emergencyHosp = normalizeOsmNodeToSafeHaven({ id: 6, lat: 18.56, lon: 73.78, tags: { amenity: 'hospital', emergency: 'yes', name: 'Metro General Hospital' } });
    expect(emergencyHosp?.isEmergency).toBe(true);
    expect(emergencyHosp?.contact).toBeUndefined();
    expect(emergencyHosp?.isPhoneFallback).toBe(true);
  });

  it('deduplicates nearby identical havens and widens radius steps cleanly', () => {
    const a: SafeHaven = { id: 'a', name: 'Jupiter Hospital', type: 'hospital', coordinates: [18.5657, 73.7860], address: 'Baner', timing: '24/7' };
    const b: SafeHaven = { id: 'b', name: 'Jupiter Hospital Baner', type: 'hospital', coordinates: [18.5659, 73.7861], address: 'Baner Rd', timing: '24/7' };
    const merged = dedupeHavens([a], [b]);
    expect(merged).toHaveLength(1);

    expect(RADIUS_WIDEN_STEPS).toEqual([6500, 12000, 20000]);
    expect(countEligibleByType([a, { id: 'bad', name: 'Skin Clinic', type: 'hospital', coordinates: [18.56, 73.78], address: 'Baner', timing: 'Unknown' }], 'hospital')).toBe(1);
  });

  it('audited PUNE_SAFE_HAVENS & PUNE_CATEGORIZED_POIS have zero fake badges/ratings and mark homepage-only URLs unconfirmed', () => {
    for (const h of PUNE_SAFE_HAVENS) {
      expect(h.askForAngelaTrained).toBeUndefined();
      expect(h.accreditationBadge).toBeUndefined();
      expect(h.sourceUrl).toMatch(/^https:\/\//);
      expect(['confirmed', 'unconfirmed']).toContain(h.confirmationStatus);
      // Homepage-only URLs must never be marked confirmed
      if (/^https:\/\/[^/]+\/?$/.test(h.sourceUrl!)) {
        expect(h.confirmationStatus, `${h.name} has homepage-only URL ${h.sourceUrl}`).toBe('unconfirmed');
      }
    }
    for (const p of PUNE_CATEGORIZED_POIS) {
      expect((p as any).rating).toBeUndefined();
      expect((p as any).reviewsCount).toBeUndefined();
      expect((p as any).safetyScore).toBeUndefined();
      expect((p as any).photoUrl).toBeUndefined();
      expect(p.sourceUrl).toMatch(/^https:\/\//);
      expect(['confirmed', 'unconfirmed']).toContain(p.confirmationStatus);
    }
  });

  it('NearestPoliceCard shows 5/5 capacity, Unconfirmed tag, and >3 km completeness warning', () => {
    // Location near Baner, Pune
    const html = renderToStaticMarkup(
      React.createElement(NearestPoliceCard, {
        currentCoordinates: [18.559, 73.7868],
        onRerouteToPolice: () => {},
        currentLanguage: 'en'
      })
    );
    expect(html).toContain('/5 police');
    expect(html).toContain('/5 hospitals');
    expect(html).toContain('Unconfirmed');

    // Far from Pune stations (>3 km from Hinjawadi/Chatushrungi/Kothrud)
    const farHtml = renderToStaticMarkup(
      React.createElement(NearestPoliceCard, {
        currentCoordinates: [18.42, 73.92],
        onRerouteToPolice: () => {},
        currentLanguage: 'en'
      })
    );
    expect(farHtml).toContain('nearest-incomplete-warning');
    expect(farHtml).toContain('Call 112');
  });

  it('RouteComparisonCard labels routes within < 3 safety points as Similar safety (and === 0 as Equal safety)', () => {
    const baseRoute = {
      name: 'Route',
      tagline: '',
      distanceMeters: 2000,
      durationMinutes: 25,
      betaUsed: 0.7,
      factors: { lighting: 0.6, activity: 0.6, transit: 0.5, emergency: 0.6, incidentPenalty: 0, compositeScore: 60 },
      coordinates: [[18.55, 73.78], [18.56, 73.79]] as [number, number][],
      segments: [],
      reasons: [],
      hasSafetyScore: true,
      isIdenticalToOtherRoutes: false
    };
    const collection = {
      safe: { ...baseRoute, id: 'safe', routeType: 'safe' as const, safetyScore: 72, coordinates: [[18.55, 73.78], [18.555, 73.780], [18.56, 73.79]] as [number, number][] },
      swiftSafe: { ...baseRoute, id: 'bal', routeType: 'balanced' as const, safetyScore: 71, coordinates: [[18.55, 73.78], [18.555, 73.785], [18.56, 73.79]] as [number, number][] },
      balanced: { ...baseRoute, id: 'bal', routeType: 'balanced' as const, safetyScore: 71, coordinates: [[18.55, 73.78], [18.555, 73.785], [18.56, 73.79]] as [number, number][] },
      fastest: { ...baseRoute, id: 'fast', routeType: 'fastest' as const, safetyScore: 70, coordinates: [[18.55, 73.78], [18.555, 73.795], [18.56, 73.79]] as [number, number][] }
    };
    const html = renderToStaticMarkup(
      React.createElement(RouteComparisonCard, {
        routes: collection,
        activeRouteId: 'safe',
        onSelectRoute: () => {}
      })
    );
    expect(html).toContain('similar-safety-pill');
    expect(html).toContain('Similar safety (70 vs 72)');

    const equalHtml = renderToStaticMarkup(
      React.createElement(RouteComparisonCard, {
        routes: {
          ...collection,
          fastest: { ...collection.fastest, safetyScore: 72 }
        },
        activeRouteId: 'safe',
        onSelectRoute: () => {}
      })
    );
    expect(equalHtml).toContain('Equal safety (72/100)');
  });
});
