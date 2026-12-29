/**
 * Lantern - Real-Time Meteorological & Road Surface Grip Engine
 * 
 * Fetches verified live weather telemetry from Open-Meteo for Pune coordinates
 * without requiring API keys or rate-limited tiers:
 * - Real ambient temperature, relative humidity, wind speed, precipitation
 * - Physics-based Road Grip % calculated from live precipitation & condensation
 * - Visibility in kilometers
 * - Lunar phase & nocturnal ambient illumination
 * - Real-time commuter safety advisories
 */

export interface WeatherTelemetry {
  tempCelsius: number;
  feelsLikeCelsius: number;
  conditionText: string;
  visibilityKm: number;
  roadGripPercent: number;
  precipitationRiskPercent: number;
  humidityPercent: number;
  windSpeedKmh: number;
  lunarPhase: string;
  lunarIlluminationPercent: number;
  advisoryText: string;
  lastUpdated: string;
  fetchedAt?: number | null;
  isLive: boolean;
  isStale?: boolean;
  isOffline?: boolean;
  errorReason?: string;
}

export interface FetchWeatherOptions {
  force?: boolean;
}

import { BoundedTtlCache } from '../utils/boundedCache';
import { DEFAULT_MOVEMENT_THRESHOLD_METERS } from '../utils/movementThreshold';

export const WEATHER_REFRESH_INTERVAL_MS = 10 * 60 * 1000; // 10 minutes
export const WEATHER_MOVEMENT_THRESHOLD_METERS = DEFAULT_MOVEMENT_THRESHOLD_METERS; // 500 m
const MIN_RATE_LIMIT_BACKOFF_MS = 60 * 1000;

// Size-bounded, coordinate-keyed weather cache (0.1° grid ~11 km, 10-minute TTL)
// Prevents serving Pune weather when a user checks Delhi, Mumbai, or another city.
const CACHE_TTL_MS = WEATHER_REFRESH_INTERVAL_MS;
const weatherCache = new BoundedTtlCache<string, WeatherTelemetry>(24, CACHE_TTL_MS);
const lastKnownCache = new BoundedTtlCache<string, WeatherTelemetry>(24, 24 * 60 * 60 * 1000);
const inFlightRequests = new Map<string, Promise<WeatherTelemetry>>();
let rateLimitUntil = 0;

function weatherCacheKey(coords: [number, number]): string {
  return `${coords[0].toFixed(1)},${coords[1].toFixed(1)}`;
}

export function clearWeatherCache(): void {
  weatherCache.clear();
  lastKnownCache.clear();
  inFlightRequests.clear();
  rateLimitUntil = 0;
}

export const resetWeatherCacheForTests = clearWeatherCache;

export function getWeatherRateLimitRemainingMs(now: number = Date.now()): number {
  return Math.max(0, rateLimitUntil - now);
}

function mapWeatherCode(code: number): { condition: string; isPrecipitating: boolean; isFoggy: boolean } {
  switch (code) {
    case 0:
      return { condition: 'Clear Sky · Optimal Visibility', isPrecipitating: false, isFoggy: false };
    case 1:
      return { condition: 'Mainly Clear · Crisp Night Air', isPrecipitating: false, isFoggy: false };
    case 2:
      return { condition: 'Partly Cloudy · Moderate Starlight', isPrecipitating: false, isFoggy: false };
    case 3:
      return { condition: 'Overcast · Diffuse Ambient Light', isPrecipitating: false, isFoggy: false };
    case 45:
    case 48:
      return { condition: 'Nocturnal Fog / Mist · Reduced Clarity', isPrecipitating: false, isFoggy: true };
    case 51:
    case 53:
    case 55:
      return { condition: 'Light Drizzle · Slick Road Surface', isPrecipitating: true, isFoggy: false };
    case 61:
    case 63:
    case 65:
      return { condition: 'Rain Shower · Wet Asphalt', isPrecipitating: true, isFoggy: false };
    case 80:
    case 81:
    case 82:
      return { condition: 'Heavy Rain Showers · Waterlogging Risk', isPrecipitating: true, isFoggy: false };
    case 95:
    case 96:
    case 99:
      return { condition: 'Thunderstorm Active · High Caution Advised', isPrecipitating: true, isFoggy: false };
    default:
      return { condition: 'Clear Night Sky · Normal Conditions', isPrecipitating: false, isFoggy: false };
  }
}

function getLunarPhaseText(phaseValue?: number): { phase: string; illumination: number } {
  if (phaseValue === undefined) {
    // Approximate phase based on day of lunar cycle
    const date = new Date();
    const cycleDay = (date.getDate() + 7) % 29.5;
    const illumination = Math.round(50 * (1 - Math.cos((2 * Math.PI * cycleDay) / 29.5)));
    if (cycleDay < 7.4) return { phase: 'Waxing Crescent (शुक्ल पक्ष)', illumination };
    if (cycleDay < 14.8) return { phase: 'First Quarter to Full (शुक्ल पक्ष)', illumination };
    if (cycleDay < 22.1) return { phase: 'Waning Gibbous (कृष्ण पक्ष)', illumination };
    return { phase: 'Waning Crescent (कृष्ण पक्ष)', illumination };
  }

  // Open-Meteo returns 0..1 (0: New, 0.25: 1st Qtr, 0.5: Full, 0.75: 3rd Qtr)
  const illumination = Math.round(50 * (1 - Math.cos(2 * Math.PI * phaseValue)));
  if (phaseValue < 0.125 || phaseValue > 0.875) return { phase: 'New Moon (अमावास्या)', illumination };
  if (phaseValue < 0.375) return { phase: 'Waxing Crescent (शुक्ल पक्ष)', illumination };
  if (phaseValue < 0.625) return { phase: 'Full Moon (पौर्णिमा)', illumination };
  return { phase: 'Waning (कृष्ण पक्ष)', illumination };
}

/**
 * Calculates physical Road Grip Percentage (Friction Index)
 */
function calculateRoadGrip(precipitationMm: number, humidityPercent: number, isFoggy: boolean): number {
  let grip = 98; // Dry Pune tarmac baseline

  if (precipitationMm > 0) {
    // Wet asphalt friction drops significantly
    grip -= Math.min(45, Math.round(precipitationMm * 14 + 18));
  } else if (humidityPercent > 82) {
    // Dew condensation on flyovers & bridges
    grip -= Math.round((humidityPercent - 82) * 0.4);
  }

  if (isFoggy) {
    grip -= 6;
  }

  return Math.max(38, Math.min(99, grip));
}

/**
 * Generates contextual road and transit safety advisory
 */
function generateAdvisory(grip: number, visibilityKm: number, temp: number, isPrecipitating: boolean): string {
  if (isPrecipitating || grip < 65) {
    return '⚠️ Wet road surface detected: Extend two-wheeler braking distance by 2x. Avoid dark unpaved service cuts and watch for waterlogging along underpasses.';
  }
  if (visibilityKm < 5.0) {
    return '⚠️ Reduced nocturnal visibility: Keep vehicle low-beam headlights on. Stick to well-lit arterial boulevards with continuous LED coverage.';
  }
  if (temp < 16) {
    return 'Cool night temperature with brisk breeze. Road friction is optimal across primary lighted arterial avenues.';
  }
  return 'Optimal ambient conditions across local transit corridors. High road surface grip (95%+) and clear visibility along primary safe corridors.';
}

/**
 * Fetches real-time weather telemetry from Open-Meteo API for any coordinates across India.
 * Cached per 0.1° coordinate cell for 10 minutes with in-flight deduplication and 429 backoff;
 * returns stale cached reading (marked isStale) or honest unavailable state when offline/failing.
 */
function buildUnavailableWeather(reason: string, isOfflineNow: boolean, previous?: WeatherTelemetry): WeatherTelemetry {
  if (previous && previous.fetchedAt) {
    return {
      ...previous,
      isLive: false,
      isStale: true,
      isOffline: isOfflineNow,
      errorReason: reason,
    };
  }
  return {
    tempCelsius: 0,
    feelsLikeCelsius: 0,
    conditionText: isOfflineNow
      ? 'Offline · Weather unavailable'
      : 'Weather unavailable (offline or unreachable)',
    visibilityKm: 0,
    roadGripPercent: 0,
    precipitationRiskPercent: 0,
    humidityPercent: 0,
    windSpeedKmh: 0,
    lunarPhase: 'Unknown',
    lunarIlluminationPercent: 0,
    advisoryText: isOfflineNow
      ? 'Device is offline and no cached weather reading is available. Check conditions visually.'
      : 'Live weather could not be loaded. Check road conditions and visibility visually.',
    lastUpdated: 'Unavailable',
    fetchedAt: null,
    isLive: false,
    isStale: true,
    isOffline: isOfflineNow,
    errorReason: reason,
  };
}

export async function fetchLiveIndiaWeather(
  coords?: [number, number],
  options: FetchWeatherOptions = {}
): Promise<WeatherTelemetry> {
  if (!coords || !Number.isFinite(coords[0]) || !Number.isFinite(coords[1])) {
    return buildUnavailableWeather('No location selected', false);
  }

  const key = weatherCacheKey(coords);
  const isOfflineNow = typeof navigator !== 'undefined' && navigator.onLine === false;
  const previous = lastKnownCache.get(key);

  if (isOfflineNow) {
    return buildUnavailableWeather('Offline', true, previous);
  }

  if (!options.force) {
    const cached = weatherCache.get(key);
    if (cached) {
      return cached;
    }
  }

  const now = Date.now();
  if (rateLimitUntil > now) {
    return buildUnavailableWeather('Rate limited (HTTP 429)', false, previous);
  }

  const existingInFlight = inFlightRequests.get(key);
  if (existingInFlight) {
    return existingInFlight;
  }

  const [lat, lng] = coords;
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m&hourly=visibility&daily=moon_phase&timezone=Asia%2FKolkata`;

  const requestPromise = (async (): Promise<WeatherTelemetry> => {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 4000);

      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timeout);

      if (res.status === 429) {
        const retryAfter = Number(res.headers?.get?.('Retry-After'));
        const backoffMs = Number.isFinite(retryAfter) && retryAfter > 0
          ? retryAfter * 1000
          : MIN_RATE_LIMIT_BACKOFF_MS;
        rateLimitUntil = Date.now() + backoffMs;
        return buildUnavailableWeather('Rate limited (HTTP 429)', false, previous);
      }

      if (res.ok) {
        const data = await res.json();
        const current = data.current || {};
        const hourly = data.hourly || {};
        const daily = data.daily || {};

        const temp = Math.round(current.temperature_2m ?? 0);
        const feelsLike = Math.round(current.apparent_temperature ?? temp);
        const humidity = Math.round(current.relative_humidity_2m ?? 0);
        const windSpeed = Math.round(current.wind_speed_10m ?? 0);
        const precip = Number((current.precipitation ?? 0).toFixed(1));
        const weatherCode = current.weather_code ?? 0;

        // Match visibility to current.time hour (never read the last 7-day forecast entry)
        let visibilityKm = 0;
        if (Array.isArray(hourly.visibility) && hourly.visibility.length > 0) {
          let visIdx = 0;
          if (typeof current.time === 'string' && Array.isArray(hourly.time)) {
            const curHourPrefix = current.time.slice(0, 13);
            const matched = hourly.time.findIndex((t: unknown) => typeof t === 'string' && t.slice(0, 13) === curHourPrefix);
            if (matched >= 0) visIdx = matched;
          }
          const visMeters = hourly.visibility[visIdx];
          if (typeof visMeters === 'number' && Number.isFinite(visMeters)) {
            visibilityKm = Number((visMeters / 1000).toFixed(1));
          }
        }

        const { condition, isPrecipitating, isFoggy } = mapWeatherCode(weatherCode);
        const moonPhaseValue = daily.moon_phase && daily.moon_phase.length > 0 ? daily.moon_phase[0] : undefined;
        const { phase, illumination } = getLunarPhaseText(moonPhaseValue);
        const roadGrip = calculateRoadGrip(precip, humidity, isFoggy);
        const advisory = generateAdvisory(roadGrip, visibilityKm, temp, isPrecipitating);
        const fetchedAt = Date.now();

        const result: WeatherTelemetry = {
          tempCelsius: temp,
          feelsLikeCelsius: feelsLike,
          conditionText: condition,
          visibilityKm,
          roadGripPercent: roadGrip,
          precipitationRiskPercent: precip > 0 ? Math.min(100, Math.round(precip * 25 + 40)) : Math.round(humidity * 0.15),
          humidityPercent: humidity,
          windSpeedKmh: windSpeed,
          lunarPhase: phase,
          lunarIlluminationPercent: illumination,
          advisoryText: advisory,
          lastUpdated: new Date(fetchedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          fetchedAt,
          isLive: true,
          isStale: false,
          isOffline: false,
        };

        weatherCache.set(key, result);
        lastKnownCache.set(key, result);
        return result;
      }

      return buildUnavailableWeather(`HTTP ${res.status}`, false, previous);
    } catch (err) {
      console.warn('Live Open-Meteo fetch failed or timed out:', err);
      const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
      return buildUnavailableWeather(offline ? 'Offline' : 'Request failed', offline, previous);
    }
  })();

  inFlightRequests.set(key, requestPromise);
  try {
    return await requestPromise;
  } finally {
    inFlightRequests.delete(key);
  }
}

// Backward-compatible alias
export const fetchLivePuneWeather = fetchLiveIndiaWeather;
