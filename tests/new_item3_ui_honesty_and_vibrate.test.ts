import { describe, it, expect, vi, afterEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { safeVibrate } from '../src/utils/haptics';
import { getRouteVisualStyle, getClosureDetourAction } from '../src/utils/routeVisuals';
import { ConsentBanner } from '../src/components/Legal/ConsentBanner';
import { calculateFastestRoute } from '../src/engine/routing/fastestRouteEngine';
import { calculateSafestRoute } from '../src/engine/routing/safestRouteEngine';
import { calculateSwiftSafeRoute } from '../src/engine/routing/swiftSafeRouteEngine';
import type { RouteCollection } from '../src/types/routing';

describe('New Item 3: Neutral Unrated Colors, No False Safe Detour, Non-Overlapping Privacy Notice, Tap-Gated Vibrate', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('calls navigator.vibrate only after user tap (blocks pre-gesture vibrate calls)', () => {
    const vibrateMock = vi.fn().mockReturnValue(true);
    vi.stubGlobal('navigator', {
      vibrate: vibrateMock,
      userActivation: { hasBeenActive: false },
    });

    expect(safeVibrate([200, 100, 200])).toBe(false);
    expect(vibrateMock).not.toHaveBeenCalled();

    vi.stubGlobal('navigator', {
      vibrate: vibrateMock,
      userActivation: { hasBeenActive: true },
    });
    expect(safeVibrate([200, 100, 200])).toBe(true);
    expect(vibrateMock).toHaveBeenCalledWith([200, 100, 200]);
  });

  it('uses neutral colors for unrated routes instead of danger red', () => {
    const coords: [number, number][] = [[18.59, 73.74], [18.53, 73.87]];
    const unrated = {
      ...calculateFastestRoute(coords, 1000, 'pedestrian', [], 15, [], 'osrm', false),
      hasSafetyScore: false,
      safetyScore: 0,
      isRecommendedNightRoute: false,
      noSafetySelection: true,
    };
    const styleUnrated = getRouteVisualStyle(unrated);
    expect(styleUnrated.isUnrated).toBe(true);
    expect(styleUnrated.mainColor.toLowerCase()).not.toBe('#ef4444');
    expect(styleUnrated.mainColor.toLowerCase()).not.toBe('#dc2626');
    expect(styleUnrated.navButtonBg.toLowerCase()).not.toBe('#dc2626');

    const ratedLow = {
      ...calculateFastestRoute(coords, 1000, 'pedestrian', [], 15, [], 'osrm', false),
      hasSafetyScore: true,
      safetyScore: 35,
      isRecommendedNightRoute: false,
    };
    expect(getRouteVisualStyle(ratedLow).mainColor.toLowerCase()).toBe('#ef4444');
  });

  it('hides or rewords "Safe Detour" when safety is unknown', () => {
    const coords: [number, number][] = [[18.59, 73.74], [18.53, 73.87]];
    const altCoords: [number, number][] = [[18.59, 73.74], [18.61, 73.81], [18.53, 73.87]];
    const unratedBase: RouteCollection = {
      fastest: { ...calculateFastestRoute(coords, 1000, 'pedestrian'), hasSafetyScore: false },
      balanced: { ...calculateSwiftSafeRoute(coords, 1000, 'pedestrian'), hasSafetyScore: false },
      swiftSafe: { ...calculateSwiftSafeRoute(coords, 1000, 'pedestrian'), hasSafetyScore: false },
      safe: { ...calculateSafestRoute(coords, 1000, 'pedestrian'), hasSafetyScore: false, noSafetySelection: true },
    };

    // Single unrated corridor -> no detour button shown
    expect(getClosureDetourAction(unratedBase, 'route_balanced')).toBeNull();

    // Unrated with distinct alternative -> labeled "Alternative Route" (never "Safe Detour")
    const alt = { ...calculateFastestRoute(altCoords, 1200, 'pedestrian'), id: 'route_alt_0', routeType: 'alternative' as const, hasSafetyScore: false };
    const withAlt = { ...unratedBase, alternatives: [alt] };
    const action = getClosureDetourAction(withAlt, 'route_balanced');
    expect(action).not.toBeNull();
    expect(action?.label.toLowerCase()).not.toContain('safe detour');
    expect(action?.targetRouteId).toBe('route_alt_0');
  });

  it('gives ConsentBanner a non-overlapping layout class (.consent-banner-card) and gates all vibrate calls through haptics helper', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const css = fs.readFileSync(path.resolve('src/index.css'), 'utf-8');
    const banner = fs.readFileSync(path.resolve('src/components/Legal/ConsentBanner.tsx'), 'utf-8');
    expect(css).toContain('.consent-banner-card');
    expect(css).toContain('left: 16px');
    expect(banner).toContain('consent-banner-card');
    expect(banner).not.toContain("bottom: '50px'");

    // Confirm zero direct navigator.vibrate calls outside src/utils/haptics.ts
    for (const rel of [
      'src/services/locationShareService.ts',
      'src/services/fakeCallAudio.ts',
      'src/components/Simulation/SafetyCheckModal.tsx',
      'src/components/Guardian/ZeroInstallGuardianView.tsx',
    ]) {
      const content = fs.readFileSync(path.resolve(rel), 'utf-8');
      expect(content).not.toContain('navigator.vibrate');
    }
  });
});
