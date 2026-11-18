import { RouteOption, FactorBreakdown, DynamicEvent, TravelProfile, RouteManeuver } from '../../types/routing';
import { calculateModeDurationMinutes } from '../graphRouter';
import { 
  getMinDistanceToHavens, 
  evaluateCorridorFactors,
  resolveOsrmMode,
  createSemanticSegments, 
  generateRouteManeuvers,
  fetchOsrmRoutes,
  snapToNearestRoad,
  findCorridorWaypoint,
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

  // Step 1: Identify commercial necessity avenue waypoint
  const rawSwiftWp = findCorridorWaypoint(origin, dest, 'necessity');

  // Step 2: Query Mappls primary routing (corridor + direct alternatives)
  const [mapplsCorridor, mapplsDirect] = await Promise.all([
    fetchMapplsRoutes([origin, rawSwiftWp, dest], mapplsProfile, false),
    fetchMapplsRoutes([origin, dest], mapplsProfile, true)
  ]);

  let candidates: OsrmRouteResult[] = [
    ...mapplsCorridor,
    ...mapplsDirect
  ].filter(r => r.coordinates && r.coordinates.length > 1);

  // Fallback to OSRM only if Mappls returned no valid routes
  if (candidates.length === 0) {
    const snappedSwiftWp = await snapToNearestRoad(rawSwiftWp, osrmMode);
    const [corridorRoutes, directRoutes] = await Promise.all([
      fetchOsrmRoutes([origin, snappedSwiftWp, dest], osrmMode, false),
      fetchOsrmRoutes([origin, dest], osrmMode, true)
    ]);
    candidates = [...corridorRoutes, ...directRoutes].filter(r => r.coordinates && r.coordinates.length > 1);
  }

  // Step 3: Find candidate that balances Pareto cost and physical road distinction
  let bestCandidate: OsrmRouteResult | null = null;
  let bestCost = Infinity;

  // First pass: look for a distinct candidate from both fastest and safe
  for (const cand of candidates) {
    const f = evaluateCorridorFactors(cand.coordinates, activeEvents, cand.maneuvers);
    const cost = calculateSwiftSafeCost(cand.durationMinutes, f.incidentPenalty, f.lighting);

    const isDistinctFromFastest = baselineFastestCoords 
      ? areRouteCoordinatesDistinct(cand.coordinates, baselineFastestCoords, 30) 
      : true;
    const isDistinctFromSafe = baselineSafeCoords 
      ? areRouteCoordinatesDistinct(cand.coordinates, baselineSafeCoords, 30) 
      : true;

    // Prioritize candidates that actually offer an alternative path
    const distinctBonus = (isDistinctFromFastest && isDistinctFromSafe) ? 0.75 : 1.0;
    const adjustedCost = cost * distinctBonus;

    if (adjustedCost < bestCost) {
      bestCost = adjustedCost;
      bestCandidate = cand;
    }
  }

  // Fallback to first available candidate or baseline
  if (!bestCandidate && candidates.length > 0) {
    bestCandidate = candidates[0];
  }

  if (!bestCandidate) {
    const directDist = Math.round(Math.hypot((dest[0] - origin[0]) * 111320, (dest[1] - origin[1]) * 105000));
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
  engineSource: 'mappls' | 'osrm' | 'nasa_blended' | 'offline_fallback' = 'osrm',
  isOfflineSynthetic: boolean = false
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
    name: isOfflineSynthetic ? 'Route 2 · Offline Approximate Path' : 'Route 2 · ⚡ Swift & Safe (Everyday Favorite)',
    tagline: isOfflineSynthetic
      ? 'Offline straight-line estimate only — live road routing unavailable.'
      : 'Balanced arterial alternative avoiding unlit interior cut-throughs',
    routeType: 'balanced',
    travelProfile: profile,
    distanceMeters,
    durationMinutes,
    safetyScore: isOfflineSynthetic ? 0 : factors.compositeScore,
    betaUsed: 0.5,
    factors,
    coordinates: coords,
    segments: createSemanticSegments('swift_safe', isOfflineSynthetic ? 'Offline Estimate' : 'Swift Arterial Link', coords, distanceMeters, factors, 'secondary'),
    maneuvers,
    isRecommendedNightRoute: false,
    warningNotice: isOfflineSynthetic ? 'OFFLINE APPROXIMATE LINE: Not snapped to real roads.' : undefined,
    engineSource,
    isOfflineSynthetic,
    reasons: [
      'Smart commuter compromise: keeps travel time quick while avoiding all dark interior cut-throughs.',
      'Follows well-paved secondary arterials with good visibility and steady vehicular traffic.',
      `Maintains reliable ~${Math.round(minHavenDist)}m refuge access across the commute.`,
      'Ideal for everyday evening commutes from office or college.'
    ]
  };
}
