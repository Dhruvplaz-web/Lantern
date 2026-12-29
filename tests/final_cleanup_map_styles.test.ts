import fs from 'fs';
import path from 'path';
import { describe, it, expect, vi } from 'vitest';

vi.mock('leaflet', () => ({
  default: {}
}));

import { resolveMapTileStyle } from '../src/components/Map/MapCockpit';

describe('Final cleanup — MapCockpit OpenStreetMap & NASA tile styles without Google tiles', () => {
  it('falls back cleanly from legacy Google tile styles to OpenStreetMap styles while preserving OSM and NASA styles', () => {
    expect(resolveMapTileStyle('google_roads')).toBe('osm');
    expect(resolveMapTileStyle('google_hybrid')).toBe('osm');
    expect(resolveMapTileStyle('google_terrain')).toBe('osm');
    expect(resolveMapTileStyle('google_roads', 'osm_dark')).toBe('osm_dark');
    expect(resolveMapTileStyle(null)).toBe('osm');

    expect(resolveMapTileStyle('osm')).toBe('osm');
    expect(resolveMapTileStyle('osm_dark')).toBe('osm_dark');
    expect(resolveMapTileStyle('nasa_night')).toBe('nasa_night');
  });

  it('MapCockpit.tsx removes all direct mt{s}.google.com URLs and retains OSM & NASA attributions', () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), 'src/components/Map/MapCockpit.tsx'),
      'utf8'
    );
    expect(src).not.toContain('google.com/vt');
    expect(src).not.toContain('google_roads');
    expect(src).not.toContain('google_hybrid');
    expect(src).not.toContain('google_terrain');
    const tileCfg = fs.readFileSync(
      path.join(process.cwd(), 'src/config/mapTiles.ts'),
      'utf8'
    );
    expect(tileCfg).toContain('tile.openstreetmap.org');
    expect(src).toContain('gibs.earthdata.nasa.gov');
    expect(tileCfg).toContain('OpenStreetMap');
    expect(src).toContain('NASA EOSDIS GIBS');
  });
});
