import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { hasHardNoWalkBan } from '../src/services/walkCheckService';
import { submitLightingObservation } from '../src/services/lightingObservationService';
import { LightingObservationCard } from '../src/components/Commuter/LightingObservationCard';
import fs from 'node:fs';

describe('Accuracy-first integrations: /api/walk/check UI & C1 lighting observations', () => {
  it('hasHardNoWalkBan distinguishes hard bans from access=private', () => {
    expect(hasHardNoWalkBan({ 'access=private': 120 })).toBe(false);
    expect(hasHardNoWalkBan({ 'foot=no': 50 })).toBe(true);
    expect(hasHardNoWalkBan({ 'highway=motorway': 200 })).toBe(true);
    expect(hasHardNoWalkBan({ 'access=no': 15 })).toBe(true);
    expect(hasHardNoWalkBan({ 'highway=busway': 30 })).toBe(true);
  });

  it('RouteComparisonCard integrates checkRouteNoWalkWays with AbortController cleanup', () => {
    const src = fs.readFileSync('src/components/Sidebar/RouteComparisonCard.tsx', 'utf8');
    expect(src).toContain('checkRouteNoWalkWays');
    expect(src).toContain('new AbortController()');
    expect(src).toContain('ctrl.abort()');
    expect(src).toContain('no-walk-check-');
    expect(src).toContain('unmapped gates not detected');
  });

  it('submitLightingObservation refuses unauthenticated submissions honestly', async () => {
    const res = await submitLightingObservation({ lat: 18.52, lon: 73.85, status: 'dark' }, null);
    expect(res.ok).toBe(false);
    expect(res.needsAuth).toBe(true);
    expect(res.message.toLowerCase()).toContain('sign in');
  });

  it('LightingObservationCard renders accessible 44px status buttons and pending-review notice', () => {
    const html = renderToStaticMarkup(
      React.createElement(LightingObservationCard, {
        coordinates: [18.5204, 73.8567],
        getIdToken: async () => null,
      })
    );
    expect(html).toContain('role="radiogroup"');
    expect(html).toContain('min-height:44px');
    expect(html).toContain('Lit');
    expect(html).toContain('Dim');
    expect(html).toContain('Dark');
    expect(html).toContain('Broken lamp');
    expect(html).toContain('Never changes route ratings until approved.');
  });

  it('TripFeedbackModal mounts LightingObservationCard opt-in and AuthModal/reports copy stays honest', () => {
    const fbSrc = fs.readFileSync('src/components/Commuter/TripFeedbackModal.tsx', 'utf8');
    expect(fbSrc).toContain('toggle-lighting-logger-btn');
    expect(fbSrc).toContain('<LightingObservationCard');
    expect(fbSrc).toContain('auth?.currentUser');

    const appSrc = fs.readFileSync('src/App.tsx', 'utf8');
    expect(appSrc).toContain('coordinates={destination?.coordinates ?? (origin?.coordinates ?? null)}');

    const authSrc = fs.readFileSync('src/components/Auth/AuthModal.tsx', 'utf8');
    expect(authSrc).toContain("isFirebaseConfigured ? 'above.' : 'when Firebase is configured.'");

    const apiSrc = fs.readFileSync('api/main.py', 'utf8');
    expect(apiSrc).toContain('It will not affect routes until approved by municipality staff.');
  });
});
