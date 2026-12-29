import { RouteOption, DynamicEvent, TravelProfile, RouteCollection } from '../../types/routing';
import { planOnCityGraph } from '../cityGraph/cityGraphService';
import { hourOfWeekIST } from '../cityGraph/scoring';
import { isWithinIndia } from '../../services/geocodingService';
import { fetchMapplsRoutes } from '../../services/mapplsRoutingService';
import { fetchValhallaRoutes } from '../../services/valhallaRoutingService';
import { calculateSafestRoute } from './safestRouteEngine';
import { calculateSwiftSafeRoute } from './swiftSafeRouteEngine';
import { calculateFastestRoute } from './fastestRouteEngine';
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
  selectRoutesFromPool,
  normalizeProviderDurationMinutes,
  disambiguateRouteLabel,
  OsrmRouteResult
} from './routeHelpers';
import { fetchOsmSafetyContext, evaluateRouteWithOsmContext, auditPedestrianRoute, OsmSafetyContext } from './safetyScoring';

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

interface CachedRawPoolEntry {
  ts: number;
  rawPool: OsrmRouteResult[];
  osmContext: OsmSafetyContext;
  rejectedLog: Array<{ source: string; distanceMeters: number; durationMinutes: number; reason: string }>;
}

const ORCHESTRATOR_CACHE = new Map<string, CachedOrchestratorEntry>();
const RAW_POOL_CACHE = new Map<string, CachedRawPoolEntry>();
const MAX_ORCHESTRATOR_CACHE_SIZE = 30;
const ORCHESTRATOR_CACHE_TTL_MS = 3 * 60 * 1000;
const MAX_WAYPOINT_PROBES = 2;
const MIN_WAYPOINT_TRIP_KM = 1.2;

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
    ...(c.alternatives ? { alternatives: c.alternatives.map(cloneRouteOption) } : {}),
    ...(c.candidateSummary ? {
      candidateSummary: {
        ...c.candidateSummary,
        rejected: c.candidateSummary.rejected.map(r => ({ ...r })),
      }
    } : {}),
    divergenceAnalysis: c.divergenceAnalysis ? { ...c.divergenceAnalysis } : undefined,
    ...(c.safeUnavailableReason ? { safeUnavailableReason: c.safeUnavailableReason } : {}),
    ...(typeof c.helpDataAvailable === 'boolean' ? { helpDataAvailable: c.helpDataAvailable } : {}),
    ...(c.moreHelpNearbyRouteId ? { moreHelpNearbyRouteId: c.moreHelpNearbyRouteId } : {}),
    ...(c.helpDataSource ? { helpDataSource: c.helpDataSource } : {}),
    ...(c.helpDataDate ? { helpDataDate: c.helpDataDate } : {})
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
  RAW_POOL_CACHE.clear();
  clearOsrmRouteCache();
}

function cacheRawPool(key: string, entry: CachedRawPoolEntry): void {
  if (RAW_POOL_CACHE.size >= MAX_ORCHESTRATOR_CACHE_SIZE) {
    const oldestKey = RAW_POOL_CACHE.keys().next().value;
    if (oldestKey) RAW_POOL_CACHE.delete(oldestKey);
  }
  RAW_POOL_CACHE.set(key, entry);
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
 * Executes 3 autonomous route engines in parallel (Safest, SwiftSafe, Fastest)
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
  beta: number = 0.8,
  signal?: AbortSignal
): Promise<RouteCollection> {
  if (signal?.aborted) {
    const abortErr = new Error('The operation was aborted.');
    abortErr.name = 'AbortError';
    throw abortErr;
  }
  if (!isWithinIndia(origin) || !isWithinIndia(dest)) {
    throw new Error('Route rejected: origin and destination must both be within India bounds (lat 6.5–37.5, lon 68.0–97.5).');
  }
  const directKm = haversineKm(origin, dest);
  if (directKm > 3000) {
    throw new Error(`Route rejected: straight-line distance (${Math.round(directKm)} km) exceeds maximum supported range of 3000 km.`);
  }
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
  const rawPoolKey = `${origin[0].toFixed(4)},${origin[1].toFixed(4)}->${dest[0].toFixed(4)},${dest[1].toFixed(4)}_${profile}`;

  try {
    let rawPool: OsrmRouteResult[];
    let osmContext: OsmSafetyContext;
    let rejectedLog: Array<{ source: string; distanceMeters: number; durationMinutes: number; reason: string }> = [];

    const cachedRaw = RAW_POOL_CACHE.get(rawPoolKey);
    if (cachedRaw && Date.now() - cachedRaw.ts < ORCHESTRATOR_CACHE_TTL_MS) {
      rawPool = cachedRaw.rawPool;
      osmContext = cachedRaw.osmContext;
      rejectedLog = [...cachedRaw.rejectedLog];
    } else {
      if (cachedRaw) RAW_POOL_CACHE.delete(rawPoolKey);

      // Phase 1: Fetch direct alternatives first.
      // Never use Mappls for pedestrian trips: live probe proved Mappls walking mirrors driving
      // (e.g. Hinjawadi -> Pune Station: 17,603 m walking vs 17,600 m driving, crossing busways/foot=no).
      const [mapplsDirectRaw, osrmFootDirectRaw, valhallaDirect] = await Promise.all([
        profile === 'pedestrian' ? Promise.resolve([] as OsrmRouteResult[]) : fetchMapplsRoutes([origin, dest], mapplsProfile, true, signal),
        profile === 'pedestrian' ? fetchOsrmRoutes([origin, dest], 'foot', true, signal) : Promise.resolve([] as OsrmRouteResult[]),
        profile === 'pedestrian' ? fetchValhallaRoutes(origin, dest, profile) : Promise.resolve([] as OsrmRouteResult[]),
      ]);
      if (signal?.aborted) {
        const abortErr = new Error('The operation was aborted.');
        abortErr.name = 'AbortError';
        throw abortErr;
      }

      const mapplsDirect = mapplsDirectRaw.filter(r => r.coordinates && r.coordinates.length > 1);
      const osrmFootDirect = osrmFootDirectRaw.filter(r => r.coordinates && r.coordinates.length > 1);
      let directCandidates: OsrmRouteResult[] = [...mapplsDirect, ...osrmFootDirect, ...valhallaDirect];

      const fetchViaProvider = async (wp: [number, number]) =>
        profile !== 'pedestrian' && mapplsDirect.length > 0
          ? fetchMapplsRoutes([origin, wp, dest], mapplsProfile, false, signal)
          : fetchOsrmRoutes([origin, wp, dest], preferredMode, false, signal);

      if (profile !== 'pedestrian' && countDistinctCorridors(directCandidates) < 2) {
        // Ask OSRM for direct alternatives when Mappls failed OR returned only 1 road (0 Mappls quota cost).
        // Only keep OSRM routes that represent a DIFFERENT physical corridor than Mappls so OSRM's
        // faster free-flow ETA never overrides Mappls's India-tuned ETA on the exact same road.
        const osrmDirect = (await fetchOsrmRoutes([origin, dest], preferredMode, true, signal))
          .filter(r => r.coordinates && r.coordinates.length > 1)
          .filter(o => !mapplsDirect.some(m => isSameCorridor(m.coordinates, o.coordinates)));
        directCandidates = [...mapplsDirect, ...osrmDirect, ...valhallaDirect];
      }

      const directFastest = directCandidates.length > 0
        ? [...directCandidates].sort((a, b) => a.durationMinutes - b.durationMinutes || a.distanceMeters - b.distanceMeters)[0]
        : null;

      const validWaypoints: OsrmRouteResult[] = [];
      const needMoreRoads = countDistinctCorridors(directCandidates) < 2 && directKm >= MIN_WAYPOINT_TRIP_KM;
      if (needMoreRoads && directCandidates.length > 0) {
        const waypoints = findCorridorWaypoints(origin, dest, MAX_WAYPOINT_PROBES);
        for (const wp of waypoints) {
          if (signal?.aborted) {
            const abortErr = new Error('The operation was aborted.');
            abortErr.name = 'AbortError';
            throw abortErr;
          }
          const wpRoutes = (await fetchViaProvider(wp)).filter(r => r.coordinates && r.coordinates.length > 1);
          let foundDistinctValid = false;
          for (const wpCand of wpRoutes) {
            if (validateWaypointRoute(wpCand, directFastest)) {
              validWaypoints.push(wpCand);
              if (!directCandidates.some(d => isSameCorridor(d.coordinates, wpCand.coordinates))) {
                foundDistinctValid = true;
              }
            } else {
              rejectedLog.push({
                source: wpCand.source || 'osrm',
                distanceMeters: wpCand.distanceMeters,
                durationMinutes: wpCand.durationMinutes,
                reason: 'failed waypoint validation (>1.3x distance, U-turn, or repeated stretch)'
              });
            }
          }
          if (foundDistinctValid) break;
        }
      }

      rawPool = [...directCandidates, ...validWaypoints].map(cand => ({
        ...cand,
        durationMinutes: normalizeProviderDurationMinutes(cand.distanceMeters, cand.durationMinutes, profile),
      }));

      if (rawPool.length === 0) {
        throw new Error('Could not reach any road routing provider (Mappls or OSRM). Check your connection and retry.');
      }

      // Phase 2: Query Overpass ONCE around all candidates, then score every candidate uniformly
      osmContext = await fetchOsmSafetyContext(rawPool, signal);
      cacheRawPool(rawPoolKey, { ts: Date.now(), rawPool, osmContext, rejectedLog: [...rejectedLog] });
    }

    const permittedPool: typeof rawPool = [];
    const prohibitedReasonsAll: string[] = [];
    for (const cand of rawPool) {
      if (profile === 'pedestrian') {
        const pedAudit = auditPedestrianRoute(cand.coordinates, osmContext);
        if (pedAudit.prohibitedSamples > 0) {
          const reason = `walking prohibited (${pedAudit.prohibitedReasons.join(', ') || 'OSM restriction'})`;
          prohibitedReasonsAll.push(...pedAudit.prohibitedReasons);
          rejectedLog.push({
            source: cand.source || 'osrm',
            distanceMeters: cand.distanceMeters,
            durationMinutes: cand.durationMinutes,
            reason,
          });
          continue;
        }
      }
      permittedPool.push(cand);
    }

    if (profile === 'pedestrian' && permittedPool.length === 0) {
      const uniqueReasons = Array.from(new Set(prohibitedReasonsAll)).join(', ') || 'OSM foot restriction';
      throw new Error(
        `No permitted walking route found — all candidates crossed walking-prohibited segments (${uniqueReasons}). Try Two-Wheeler or adjust points.`
      );
    }

    const scoredPool = permittedPool.map(cand => {
      const osmScore = evaluateRouteWithOsmContext(cand.coordinates, osmContext, departure, activeEvents);
      const pedestrianAudit = profile === 'pedestrian' ? auditPedestrianRoute(cand.coordinates, osmContext) : undefined;
      return {
        ...cand,
        osmScore,
        pedestrianAudit,
        score: osmScore.hasSafetyScore ? osmScore.score : null
      };
    });

    const selection = selectRoutesFromPool(scoredPool, clampedBeta);

    if (isDev) {
      console.debug('[Lantern Routing] Candidate pool:', {
        totalRaw: rawPool.length,
        osmAvailable: osmContext.available,
        candidates: scoredPool.map(c => ({
          source: c.source,
          durationMinutes: c.durationMinutes,
          distanceMeters: c.distanceMeters,
          litCoveragePct: Math.round(c.osmScore.litCoverage * 100),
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

    const applyOsmScore = (route: RouteOption, pick: typeof scoredPool[number], isSafestRole = false): RouteOption => {
      const os = pick.osmScore;
      const litPct = Math.round(os.litCoverage * 100);
      return {
        ...route,
        safetyScore: os.hasSafetyScore && os.score !== null ? os.score : 0,
        hasSafetyScore: os.hasSafetyScore,
        osmContextAvailable: osmContext.available,
        scoreUnavailableReason: os.reason,
        factors: os.factors,
        litCoveragePct: litPct,
        dataSourceLabel: os.source,
        isRecommendedNightRoute: os.hasSafetyScore && isSafestRole,
        ...(pick.pedestrianAudit ? { pedestrianAudit: pick.pedestrianAudit } : {}),
      };
    };

    const fastPick = selection.fastest;
    const safePick = selection.safest ?? selection.fastest;
    const balancedPick = selection.balanced;
    const resolveEngineSource = (src?: OsrmRouteResult['source']): 'mappls' | 'osrm' | 'valhalla' =>
      src === 'mappls' ? 'mappls' : src === 'valhalla' ? 'valhalla' : 'osrm';

    const fastest = applyOsmScore(
      calculateFastestRoute(
        fastPick.coordinates,
        fastPick.distanceMeters,
        profile,
        activeEvents,
        fastPick.durationMinutes,
        fastPick.maneuvers,
        resolveEngineSource(fastPick.source),
        false
      ),
      fastPick,
      false
    );

    const safe = applyOsmScore(
      calculateSafestRoute(
        safePick.coordinates,
        safePick.distanceMeters,
        profile,
        activeEvents,
        safePick.durationMinutes,
        safePick.maneuvers,
        resolveEngineSource(safePick.source),
        false
      ),
      safePick,
      true
    );
    if (!selection.safest) {
      safe.noSafetySelection = true;
      safe.hasSafetyScore = false;
      safe.isRecommendedNightRoute = false;
      safe.scoreUnavailableReason = selection.noSafestReason;
    }

    const swiftSafe = applyOsmScore(
      calculateSwiftSafeRoute(
        balancedPick.coordinates,
        balancedPick.distanceMeters,
        profile,
        activeEvents,
        balancedPick.durationMinutes,
        balancedPick.maneuvers,
        resolveEngineSource(balancedPick.source),
        false,
        clampedBeta
      ),
      balancedPick,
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

    // Collect distinct remaining corridors so missing safety data never hides real alternative roads
    const shownPicks = [
      fastPick,
      balancedPick,
      ...(selection.safest ? [safePick] : []),
    ];
    const alternatives: RouteOption[] = [];
    const sortedPermitted = [...scoredPool].sort(
      (a, b) => a.durationMinutes - b.durationMinutes || a.distanceMeters - b.distanceMeters
    );
    const duplicateOrUnshownRejects: Array<{ source: string; distanceMeters: number; durationMinutes: number; reason: string }> = [];

    for (const cand of sortedPermitted) {
      const alreadyShown =
        shownPicks.some(s => isSameCorridor(s.coordinates, cand.coordinates)) ||
        alternatives.some(a => isSameCorridor(a.coordinates, cand.coordinates));
      if (alreadyShown) {
        if (!shownPicks.includes(cand)) {
          duplicateOrUnshownRejects.push({
            source: cand.source || 'osrm',
            distanceMeters: cand.distanceMeters,
            durationMinutes: cand.durationMinutes,
            reason: 'same physical corridor as an already listed route',
          });
        }
        continue;
      }

      const altIdx = alternatives.length;
      const altBase = calculateFastestRoute(
        cand.coordinates,
        cand.distanceMeters,
        profile,
        activeEvents,
        cand.durationMinutes,
        cand.maneuvers,
        resolveEngineSource(cand.source),
        false
      );
      const altRoute = applyOsmScore(
        {
          ...altBase,
          id: `route_alt_${altIdx}`,
          routeType: 'alternative',
          name: `Alternative Road ${altIdx + 1}`,
          tagline: cand.osmScore.hasSafetyScore
            ? 'Distinct road alternative found in candidate pool.'
            : 'Distinct road corridor (unranked — safety unknown).',
          reasons: [
            cand.osmScore.hasSafetyScore
              ? `Scored ${cand.score}/100 on OpenStreetMap factors (${cand.durationMinutes} min, ${(cand.distanceMeters / 1000).toFixed(1)} km).`
              : `Shown as an alternative road corridor because overall route safety is unknown (${cand.durationMinutes} min, ${(cand.distanceMeters / 1000).toFixed(1)} km).`,
          ],
        },
        cand,
        false
      );
      altRoute.sameCorridorAsFastest = false;
      altRoute.alternativesFound = countDistinctCorridors(scoredPool);
      altRoute.isRecommendedNightRoute = false;
      const takenNames = new Set(
        [fastest.name, swiftSafe.name, safe.name, ...alternatives.map(a => a.name)]
          .map(n => (n || '').trim().toLowerCase())
      );
      altRoute.name = disambiguateRouteLabel(
        altRoute.name,
        altRoute.maneuvers,
        takenNames,
        fastest.maneuvers
      );
      alternatives.push(altRoute);
    }

    const totalRejected = [
      ...rejectedLog,
      ...selection.rejected
        .filter(r => !shownPicks.includes(r.candidate) && !alternatives.some(a => isSameCorridor(a.coordinates, r.candidate.coordinates)))
        .map(r => ({
          source: r.candidate.source || 'osrm',
          distanceMeters: r.candidate.distanceMeters,
          durationMinutes: r.candidate.durationMinutes,
          reason: r.reason,
        })),
      ...duplicateOrUnshownRejects,
    ];

    // When no safety score exists, never pick "Safest". Optionally rank "More help nearby"
    // strictly by open places + police/hospitals with source & date (never a safety rating).
    let helpDataAvailable: boolean | undefined;
    let moreHelpNearbyRouteId: string | undefined;
    let helpDataSource: string | undefined;
    let helpDataDate: string | undefined;

    if (!selection.safest) {
      helpDataSource = osmContext.source;
      helpDataDate = osmContext.dataDate;
      const allDisplayed: Array<{ route: RouteOption; pick: typeof scoredPool[number] }> = [
        { route: fastest, pick: fastPick },
        { route: swiftSafe, pick: balancedPick },
        ...alternatives.map(alt => {
          const match = sortedPermitted.find(p => isSameCorridor(p.coordinates, alt.coordinates))!;
          return { route: alt, pick: match };
        }),
      ].filter(x => x.pick);

      // Deduplicate by corridor when evaluating help coverage
      const uniqueDisplayed: typeof allDisplayed = [];
      for (const item of allDisplayed) {
        if (!uniqueDisplayed.some(u => isSameCorridor(u.route.coordinates, item.route.coordinates))) {
          uniqueDisplayed.push(item);
        }
      }

      const helpScoreOf = (p: typeof scoredPool[number]) =>
        (p.osmScore.openPlaceShare || 0) + (p.osmScore.emergencyShare || 0);
      const anyHelpSignal =
        osmContext.available &&
        osmContext.places.length > 0 &&
        uniqueDisplayed.some(item => helpScoreOf(item.pick) > 0);
      helpDataAvailable = anyHelpSignal;

      if (anyHelpSignal && uniqueDisplayed.length >= 2) {
        const ranked = [...uniqueDisplayed].sort((a, b) => {
          const diff = helpScoreOf(b.pick) - helpScoreOf(a.pick);
          if (Math.abs(diff) > 1e-6) return diff;
          return a.pick.durationMinutes - b.pick.durationMinutes;
        });
        const top = ranked[0];
        const bottom = ranked[ranked.length - 1];
        if (helpScoreOf(top.pick) - helpScoreOf(bottom.pick) > 1e-6) {
          moreHelpNearbyRouteId = top.route.id;
          const summary = {
            openPlacePct: Math.round((top.pick.osmScore.openPlaceShare || 0) * 100),
            emergencyPct: Math.round((top.pick.osmScore.emergencyShare || 0) * 100),
            source: osmContext.source,
            ...(osmContext.dataDate ? { dataDate: osmContext.dataDate } : {}),
          };
          for (const r of [fastest, swiftSafe, ...alternatives]) {
            if (isSameCorridor(r.coordinates, top.route.coordinates)) {
              r.isMoreHelpNearby = true;
              r.helpNearbySummary = summary;
            }
          }
        }
      }
    }

    const collection: RouteCollection = {
      safe,
      swiftSafe,
      fastest,
      balanced: swiftSafe,
      ...(alternatives.length > 0 ? { alternatives } : {}),
      candidateSummary: {
        totalFound: rawPool.length + rejectedLog.filter(r => r.reason.startsWith('failed waypoint')).length,
        distinctCorridors: countDistinctCorridors(scoredPool),
        rejected: totalRejected,
      },
      divergenceAnalysis: divergence,
      ...(selection.noSafestReason ? { safeUnavailableReason: selection.noSafestReason } : {}),
      ...(typeof helpDataAvailable === 'boolean' ? { helpDataAvailable } : {}),
      ...(moreHelpNearbyRouteId ? { moreHelpNearbyRouteId } : {}),
      ...(helpDataSource ? { helpDataSource } : {}),
      ...(helpDataDate ? { helpDataDate } : {})
    };

    if (!hasSyntheticGeometry) {
      cacheRouteCollection(cacheKey, collection);
    }
    return cloneRouteCollection(collection);
  } catch (err: any) {
    if (err?.name === 'AbortError' || signal?.aborted) {
      const abortErr = new Error('The operation was aborted.');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    throw err instanceof Error ? err : new Error('Unable to compute road routes. Please retry.');
  }
}
