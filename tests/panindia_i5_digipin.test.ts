import { describe, it, expect } from 'vitest';
import { encodeDigipin, decodeDigipin } from '../src/utils/digipin';

describe('Pan-India I5: offline India Post DIGIPIN', () => {
  it('matches official India Post reference example for Dak Bhawan, New Delhi', () => {
    const code = encodeDigipin(28.622788, 77.213033);
    expect(code).toBe('39J-49L-L8T4');
    const decoded = decodeDigipin('39J-49L-L8T4');
    expect(decoded).not.toBeNull();
    expect(Math.abs(decoded!.lat - 28.622788)).toBeLessThan(0.0001);
    expect(Math.abs(decoded!.lon - 77.213033)).toBeLessThan(0.0001);
  });

  it('round-trips within ~4 m across diverse Indian regions including islands', () => {
    const places: Array<[string, number, number]> = [
      ['Pune Station', 18.5289, 73.8744],
      ['Srinagar', 34.0837, 74.7973],
      ['Kanyakumari', 8.0883, 77.5385],
      ['Guwahati', 26.1445, 91.7362],
      ['Port Blair', 11.6234, 92.7265],
      ['Kavaratti', 10.5669, 72.642],
      ['Leh', 34.1526, 77.5771],
    ];
    for (const [name, lat, lon] of places) {
      const code = encodeDigipin(lat, lon);
      expect(code, name).toMatch(/^[23456789CFJKLMPT]{3}-[23456789CFJKLMPT]{3}-[23456789CFJKLMPT]{4}$/);
      const back = decodeDigipin(code!.replace(/-/g, '').toLowerCase());
      expect(back, name).not.toBeNull();
      expect(Math.abs(back!.lat - lat), name).toBeLessThan(0.0001);
      expect(Math.abs(back!.lon - lon), name).toBeLessThan(0.0001);
    }
  });

  it('returns null for coordinates outside India bounds or invalid strings', () => {
    expect(encodeDigipin(51.5074, -0.1278)).toBeNull(); // London
    expect(encodeDigipin(NaN, 73.85)).toBeNull();
    expect(decodeDigipin('INVALID')).toBeNull();
    expect(decodeDigipin('01I-OBS-Z123')).toBeNull(); // excluded ambiguous symbols
  });
});
