import { RouteOption, DynamicEvent, TravelProfile, RouteCollection } from '../../types/routing';
import { calculatePuneRoutes } from '../graphRouter';
import { isWithinIndia } from '../../services/geocodingService';
import { solveSafestRoute, calculateSafestRoute } from './safestRouteEngine';
import { solveSwiftSafeRoute, calculateSwiftSafeRoute } from './swiftSafeRouteEngine';
import { solveFastestRoute, calculateFastestRoute } from './fastestRouteEngine';
import { calculateTransitRoute } from './transitRouteEngine';
import {
  fetchOsrmRoutes,
  analyzeRouteDivergence,
  isSameCorridor,
  countDistinctCorridors,
  parseOsrmSteps,
  resolveOsrmMode,
  findCorridorWaypoint,
  validateWaypointRoute
} from './routeHelpers';

export type { RouteCollection };
export { parseOsrmSteps, fetchOsrmRoutes };

/**
 * Multi-Mirror Routing Architecture Reference:
 * Primary Mirror: https://routing.openstreetmap.de/ (routed-foot, routed-bike, routed-car)
 * Secondary Fallback: https://router.project-osrm.org/
 * Real Turn Maneuvers: steps=true
 */

interface CachedOrchestratorEntry {
  ts: number;
  collection: RouteCollection;
}

const ORCHESTRATOR_CACHE = new Map<string, CachedOrchestratorEntry>();
const MAX_ORCHESTRATOR_CACHE_SIZE = 30;
const ORCHESTRATOR_CACHE_TTL_MS = 3 * 60 * 1000;

function cloneRouteOption(route: RouteOption): RouteOption {
  return {
    ...route,
    factors: route.factors ? { ...route.factors } : route.factors,
    coordinates: route.coordinates.map(c => [c[0], c[1]] as [number, number]),
    segments: route.segments.map(s => ({
      ...s,
      factors: s.factors ? { ...s.factors } : s.factors,
      coordinates: s.coordinates.map(c => [c[0], c[1]] as [number, number]),
      keySafetyNotes: [...s.keySafetyNotes]
    })),
    maneuvers: route.maneuvers ? route.maneuvers.map(m => ({ ...m, coordinates: [m.coordinates[0], m.coordinates[1]] as [number, number] })) : route.maneuvers,
    reasons: [...route.reasons]
  };
}

function cloneRouteCollection(c: RouteCollection): RouteCollection {
  return {
    safe: cloneRouteOption(c.safe),
    swiftSafe: cloneRouteOption(c.swiftSafe),
    fastest: cloneRouteOption(c.fastest),
    balanced: cloneRouteOption(c.balanced),
    transit: cloneRouteOption(c.transit),
    divergenceAnalysis: c.divergenceAnalysis ? { ...c.divergenceAnalysis } : undefined
  };
}

export function buildOrchestratorCacheKey(
  origin: [number, number],
  dest: [number, number],
  profile: TravelProfile,
  activeEvents: DynamicEvent[] = []
): string {
  const eventSig = activeEvents
    .map(ev => {
      const lat = Array.isArray(ev.coordinates) ? ev.coordinates[0]?.toFixed(4) : '0';
      const lng = Array.isArray(ev.coordinates) ? ev.coordinates[1]?.toFixed(4) : '0';
      return `${ev.id}:${ev.active ? 1 : 0}:${ev.severity}:${lat},${lng}`;
    })
    .sort()
    .join('|');
  return `${origin[0].toFixed(4)},${origin[1].toFixed(4)}->${dest[0].toFixed(4)},${dest[1].toFixed(4)}_${profile}_${eventSig}`;
}

export function clearOrchestratorCache(): void {
  ORCHESTRATOR_CACHE.clear();
}

function cacheRouteCollection(key: string, collection: RouteCollection): void {
  if (ORCHESTRATOR_CACHE.size >= MAX_ORCHESTRATOR_CACHE_SIZE) {
    const oldestKey = ORCHESTRATOR_CACHE.keys().next().value;
    if (oldestKey) ORCHESTRATOR_CACHE.delete(oldestKey);
  }
  ORCHESTRATOR_CACHE.set(key, { ts: Date.now(), collection: cloneRouteCollection(collection) });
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
  const directMeters = Math.max(50, Math.round(directKm * 1000));

  const cacheKey = buildOrchestratorCacheKey(origin, dest, profile, activeEvents);
  const cachedEntry = ORCHESTRATOR_CACHE.get(cacheKey);
  if (cachedEntry) {
    if (Date.now() - cachedEntry.ts < ORCHESTRATOR_CACHE_TTL_MS) {
      return cloneRouteCollection(cachedEntry.collection);
    }
    ORCHESTRATOR_CACHE.delete(cacheKey);
  }

  const preferredMode = resolveOsrmMode(profile);

  try {
    // Phase 1: Concurrently launch Fastest and Safest solvers
    const [fastestRes, safeRes] = await Promise.allSettled([
      solveFastestRoute(origin, dest, profile, activeEvents),
      solveSafestRoute(origin, dest, profile, activeEvents)
    ]);

    const fastest: RouteOption = fastestRes.status === 'fulfilled'
      ? fastestRes.value
      : calculateFastestRoute([origin, dest], directMeters, profile, activeEvents, undefined, undefined, 'offline_fallback', true);

    const safe: RouteOption = safeRes.status === 'fulfilled'
      ? safeRes.value
      : calculateSafestRoute([origin, dest], directMeters, profile, activeEvents, undefined, undefined, 'offline_fallback', true);

    // Phase 2: Solve SwiftSafe and Transit with knowledge of baseline geometry (no blind waypoints or snapToNearestRoad)
    const [swiftRes, transitRes] = await Promise.allSettled([
      solveSwiftSafeRoute(origin, dest, profile, activeEvents, fastest.coordinates, safe.coordinates),
      (async () => {
        const transitWp = findCorridorWaypoint(origin, dest, 'transit');
        const [directTransitRoutes, wpTransitRoutes] = await Promise.all([
          fetchOsrmRoutes([origin, dest], preferredMode, true),
          transitWp ? fetchOsrmRoutes([origin, transitWp, dest], preferredMode, false) : Promise.resolve([])
        ]);
        const baseDirect = directTransitRoutes.find(r => r.coordinates && r.coordinates.length > 1);
        const validWpCandidate = wpTransitRoutes.find(
          r => r.coordinates && r.coordinates.length > 1 && validateWaypointRoute(r, baseDirect)
        );
        const candidate = validWpCandidate || baseDirect;
        if (candidate) {
          return calculateTransitRoute(
            candidate.coordinates,
            candidate.distanceMeters,
            profile,
            activeEvents,
            candidate.durationMinutes,
            candidate.maneuvers,
            candidate.source === 'mappls' ? 'mappls' : 'osrm',
            false
          );
        }
        return calculateTransitRoute(
          safe.coordinates,
          safe.distanceMeters,
          profile,
          activeEvents,
          safe.isOfflineSynthetic ? undefined : safe.durationMinutes,
          safe.isOfflineSynthetic ? undefined : safe.maneuvers,
          safe.isOfflineSynthetic ? 'offline_fallback' : (safe.engineSource || 'osrm'),
          Boolean(safe.isOfflineSynthetic)
        );
      })()
    ]);

    const swiftSafe: RouteOption = swiftRes.status === 'fulfilled'
      ? swiftRes.value
      : calculateSwiftSafeRoute(
        safe.isOfflineSynthetic ? [origin, dest] : safe.coordinates,
        safe.isOfflineSynthetic ? directMeters : safe.distanceMeters,
        profile,
        activeEvents,
        undefined,
        undefined,
        'offline_fallback',
        true
      );

    const transit: RouteOption = transitRes.status === 'fulfilled'
      ? transitRes.value
      : calculateTransitRoute(
        [origin, dest],
        directMeters,
        profile,
        activeEvents,
        undefined,
        undefined,
        'offline_fallback',
        true
      );

    // Phase 3: Topological Divergence & Identical Route Analysis (ONLY on real road-snapped geometry)
    const hasSyntheticGeometry = Boolean(safe.isOfflineSynthetic || fastest.isOfflineSynthetic);
    let divergence = undefined;

    if (!hasSyntheticGeometry) {
      const alternativesFound = countDistinctCorridors([fastest, safe, swiftSafe]);
      const safeMatchesFastest = isSameCorridor(safe.coordinates, fastest.coordinates);
      const swiftMatchesFastest = isSameCorridor(swiftSafe.coordinates, fastest.coordinates);
      const transitMatchesFastest = isSameCorridor(transit.coordinates, fastest.coordinates);

      fastest.alternativesFound = alternativesFound;
      safe.alternativesFound = alternativesFound;
      safe.sameCorridorAsFastest = safeMatchesFastest;
      swiftSafe.alternativesFound = alternativesFound;
      swiftSafe.sameCorridorAsFastest = swiftMatchesFastest;
      transit.alternativesFound = alternativesFound;
      transit.sameCorridorAsFastest = transitMatchesFastest;

      divergence = analyzeRouteDivergence(safe.coordinates, fastest.coordinates, 35);

      if (divergence.isIdentical || safeMatchesFastest) {
        const reason = divergence.sameRouteReason || 'Single Roadway Corridor: Only 1 physically viable roadway connects these points.';
        safe.isIdenticalToOtherRoutes = true;
        safe.sameRouteReason = reason;
        fastest.isIdenticalToOtherRoutes = true;
        fastest.sameRouteReason = reason;
        if (!fastest.isOfflineSynthetic) {
          fastest.warningNotice = safe.warningNotice;
        }
        transit.isIdenticalToOtherRoutes = transitMatchesFastest;
        if (transitMatchesFastest) transit.sameRouteReason = reason;
        if (!swiftSafe.isOfflineSynthetic) {
          const swiftDiv = analyzeRouteDivergence(swiftSafe.coordinates, fastest.coordinates, 35);
          if (swiftDiv.isIdentical || swiftMatchesFastest) {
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
          if (!swiftDiv.isIdentical && !swiftMatchesFastest) {
            swiftSafe.isIdenticalToOtherRoutes = false;
            swiftSafe.divergencePoint = swiftDiv.divergencePoint;
            swiftSafe.convergencePoint = swiftDiv.convergencePoint;
            swiftSafe.divergentDistanceMeters = swiftDiv.divergentDistanceMeters;
            swiftSafe.divergenceSummary = swiftDiv.divergenceSummary;
          } else {
            swiftSafe.isIdenticalToOtherRoutes = true;
            swiftSafe.sameRouteReason = 'Follows the same physical road as Fastest Direct.';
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
    return cloneRouteCollection(collection);
  } catch (err) {
    // Phase 4: Offline fallback — explicitly flagged as synthetic, never emit fake divergence/identical claims
    const fallback = calculatePuneRoutes(0.8, activeEvents, origin, dest, profile);

    const safeFallback = calculateSafestRoute(
      fallback.safe.coordinates,
      Math.max(directMeters, fallback.safe.distanceMeters || 0),
      profile,
      activeEvents,
      undefined,
      undefined,
      'offline_fallback',
      true
    );

    const swiftSafeFallback = calculateSwiftSafeRoute(
      fallback.balanced.coordinates,
      Math.max(directMeters, fallback.balanced.distanceMeters || 0),
      profile,
      activeEvents,
      undefined,
      undefined,
      'offline_fallback',
      true
    );

    const fastestFallback = calculateFastestRoute(
      fallback.fastest.coordinates,
      Math.max(directMeters, fallback.fastest.distanceMeters || 0),
      profile,
      activeEvents,
      undefined,
      undefined,
      'offline_fallback',
      true
    );

    const transitFallback = calculateTransitRoute(
      fallback.balanced.coordinates,
      Math.max(directMeters, fallback.balanced.distanceMeters || 0),
      profile,
      activeEvents,
      undefined,
      undefined,
      'offline_fallback',
      true
    );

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
