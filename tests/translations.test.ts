import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { SAFETY_TEXT } from '../src/i18n/safetyText';
import { plannerText } from '../src/engine/cityGraph/i18n';
import { decodeCityGraph } from '../src/engine/cityGraph/format';
import { planCityRoutes } from '../src/engine/cityGraph/planner';
import { buildTrackingUrl, parseTrackingHash } from '../src/services/locationShareService';
import { sosMessage } from '../src/utils/sms';
import { describeAge } from '../src/components/Guardian/ZeroInstallGuardianView';

const DEVANAGARI = /[ऀ-ॿ]/;

function leaves(o: unknown, path = ''): [string, unknown][] {
  if (typeof o === 'string' || typeof o === 'function') return [[path, o]];
  return Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => leaves(v, path ? `${path}.${k}` : k));
}

const sample = (v: unknown) => (typeof v === 'function' ? (v as (...a: unknown[]) => string)('X', 'Y', 3) : String(v));

describe('Hindi and Marathi texts', () => {
  for (const lang of ['hi', 'mr'] as const) {
    it(`${lang}: every safety text exists and is translated`, () => {
      const en = leaves(SAFETY_TEXT.en).map(([k]) => k).sort();
      const other = leaves(SAFETY_TEXT[lang]);
      expect(other.map(([k]) => k).sort()).toEqual(en);
      for (const [k, v] of other) {
        const out = sample(v);
        expect(out.length, k).toBeGreaterThan(0);
        if (!/^(plus15)$/.test(k)) expect(DEVANAGARI.test(out), `${lang}.${k} = ${out}`).toBe(true);
      }
    });

    it(`${lang}: route explanations and turns come out in that language`, () => {
      const b = readFileSync('tests/fixtures/sample_enriched.lsg');
      const g = decodeCityGraph(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
      const r = planCityRoutes(g, [18.52, 73.85], [18.52, 73.8557], 'pedestrian', { departure: new Date('2026-12-09T23:00:00+05:30'), language: lang });
      expect(r.safe.name).toBe(plannerText(lang).routeName.safe);
      for (const text of [...r.safe.reasons, ...r.fastest.reasons, r.fastest.warningNotice, ...r.safe.maneuvers!.map(m => m.instruction)].filter((x): x is string => Boolean(x))) {
        expect(DEVANAGARI.test(text), text).toBe(true);
      }
      // Road names from the map stay as they are.
      expect(r.safe.maneuvers!.some(m => m.instruction.includes('Main Road'))).toBe(true);
    });
  }

  it('English stays the default', () => {
    const b = readFileSync('tests/fixtures/sample_city.lsg');
    const g = decodeCityGraph(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
    const r = planCityRoutes(g, [18.52, 73.85], [18.52, 73.8557], 'pedestrian', { departure: new Date('2026-12-09T23:00:00+05:30') });
    expect(r.safe.name).toBe('Safest');
  });

  it('the tracking link carries the sharer language for the guardian page', () => {
    const url = buildTrackingUrl('AbCdEfGh123_', 'Key-1234567890abcdef', 'https://x', 'mr');
    expect(url).toBe('https://x/?mode=track&lang=mr#AbCdEfGh123_.Key-1234567890abcdef');
    expect(parseTrackingHash(new URL(url).hash)).not.toBeNull();
    expect(buildTrackingUrl('AbCdEfGh123_', 'Key-1234567890abcdef', 'https://x', 'en')).not.toContain('lang=');
  });

  it('SOS text and position age are translated', () => {
    expect(sosMessage({ name: 'Asha', position: [18.5, 73.8], lang: 'mr' })).toContain('मदत');
    expect(sosMessage({ position: null, lang: 'hi' })).toContain('112');
    expect(describeAge(600, 'mr')).toBe('10 मिनिटांपूर्वी');
    expect(describeAge(600, 'hi')).toBe('10 मिनट पहले');
  });
});
