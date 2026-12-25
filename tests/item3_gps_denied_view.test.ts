import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { PUNE_LANDMARKS, PAN_INDIA_LANDMARKS, INDIA_NEUTRAL_CENTER, INDIA_NEUTRAL_ZOOM } from '../src/services/geocodingService';
import { getKnownSafeHavensSync } from '../src/services/liveShelterService';

describe('Item 3: neutral India view on denied GPS, no preloaded havens, fixed PUNE_LANDMARKS', () => {
  it('PUNE_LANDMARKS contains only Pune landmarks (never Connaught Place, Delhi)', () => {
    expect(PUNE_LANDMARKS.length).toBeGreaterThan(0);
    expect(PUNE_LANDMARKS.some(l => l.id === 'loc_delhi_cp' || /connaught place/i.test(l.name))).toBe(false);
    expect(PUNE_LANDMARKS.every(l => l.region === 'pune')).toBe(true);
    expect(PAN_INDIA_LANDMARKS.some(l => l.id === 'loc_delhi_cp')).toBe(true);
    expect(INDIA_NEUTRAL_CENTER).toEqual([22.5937, 78.9629]);
    expect(INDIA_NEUTRAL_ZOOM).toBe(5);
  });

  it('getKnownSafeHavensSync returns empty when no origin coordinates are chosen', () => {
    expect(getKnownSafeHavensSync(undefined)).toEqual([]);
    expect(getKnownSafeHavensSync(INDIA_NEUTRAL_CENTER)).toEqual([]);
  });

  it('App, MapCockpit, and liveShelterService guard havens/closures/map center until origin is chosen', () => {
    const appSrc = fs.readFileSync('src/App.tsx', 'utf8');
    expect(appSrc).toContain('INDIA_NEUTRAL_CENTER');
    expect(appSrc).not.toMatch(/id:\s*'gps_pending'[\s\S]{0,120}PUNE_LANDMARKS\[0\]/);
    expect(appSrc).toMatch(/if\s*\(\s*needsOriginInput\s*\)\s*return;\s*fetchLiveSafeHavens/);
    expect(appSrc).toMatch(/if\s*\(\s*needsOriginInput\s*\)\s*\{\s*setLiveClosures\(\[\]\);\s*return;\s*\}/);

    const shelterSrc = fs.readFileSync('src/services/liveShelterService.ts', 'utf8');
    expect(shelterSrc).not.toMatch(/center:\s*\[number,\s*number\]\s*=\s*centerCoords\s*\|\|\s*\[18\.5204,\s*73\.8567\]/);

    const mapSrc = fs.readFileSync('src/components/Map/MapCockpit.tsx', 'utf8');
    expect(mapSrc).toContain('INDIA_NEUTRAL_CENTER');
    expect(mapSrc).toContain('INDIA_NEUTRAL_ZOOM');
  });
});
