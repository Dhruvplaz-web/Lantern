import { RouteOption, FactorBreakdown, DynamicEvent, TravelProfile, RouteManeuver } from '../../types/routing';
import { calculateModeDurationMinutes } from '../graphRouter';
import { 
  getMinDistanceToHavens, 
  calculateHazardPenalty, 
  createSemanticSegments, 
  generateRouteManeuvers,
  fetchOsrmRoutes,
  OsrmRouteResult
} from './routeHelpers';
import { fetchMapplsRoute } from '../../services/mapplsRoutingService';

/**
 * Autonomous Fastest Route Solver (Route 3 · ⏱️ Direct Cut - Fastest)
 * Solves strictly for minimal travel time and shortest direct path.
 */
export async function solveFastestRoute(
  origin: [number, number],
  dest: [number, number],
  profile: TravelProfile = 'pedestrian',
  activeEvents: DynamicEvent[] = []
): Promise<RouteOption> {
  const preferredMode = profile === 'pedestrian' ? 'foot' : profile === 'two_wheeler' ? 'bike' : 'driving';

  // Fetch direct point-to-point routes from both Mappls and OSRM in parallel
  const [routes, mapplsRoute] = await Promise.all([
    fetchOsrmRoutes([origin, dest], preferredMode, true),
    fetchMapplsRoute([origin, dest], preferredMode === 'foot' ? 'walking' : preferredMode === 'bike' ? 'biking' : 'driving')
  ]);

  const candidates: OsrmRouteResult[] = [
    ...(mapplsRoute && mapplsRoute.coordinates.length > 1 ? [mapplsRoute] : []),
    ...routes
  ].filter(r => r.coordinates && r.coordinates.length > 1);

  // Pick the absolute fastest route (lowest duration)
  const bestFastest = candidates.length > 0
    ? [...candidates].sort((a, b) => a.durationMinutes - b.durationMinutes || a.distanceMeters - b.distanceMeters)[0]
    : null;

  if (!bestFastest) {
    const directDist = Math.round(Math.hypot((dest[0] - origin[0]) * 111320, (dest[1] - origin[1]) * 105000));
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
  engineSource: 'mappls' | 'osrm' | 'nasa_blended' | 'offline_fallback' = 'osrm',
  isOfflineSynthetic: boolean = false
): RouteOption {
  const minHavenDist = getMinDistanceToHavens(coords);
  const hazardPenalty = calculateHazardPenalty(coords, activeEvents);
  const fastestHazard = Math.min(0.75, hazardPenalty + 0.12);

  const factors: FactorBreakdown = {
    lighting: 0.38,
    activity: 0.34,
    transit: 0.42,
    emergency: 0.32,
    incidentPenalty: fastestHazard,
    compositeScore: Math.max(25, Math.round(48 - fastestHazard * 100))
  };

  const durationMinutes = (providedDurationMinutes && providedDurationMinutes > 0)
    ? providedDurationMinutes
    : calculateModeDurationMinutes(distanceMeters, profile);

  const maneuvers = (providedManeuvers && providedManeuvers.length > 0)
    ? providedManeuvers
    : generateRouteManeuvers(coords, 'Interior Service Connector');

  return {
    id: 'route_fastest',
    name: isOfflineSynthetic ? 'Route 3 · Offline Direct Line' : 'Route 3 · ⏱️ Direct Cut (Fastest)',
    tagline: isOfflineSynthetic
      ? 'Offline straight-line estimate only — live road routing unavailable.'
      : 'Shortest travel time, may use lower-visibility local streets',
    routeType: 'fastest',
    travelProfile: profile,
    distanceMeters,
    durationMinutes,
    safetyScore: isOfflineSynthetic ? 0 : factors.compositeScore,
    betaUsed: 0.0,
    factors,
    coordinates: coords,
    segments: createSemanticSegments('fastest', isOfflineSynthetic ? 'Offline Estimate' : 'Direct Cut-Through', coords, distanceMeters, factors, 'residential'),
    maneuvers,
    isRecommendedNightRoute: false,
    engineSource,
    isOfflineSynthetic,
    warningNotice: 'Caution: Reduced nighttime illumination and sparse emergency shelter coverage along interior cuts.',
    reasons: [
      'Minimizes overall travel distance and travel duration.',
      'Warning: Traverses stretches with lower illumination and sparse 24/7 commercial footfall.',
      `Emergency shelter distance is higher (~${Math.round(minHavenDist)}m average).`,
      'Recommended when traveling in groups or during daylight hours.'
    ]
  };
}
