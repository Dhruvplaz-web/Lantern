import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { RouteComparisonCard } from '../src/components/Sidebar/RouteComparisonCard';
import type { RouteOption } from '../src/types/routing';

function makeRoute(coords: [number, number][], id: string, routeType: RouteOption['routeType']): RouteOption {
  return {
    id,
    name: id,
    tagline: '',
    routeType,
    travelProfile: 'pedestrian',
    distanceMeters: 2000,
    durationMinutes: 25,
    safetyScore: 0,
    hasSafetyScore: false,
    noSafetySelection: routeType === 'safe',
    betaUsed: 0.8,
    factors: {
      lighting: 0,
      activity: 0,
      transit: 0,
      emergency: 0,
      incidentPenalty: 0,
      compositeScore: 0,
      illuminationSource: 'OpenStreetMap',
      footfallSource: 'OpenStreetMap',
      emergencySource: 'OpenStreetMap',
    } as any,
    coordinates: coords,
    segments: [],
    reasons: [],
    engineSource: 'osrm',
    litCoveragePct: 0,
    dataSourceLabel: 'OpenStreetMap',
  };
}

describe('G6: Explicit "Limited data here" outside covered Pune/PCMC areas', () => {
  it('shows "Limited data here" notice for outside-Pune routes (Delhi)', () => {
    const delhi: [number, number][] = [
      [28.6315, 77.2167],
      [28.6139, 77.209],
    ];
    const routes = {
      safe: makeRoute(delhi, 'route_safe', 'safe'),
      balanced: makeRoute(delhi, 'route_balanced', 'balanced'),
      fastest: makeRoute(delhi, 'route_fastest', 'fastest'),
    };
    const html = renderToStaticMarkup(
      React.createElement(RouteComparisonCard, {
        routes,
        activeRouteId: 'route_balanced',
        onSelectRoute: () => {},
      })
    );
    expect(html).toContain('Limited data here');
    expect(html).toContain('outside Lantern’s preloaded Pune/PCMC');
  });
});
