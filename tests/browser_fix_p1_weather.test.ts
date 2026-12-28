import { describe, it, expect, vi, afterEach } from 'vitest';
import { fetchLiveIndiaWeather, clearWeatherCache } from '../src/services/weatherService';

describe('Phase 1: Coordinate-keyed weather cache & honest offline fallback', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    clearWeatherCache();
  });

  it('caches weather per quantized coordinate cell so Delhi never gets Pune cached weather', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const u = String(input);
      const isDelhi = u.includes('latitude=28.6');
      return new Response(
        JSON.stringify({
          current: {
            time: '2026-12-28T22:00',
            temperature_2m: isDelhi ? 9 : 22,
            apparent_temperature: isDelhi ? 7 : 21,
            relative_humidity_2m: 50,
            precipitation: 0,
            weather_code: 0,
            wind_speed_10m: 8,
          },
          hourly: {
            time: ['2026-12-28T22:00', '2027-01-04T23:00'],
            visibility: [isDelhi ? 1200 : 8000, 15000],
          },
          daily: { moon_phase: [0.5] },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const pune = await fetchLiveIndiaWeather([18.5204, 73.8567]);
    const puneAgain = await fetchLiveIndiaWeather([18.521, 73.857]);
    const delhi = await fetchLiveIndiaWeather([28.6139, 77.209]);

    expect(pune.tempCelsius).toBe(22);
    expect(pune.visibilityKm).toBe(8.0); // matched current.time, NOT last forecast hour!
    expect(puneAgain.tempCelsius).toBe(22);
    expect(delhi.tempCelsius).toBe(9);
    expect(delhi.visibilityKm).toBe(1.2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('returns honest unavailable state instead of "Optimal Visibility / Calibrated Live" when offline', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    const res = await fetchLiveIndiaWeather([18.5204, 73.8567]);
    expect(res.isLive).toBe(false);
    expect(res.lastUpdated).not.toMatch(/Live/i);
    expect(res.conditionText).toMatch(/unavailable/i);
    expect(res.advisoryText).not.toMatch(/No fog or waterlogging/i);
  });
});
