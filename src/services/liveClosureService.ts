import * as turf from '@turf/turf';
import { DynamicEvent } from '../types/routing';
import { snapHazardToNearestEdge } from './hazardService';
import { overpassQuery } from './overpassClient';

export interface LiveRoadClosure {
  id: string;
  name: string;
  type: 'construction' | 'closure' | 'diversion';
  coordinates: [number, number]; // [lat, lng]
  affectedStretch: string;
  reason: string;
  status: 'active_wip' | 'closed';
  severity: number;
  reportedBy: string;
  timestamp: number;
}

const CLOSURE_CACHE_TTL = 10 * 60 * 1000; // 10 minutes

/**
 * Roadworks near `center` from OpenStreetMap (ways tagged highway=construction / construction=*).
 * OSM tags are community-maintained and can be stale, so each item carries its last-edit time.
 * Returns [] when Overpass is unavailable (see overpassClient status); never substitutes
 * hardcoded "verified" closures.
 */
export async function fetchLiveRoadClosures(center: [number, number]): Promise<LiveRoadClosure[]> {
  const latMin = (center[0] - 0.08).toFixed(3);
  const lngMin = (center[1] - 0.08).toFixed(3);
  const latMax = (center[0] + 0.08).toFixed(3);
  const lngMax = (center[1] + 0.08).toFixed(3);

  const query = `
    [out:json][timeout:12];
    (
      way["highway"="construction"](${latMin},${lngMin},${latMax},${lngMax});
      way["construction"]["highway"](${latMin},${lngMin},${latMax},${lngMax});
    );
    out body geom meta 25;
  `.trim();

  const result = await overpassQuery(query, { cacheTtlMs: CLOSURE_CACHE_TTL, timeoutMs: 8000 });
  if (!result.ok) return [];

  const closures: LiveRoadClosure[] = [];
  for (const el of result.elements) {
    const lat = el.geometry?.[0]?.lat ?? el.lat;
    const lon = el.geometry?.[0]?.lon ?? el.lon;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;

    const roadName = el.tags?.name || el.tags?.['name:en'] || el.tags?.ref || 'Unnamed road';
    const kind = typeof el.tags?.construction === 'string' ? el.tags.construction : '';
    const edited = Date.parse(el.timestamp || '');
    closures.push({
      id: `osm_wip_${el.id}`,
      name: `${roadName} (construction in OpenStreetMap)`,
      type: 'construction',
      coordinates: [lat, lon],
      affectedStretch: roadName,
      reason: kind ? `Tagged as under construction (${kind})` : 'Tagged as under construction',
      status: 'active_wip',
      severity: 0.6,
      reportedBy: 'OpenStreetMap contributors (may be outdated)',
      timestamp: Number.isFinite(edited) ? edited : 0
    });
  }
  return closures;
}

/**
 * Checks whether an active route coordinates path traverses within 150m of an active road closure
 */
export function detectClosureIntersections(
  routeCoordinates: [number, number][],
  closures: LiveRoadClosure[]
): LiveRoadClosure[] {
  if (!routeCoordinates || routeCoordinates.length < 2 || closures.length === 0) {
    return [];
  }

  // Create Turf LineString [lng, lat]
  const lineCoords = routeCoordinates.map(c => [c[1], c[0]]);
  const routeLine = turf.lineString(lineCoords);

  const intersectingClosures: LiveRoadClosure[] = [];

  for (const closure of closures) {
    const pt = turf.point([closure.coordinates[1], closure.coordinates[0]]);
    const distKm = turf.pointToLineDistance(pt, routeLine, { units: 'kilometers' });
    const distMeters = distKm * 1000;

    // Within 120m buffer of road closure / construction zone
    if (distMeters <= 120) {
      intersectingClosures.push(closure);
    }
  }

  return intersectingClosures;
}

/**
 * Converts LiveRoadClosure objects into DynamicEvents snapped to the graph edges
 */
export function convertClosuresToDynamicEvents(closures: LiveRoadClosure[]): DynamicEvent[] {
  return closures.map(closure => {
    const rawSnap = snapHazardToNearestEdge(closure.coordinates);
    const snap = rawSnap && rawSnap.distanceMeters <= 150 ? rawSnap : null; // bundled graph is Pune-only
    return {
      id: `event_closure_${closure.id}`,
      title: `🚧 ${closure.name}`,
      description: `${closure.reason} (${closure.affectedStretch}). Source: ${closure.reportedBy}.`,
      type: 'road_closure',
      coordinates: closure.coordinates,
      affectedEdgeIds: snap ? snap.affectedEdgeIds : [],
      severity: closure.severity,
      timestamp: closure.timestamp,
      active: true
    };
  });
}
