import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'fs';
import { join, resolve } from 'path';
import { getStreetViewDataForSegment } from '../src/data/streetViewData';
import { aiHubService } from '../src/services/aiHubService';

const SRC = resolve(__dirname, '../src');
function walk(dir: string): string[] {
  return readdirSync(dir).flatMap(f => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}
const files = walk(SRC).filter(p => /\.(ts|tsx)$/.test(p));
const read = (p: string) => readFileSync(p, 'utf-8');

describe('Batch 6B: no silent third-party data flows', () => {
  it('IP-geolocation fallback is restricted solely to geocodingService.ts (disclosed in PrivacyPolicyModal.tsx)', () => {
    const bannedElsewhere = files.filter(p => /freeipapi\.com|ipwho\.is/.test(read(p)));
    expect(bannedElsewhere).toEqual([]);
    const ipapiHits = files
      .filter(p => /ipapi\.co/.test(read(p)))
      .map(p => p.replace(/\\/g, '/'));
    expect(
      ipapiHits.every(
        p =>
          p.endsWith('/src/services/geocodingService.ts') ||
          p.endsWith('/src/components/Legal/PrivacyPolicyModal.tsx')
      )
    ).toBe(true);
    const policy = read(join(SRC, 'components/Legal/PrivacyPolicyModal.tsx'));
    expect(policy).toMatch(/ipapi\.co/);
  });

  it('no LLM API is called from the browser and no AI keys are read from build env', () => {
    const hits = files.filter(p => /generativelanguage\.googleapis\.com|api\.x\.ai|api\.groq\.com|VITE_GEMINI_API_KEY|VITE_GROK_API_KEY/.test(read(p)));
    expect(hits).toEqual([]);
  });

  it('hazard assessment is local and never claims verification', async () => {
    const r = await aiHubService.verifyHazardReport({
      title: 'Lamp out', description: 'dark near gate', category: 'broken_lamp',
      photoDataUrl: 'data:image/png;base64,AAAA', coordinates: [28.6, 77.2]
    });
    expect(r.verified).toBe(false);
    expect(r.source).toBe('local-heuristic-engine');
  });

  it('street view shows no stock photos or invented audit numbers', () => {
    const d = getStreetViewDataForSegment('any', 'MG Road', [[28.6, 77.2], [28.61, 77.21]], 0.42)!;
    expect(d.lightingEstimate).toBe(42);
    expect(Object.keys(d).sort()).toEqual(['coordinates', 'lightingEstimate', 'locationName', 'title']);
    expect(read(join(SRC, 'data/streetViewData.ts'))).not.toMatch(/unsplash|SafetiPin audit|cctvCount/);
    expect(getStreetViewDataForSegment('x', 'y', [], 0.5)).toBeNull();
  });

  it('privacy texts make no "zero tracking" or on-device-only claims', () => {
    const banner = read(join(SRC, 'components/Legal/ConsentBanner.tsx'));
    const policy = read(join(SRC, 'components/Legal/PrivacyPolicyModal.tsx'));
    for (const t of [banner, policy]) {
      expect(t).not.toMatch(/Zero-Tracker|zero personal track|Zero Track Retention|computed locally in your browser|photometric lux|authenticated telemetry session token/);
    }
    expect(policy).toMatch(/Nominatim/);
    expect(policy).toMatch(/Overpass/);
  });
});
