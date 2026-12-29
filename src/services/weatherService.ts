/**
 * SurakshitPath - Real-Time Meteorological & Road Surface Grip Engine
 *
 * Fetches live weather telemetry from Open-Meteo for coordinates:
 * - Refreshes on 10-minute interval, > 500m movement, or foreground return
 * - Deduplicates concurrent/overlapping requests & enforces HTTP 429 Retry-After backoff
 * - Never fabricates fake weather telemetry when offline or on failure:
 *   either keeps the last real reading marked isStale=true (old) or returns null metrics.
 */

import { hasMovedBeyondMeters, DEFAULT_MOVEMENT_THRESHOLD_METERS } from '../utils/movementThreshold';

export interface WeatherTelemetry {
  tempCelsius: number | null;
  feelsLikeCelsius: number | null;
  conditionText: string;
  visibilityKm: number | null;
  roadGripPercent: number | null;
  precipitationRiskPercent: number | null;
  humidityPercent: number | null;
  windSpeedKmh: number | null;
  lunarPhase: string | null;
  lunarIlluminationPercent: number | null;
  advisoryText: string;
  lastUpdated: string | null;
  fetchedAt: number | null;
  isLive: boolean;
  isStale: boolean;
  isOffline: boolean;
  errorReason?: string;
}

export interface FetchWeatherOptions {
  force?: boolean;
}

const DEFAULT_PUNE_COORDS: [number, number] = [18.5204, 73.8567];
export const WEATHER_REFRESH_INTERVAL_MS = 10 * 60 * 1000; // 10 minutes
export const WEATHER_MOVEMENT_THRESHOLD_METERS = DEFAULT_MOVEMENT_THRESHOLD_METERS; // 500 m
const MIN_RATE_LIMIT_BACKOFF_MS = 60 * 1000;
const MAX_RATE_LIMIT_BACKOFF_MS = 30 * 60 * 1000;

interface CachedWeatherEntry {
  data: WeatherTelemetry;
  fetchedAt: number;
  coords: [number, number];
}

let cachedEntry: CachedWeatherEntry | null = null;
let inFlightWeatherPromise: Promise<WeatherTelemetry> | null = null;
let inFlightCoordsKey: string | null = null;
let rateLimitUntil = 0;
let currentBackoffMs = MIN_RATE_LIMIT_BACKOFF_MS;

export function resetWeatherCacheForTests(): void {
  cachedEntry = null;
  inFlightWeatherPromise = null;
  inFlightCoordsKey = null;
  rateLimitUntil = 0;
  currentBackoffMs = MIN_RATE_LIMIT_BACKOFF_MS;
}

export function getWeatherRateLimitRemainingMs(now: number = Date.now()): number {
  return Math.max(0, rateLimitUntil - now);
}

function formatUpdatedClock(timestampMs: number): string {
  return new Date(timestampMs).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit'
  });
}

function mapWeatherCode(code: number | null): { condition: string; isPrecipitating: boolean; isFoggy: boolean } {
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
      return { condition: 'Reported Conditions', isPrecipitating: false, isFoggy: false };
  }
}

function getLunarPhaseText(phaseValue?: number): { phase: string; illumination: number } | null {
  if (typeof phaseValue !== 'number' || !Number.isFinite(phaseValue)) {
    return null;
  }
  const illumination = Math.round(50 * (1 - Math.cos(2 * Math.PI * phaseValue)));
  if (phaseValue < 0.125 || phaseValue > 0.875) return { phase: 'New Moon (अमावास्या)', illumination };
  if (phaseValue < 0.375) return { phase: 'Waxing Crescent (शुक्ल पक्ष)', illumination };
  if (phaseValue < 0.625) return { phase: 'Full Moon (पौर्णिमा)', illumination };
  return { phase: 'Waning (कृष्ण पक्ष)', illumination };
}

function calculateRoadGrip(
  precipitationMm: number | null,
  humidityPercent: number | null,
  isFoggy: boolean
): number | null {
  if (precipitationMm === null && humidityPercent === null) return null;
  let grip = 98;
  if (precipitationMm !== null && precipitationMm > 0) {
    grip -= Math.min(45, Math.round(precipitationMm * 14 + 18));
  } else if (humidityPercent !== null && humidityPercent > 82) {
    grip -= Math.round((humidityPercent - 82) * 0.4);
  }
  if (isFoggy) {
    grip -= 6;
  }
  return Math.max(38, Math.min(99, grip));
}

function generateAdvisory(
  grip: number | null,
  visibilityKm: number | null,
  temp: number | null,
  isPrecipitating: boolean
): string {
  if (isPrecipitating || (grip !== null && grip < 65)) {
    return 'Wet road surface detected: extend braking distance and avoid poorly drained underpasses.';
  }
  if (visibilityKm !== null && visibilityKm < 5.0) {
    return 'Reduced visibility: keep headlights on and prefer well-lit arterial corridors.';
  }
  if (temp !== null && temp < 16) {
    return 'Cool night air with brisk conditions along open stretches.';
  }
  if (grip === null && visibilityKm === null) {
    return 'Live weather conditions fetched from Open-Meteo.';
  }
  return 'Live Open-Meteo telemetry shows clear conditions along primary corridors.';
}

function buildStaleOrUnavailable(reason: string, isOfflineNow: boolean): WeatherTelemetry {
  if (cachedEntry && cachedEntry.data.fetchedAt !== null) {
    return {
      ...cachedEntry.data,
      isLive: false,
      isStale: true,
      isOffline: isOfflineNow,
      errorReason: reason
    };
  }
  return {
    tempCelsius: null,
    feelsLikeCelsius: null,
    conditionText: isOfflineNow ? 'Offline · Weather unavailable' : 'Weather unavailable (request failed)',
    visibilityKm: null,
    roadGripPercent: null,
    precipitationRiskPercent: null,
    humidityPercent: null,
    windSpeedKmh: null,
    lunarPhase: null,
    lunarIlluminationPercent: null,
    advisoryText: isOfflineNow
      ? 'Device is offline and no cached weather reading is available.'
      : `Could not load weather telemetry (${reason}). No estimated values shown.`,
    lastUpdated: null,
    fetchedAt: null,
    isLive: false,
    isStale: true,
    isOffline: isOfflineNow,
    errorReason: reason
  };
}

function parseRetryAfterMs(retryAfterHeader: string | null, fallbackMs: number): number {
  if (!retryAfterHeader) return fallbackMs;
  const numericSec = Number(retryAfterHeader.trim());
  if (Number.isFinite(numericSec) && numericSec > 0) {
    return Math.min(MAX_RATE_LIMIT_BACKOFF_MS, numericSec * 1000);
  }
  const dateMs = Date.parse(retryAfterHeader);
  if (Number.isFinite(dateMs)) {
    const diff = dateMs - Date.now();
    if (diff > 0) return Math.min(MAX_RATE_LIMIT_BACKOFF_MS, diff);
  }
  return fallbackMs;
}

/**
 * Fetches real-time weather telemetry from Open-Meteo API for the given coordinates.
 * Never fabricates fallback numbers when offline or when a request fails.
 */
export async function fetchLiveIndiaWeather(
  coords: [number, number] = DEFAULT_PUNE_COORDS,
  options: FetchWeatherOptions = {}
): Promise<WeatherTelemetry> {
  const now = Date.now();
  const isOfflineNow = typeof navigator !== 'undefined' && navigator.onLine === false;

  // Return cached reading within 10-minute window unless user moved > 500m or explicit force requested
  if (
    !options.force &&
    cachedEntry &&
    now - cachedEntry.fetchedAt < WEATHER_REFRESH_INTERVAL_MS &&
    !hasMovedBeyondMeters(cachedEntry.coords, coords, WEATHER_MOVEMENT_THRESHOLD_METERS)
  ) {
    if (isOfflineNow) {
      return {
        ...cachedEntry.data,
        isLive: false,
        isStale: true,
        isOffline: true,
        errorReason: 'Offline'
      };
    }
    return cachedEntry.data;
  }

  if (isOfflineNow) {
    return buildStaleOrUnavailable('Offline', true);
  }

  if (now < rateLimitUntil) {
    const waitSec = Math.ceil((rateLimitUntil - now) / 1000);
    return buildStaleOrUnavailable(`Rate limited (retry in ${waitSec}s)`, false);
  }

  const coordsKey = `${coords[0].toFixed(3)},${coords[1].toFixed(3)}`;
  if (inFlightWeatherPromise && inFlightCoordsKey === coordsKey) {
    return inFlightWeatherPromise;
  }

  const [lat, lng] = coords;
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m&hourly=visibility&daily=moon_phase&timezone=Asia%2FKolkata`;

  const requestPromise = (async (): Promise<WeatherTelemetry> => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);

    try {
      const res = await fetch(url, { signal: controller.signal });
      if (res.status === 429) {
        const delayMs = parseRetryAfterMs(res.headers?.get?.('Retry-After') ?? null, currentBackoffMs);
        rateLimitUntil = Date.now() + delayMs;
        currentBackoffMs = Math.min(MAX_RATE_LIMIT_BACKOFF_MS, currentBackoffMs * 2);
        return buildStaleOrUnavailable('HTTP 429 rate limited', false);
      }

      if (!res.ok) {
        return buildStaleOrUnavailable(`HTTP ${res.status}`, false);
      }

      const data = await res.json();
      const current = data?.current || {};
      const hourly = data?.hourly || {};
      const daily = data?.daily || {};

      const temp = typeof current.temperature_2m === 'number' ? Math.round(current.temperature_2m) : null;
      const feelsLike = typeof current.apparent_temperature === 'number' ? Math.round(current.apparent_temperature) : temp;
      const humidity = typeof current.relative_humidity_2m === 'number' ? Math.round(current.relative_humidity_2m) : null;
      const windSpeed = typeof current.wind_speed_10m === 'number' ? Math.round(current.wind_speed_10m) : null;
      const precip = typeof current.precipitation === 'number' ? Number(current.precipitation.toFixed(1)) : null;
      const weatherCode = typeof current.weather_code === 'number' ? current.weather_code : null;

      if (temp === null && weatherCode === null) {
        return buildStaleOrUnavailable('Incomplete API payload', false);
      }

      let visibilityKm: number | null = null;
      if (Array.isArray(hourly.visibility) && hourly.visibility.length > 0) {
        const visMeters = hourly.visibility[hourly.visibility.length - 1];
        if (typeof visMeters === 'number' && Number.isFinite(visMeters)) {
          visibilityKm = Number((visMeters / 1000).toFixed(1));
        }
      }

      const { condition, isPrecipitating, isFoggy } = mapWeatherCode(weatherCode);
      const moonPhaseValue =
        Array.isArray(daily.moon_phase) && daily.moon_phase.length > 0 ? daily.moon_phase[0] : undefined;
      const lunar = getLunarPhaseText(moonPhaseValue);
      const roadGrip = calculateRoadGrip(precip, humidity, isFoggy);
      const advisory = generateAdvisory(roadGrip, visibilityKm, temp, isPrecipitating);
      const fetchedAt = Date.now();
      const precipRisk =
        precip !== null && precip > 0
          ? Math.min(100, Math.round(precip * 25 + 40))
          : humidity !== null
            ? Math.round(humidity * 0.15)
            : null;

      currentBackoffMs = MIN_RATE_LIMIT_BACKOFF_MS;
      rateLimitUntil = 0;

      const result: WeatherTelemetry = {
        tempCelsius: temp,
        feelsLikeCelsius: feelsLike,
        conditionText: condition,
        visibilityKm,
        roadGripPercent: roadGrip,
        precipitationRiskPercent: precipRisk,
        humidityPercent: humidity,
        windSpeedKmh: windSpeed,
        lunarPhase: lunar?.phase ?? null,
        lunarIlluminationPercent: lunar?.illumination ?? null,
        advisoryText: advisory,
        lastUpdated: formatUpdatedClock(fetchedAt),
        fetchedAt,
        isLive: true,
        isStale: false,
        isOffline: false
      };

      cachedEntry = {
        data: result,
        fetchedAt,
        coords: [coords[0], coords[1]]
      };
      return result;
    } catch (err) {
      const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
      const reason = err instanceof Error && err.name === 'AbortError' ? 'Request timed out' : 'Network error';
      return buildStaleOrUnavailable(offline ? 'Offline' : reason, offline);
    } finally {
      clearTimeout(timeout);
    }
  })();

  inFlightWeatherPromise = requestPromise;
  inFlightCoordsKey = coordsKey;
  try {
    return await requestPromise;
  } finally {
    if (inFlightWeatherPromise === requestPromise) {
      inFlightWeatherPromise = null;
      inFlightCoordsKey = null;
    }
  }
}

export const fetchLivePuneWeather = fetchLiveIndiaWeather;
