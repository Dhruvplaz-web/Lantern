import { RouteOption, DynamicEvent, TravelProfile, RouteCollection } from '../../types/routing';
import { calculatePuneRoutes } from '../graphRouter';
import { planOnCityGraph } from '../cityGraph/cityGraphService';
import { hourOfWeekIST } from '../cityGraph/scoring';
import { isWithinIndia } from '../../services/geocodingService';
import { fetchMapplsRoutes } from '../../services/mapplsRoutingService';
import { calculateSafestRoute } from './safestRouteEngine';
import { calculateSwiftSafeRoute } from './swiftSafeRouteEngine';
import { calculateFastestRoute } from './fastestRouteEngine';
import { calculateTransitRoute } from './transitRouteEngine';
import {
  fetchOsrmRoutes,
  clearOsrmRouteCache,
  analyzeRouteDivergence,
  isSameCorridor,
  countDistinctCorridors,
  parseOsrmSteps,
  resolveOsrmMode,
  findCorridorWaypoints,
  validateWaypointRoute,
  evaluateCorridorFactors,
  selectRoutesFromPool,
  getDistanceMeters,
  OsrmRouteResult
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
  clearOsrmRouteCache();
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
  activeEvents: DynamicEvent[] = [],
  departure: Date = new Date(),
  language: 'en' | 'hi' | 'mr' = 'en',
  beta: number = 0.8
): Promise<RouteCollection> {
  if (!isWithinIndia(origin) || !isWithinIndia(dest)) {
    throw new Error('Route rejected: origin and destination must both be within India bounds (lat 6.5–37.5, lon 68.0–97.5).');
  }
  const directKm = haversineKm(origin, dest);
  if (directKm > 3000) {
    throw new Error(`Route rejected: straight-line distance (${Math.round(directKm)} km) exceeds maximum supported range of 3000 km.`);
  }
  const directMeters = Math.max(50, Math.round(directKm * 1000));
  const clampedBeta = Number.isFinite(beta) ? Math.max(0, Math.min(1.5, beta)) : 0.8;

  // Safety depends on the hour of travel, so cached routes are per hour + beta.
  const cacheKey = `${buildOrchestratorCacheKey(origin, dest, profile, activeEvents)}@${hourOfWeekIST(departure)}:${language}:${clampedBeta.toFixed(2)}`;
  const cachedEntry = ORCHESTRATOR_CACHE.get(cacheKey);
  if (cachedEntry) {
    if (Date.now() - cachedEntry.ts < ORCHESTRATOR_CACHE_TTL_MS) {
      return cloneRouteCollection(cachedEntry.collection);
    }
    ORCHESTRATOR_CACHE.delete(cacheKey);
  }

  // Phase 0: a Lantern city road file covers the trip -> real safety-aware search on every road,
  // works offline once the city is stored on the device.
  try {
    const city = await planOnCityGraph(origin, dest, profile, activeEvents, departure, language);
    if (city) {
      cacheRouteCollection(cacheKey, city.routes);
      return cloneRouteCollection(city.routes);
    }
  } catch {
    // No route on the city map for this mode (or the start/end is far from a mapped road).
    // Online services may know roads the map lacks, so try them before giving up.
  }

  const preferredMode = resolveOsrmMode(profile);
  const mapplsProfile: 'walking' | 'driving' = preferredMode === 'foot' ? 'walking' : 'driving';
  const isDev = Boolean((import.meta as any).env?.DEV);

  try {
    // Phase 1: Build ONE candidate pool (direct router alternatives + up to 5 real corridor places)
    const waypoints = findCorridorWaypoints(origin, dest, 5);
    const mapplsDirect = (await fetchMapplsRoutes([origin, dest], mapplsProfile, true))
      .filter(r => r.coordinates && r.coordinates.length > 1);

    let directCandidates: OsrmRouteResult[] = mapplsDirect;
    let waypointCandidates: OsrmRouteResult[] = [];

    if (directCandidates.length > 0) {
      if (waypoints.length > 0) {
        const wpResults = await Promise.all(
          waypoints.map(wp => fetchMapplsRoutes([origin, wp, dest], mapplsProfile, false))
        );
        waypointCandidates = wpResults.flat().filter(r => r.coordinates && r.coordinates.length > 1);
      }
    } else {
      const osrmDirect = (await fetchOsrmRoutes([origin, dest], preferredMode, true))
        .filter(r => r.coordinates && r.coordinates.length > 1);
      directCandidates = osrmDirect;
      if (osrmDirect.length > 0 && waypoints.length > 0) {
        const wpResults = await Promise.all(
          waypoints.map(wp => fetchOsrmRoutes([origin, wp, dest], preferredMode, false))
        );
        waypointCandidates = wpResults.flat().filter(r => r.coordinates && r.coordinates.length > 1);
      }
    }

    const directFastest = directCandidates.length > 0
      ? [...directCandidates].sort((a, b) => a.durationMinutes - b.durationMinutes || a.distanceMeters - b.distanceMeters)[0]
      : null;

    const validWaypoints: OsrmRouteResult[] = [];
    const rejectedLog: Array<{ source: string; distanceMeters: number; durationMinutes: number; reason: string }> = [];
    for (const wpCand of waypointCandidates) {
      if (validateWaypointRoute(wpCand, directFastest)) {
        validWaypoints.push(wpCand);
      } else {
        rejectedLog.push({
          source: wpCand.source || 'osrm',
          distanceMeters: wpCand.distanceMeters,
          durationMinutes: wpCand.durationMinutes,
          reason: 'failed waypoint validation (>1.3x distance, U-turn, or repeated stretch)'
        });
      }
    }

    const rawPool = [...directCandidates, ...validWaypoints];

    if (rawPool.length === 0) {
      const offlineDist = Math.max(50, Math.round(getDistanceMeters(origin, dest)));
      const safeOffline = calculateSafestRoute([origin, dest], offlineDist, profile, activeEvents, undefined, undefined, 'offline_fallback', true);
      const balancedOffline = calculateSwiftSafeRoute([origin, dest], offlineDist, profile, activeEvents, undefined, undefined, 'offline_fallback', true, clampedBeta);
      const fastestOffline = calculateFastestRoute([origin, dest], offlineDist, profile, activeEvents, undefined, undefined, 'offline_fallback', true);
      const transitOffline = calculateTransitRoute([origin, dest], offlineDist, profile, activeEvents, undefined, undefined, 'offline_fallback', true);
      return {
        safe: safeOffline,
        swiftSafe: balancedOffline,
        fastest: fastestOffline,
        transit: transitOffline,
        balanced: balancedOffline,
        divergenceAnalysis: undefined
      };
    }

    const scoredPool = rawPool.map(cand => {
      const factors = evaluateCorridorFactors(cand.coordinates, activeEvents, cand.maneuvers);
      return {
        ...cand,
        factors,
        score: Number.isFinite(factors.compositeScore) ? factors.compositeScore : null
      };
    });

    const selection = selectRoutesFromPool(scoredPool, clampedBeta);

    if (isDev) {
      console.debug('[Lantern Routing] Candidate pool:', {
        totalRaw: rawPool.length,
        candidates: scoredPool.map(c => ({
          source: c.source,
          durationMinutes: c.durationMinutes,
          distanceMeters: c.distanceMeters,
          score: c.score
        })),
        rejected: [
          ...rejectedLog,
          ...selection.rejected.map(r => ({
            source: r.candidate.source,
            durationMinutes: r.candidate.durationMinutes,
            distanceMeters: r.candidate.distanceMeters,
            reason: r.reason
          }))
        ],
        sameRoadReason: selection.sameRoadReason,
        noSafestReason: selection.noSafestReason
      });
    }

    const fastPick = selection.fastest;
    const safePick = selection.safest ?? selection.fastest;
    const balancedPick = selection.balanced;

    const fastest = calculateFastestRoute(
      fastPick.coordinates,
      fastPick.distanceMeters,
      profile,
      activeEvents,
      fastPick.durationMinutes,
      fastPick.maneuvers,
      fastPick.source === 'mappls' ? 'mappls' : 'osrm',
      false
    );

    const safe = calculateSafestRoute(
      safePick.coordinates,
      safePick.distanceMeters,
      profile,
      activeEvents,
      safePick.durationMinutes,
      safePick.maneuvers,
      safePick.source === 'mappls' ? 'mappls' : 'osrm',
      false
    );
    if (!selection.safest) {
      safe.noSafetySelection = true;
      safe.hasSafetyScore = false;
      safe.scoreUnavailableReason = selection.noSafestReason;
    }

    const swiftSafe = calculateSwiftSafeRoute(
      balancedPick.coordinates,
      balancedPick.distanceMeters,
      profile,
      activeEvents,
      balancedPick.durationMinutes,
      balancedPick.maneuvers,
      balancedPick.source === 'mappls' ? 'mappls' : 'osrm',
      false,
      clampedBeta
    );

    const transit = calculateTransitRoute(
      fastPick.coordinates,
      fastPick.distanceMeters,
      profile,
      activeEvents,
      fastPick.durationMinutes,
      fastPick.maneuvers,
      fastPick.source === 'mappls' ? 'mappls' : 'osrm',
      false
    );

    // Phase 3: Topological Divergence & Identical Route Analysis (ONLY on real road-snapped geometry)
    const hasSyntheticGeometry = Boolean(safe.isOfflineSynthetic || fastest.isOfflineSynthetic);
    let divergence = undefined;

    if (!hasSyntheticGeometry) {
      const alternativesFound = countDistinctCorridors(scoredPool);
      const safeMatchesFastest = isSameCorridor(safe.coordinates, fastest.coordinates);
      const swiftMatchesFastest = isSameCorridor(swiftSafe.coordinates, fastest.coordinates);

      fastest.alternativesFound = alternativesFound;
      safe.alternativesFound = alternativesFound;
      safe.sameCorridorAsFastest = safeMatchesFastest;
      swiftSafe.alternativesFound = alternativesFound;
      swiftSafe.sameCorridorAsFastest = swiftMatchesFastest;

      divergence = analyzeRouteDivergence(safe.coordinates, fastest.coordinates, 35);

      if (divergence.isIdentical || safeMatchesFastest) {
        const reason = selection.sameRoadReason || divergence.sameRouteReason || 'The routing provider returned only one road between these points.';
        divergence = { ...divergence, isIdentical: true, sameRouteReason: reason };
        safe.isIdenticalToOtherRoutes = true;
        safe.sameRouteReason = reason;
        fastest.isIdenticalToOtherRoutes = true;
        fastest.sameRouteReason = reason;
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
      divergenceAnalysis: divergence,
      ...(selection.noSafestReason ? { safeUnavailableReason: selection.noSafestReason } : {})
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
