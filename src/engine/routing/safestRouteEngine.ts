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
  calculateShieldCost,
  OsrmRouteResult
} from './routeHelpers';
import { fetchMapplsRoutes } from '../../services/mapplsRoutingService';

/**
 * Autonomous Safest Route Solver (Route 1 · 🛡️ Surakshit Maximum Shield)
 * Uses Mappls backend proxy as primary Indian routing provider, falling back to OSRM if unavailable.
 * Evaluates candidate corridors using the Shield Formula derived from each candidate's actual geometry.
 */
export async function solveSafestRoute(
  origin: [number, number],
  dest: [number, number],
  profile: TravelProfile = 'pedestrian',
  activeEvents: DynamicEvent[] = []
): Promise<RouteOption> {
  const osrmMode = resolveOsrmMode(profile);
  const mapplsProfile: 'walking' | 'driving' = osrmMode === 'foot' ? 'walking' : 'driving';

  // Step 1: Identify real Safe Haven or known landmark waypoint (null if none qualifies; never invent lateral offset)
  const rawSafeWp = findCorridorWaypoint(origin, dest, 'safe_haven');

  // Step 2: Query Mappls primary routing (direct alternatives + optional real waypoint)
  const [mapplsDirect, mapplsCorridor] = await Promise.all([
    fetchMapplsRoutes([origin, dest], mapplsProfile, true),
    rawSafeWp ? fetchMapplsRoutes([origin, rawSafeWp, dest], mapplsProfile, false) : Promise.resolve([] as OsrmRouteResult[])
  ]);

  let directCandidates: OsrmRouteResult[] = mapplsDirect.filter(r => r.coordinates && r.coordinates.length > 1);
  let waypointCandidates: OsrmRouteResult[] = mapplsCorridor.filter(r => r.coordinates && r.coordinates.length > 1);

  // Fallback strictly to OSRM only when Mappls returns no valid routes
  if (directCandidates.length === 0 && waypointCandidates.length === 0) {
    const [osrmDirect, osrmCorridor] = await Promise.all([
      fetchOsrmRoutes([origin, dest], osrmMode, true),
      rawSafeWp ? fetchOsrmRoutes([origin, rawSafeWp, dest], osrmMode, false) : Promise.resolve([] as OsrmRouteResult[])
    ]);
    directCandidates = osrmDirect.filter(r => r.coordinates && r.coordinates.length > 1);
    waypointCandidates = osrmCorridor.filter(r => r.coordinates && r.coordinates.length > 1);
  }

  const allRawCandidates = [...directCandidates, ...waypointCandidates];
  const directFastest = allRawCandidates.length > 0
    ? [...(directCandidates.length > 0 ? directCandidates : allRawCandidates)].sort(
        (a, b) => a.durationMinutes - b.durationMinutes || a.distanceMeters - b.distanceMeters
      )[0]
    : null;

  const validWaypoints = waypointCandidates.filter(c => validateWaypointRoute(c, directFastest));
  const candidates = [...directCandidates, ...validWaypoints].filter(c =>
    !directFastest || directFastest.distanceMeters <= 0 || c.distanceMeters <= directFastest.distanceMeters * 1.30
  );

  // Step 3: Pick highest safety score (tie-break by lowest shield cost). If none beats directFastest on safety, Safe may equal Fastest.
  let bestCandidate: OsrmRouteResult | null = directFastest;
  let bestSafetyScore = directFastest
    ? evaluateCorridorFactors(directFastest.coordinates, activeEvents, directFastest.maneuvers).compositeScore
    : -Infinity;
  let bestShieldCost = Infinity;

  for (const cand of candidates) {
    const havenDist = getMinDistanceToHavens(cand.coordinates);
    const f = evaluateCorridorFactors(cand.coordinates, activeEvents, cand.maneuvers);
    const shieldCost = calculateShieldCost(
      cand.distanceMeters,
      f.lighting,
      havenDist,
      f.activity,
      f.incidentPenalty
    );

    if (f.compositeScore > bestSafetyScore || (f.compositeScore === bestSafetyScore && shieldCost < bestShieldCost)) {
      bestSafetyScore = f.compositeScore;
      bestShieldCost = shieldCost;
      bestCandidate = cand;
    }
  }

  // Fallback if network fails: explicit 2-point offline synthetic estimate (no lateral waypoint)
  if (!bestCandidate) {
    const synthCoords: [number, number][] = [origin, dest];
    const synthDist = Math.max(50, Math.round(getDistanceMeters(origin, dest)));
    return calculateSafestRoute(synthCoords, synthDist, profile, activeEvents, undefined, undefined, 'offline_fallback', true);
  }

  return calculateSafestRoute(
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
 * Constructs a fully typed Safest RouteOption with factor breakdowns & segments
 */
export function calculateSafestRoute(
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
    id: 'route_safe',
    name: isOfflineSynthetic ? 'Route 1 · Offline Approximate Path' : 'Route 1 · 🛡️ Safety-Weighted Route',
    tagline: isOfflineSynthetic
      ? 'Offline straight-line estimate only — live road routing unavailable.'
      : 'Chosen from real road alternatives by estimated lighting, activity, haven access and reported hazards',
    routeType: 'safe',
    travelProfile: profile,
    distanceMeters,
    durationMinutes,
    safetyScore: isOfflineSynthetic ? 0 : factors.compositeScore,
    betaUsed: 0.85,
    factors,
    coordinates: coords,
    segments: createSemanticSegments('safe', isOfflineSynthetic ? 'Offline Estimate' : 'Safety-Weighted Route', coords, distanceMeters, factors, 'primary'),
    maneuvers,
    isRecommendedNightRoute: !isOfflineSynthetic,
    warningNotice: isOfflineSynthetic ? 'OFFLINE APPROXIMATE LINE: Not snapped to real roads. Do not follow blindly.' : undefined,
    engineSource,
    isOfflineSynthetic,
    reasons: [
      'Picked among the road alternatives returned by the routing provider using a weighted estimate of lighting, activity, haven access and reported hazards.',
      Number.isFinite(minHavenDist) && minHavenDist < 5000 ? `Nearest indexed safe haven (police/hospital/shelter) is about ${Math.round(minHavenDist)} m from this route.` : 'No indexed safe haven (police/hospital/shelter) found near this route; haven data may be incomplete here.',
      'Lighting is estimated from road type and limited city lighting data, not measured street-light status.',
      'This is an estimate, not a guarantee of safety. In an emergency dial 112.'
    ]
  };
}
