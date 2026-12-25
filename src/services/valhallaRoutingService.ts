import { apiUrl } from '../config/apiBase';
import type { TravelProfile } from '../types/routing';
import type { OsrmRouteResult } from '../engine/routing/routeHelpers';

export interface ValhallaBackendResponse {
  routes?: OsrmRouteResult[];
  source?: 'valhalla';
  is_public_demo?: boolean;
  caveat?: string;
  warning?: string | null;
}

const VALHALLA_STATUS_TTL_MS = 5 * 60_000;
let cachedStatus: { available: boolean; at: number } | null = null;
let inflightStatus: Promise<boolean> | null = null;

export function resetValhallaStatusCacheForTests(): void {
  cachedStatus = null;
  inflightStatus = null;
}

async function isValhallaConfigured(): Promise<boolean> {
  if (cachedStatus && Date.now() - cachedStatus.at < VALHALLA_STATUS_TTL_MS) {
    return cachedStatus.available;
  }
  if (inflightStatus) {
    return inflightStatus;
  }

  const statusUrl = apiUrl('/api/routes/valhalla/status');
  if (!statusUrl) {
    cachedStatus = { available: false, at: Date.now() };
    return false;
  }

  inflightStatus = (async () => {
    try {
      const res = await fetch(statusUrl, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) {
        cachedStatus = { available: false, at: Date.now() };
        return false;
      }
      const data = await res.json().catch(() => null);
      const available = Boolean(data?.available);
      cachedStatus = { available, at: Date.now() };
      return available;
    } catch {
      cachedStatus = { available: false, at: Date.now() };
      return false;
    } finally {
      inflightStatus = null;
    }
  })();

  return inflightStatus;
}

/**
 * Queries the optional backend Valhalla pedestrian proxy (/api/routes/valhalla).
 * Checks /api/routes/valhalla/status first (cached) so unconfigured deployments
 * skip POST /api/routes/valhalla and never spam 503 errors in the browser console.
 */
export async function fetchValhallaRoutes(
  origin: [number, number],
  destination: [number, number],
  profile: TravelProfile
): Promise<OsrmRouteResult[]> {
  if (profile !== 'pedestrian') {
    return [];
  }

  if (!(await isValhallaConfigured())) {
    return [];
  }

  const routeUrl = apiUrl('/api/routes/valhalla');
  if (!routeUrl) {
    return [];
  }

  try {
    const res = await fetch(routeUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        origin,
        destination,
        profile: 'pedestrian',
      }),
      signal: AbortSignal.timeout(15000),
    });

    if (res.status === 503) {
      cachedStatus = { available: false, at: Date.now() };
      return [];
    }
    if (!res.ok) {
      return [];
    }

    const data = (await res.json()) as ValhallaBackendResponse;
    if (!Array.isArray(data?.routes)) {
      return [];
    }

    return data.routes
      .filter(r => Array.isArray(r.coordinates) && r.coordinates.length > 1)
      .map(r => ({
        ...r,
        source: 'valhalla' as const,
      }));
  } catch {
    return [];
  }
}
