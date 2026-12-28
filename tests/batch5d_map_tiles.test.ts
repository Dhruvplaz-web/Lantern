import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'fs';
import { join, resolve } from 'path';
import { getBaseTileConfig, OSM_ATTRIBUTION } from '../src/config/mapTiles';

const SRC = resolve(__dirname, '../src');
function walk(dir: string): string[] {
  return readdirSync(dir).flatMap(f => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

describe('Batch 5D: licensed / open base-map tiles only', () => {
  const env = (globalThis as any).process.env;
  afterEach(() => {
    delete env.VITE_TILE_URL;
    delete env.VITE_TILE_ATTRIBUTION;
    delete env.VITE_TILE_MAX_ZOOM;
  });

  it('no source file loads unlicensed Google tile endpoints', () => {
    const offenders = walk(SRC)
      .filter(p => /\.(ts|tsx)$/.test(p))
      .filter(p => /mt\{s\}\.google\.com|mt[0-3]\.google\.com|google\.com\/vt/.test(readFileSync(p, 'utf-8')));
    expect(offenders).toEqual([]);
  });

  it('defaults to OpenStreetMap with ODbL attribution', () => {
    const cfg = getBaseTileConfig();
    expect(cfg.url).toBe('https://tile.openstreetmap.org/{z}/{x}/{y}.png');
    expect(cfg.attribution).toBe(OSM_ATTRIBUTION);
    expect(cfg.isCustom).toBe(false);
  });

  it('accepts a configured https provider and keeps OSM credit when no attribution is given', () => {
    env.VITE_TILE_URL = 'https://tiles.example.com/{z}/{x}/{y}.png?key=abc';
    env.VITE_TILE_MAX_ZOOM = '20';
    const cfg = getBaseTileConfig();
    expect(cfg.isCustom).toBe(true);
    expect(cfg.maxZoom).toBe(20);
    expect(cfg.attribution).toContain('OpenStreetMap');
  });

  it('rejects non-https or template-less tile URLs', () => {
    env.VITE_TILE_URL = 'http://tiles.example.com/{z}/{x}/{y}.png';
    expect(getBaseTileConfig().isCustom).toBe(false);
    env.VITE_TILE_URL = 'https://tiles.example.com/static.png';
    expect(getBaseTileConfig().isCustom).toBe(false);
  });
});

import { getStreetTileSources, getNightTileSources, shouldFailOver, CARTO_ATTRIBUTION } from '../src/config/mapTiles';

describe('Batch 7B: tile source selection without broken unkeyed CARTO watermarks', () => {
  it('street: uses primary source only (no unkeyed CARTO Voyager)', () => {
    const s = getStreetTileSources();
    expect(s.map(x => x.id)).toEqual(['osm']);
    expect(s[0].attribution).toContain('OpenStreetMap');
  });

  it('night: defaults to CSS-darkened primary street tiles (no unkeyed CARTO Dark Matter)', () => {
    expect(getNightTileSources().map(x => x.id)).toEqual(['osm_darkened']);
    expect(getNightTileSources()[0].attribution).toContain('OpenStreetMap');
  });

  it('fails over only after repeated errors that outnumber loads 3:1', () => {
    expect(shouldFailOver(7, 0)).toBe(false);
    expect(shouldFailOver(8, 0)).toBe(true);
    expect(shouldFailOver(8, 3)).toBe(false);
    expect(shouldFailOver(30, 10)).toBe(true);
  });
});
