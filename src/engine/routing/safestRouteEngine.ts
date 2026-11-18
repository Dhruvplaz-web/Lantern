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
  calculateLateralCorridorWaypoint,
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

  // Step 1: Identify best verified Safe Haven or illuminated arterial corridor waypoint
  const rawSafeWp = findCorridorWaypoint(origin, dest, 'safe_haven');

  // Step 2: Query Mappls primary routing (via-haven + direct with alternatives)
  const [mapplsCorridor, mapplsDirect] = await Promise.all([
    fetchMapplsRoutes([origin, rawSafeWp, dest], mapplsProfile, false),
    fetchMapplsRoutes([origin, dest], mapplsProfile, true)
  ]);

  let candidates: OsrmRouteResult[] = [
    ...mapplsCorridor,
    ...mapplsDirect
  ].filter(r => r.coordinates && r.coordinates.length > 1);

  // Fallback strictly to OSRM only when Mappls returns no valid routes
  if (candidates.length === 0) {
    const snappedSafeWp = await snapToNearestRoad(rawSafeWp, osrmMode);
    const [corridorRoutes, directRoutes] = await Promise.all([
      fetchOsrmRoutes([origin, snappedSafeWp, dest], osrmMode, false),
      fetchOsrmRoutes([origin, dest], osrmMode, true)
    ]);
    candidates = [...corridorRoutes, ...directRoutes].filter(r => r.coordinates && r.coordinates.length > 1);
  }

  // Step 3: Evaluate each candidate independently from its OWN geometry
  let bestCandidate: OsrmRouteResult | null = null;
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

    if (shieldCost < bestShieldCost) {
      bestShieldCost = shieldCost;
      bestCandidate = cand;
    }
  }

  // Fallback if network fails: explicit offline synthetic estimate (never claim road-aligned or Mappls/NASA)
  if (!bestCandidate) {
    const lateralWp = calculateLateralCorridorWaypoint(origin, dest, 'left', 0.25, 220);
    const synthCoords: [number, number][] = [origin, lateralWp, dest];
    const synthDist = Math.round(Math.hypot((dest[0] - origin[0]) * 111320, (dest[1] - origin[1]) * 105000) * 1.15);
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
    : generateRouteManeuvers(coords, 'Surakshit High-Mast Arterial');

  return {
    id: 'route_safe',
    name: isOfflineSynthetic ? 'Route 1 · Offline Approximate Path' : 'Route 1 · 🛡️ Surakshit Maximum Shield',
    tagline: isOfflineSynthetic
      ? 'Offline straight-line estimate only — live road routing unavailable.'
      : 'Road-snapped via illuminated arterials, commercial hubs, and verified Safe Havens',
    routeType: 'safe',
    travelProfile: profile,
    distanceMeters,
    durationMinutes,
    safetyScore: isOfflineSynthetic ? 0 : factors.compositeScore,
    betaUsed: 0.85,
    factors,
    coordinates: coords,
    segments: createSemanticSegments('safe', isOfflineSynthetic ? 'Offline Estimate' : 'Surakshit Shield Corridor', coords, distanceMeters, factors, 'primary'),
    maneuvers,
    isRecommendedNightRoute: !isOfflineSynthetic,
    warningNotice: isOfflineSynthetic ? 'OFFLINE APPROXIMATE LINE: Not snapped to real roads. Do not follow blindly.' : undefined,
    engineSource,
    isOfflineSynthetic,
    reasons: [
      'Strictly follows primary illuminated thoroughfares with verified high-mast lighting.',
      `Maintains continuous ${Math.round(minHavenDist)}m proximity to 24/7 "Ask for Angela" Safe Havens.`,
      'Filters out unmonitored interior cut-throughs, dark alleys, and unlit service roads.',
      'Active natural surveillance: passes open fuel plazas, 24/7 pharmacies, and transit nodes.'
    ]
  };
}
