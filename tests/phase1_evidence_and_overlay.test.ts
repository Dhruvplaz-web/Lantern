import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import fs from 'node:fs';
import { EvidenceCard } from '../src/components/Sidebar/EvidenceCard';
import type { RouteOption } from '../src/types/routing';

function makeRoute(overrides: Partial<RouteOption> = {}): RouteOption {
  return {
    id: 'route_ev',
    name: 'via Shivajinagar Road',
    tagline: 'Balanced',
    routeType: 'balanced',
    travelProfile: 'pedestrian',
    distanceMeters: 2500,
    durationMinutes: 33,
    safetyScore: 0,
    betaUsed: 0.8,
    hasSafetyScore: false,
    litCoveragePct: 2,
    factors: { lighting: 0, activity: 0, transit: 0, emergency: 0.85, incidentPenalty: 0, compositeScore: 0 },
    coordinates: [[18.52, 73.85], [18.53, 73.85]],
    segments: [],
    reasons: [],
    ...overrides,
  };
}

describe('Phase 1: EvidenceCard, Anti-Redlining drawer, and NoWalk map overlay', () => {
  it('EvidenceCard renders 3 measured evidence bars honestly and fairness toggle', () => {
    const html = renderToStaticMarkup(
      React.createElement(EvidenceCard, {
        route: makeRoute(),
        walkCheck: {
          available: true,
          source: 'OSM',
          candidateWaysChecked: 12,
          checkedLengthM: 2500,
          flaggedLengthM: 89,
          flaggedPct: 3.5,
          reasonsM: { 'access=private': 89 },
          flaggedPolylines: [],
        },
      })
    );
    expect(html).toContain('data-testid="evidence-card-route_ev"');
    expect(html).toContain('85% of route');
    expect(html).toContain('89 m flagged');
    expect(html).toContain('2% known (unrated)');
    expect(html).toContain('data-testid="fairness-toggle-route_ev"');
    expect(html).toContain('What Surakshit Path uses &amp; never uses');
  });

  it('EvidenceCard handles missing walkCheck offline cleanly without crashing', () => {
    const html = renderToStaticMarkup(React.createElement(EvidenceCard, { route: makeRoute(), walkCheck: null }));
    expect(html).toContain('Checking… / offline');
  });

  it('MapCockpit mounts dedicated noWalkLayerGroup behind FEATURES.noWalkOverlay with cleanup and escapeHtml', () => {
    const src = fs.readFileSync('src/components/Map/MapCockpit.tsx', 'utf8');
    expect(src).toContain('FEATURES.noWalkOverlay');
    expect(src).toContain('noWalkLayerGroupRef');
    expect(src).toContain('flaggedPolylines');
    expect(src).toContain('escapeHtml(fp.reason)');
    expect(src).toContain('noWalkLayerGroupRef.current?.clearLayers()');
  });

  it('RouteComparisonCard wraps EvidenceCard in ErrorBoundary behind FEATURES.evidenceCard', () => {
    const src = fs.readFileSync('src/components/Sidebar/RouteComparisonCard.tsx', 'utf8');
    expect(src).toContain('FEATURES.evidenceCard');
    expect(src).toContain('<ErrorBoundary fallback={null}>');
    expect(src).toContain('<EvidenceCard');
  });
});
