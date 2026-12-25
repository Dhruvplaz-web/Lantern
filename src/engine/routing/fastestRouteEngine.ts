import { RouteOption, FactorBreakdown, DynamicEvent, TravelProfile, RouteManeuver } from '../../types/routing';
import { calculateModeDurationMinutes } from '../graphRouter';
import {
  getMinDistanceToHavens,
  evaluateCorridorFactors,
  resolveOsrmMode,
  createSemanticSegments,
  generateRouteManeuvers,
  fetchOsrmRoutes,
  getDistanceMeters,
  OsrmRouteResult
} from './routeHelpers';
import { fetchMapplsRoutes } from '../../services/mapplsRoutingService';

/**
 * Autonomous Fastest Route Solver (Route 3 · ⏱️ Direct Cut - Fastest)
 * Uses Mappls backend proxy as primary Indian routing provider, falling back to OSRM if unavailable.
 * Uses the exact same geometry-derived factor scoring as Safe and SwiftSafe.
 */
export async function solveFastestRoute(
  origin: [number, number],
  dest: [number, number],
  profile: TravelProfile = 'pedestrian',
  activeEvents: DynamicEvent[] = []
): Promise<RouteOption> {
  const osrmMode = resolveOsrmMode(profile);
  const mapplsProfile: 'walking' | 'driving' = osrmMode === 'foot' ? 'walking' : 'driving';

  // Primary: Mappls direct routes with alternatives
  let candidates: OsrmRouteResult[] = (
    await fetchMapplsRoutes([origin, dest], mapplsProfile, true)
  ).filter(r => r.coordinates && r.coordinates.length > 1);

  // Fallback to OSRM only if Mappls returned no valid routes
  if (candidates.length === 0) {
    const routes = await fetchOsrmRoutes([origin, dest], osrmMode, true);
    candidates = routes.filter(r => r.coordinates && r.coordinates.length > 1);
  }

  // Pick the absolute fastest route (lowest duration)
  const bestFastest = candidates.length > 0
    ? [...candidates].sort((a, b) => a.durationMinutes - b.durationMinutes || a.distanceMeters - b.distanceMeters)[0]
    : null;

  if (!bestFastest) {
    const directDist = Math.max(50, Math.round(getDistanceMeters(origin, dest)));
    return calculateFastestRoute([origin, dest], directDist, profile, activeEvents, undefined, undefined, 'offline_fallback', true);
  }

  return calculateFastestRoute(
    bestFastest.coordinates,
    bestFastest.distanceMeters,
    profile,
    activeEvents,
    bestFastest.durationMinutes,
    bestFastest.maneuvers,
    bestFastest.source === 'mappls' ? 'mappls' : 'osrm',
    false
  );
}

/**
 * Constructs a fully typed Fastest RouteOption with factor breakdowns & segments
 */
export function calculateFastestRoute(
  coords: [number, number][],
  distanceMeters: number,
  profile: TravelProfile = 'pedestrian',
  activeEvents: DynamicEvent[] = [],
  providedDurationMinutes?: number,
  providedManeuvers?: RouteManeuver[],
  engineSource: 'mappls' | 'osrm' | 'valhalla' | 'nasa_blended' | 'offline_fallback' = 'osrm',
  isOfflineSynthetic: boolean = false
): RouteOption {
  const minHavenDist = getMinDistanceToHavens(coords);
  const factors: FactorBreakdown = evaluateCorridorFactors(coords, activeEvents, providedManeuvers);

  const durationMinutes = (providedDurationMinutes && providedDurationMinutes > 0)
    ? providedDurationMinutes
    : calculateModeDurationMinutes(distanceMeters, profile);

  const maneuvers = (providedManeuvers && providedManeuvers.length > 0)
    ? providedManeuvers
    : generateRouteManeuvers(coords, 'Road');

  return {
    id: 'route_fastest',
    name: isOfflineSynthetic ? 'Route 3 · Offline Direct Line' : 'Route 3 · ⏱️ Fastest',
    tagline: isOfflineSynthetic
      ? 'Offline straight-line estimate only — live road routing unavailable.'
      : 'Shortest travel time from the routing provider; not optimised for safety factors',
    routeType: 'fastest',
    travelProfile: profile,
    distanceMeters,
    durationMinutes,
    safetyScore: isOfflineSynthetic ? 0 : factors.compositeScore,
    betaUsed: 0.0,
    factors,
    coordinates: coords,
    segments: createSemanticSegments('fastest', isOfflineSynthetic ? 'Offline Estimate' : 'Fastest Route', coords, distanceMeters, factors, 'residential'),
    maneuvers,
    isRecommendedNightRoute: false,
    engineSource,
    isOfflineSynthetic,
    warningNotice: isOfflineSynthetic ? 'OFFLINE APPROXIMATE LINE: Not snapped to real roads. Do not follow blindly.' : undefined,
    reasons: [
      'Minimizes travel time; safety factors are scored but not used to choose this route.',
      Number.isFinite(minHavenDist) && minHavenDist < 5000 ? `Nearest indexed safe haven (police/hospital/shelter) is about ${Math.round(minHavenDist)} m from this route.` : 'No indexed safe haven (police/hospital/shelter) found near this route; haven data may be incomplete here.'
    ]
  };
}
