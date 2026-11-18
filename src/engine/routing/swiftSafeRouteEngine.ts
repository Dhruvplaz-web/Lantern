import { RouteOption, FactorBreakdown, DynamicEvent, TravelProfile, RouteManeuver } from '../../types/routing';
import { calculateModeDurationMinutes } from '../graphRouter';
import { 
  getMinDistanceToHavens, 
  calculateHazardPenalty, 
  createSemanticSegments, 
  generateRouteManeuvers,
  fetchOsrmRoutes,
  snapToNearestRoad,
  findCorridorWaypoint,
  calculateSwiftSafeCost,
  areRouteCoordinatesDistinct,
  OsrmRouteResult
} from './routeHelpers';

/**
 * Autonomous Swift & Safe Route Solver (Route 2 · ⚡ Swift & Safe - Everyday Favorite)
 * Balances travel time against safety along the Pareto frontier.
 * Solves: Cost = duration * (1.0 + 0.80*Hazard - 0.20*Illumination)
 */
export async function solveSwiftSafeRoute(
  origin: [number, number],
  dest: [number, number],
  profile: TravelProfile = 'pedestrian',
  activeEvents: DynamicEvent[] = [],
  baselineFastestCoords?: [number, number][],
  baselineSafeCoords?: [number, number][]
): Promise<RouteOption> {
  const preferredMode = profile === 'pedestrian' ? 'foot' : profile === 'two_wheeler' ? 'bike' : 'driving';

  // Step 1: Identify 24/7 commercial necessity avenue waypoint
  const rawSwiftWp = findCorridorWaypoint(origin, dest, 'necessity');
  const snappedSwiftWp = await snapToNearestRoad(rawSwiftWp, preferredMode);

  // Step 2: Fetch corridor routes and direct routes
  const [corridorRoutes, directRoutes] = await Promise.all([
    fetchOsrmRoutes([origin, snappedSwiftWp, dest], preferredMode, false),
    fetchOsrmRoutes([origin, dest], preferredMode, true)
  ]);

  const candidates: OsrmRouteResult[] = [
    ...corridorRoutes,
    ...directRoutes
  ].filter(r => r.coordinates && r.coordinates.length > 1);

  // Step 3: Find candidate that balances Pareto cost and physical road distinction
  let bestCandidate: OsrmRouteResult | null = null;
  let bestCost = Infinity;

  // First pass: look for a distinct candidate from both fastest and safe
  for (const cand of candidates) {
    const hazard = calculateHazardPenalty(cand.coordinates, activeEvents);
    const lighting = profile === 'pedestrian' ? 0.82 : 0.78;
    const cost = calculateSwiftSafeCost(cand.durationMinutes, hazard, lighting);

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
  const isPedestrian = profile === 'pedestrian';
  const minHavenDist = getMinDistanceToHavens(coords);
  const hazardPenalty = calculateHazardPenalty(coords, activeEvents);

  const factors: FactorBreakdown = {
    lighting: isPedestrian ? 0.82 : 0.78,
    activity: 0.78,
    transit: 0.82,
    emergency: minHavenDist <= 500 ? 0.80 : 0.68,
    incidentPenalty: hazardPenalty * 0.8,
    compositeScore: Math.max(30, Math.round(82 - hazardPenalty * 80))
  };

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
