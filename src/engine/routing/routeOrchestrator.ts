import { RouteOption, DynamicEvent, TravelProfile, RouteCollection } from '../../types/routing';
import { calculatePuneRoutes } from '../graphRouter';
import { isWithinIndia } from '../../services/geocodingService';
import { solveSafestRoute, calculateSafestRoute } from './safestRouteEngine';
import { solveSwiftSafeRoute, calculateSwiftSafeRoute } from './swiftSafeRouteEngine';
import { solveFastestRoute, calculateFastestRoute } from './fastestRouteEngine';
import { calculateTransitRoute } from './transitRouteEngine';
import { 
  findCorridorWaypoint, 
  snapToNearestRoad, 
  fetchOsrmRoutes, 
  analyzeRouteDivergence,
  parseOsrmSteps 
} from './routeHelpers';

export type { RouteCollection };
export { parseOsrmSteps, fetchOsrmRoutes };

/**
 * Multi-Mirror Routing Architecture Reference:
 * Primary Mirror: https://routing.openstreetmap.de/ (routed-foot, routed-bike, routed-car)
 * Secondary Fallback: https://router.project-osrm.org/
 * Real Turn Maneuvers: steps=true
 */

const ORCHESTRATOR_CACHE = new Map<string, RouteCollection>();
const MAX_ORCHESTRATOR_CACHE_SIZE = 30;

function cacheRouteCollection(key: string, collection: RouteCollection): void {
  if (ORCHESTRATOR_CACHE.size >= MAX_ORCHESTRATOR_CACHE_SIZE) {
    const oldestKey = ORCHESTRATOR_CACHE.keys().next().value;
    if (oldestKey) ORCHESTRATOR_CACHE.delete(oldestKey);
  }
  ORCHESTRATOR_CACHE.set(key, collection);
}

/**
 * Master Route Orchestrator:
 * Executes 3 autonomous route engines in parallel (Safest, SwiftSafe, Fastest, Transit)
 * Runs topological divergence analysis, marks divergence points, and provides human-readable
 * civic explanations when routes are physically forced to share the same roadway.
 */
function haversineKm(a: [number, number], b: [number, number]): number {
  const R = 6371;
  const dLat = ((b[0] - a[0]) * Math.PI) / 180;
  const dLng = ((b[1] - a[1]) * Math.PI) / 180;
  const lat1 = (a[0] * Math.PI) / 180;
  const lat2 = (b[0] * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export async function getOrchestratedRoutes(
  origin: [number, number],
  dest: [number, number],
  profile: TravelProfile = 'pedestrian',
  activeEvents: DynamicEvent[] = []
): Promise<RouteCollection> {
  if (!isWithinIndia(origin) || !isWithinIndia(dest)) {
    throw new Error('Route rejected: origin and destination must both be within India bounds (lat 6.5–37.5, lon 68.0–97.5).');
  }
  const directKm = haversineKm(origin, dest);
  if (directKm > 3000) {
    throw new Error(`Route rejected: straight-line distance (${Math.round(directKm)} km) exceeds maximum supported range of 3000 km.`);
  }

  const cacheKey = `${origin[0].toFixed(4)},${origin[1].toFixed(4)}->${dest[0].toFixed(4)},${dest[1].toFixed(4)}_${profile}_${activeEvents.length}`;
  if (ORCHESTRATOR_CACHE.has(cacheKey)) {
    return ORCHESTRATOR_CACHE.get(cacheKey)!;
  }

  const preferredMode = profile === 'pedestrian' ? 'foot' : profile === 'two_wheeler' ? 'bike' : 'driving';

  try {
    // Phase 1: Concurrently launch Fastest and Safest solvers
    const [fastestRes, safeRes] = await Promise.allSettled([
      solveFastestRoute(origin, dest, profile, activeEvents),
      solveSafestRoute(origin, dest, profile, activeEvents)
    ]);

    const fastest: RouteOption = fastestRes.status === 'fulfilled'
      ? fastestRes.value
      : calculateFastestRoute([origin, dest], 500, profile, activeEvents, undefined, undefined, 'offline_fallback', true);

    const safe: RouteOption = safeRes.status === 'fulfilled'
      ? safeRes.value
      : calculateSafestRoute([origin, dest], 550, profile, activeEvents, undefined, undefined, 'offline_fallback', true);

    // Phase 2: Solve SwiftSafe and Transit with knowledge of baseline geometry
    const [swiftRes, transitRes] = await Promise.allSettled([
      solveSwiftSafeRoute(origin, dest, profile, activeEvents, fastest.coordinates, safe.coordinates),
      (async () => {
        const rawTransitWp = findCorridorWaypoint(origin, dest, 'transit');
        const snappedTransitWp = await snapToNearestRoad(rawTransitWp, preferredMode);
        const transitRoutes = await fetchOsrmRoutes([origin, snappedTransitWp, dest], preferredMode, false);
        const candidate = transitRoutes.find(r => r.coordinates && r.coordinates.length > 1);
        if (candidate) {
          return calculateTransitRoute(
            candidate.coordinates,
            candidate.distanceMeters,
            profile,
            activeEvents,
            candidate.durationMinutes,
            candidate.maneuvers
          );
        }
        const fallbackTransit = calculateTransitRoute(safe.coordinates, safe.distanceMeters, profile, activeEvents);
        if (safe.isOfflineSynthetic) {
          fallbackTransit.isOfflineSynthetic = true;
          fallbackTransit.engineSource = 'offline_fallback';
          fallbackTransit.tagline = 'Offline straight-line estimate only — NOT road-aligned.';
        }
        return fallbackTransit;
      })()
    ]);

    const swiftSafe: RouteOption = swiftRes.status === 'fulfilled'
      ? swiftRes.value
      : calculateSwiftSafeRoute(safe.coordinates, safe.distanceMeters, profile, activeEvents, undefined, undefined, 'offline_fallback', true);

    const transit: RouteOption = transitRes.status === 'fulfilled'
      ? transitRes.value
      : {
          ...calculateTransitRoute(safe.coordinates, safe.distanceMeters, profile, activeEvents),
          isOfflineSynthetic: true,
          engineSource: 'offline_fallback'
        };

    // Phase 3: Topological Divergence & Identical Route Analysis (ONLY on real road-snapped geometry)
    const hasSyntheticGeometry = Boolean(safe.isOfflineSynthetic || fastest.isOfflineSynthetic);
    let divergence = undefined;

    if (!hasSyntheticGeometry) {
      divergence = analyzeRouteDivergence(safe.coordinates, fastest.coordinates, 35);

      if (divergence.isIdentical) {
        const reason = divergence.sameRouteReason || 'Single Roadway Corridor: Only 1 physically viable roadway connects these points.';
        safe.isIdenticalToOtherRoutes = true;
        safe.sameRouteReason = reason;
        fastest.isIdenticalToOtherRoutes = true;
        fastest.sameRouteReason = reason;
        if (!swiftSafe.isOfflineSynthetic) {
          const swiftDiv = analyzeRouteDivergence(swiftSafe.coordinates, fastest.coordinates, 35);
          if (swiftDiv.isIdentical) {
            swiftSafe.isIdenticalToOtherRoutes = true;
            swiftSafe.sameRouteReason = reason;
          } else {
            swiftSafe.isIdenticalToOtherRoutes = false;
            swiftSafe.divergencePoint = swiftDiv.divergencePoint;
            swiftSafe.convergencePoint = swiftDiv.convergencePoint;
            swiftSafe.divergentDistanceMeters = swiftDiv.divergentDistanceMeters;
            swiftSafe.divergenceSummary = swiftDiv.divergenceSummary;
          }
        }
      } else {
        safe.isIdenticalToOtherRoutes = false;
        safe.divergencePoint = divergence.divergencePoint;
        safe.convergencePoint = divergence.convergencePoint;
        safe.divergentDistanceMeters = divergence.divergentDistanceMeters;
        safe.divergenceSummary = divergence.divergenceSummary;

        if (!swiftSafe.isOfflineSynthetic) {
          const swiftDiv = analyzeRouteDivergence(swiftSafe.coordinates, fastest.coordinates, 30);
          if (!swiftDiv.isIdentical) {
            swiftSafe.isIdenticalToOtherRoutes = false;
            swiftSafe.divergencePoint = swiftDiv.divergencePoint;
            swiftSafe.convergencePoint = swiftDiv.convergencePoint;
            swiftSafe.divergentDistanceMeters = swiftDiv.divergentDistanceMeters;
            swiftSafe.divergenceSummary = swiftDiv.divergenceSummary;
          }
        }
      }
    }

    const collection: RouteCollection = {
      safe,
      swiftSafe,
      fastest,
      transit,
      balanced: swiftSafe,
      divergenceAnalysis: divergence
    };

    if (!hasSyntheticGeometry) {
      cacheRouteCollection(cacheKey, collection);
    }
    return collection;
  } catch (err) {
    // Phase 4: Offline fallback — explicitly flagged as synthetic, never emit fake divergence/identical claims
    const fallback = calculatePuneRoutes(0.8, activeEvents, origin, dest, profile);

    const safeFallback = calculateSafestRoute(
      fallback.safe.coordinates,
      fallback.safe.distanceMeters,
      profile,
      activeEvents,
      undefined,
      undefined,
      'offline_fallback',
      true
    );

    const swiftSafeFallback = calculateSwiftSafeRoute(
      fallback.balanced.coordinates,
      fallback.balanced.distanceMeters,
      profile,
      activeEvents,
      undefined,
      undefined,
      'offline_fallback',
      true
    );

    const fastestFallback = calculateFastestRoute(
      fallback.fastest.coordinates,
      fallback.fastest.distanceMeters,
      profile,
      activeEvents,
      undefined,
      undefined,
      'offline_fallback',
      true
    );

    const transitFallback: RouteOption = {
      ...calculateTransitRoute(fallback.balanced.coordinates, fallback.balanced.distanceMeters, profile, activeEvents),
      isOfflineSynthetic: true,
      engineSource: 'offline_fallback',
      tagline: 'Offline straight-line estimate only — live road routing unavailable.'
    };

    return {
      safe: safeFallback,
      swiftSafe: swiftSafeFallback,
      fastest: fastestFallback,
      transit: transitFallback,
      balanced: swiftSafeFallback,
      divergenceAnalysis: undefined
    };
  }
}
