import { describe, it, expect, vi, afterEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AuthProvider } from '../src/context/AuthContext';
import { LocationShareModal } from '../src/components/Emergency/LocationShareModal';
import { RouteShareModal } from '../src/components/Sidebar/RouteShareModal';
import { RouteComparisonCard } from '../src/components/Sidebar/RouteComparisonCard';
import { calculateFastestRoute } from '../src/engine/routing/fastestRouteEngine';
import { calculateSafestRoute } from '../src/engine/routing/safestRouteEngine';
import { calculateSwiftSafeRoute } from '../src/engine/routing/swiftSafeRouteEngine';
import type { PuneLocation } from '../src/services/geocodingService';

describe('New Item 5: Upfront Web Browser Tracking & Manual WhatsApp Send Notices', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('tells web users BEFORE starting live location share that tracking stops on lock/app switch and WhatsApp requires manual Send', () => {
    const html = renderToStaticMarkup(
      React.createElement(AuthProvider, null,
        React.createElement(LocationShareModal, {
          isOpen: true,
          onClose: () => {},
        })
      )
    );

    expect(html).toContain('data-testid="web-tracking-limitations-notice"');
    expect(html.toLowerCase()).toMatch(/locks|screen turns off/);
    expect(html.toLowerCase()).toMatch(/switch (to another )?app|switch apps/);
    expect(html.toLowerCase()).toMatch(/whatsapp.*(send|tap)/);
  });

  it('tells web users BEFORE starting navigation (RouteComparisonCard) about phone lock/app switch and manual WhatsApp Send', () => {
    const coords: [number, number][] = [[18.59, 73.74], [18.53, 73.87]];
    const fastest = calculateFastestRoute(coords, 2000, 'pedestrian');
    const balanced = calculateSwiftSafeRoute(coords, 2000, 'pedestrian');
    const safe = { ...calculateSafestRoute(coords, 2000, 'pedestrian'), noSafetySelection: true };

    const html = renderToStaticMarkup(
      React.createElement(RouteComparisonCard, {
        routes: { fastest, balanced, safe },
        activeRouteId: 'route_balanced',
        onSelectRoute: () => {},
      })
    );

    expect(html).toContain('data-testid="pre-nav-web-limit-note"');
    expect(html.toLowerCase()).toContain('lock');
    expect(html.toLowerCase()).toContain('switch apps');
    expect(html.toLowerCase()).toContain('manual send');
  });

  it('tells users in RouteShareModal that WhatsApp requires tapping Send manually', () => {
    const coords: [number, number][] = [[18.59, 73.74], [18.53, 73.87]];
    const activeRoute = calculateFastestRoute(coords, 2000, 'pedestrian');
    const origin: PuneLocation = { id: 'o', name: 'Origin', subtitle: 'Pune', coordinates: [18.59, 73.74], category: 'landmark', region: 'pune' };
    const destination: PuneLocation = { id: 'd', name: 'Dest', subtitle: 'Pune', coordinates: [18.53, 73.87], category: 'landmark', region: 'pune' };

    const html = renderToStaticMarkup(
      React.createElement(RouteShareModal, {
        isOpen: true,
        onClose: () => {},
        activeRoute,
        origin,
        destination,
      })
    );

    expect(html.toLowerCase()).toContain('tap send');
    expect(html).not.toContain('Live Watchdog: Active');
  });
});
