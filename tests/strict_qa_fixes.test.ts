import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import fs from 'node:fs';
import { RouteComparisonCard } from '../src/components/Sidebar/RouteComparisonCard';
import type { RouteOption } from '../src/types/routing';

function makeRoute(overrides: Partial<RouteOption> = {}): RouteOption {
  return {
    id: 'route_test',
    name: 'via KBS Road Flyover & Pimpri Chinchwad Link Road Flyover',
    tagline: 'Alternative Road',
    routeType: 'alternative',
    travelProfile: 'pedestrian',
    distanceMeters: 5900,
    durationMinutes: 79,
    safetyScore: 0,
    betaUsed: 1,
    hasSafetyScore: false,
    scoreUnavailableReason: 'Not enough data to rate',
    factors: {
      lighting: 0,
      police: 0,
      crowd: 0,
      cctv: 0,
      medical: 0,
      transit: 0,
      weather: 0,
      roadType: 0,
    },
    coordinates: [
      [18.627, 73.800],
      [18.640, 73.785],
    ],
    segments: [],
    reasons: [],
    engineSource: 'osrm',
    ...overrides,
  };
}

describe('Strict QA fixes: SafeShelters honesty, flyover caution pill, touch targets', () => {
  it('SafeSheltersModal keeps role=dialog and removes unverified 24/7 copy', () => {
    const src = fs.readFileSync('src/components/Sidebar/SafeSheltersModal.tsx', 'utf8');
    expect(src).toContain('role="dialog"');
    expect(src).toContain('aria-modal="true"');
    expect(src).not.toContain('24/7 VERIFIED');
    expect(src).not.toContain('real-time verified facilities');
    expect(src).not.toContain("'24/7 Police Chowki'");
    expect(src).not.toContain("'24/7 Guarded Pharmacy'");
    expect(src).toContain('MAPPED DIRECTORY');
    expect(src).toContain('Source: Lantern Places DB');
    expect(src).toContain('setActiveFilter(initialCategory);');
    expect(src).toContain('activeRoute.coordinates.length > 1');
  });

  it('RouteComparisonCard shows flyover caution pill for unverified pedestrian routes only', () => {
    const pedUnverified = makeRoute({
      id: 'route_flyover_ped',
      travelProfile: 'pedestrian',
      pedestrianAudit: undefined,
    });
    const htmlPed = renderToStaticMarkup(
      React.createElement(RouteComparisonCard, {
        routes: { fastest: pedUnverified, safe: { ...pedUnverified, noSafetySelection: true }, balanced: pedUnverified },
        activeRouteId: pedUnverified.id,
        onSelectRoute: () => {},
      })
    );
    expect(htmlPed).toContain('data-testid="flyover-caution-pill-route_flyover_ped"');
    expect(htmlPed).toContain('verify footpath before walking');

    const carRoute = makeRoute({
      id: 'route_flyover_car',
      travelProfile: 'four_wheeler',
    });
    const htmlCar = renderToStaticMarkup(
      React.createElement(RouteComparisonCard, {
        routes: { fastest: carRoute, safe: { ...carRoute, noSafetySelection: true }, balanced: carRoute },
        activeRouteId: carRoute.id,
        onSelectRoute: () => {},
      })
    );
    expect(htmlCar).not.toContain('flyover-caution-pill-route_flyover_car');

    const pedVerified = makeRoute({
      id: 'route_flyover_ok',
      travelProfile: 'pedestrian',
      pedestrianAudit: {
        status: 'verified',
        prohibitedSamples: 0,
        unverifiedBridgeSamples: 0,
        verifiedPedestrianSamples: 10,
        unknownAccessSamples: 0,
        totalSamples: 10,
        verifiedPedestrianPct: 100,
        unknownAccessPct: 0,
        prohibitedReasons: [],
        warnings: [],
        hasPedestrianEvidence: true,
      },
    });
    const htmlVerified = renderToStaticMarkup(
      React.createElement(RouteComparisonCard, {
        routes: { fastest: pedVerified, safe: { ...pedVerified, noSafetySelection: true }, balanced: pedVerified },
        activeRouteId: pedVerified.id,
        onSelectRoute: () => {},
      })
    );
    expect(htmlVerified).not.toContain('flyover-caution-pill-route_flyover_ok');
  });

  it('LocationSearchBox and DepartureTimePicker meet >=28px touch target sizing', () => {
    const searchSrc = fs.readFileSync('src/components/Sidebar/LocationSearchBox.tsx', 'utf8');
    expect((searchSrc.match(/minHeight:\s*'28px'/g) || []).length).toBeGreaterThanOrEqual(4);
    expect((searchSrc.match(/minWidth:\s*'28px'/g) || []).length).toBeGreaterThanOrEqual(4);

    const pickerSrc = fs.readFileSync('src/components/Sidebar/DepartureTimePicker.tsx', 'utf8');
    expect(pickerSrc).toContain("minHeight: '28px'");
  });
});
