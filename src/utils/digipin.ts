/**
 * Offline India Post DIGIPIN encoder & decoder.
 *
 * Implements the open DIGIPIN specification published by Department of Posts
 * (India Post) with IIT Hyderabad & ISRO NRSC:
 *   - Repo / spec: https://github.com/INDIAPOST-gov/digipin (Apache-2.0)
 *   - Bounding box: lat 2.5..38.5 N, lon 63.5..99.5 E (36° x 36°)
 *   - 10 hierarchical 4x4 subdivisions -> ~3.8 m x 3.8 m cell resolution
 *   - Zero network calls; works completely offline in emergency SOS / SMS sharing.
 */

const DIGIPIN_GRID: readonly (readonly string[])[] = [
  ['F', 'C', '9', '8'],
  ['J', '3', '2', '7'],
  ['K', '4', '5', '6'],
  ['L', 'M', 'P', 'T'],
];

export const DIGIPIN_BOUNDS = {
  minLat: 2.5,
  maxLat: 38.5,
  minLon: 63.5,
  maxLon: 99.5,
} as const;

const SYMBOL_POS: Record<string, readonly [number, number]> = {};
for (let r = 0; r < 4; r++) {
  for (let c = 0; c < 4; c++) {
    SYMBOL_POS[DIGIPIN_GRID[r][c]] = [r, c];
  }
}

/**
 * Encode a WGS84 (latitude, longitude) coordinate inside India's DIGIPIN bounds
 * into a 10-character code formatted as `XXX-XXX-XXXX`.
 * Returns `null` if coordinates are non-finite or outside DIGIPIN bounds.
 */
export function encodeDigipin(lat: number, lon: number): string | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (
    lat < DIGIPIN_BOUNDS.minLat ||
    lat > DIGIPIN_BOUNDS.maxLat ||
    lon < DIGIPIN_BOUNDS.minLon ||
    lon > DIGIPIN_BOUNDS.maxLon
  ) {
    return null;
  }

  let minLat = DIGIPIN_BOUNDS.minLat;
  let maxLat = DIGIPIN_BOUNDS.maxLat;
  let minLon = DIGIPIN_BOUNDS.minLon;
  let maxLon = DIGIPIN_BOUNDS.maxLon;
  let code = '';

  for (let level = 1; level <= 10; level++) {
    const latDiv = (maxLat - minLat) / 4;
    const lonDiv = (maxLon - minLon) / 4;

    // Row 0 is the northernmost band; clamp max boundary into index 0..3.
    let row = 3 - Math.floor((lat - minLat) / latDiv);
    let col = Math.floor((lon - minLon) / lonDiv);
    if (row < 0) row = 0;
    if (row > 3) row = 3;
    if (col < 0) col = 0;
    if (col > 3) col = 3;

    code += DIGIPIN_GRID[row][col];
    if (level === 3 || level === 6) code += '-';

    // Narrow bounds to the selected cell (row 0 = top/north = highest lat)
    maxLat = maxLat - row * latDiv;
    minLat = maxLat - latDiv;
    minLon = minLon + col * lonDiv;
    maxLon = minLon + lonDiv;
  }

  return code;
}

/**
 * Decode a 10-character DIGIPIN (with or without hyphens/spaces) to its cell centre.
 * Returns `null` if the string is invalid.
 */
export function decodeDigipin(input: string): { lat: number; lon: number } | null {
  if (typeof input !== 'string') return null;
  const clean = input.replace(/[\s-]/g, '').toUpperCase();
  if (clean.length !== 10) return null;

  let minLat = DIGIPIN_BOUNDS.minLat;
  let maxLat = DIGIPIN_BOUNDS.maxLat;
  let minLon = DIGIPIN_BOUNDS.minLon;
  let maxLon = DIGIPIN_BOUNDS.maxLon;

  for (let i = 0; i < 10; i++) {
    const pos = SYMBOL_POS[clean[i]];
    if (!pos) return null;
    const [row, col] = pos;
    const latDiv = (maxLat - minLat) / 4;
    const lonDiv = (maxLon - minLon) / 4;

    maxLat = maxLat - row * latDiv;
    minLat = maxLat - latDiv;
    minLon = minLon + col * lonDiv;
    maxLon = minLon + lonDiv;
  }

  return {
    lat: Number(((minLat + maxLat) / 2).toFixed(6)),
    lon: Number(((minLon + maxLon) / 2).toFixed(6)),
  };
}
