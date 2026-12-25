/**
 * Mappls (MapmyIndia) Routing & Spatial Safety Client
 * All requests go through the FastAPI backend proxy (/api/mappls/*) which reads
 * MAPPLS_API_KEY exclusively from server-side .env. No Mappls keys exist in client bundles.
 */

import { RouteManeuver } from '../types/routing';
import { apiUrl } from '../config/apiBase';

export function getMapplsApiKey(): string {
  // Backend-only: never store or ship Mappls credentials in client code.
  return '';
}

export interface MapplsRouteResult {
  coordinates: [number, number][];
  distanceMeters: number;
  durationMinutes: number;
  maneuvers: RouteManeuver[];
  source: 'mappls';
}

export interface MapplsStatusResponse {
  available: boolean;
  reason: string;
  quota_used_estimate: number;
  quota_daily_limit?: number;
  quota_cutoff?: number;
  checked_at: number;
}

/**
 * Queries /api/mappls/status to check whether Mappls is genuinely operational right now.
 */
export async function fetchMapplsStatus(): Promise<MapplsStatusResponse> {
  const url = apiUrl('/api/mappls/status');
  if (!url) {
    return {
      available: false,
      reason: 'BACKEND_UNREACHABLE',
      quota_used_estimate: 0,
      checked_at: Date.now() / 1000,
    };
  }
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 4000);
    const res = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
    clearTimeout(timeoutId);
    if (!res.ok) {
      return {
        available: false,
        reason: `HTTP_${res.status}`,
        quota_used_estimate: 0,
        checked_at: Date.now() / 1000,
      };
    }
    const data = await res.json();
    return {
      available: Boolean(data?.available),
      reason: String(data?.reason || 'unknown'),
      quota_used_estimate: Number(data?.quota_used_estimate || 0),
      quota_daily_limit: data?.quota_daily_limit != null ? Number(data.quota_daily_limit) : undefined,
      quota_cutoff: data?.quota_cutoff != null ? Number(data.quota_cutoff) : undefined,
      checked_at: Number(data?.checked_at || Date.now() / 1000),
    };
  } catch {
    return {
      available: false,
      reason: 'BACKEND_UNREACHABLE',
      quota_used_estimate: 0,
      checked_at: Date.now() / 1000,
    };
  }
}

interface InflightMapplsEntry {
  promise: Promise<MapplsRouteResult[]>;
  controller: AbortController;
  waiters: number;
}

// In-flight coalescing: share one network call per identical URL while pending, and abort upstream if all waiters cancel.
const inflightRouteRequests = new Map<string, InflightMapplsEntry>();

function makeAbortError(): Error {
  const err = new Error('The operation was aborted.');
  err.name = 'AbortError';
  return err;
}

function cloneRouteResults(results: MapplsRouteResult[]): MapplsRouteResult[] {
  return results.map(r => ({
    ...r,
    coordinates: r.coordinates.map(c => [c[0], c[1]] as [number, number]),
    maneuvers: [...r.maneuvers],
  }));
}

/**
 * Queries backend Mappls proxy (/api/mappls/route) and returns all valid GeoJSON-decoded
 * road-aligned route candidates (primary + alternatives).
 * Rejects with AbortError when cancelled via signal; returns [] cleanly on 503/429/5xx/network error.
 */
export async function fetchMapplsRoutes(
  waypoints: [number, number][],
  profile: 'driving' | 'walking' | 'biking' = 'driving',
  alternatives: boolean = true,
  signal?: AbortSignal
): Promise<MapplsRouteResult[]> {
  if (signal?.aborted) throw makeAbortError();
  if (!waypoints || waypoints.length < 2) return [];
  const coordString = waypoints.map(w => `${w[1].toFixed(5)},${w[0].toFixed(5)}`).join(';');
  const url = apiUrl(
    `/api/mappls/route?locations=${encodeURIComponent(coordString)}` +
      `&profile=${encodeURIComponent(profile)}&alternatives=${alternatives ? 'true' : 'false'}`
  );
  if (!url) return [];

  let entry = inflightRouteRequests.get(url);
  if (!entry) {
    const controller = new AbortController();
    const created: InflightMapplsEntry = {
      controller,
      waiters: 0,
      promise: requestMapplsRoutes(url, controller).finally(() => inflightRouteRequests.delete(url)),
    };
    inflightRouteRequests.set(url, created);
    entry = created;
  }

  entry.waiters++;
  let decremented = false;
  const releaseWaiter = () => {
    if (decremented) return;
    decremented = true;
    entry!.waiters = Math.max(0, entry!.waiters - 1);
    if (entry!.waiters === 0) {
      entry!.controller.abort();
    }
  };

  if (!signal) {
    try {
      return cloneRouteResults(await entry.promise);
    } finally {
      decremented = true;
    }
  }

  return await new Promise<MapplsRouteResult[]>((resolve, reject) => {
    const onAbort = () => {
      releaseWaiter();
      reject(makeAbortError());
    };
    signal.addEventListener('abort', onAbort, { once: true });
    entry!.promise.then(
      res => {
        signal.removeEventListener('abort', onAbort);
        if (signal.aborted) reject(makeAbortError());
        else resolve(cloneRouteResults(res));
      },
      err => {
        signal.removeEventListener('abort', onAbort);
        reject(signal.aborted ? makeAbortError() : err);
      }
    );
  });
}

async function requestMapplsRoutes(url: string, controller: AbortController): Promise<MapplsRouteResult[]> {
  const timeoutId = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
    if (!res.ok) return [];
    const data = await res.json();
    const rawList: any[] = Array.isArray(data?.routes) && data.routes.length > 0
      ? data.routes
      : (Array.isArray(data?.coordinates) ? [data] : []);

    const valid: MapplsRouteResult[] = [];
    for (const r of rawList) {
      if (!Array.isArray(r?.coordinates) || r.coordinates.length < 2) continue;
      valid.push({
        coordinates: r.coordinates,
        distanceMeters: Math.round(Number(r.distanceMeters) || 0),
        durationMinutes: Math.max(1, Math.round(Number(r.durationMinutes) || 1)),
        maneuvers: Array.isArray(r.maneuvers) ? r.maneuvers : [],
        source: 'mappls',
      });
    }
    return valid;
  } catch (err: any) {
    if (err?.name === 'AbortError' || controller.signal.aborted) {
      return [];
    }
    return [];
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Convenience wrapper returning the primary Mappls route or null.
 */
export async function fetchMapplsRoute(
  waypoints: [number, number][],
  profile: 'driving' | 'walking' | 'biking' = 'driving'
): Promise<MapplsRouteResult | null> {
  const routes = await fetchMapplsRoutes(waypoints, profile, false);
  return routes.length > 0 ? routes[0] : null;
}

/**
 * Queries backend Mappls nearby proxy (/api/mappls/nearby). Returns [] if unavailable.
 */
export async function fetchMapplsNearbySafeHavens(
  lat: number,
  lng: number,
  category: 'police' | 'hospital' | 'pharmacy' | 'fuel' | 'all' = 'police',
  radius: number = 2500
): Promise<Array<{
  id: string;
  eLoc?: string;
  name: string;
  type: string;
  coordinates: [number, number] | null;
  address: string;
  distanceMeters?: number;
  timing?: string;
  hoursConfidence?: 'verified_24_7' | 'likely' | 'unknown';
  is24x7?: boolean;
  source?: string;
  verifiedBy?: string;
}>> {
  const url = apiUrl(
    `/api/mappls/nearby?lat=${lat.toFixed(5)}&lon=${lng.toFixed(5)}` +
      `&category=${encodeURIComponent(category)}&radius=${Math.round(radius)}`
  );
  if (!url) return [];
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
    clearTimeout(timeoutId);
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.havens) ? data.havens : [];
  } catch {
    return [];
  }
}

export interface MapplsAutosuggestItem {
  id: string;
  eLoc: string;
  name: string;
  subtitle: string;
  coordinates: [number, number] | null;
  source: 'mappls';
}

/**
 * Queries backend Mappls autosuggest proxy (/api/mappls/autosuggest). Returns [] if unavailable.
 */
export async function fetchMapplsAutosuggest(
  query: string,
  userCoords?: [number, number]
): Promise<MapplsAutosuggestItem[]> {
  const cleaned = query.trim();
  if (cleaned.length < 2) return [];
  const params = new URLSearchParams({ query: cleaned.slice(0, 120) });
  if (
    userCoords &&
    Number.isFinite(userCoords[0]) &&
    Number.isFinite(userCoords[1]) &&
    userCoords[0] >= 6.0 &&
    userCoords[0] <= 38.0 &&
    userCoords[1] >= 68.0 &&
    userCoords[1] <= 98.0
  ) {
    params.set('lat', userCoords[0].toFixed(5));
    params.set('lon', userCoords[1].toFixed(5));
  }
  const url = apiUrl(`/api/mappls/autosuggest?${params.toString()}`);
  if (!url) return [];
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 4000);
    const res = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
    clearTimeout(timeoutId);
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.suggestions) ? data.suggestions : [];
  } catch {
    return [];
  }
}
