import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import { getNightTileSources, getStreetTileSources } from '../src/config/mapTiles';

describe('QA Phase 3 — Map tiles, attribution, desktop overlap, and mobile 375x812', () => {
  const env = (globalThis as any).process.env;
  afterEach(() => {
    delete env.VITE_TILE_URL;
    delete env.VITE_TILE_ATTRIBUTION;
    delete env.VITE_DARK_TILE_URL;
    delete env.VITE_DARK_TILE_ATTRIBUTION;
  });

  it('3.1a: night and street tile defaults never use unkeyed CARTO URLs (which return API KEY REQUIRED tiles)', () => {
    const street = getStreetTileSources();
    const night = getNightTileSources();
    expect(street.some(s => s.url.includes('cartocdn.com'))).toBe(false);
    expect(night.some(s => s.url.includes('cartocdn.com'))).toBe(false);
    expect(night[0].id).toBe('osm_darkened');
    expect(night[0].attribution).toContain('OpenStreetMap');
  });

  it('3.1b: allows a user-configured VITE_DARK_TILE_URL (with key) while keeping OSM attribution', () => {
    env.VITE_DARK_TILE_URL = 'https://basemaps.cartocdn.com/rastertiles/dark_all/{z}/{x}/{y}.png?key=TESTKEY';
    const night = getNightTileSources();
    expect(night[0].id).toBe('custom_dark');
    expect(night[0].url).toContain('key=TESTKEY');
    expect(night[0].attribution).toContain('OpenStreetMap');
  });

  it('3.1c: ConsentBanner does not sit at bottom-right over Leaflet OSM attribution', () => {
    const css = fs.readFileSync('src/index.css', 'utf8');
    // Desktop consent banner must NOT sit at bottom: 44px; right: 16px; over bottom-right attribution
    expect(css).not.toMatch(/\.consent-banner-card\s*\{[^}]*bottom:\s*44px;[^}]*right:\s*16px;/s);
  });

  it('3.3: mobile <=960px sidebar-panel caps height <= 42vh so map always occupies >= half the screen', () => {
    const css = fs.readFileSync('src/index.css', 'utf8');
    expect(css).not.toMatch(/\.sidebar-panel\s*\{[^}]*height:\s*62vh/s);
    expect(css).not.toMatch(/\.sidebar-panel\s*\{[^}]*height:\s*70vh/s);
    expect(css).toMatch(/height:\s*40vh\s*!important/);
  });

  it('3.4: desktop Start Navigation is positioned clear of the bottom-left Full Route button', () => {
    const cockpit = fs.readFileSync('src/components/Map/MapCockpit.tsx', 'utf8');
    // Must not sit at bottom: 24px centered over the left layer bar
    expect(cockpit).not.toMatch(/className="map-floating-start-nav"[\s\S]{0,180}bottom:\s*'24px'[\s\S]{0,80}left:\s*'50%'/);
  });
});
