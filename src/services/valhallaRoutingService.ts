import type { TravelProfile } from '../types/routing';
import type { OsrmRouteResult } from '../engine/routing/routeHelpers';

export interface ValhallaBackendResponse {
  routes?: OsrmRouteResult[];
  source?: 'valhalla';
  is_public_demo?: boolean;
  caveat?: string;
  warning?: string | null;
}

/**
 * Queries the optional backend Valhalla pedestrian proxy (/api/routes/valhalla).
 * Off by default on the backend unless VALHALLA_URL is configured; failures or 503
 * return an empty array so Mappls/OSRM continue unaffected.
 */
export async function fetchValhallaRoutes(
  origin: [number, number],
  destination: [number, number],
  profile: TravelProfile
): Promise<OsrmRouteResult[]> {
  if (profile !== 'pedestrian') {
    return [];
  }

  try {
    const res = await fetch('/api/routes/valhalla', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        origin,
        destination,
        profile: 'pedestrian',
      }),
      signal: AbortSignal.timeout(15000),
    });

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
