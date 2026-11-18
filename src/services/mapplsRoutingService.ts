/**
 * Mappls (MapmyIndia) Routing & Spatial Safety Client
 * All requests go through the FastAPI backend proxy (/api/mappls/*) which reads
 * MAPPLS_API_KEY exclusively from server-side .env. No Mappls keys exist in client bundles.
 */

import { RouteManeuver } from '../types/routing';

const API_BASE = (import.meta as any).env?.VITE_API_BASE_URL || 'http://127.0.0.1:8000';
const MAPPLS_PROXY_ENABLED = (import.meta as any).env?.VITE_ENABLE_MAPPLS_PROXY === 'true';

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

/**
 * Queries backend Mappls proxy (/api/mappls/route) when VITE_ENABLE_MAPPLS_PROXY=true.
 * Returns null cleanly when disabled or credentials unavailable (zero browser CORS errors).
 */
export async function fetchMapplsRoute(
  waypoints: [number, number][],
  profile: 'driving' | 'walking' | 'biking' = 'driving'
): Promise<MapplsRouteResult | null> {
  if (!MAPPLS_PROXY_ENABLED) return null;
  const coordString = waypoints.map(w => `${w[1].toFixed(5)},${w[0].toFixed(5)}`).join(';');
  const url = `${API_BASE}/api/mappls/route?locations=${encodeURIComponent(coordString)}&profile=${encodeURIComponent(profile)}`;

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
    clearTimeout(timeoutId);
    if (!res.ok) return null;
    const data = await res.json();
    if (!data?.coordinates || !Array.isArray(data.coordinates) || data.coordinates.length < 2) {
      return null;
    }
    return {
      coordinates: data.coordinates,
      distanceMeters: Math.round(data.distanceMeters || 0),
      durationMinutes: Math.max(1, Math.round(data.durationMinutes || 1)),
      maneuvers: Array.isArray(data.maneuvers) ? data.maneuvers : [],
      source: 'mappls'
    };
  } catch {
    return null;
  }
}

/**
 * Queries backend Mappls nearby proxy (/api/mappls/nearby). Returns [] if unavailable.
 */
export async function fetchMapplsNearbySafeHavens(
  lat: number,
  lng: number,
  keywords: string = 'police,hospital,petrol pump'
): Promise<Array<{ name: string; type: string; coordinates: [number, number]; address: string }>> {
  const url = `${API_BASE}/api/mappls/nearby?lat=${lat.toFixed(5)}&lon=${lng.toFixed(5)}&keywords=${encodeURIComponent(keywords)}`;
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
    clearTimeout(timeoutId);
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.havens) ? data.havens : [];
  } catch {
    return [];
  }
}
