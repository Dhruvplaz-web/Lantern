export const GPS_CACHE_KEY = 'surakshit_last_gps';
export const GPS_FRESH_MAX_AGE_MS = 2 * 60 * 1000;

export interface CachedGpsEntry {
  coords: [number, number];
  ts: number;
  accuracy?: number;
}

export interface ReadCachedGpsResult {
  entry: CachedGpsEntry | null;
  isFresh: boolean;
  isLegacy: boolean;
}

function isValidCoordPair(val: unknown): val is [number, number] {
  return (
    Array.isArray(val) &&
    val.length === 2 &&
    typeof val[0] === 'number' &&
    typeof val[1] === 'number' &&
    Number.isFinite(val[0]) &&
    Number.isFinite(val[1])
  );
}

/**
 * Reads cached GPS from localStorage.
 * - Fresh only if age <= 2 minutes.
 * - Legacy [lat, lng] entries without `ts` are treated as stale.
 */
export function readCachedGps(now: number = Date.now()): ReadCachedGpsResult {
  try {
    if (typeof localStorage === 'undefined') {
      return { entry: null, isFresh: false, isLegacy: false };
    }
    const raw = localStorage.getItem(GPS_CACHE_KEY);
    if (!raw) {
      return { entry: null, isFresh: false, isLegacy: false };
    }
    const parsed = JSON.parse(raw);

    // Legacy [lat, lng] array format (no timestamp) -> always stale
    if (isValidCoordPair(parsed)) {
      return {
        entry: { coords: parsed, ts: 0 },
        isFresh: false,
        isLegacy: true,
      };
    }

    if (
      parsed &&
      typeof parsed === 'object' &&
      isValidCoordPair(parsed.coords) &&
      typeof parsed.ts === 'number' &&
      Number.isFinite(parsed.ts) &&
      parsed.ts > 0
    ) {
      const ageMs = now - parsed.ts;
      const isFresh = ageMs >= 0 && ageMs <= GPS_FRESH_MAX_AGE_MS;
      const accuracy =
        typeof parsed.accuracy === 'number' && Number.isFinite(parsed.accuracy)
          ? parsed.accuracy
          : undefined;
      return {
        entry: { coords: parsed.coords, ts: parsed.ts, accuracy },
        isFresh,
        isLegacy: false,
      };
    }

    return { entry: null, isFresh: false, isLegacy: false };
  } catch {
    return { entry: null, isFresh: false, isLegacy: false };
  }
}

/**
 * Persists a live GPS fix with timestamp and optional accuracy in localStorage.
 */
export function writeCachedGps(
  coords: [number, number],
  accuracy?: number,
  now: number = Date.now()
): void {
  try {
    if (typeof localStorage === 'undefined' || !isValidCoordPair(coords)) return;
    const payload: CachedGpsEntry = {
      coords: [Number(coords[0].toFixed(5)), Number(coords[1].toFixed(5))],
      ts: now,
      ...(typeof accuracy === 'number' && Number.isFinite(accuracy) ? { accuracy } : {}),
    };
    localStorage.setItem(GPS_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage quota/security errors
  }
}

/**
 * Formats how old a cached GPS timestamp is in plain English.
 */
export function formatCachedAge(ts: number, now: number = Date.now()): string {
  if (!ts || !Number.isFinite(ts) || ts <= 0) return 'earlier';
  const secs = Math.max(0, Math.round((now - ts) / 1000));
  if (secs < 60) return 'just now';
  if (secs < 3600) return `${Math.floor(secs / 60)} min ago`;
  if (secs < 86400) return `${Math.floor(secs / 3600)} h ago`;
  return `${Math.floor(secs / 86400)} d ago`;
}

/**
 * Computes stationary dwell duration in seconds from wall-clock time.
 */
export function computeDwellSeconds(
  isStationary: boolean,
  stationarySince: number | null,
  now: number = Date.now()
): { dwellTimeSeconds: number; nextStationarySince: number | null } {
  if (!isStationary) {
    return { dwellTimeSeconds: 0, nextStationarySince: null };
  }
  const since = stationarySince ?? now;
  const elapsedSec = Math.max(0, Math.floor((now - since) / 1000));
  return { dwellTimeSeconds: elapsedSec, nextStationarySince: since };
}
