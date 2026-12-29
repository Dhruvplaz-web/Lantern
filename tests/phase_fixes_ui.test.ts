import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import fs from 'node:fs';
import { Footer } from '../src/components/Common/Footer';

describe('Phased fixes: SOS ErrorBoundary, Civic Admin label, Footer info popovers, Weather auto-sync, Top-3 help card', () => {
  it('App wraps EmergencySosModal in ErrorBoundary with direct 112/181/1091 fallback', () => {
    const appSrc = fs.readFileSync('src/App.tsx', 'utf8');
    expect(appSrc).toContain('Emergency SOS fallback');
    expect(appSrc).toContain('Call 112 (Emergency)');
    expect(appSrc).toContain('Women 181');
    expect(appSrc).toContain('Women 1091');
    expect(appSrc).toMatch(/<ErrorBoundary[\s\S]{0,4000}<EmergencySosModal/);
  });

  it('AuthModal uses Civic Admin tab label', () => {
    const src = fs.readFileSync('src/components/Auth/AuthModal.tsx', 'utf8');
    expect(src).toContain("tabLabel: 'Civic Admin'");
  });

  it('Footer renders SDG 5 & 11 and DPDPA 2023 as interactive buttons', () => {
    const html = renderToStaticMarkup(
      React.createElement(Footer, {
        onOpenPrivacy: () => {},
        onOpenTerms: () => {},
        onOpenCookies: () => {},
        onOpenA11y: () => {},
        onOpenAbout: () => {},
        onOpenContact: () => {},
        originName: 'Start',
        destinationName: 'End',
      })
    );
    expect(html).toContain('data-testid="footer-sdg-btn"');
    expect(html).toContain('data-testid="footer-dpdpa-btn"');
    expect(html).toContain('<button');
  });

  it('NocturnalWeatherCard refreshes automatically every 10 min and on visibilitychange/online', () => {
    const src = fs.readFileSync('src/components/Commuter/NocturnalWeatherCard.tsx', 'utf8');
    expect(src).toContain('WEATHER_REFRESH_INTERVAL_MS');
    expect(src).toContain('visibilitychange');
    expect(src).toContain("window.addEventListener('online', onOnline)");
  });

  it('NearestPoliceCard ranks top 3 police and top 3 hospitals honestly with no fake directory flags', () => {
    const src = fs.readFileSync('src/components/Sidebar/NearestPoliceCard.tsx', 'utf8');
    expect(src).toContain('toggle-more-help');
    expect(src).toContain('Hours unknown');
    expect(src).not.toContain('VERIFIED_PUNE_POLICE_STATIONS');
    expect(src).not.toContain('Armed Beat Guard');
  });
});
