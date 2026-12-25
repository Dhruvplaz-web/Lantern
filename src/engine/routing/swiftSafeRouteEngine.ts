import { RouteOption, FactorBreakdown, DynamicEvent, TravelProfile, RouteManeuver } from '../../types/routing';
import { calculateModeDurationMinutes } from '../graphRouter';
import {
  getMinDistanceToHavens,
  evaluateCorridorFactors,
  resolveOsrmMode,
  createSemanticSegments,
  generateRouteManeuvers,
  fetchOsrmRoutes,
  findCorridorWaypoint,
  validateWaypointRoute,
  getDistanceMeters,
  calculateSwiftSafeCost,
  areRouteCoordinatesDistinct,
  OsrmRouteResult
} from './routeHelpers';

import { fetchMapplsRoutes } from '../../services/mapplsRoutingService';

/**
 * Autonomous Swift & Safe Route Solver (Route 2 · ⚡ Swift & Safe - Everyday Favorite)
 * Uses Mappls backend proxy as primary Indian routing provider, falling back to OSRM if unavailable.
 * Uses canonical geometry-derived factor scoring.
 */
export async function solveSwiftSafeRoute(
  origin: [number, number],
  dest: [number, number],
  profile: TravelProfile = 'pedestrian',
  activeEvents: DynamicEvent[] = [],
  baselineFastestCoords?: [number, number][],
  baselineSafeCoords?: [number, number][]
): Promise<RouteOption> {
  const osrmMode = resolveOsrmMode(profile);
  const mapplsProfile: 'walking' | 'driving' = osrmMode === 'foot' ? 'walking' : 'driving';

  // Step 1: Identify real commercial avenue waypoint (null if none qualifies)
  const rawSwiftWp = findCorridorWaypoint(origin, dest, 'necessity');

  // Step 2: Query Mappls primary routing (direct alternatives + optional real waypoint)
  const [mapplsDirect, mapplsCorridor] = await Promise.all([
    fetchMapplsRoutes([origin, dest], mapplsProfile, true),
    rawSwiftWp ? fetchMapplsRoutes([origin, rawSwiftWp, dest], mapplsProfile, false) : Promise.resolve([] as OsrmRouteResult[])
  ]);

  let directCandidates: OsrmRouteResult[] = mapplsDirect.filter(r => r.coordinates && r.coordinates.length > 1);
  let waypointCandidates: OsrmRouteResult[] = mapplsCorridor.filter(r => r.coordinates && r.coordinates.length > 1);

  // Fallback to OSRM only if Mappls returned no valid routes
  if (directCandidates.length === 0 && waypointCandidates.length === 0) {
    const [osrmDirect, osrmCorridor] = await Promise.all([
      fetchOsrmRoutes([origin, dest], osrmMode, true),
      rawSwiftWp ? fetchOsrmRoutes([origin, rawSwiftWp, dest], osrmMode, false) : Promise.resolve([] as OsrmRouteResult[])
    ]);
    directCandidates = osrmDirect.filter(r => r.coordinates && r.coordinates.length > 1);
    waypointCandidates = osrmCorridor.filter(r => r.coordinates && r.coordinates.length > 1);
  }

  const directFastest = directCandidates.length > 0
    ? [...directCandidates].sort((a, b) => a.durationMinutes - b.durationMinutes || a.distanceMeters - b.distanceMeters)[0]
    : null;

  const validWaypoints = waypointCandidates.filter(c => validateWaypointRoute(c, directFastest));
  const candidates = [...directCandidates, ...validWaypoints];

  // Step 3: Find candidate that balances Pareto cost and physical road distinction
  let bestCandidate: OsrmRouteResult | null = null;
  let bestCost = Infinity;

  for (const cand of candidates) {
    const f = evaluateCorridorFactors(cand.coordinates, activeEvents, cand.maneuvers);
    const cost = calculateSwiftSafeCost(cand.durationMinutes, f.incidentPenalty, f.lighting);

    const isDistinctFromFastest = baselineFastestCoords
      ? areRouteCoordinatesDistinct(cand.coordinates, baselineFastestCoords, 30)
      : true;
    const isDistinctFromSafe = baselineSafeCoords
      ? areRouteCoordinatesDistinct(cand.coordinates, baselineSafeCoords, 30)
      : true;

    const distinctBonus = (isDistinctFromFastest && isDistinctFromSafe) ? 0.75 : 1.0;
    const adjustedCost = cost * distinctBonus;

    if (adjustedCost < bestCost) {
      bestCost = adjustedCost;
      bestCandidate = cand;
    }
  }

  if (!bestCandidate && candidates.length > 0) {
    bestCandidate = candidates[0];
  }

  if (!bestCandidate) {
    const directDist = Math.max(50, Math.round(getDistanceMeters(origin, dest)));
    return calculateSwiftSafeRoute([origin, dest], directDist, profile, activeEvents, undefined, undefined, 'offline_fallback', true);
  }

  return calculateSwiftSafeRoute(
    bestCandidate.coordinates,
    bestCandidate.distanceMeters,
    profile,
    activeEvents,
    bestCandidate.durationMinutes,
    bestCandidate.maneuvers,
    bestCandidate.source === 'mappls' ? 'mappls' : 'osrm',
    false
  );
}

/**
 * Constructs a fully typed SwiftSafe RouteOption with factor breakdowns & segments
 */
export function calculateSwiftSafeRoute(
  coords: [number, number][],
  distanceMeters: number,
  profile: TravelProfile = 'pedestrian',
  activeEvents: DynamicEvent[] = [],
  providedDurationMinutes?: number,
  providedManeuvers?: RouteManeuver[],
  engineSource: 'mappls' | 'osrm' | 'valhalla' | 'nasa_blended' | 'offline_fallback' = 'osrm',
  isOfflineSynthetic: boolean = false,
  betaUsed: number = 0.5
): RouteOption {
  const minHavenDist = getMinDistanceToHavens(coords);
  const factors: FactorBreakdown = evaluateCorridorFactors(coords, activeEvents, providedManeuvers);

  const durationMinutes = (providedDurationMinutes && providedDurationMinutes > 0)
    ? providedDurationMinutes
    : calculateModeDurationMinutes(distanceMeters, profile);

  const maneuvers = (providedManeuvers && providedManeuvers.length > 0)
    ? providedManeuvers
    : generateRouteManeuvers(coords, 'Direct Secondary Avenue');

  return {
    id: 'route_balanced',
    name: isOfflineSynthetic ? 'Route 2 · Offline Approximate Path' : 'Route 2 · ⚡ Balanced (Time & Safety)',
    tagline: isOfflineSynthetic
      ? 'Offline straight-line estimate only — live road routing unavailable.'
      : 'Trades a little travel time for a better safety-factor estimate',
    routeType: 'balanced',
    travelProfile: profile,
    distanceMeters,
    durationMinutes,
    safetyScore: isOfflineSynthetic ? 0 : factors.compositeScore,
    betaUsed,
    factors,
    coordinates: coords,
    segments: createSemanticSegments('swift_safe', isOfflineSynthetic ? 'Offline Estimate' : 'Swift Arterial Link', coords, distanceMeters, factors, 'secondary'),
    maneuvers,
    isRecommendedNightRoute: false,
    warningNotice: isOfflineSynthetic ? 'OFFLINE APPROXIMATE LINE: Not snapped to real roads.' : undefined,
    engineSource,
    isOfflineSynthetic,
    reasons: [
      'Weighs travel time against the same lighting, activity and hazard estimates used for the safety-weighted route.',
      Number.isFinite(minHavenDist) && minHavenDist < 5000 ? `Nearest indexed safe haven (police/hospital/shelter) is about ${Math.round(minHavenDist)} m from this route.` : 'No indexed safe haven (police/hospital/shelter) found near this route; haven data may be incomplete here.',
      'Traffic levels are not measured.'
    ]
  };
}
