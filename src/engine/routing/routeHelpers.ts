import {
  SegmentDetail, FactorBreakdown, DynamicEvent, RoadClass, RouteManeuver, RouteDivergenceAnalysis, TravelProfile, SafeHaven
} from '../../types/routing';
import { PUNE_SAFE_HAVENS } from '../../data/safeHavens';
import { getKnownSafeHavensSync } from '../../services/liveShelterService';
import { PAN_INDIA_LANDMARKS } from '../../services/geocodingService';
import { BoundedTtlCache } from '../../utils/boundedCache';

/**
 * Canonical OSRM routing profile resolver shared identically by ALL solvers.
 * Motorized Indian two-wheelers use 'driving' (not European pedal-bicycle 'bike' which caused 76m vs 27m mismatches).
 */
export function resolveOsrmMode(profile: TravelProfile): 'foot' | 'driving' {
  return profile === 'pedestrian' ? 'foot' : 'driving';
}

/**
 * Pure geometry-driven safety factor evaluator shared identically by Safe, SwiftSafe, and Fastest solvers.
 * Identical route geometry ALWAYS produces identical lighting, activity, transit, emergency, and compositeScore.
 */
export function evaluateCorridorFactors(
  coords: [number, number][],
  activeEvents: DynamicEvent[] = [],
  _maneuvers?: RouteManeuver[]
): FactorBreakdown {
  if (!coords || coords.length === 0) {
    return { lighting: 0.5, activity: 0.4, transit: 0.4, emergency: 0.2, incidentPenalty: 0, compositeScore: 40 };
  }

  const mid = coords[Math.floor(coords.length / 2)];
  const havens = getKnownSafeHavensSync(mid);
  const sampleStep = Math.max(1, Math.floor(coords.length / 15));

  let minHavenDist = Infinity;
  let nearbyHavenHits = 0;
  let nearbyTransitHits = 0;
  for (let i = 0; i < coords.length; i += sampleStep) {
    const pt = coords[i];
    for (const h of havens) {
      if (!h.coordinates) continue;
      const d = getDistanceMeters(pt, h.coordinates);
      if (d < minHavenDist) minHavenDist = d;
      if (d <= 450) nearbyHavenHits++;
      if (h.type === 'transit_hub' && d <= 600) nearbyTransitHits++;
    }
  }
  const emergency = Number(
    (minHavenDist < 5000 ? Math.max(0.2, Math.min(0.95, Math.exp(-minHavenDist / 650))) : 0.2).toFixed(2)
  );

  // P5 & P6: Never use road names or the 3 hardcoded OpenCity lighting circles.
  // Synchronous fallback keeps a neutral lighting prior until OSM Overpass context is evaluated.
  const lighting = 0.45;

  const sampleCount = Math.max(1, Math.ceil(coords.length / sampleStep));
  const havenDensity = Math.min(1, nearbyHavenHits / (sampleCount * 1.5));
  const activity = Number(Math.max(0.3, Math.min(0.92, 0.35 + havenDensity * 0.55)).toFixed(2));
  const transit = Number(Math.max(0.3, Math.min(0.9, nearbyTransitHits > 0 ? 0.55 + Math.min(0.35, nearbyTransitHits * 0.08) : 0.4)).toFixed(2));
  const incidentPenalty = calculateHazardPenalty(coords, activeEvents);

  const raw = 0.35 * lighting + 0.25 * activity + 0.15 * transit + 0.25 * emergency - 0.35 * incidentPenalty;
  const compositeScore = Math.max(10, Math.min(98, Math.round(raw * 100)));

  return { lighting, activity, transit, emergency, incidentPenalty, compositeScore };
}

/**
 * Straight-line distance in meters between two [lat, lng] coordinates
 */
export function getDistanceMeters(p1: [number, number], p2: [number, number]): number {
  const dLat = (p2[0] - p1[0]) * 111320;
  const dLng = (p2[1] - p1[1]) * 105000;
  return Math.sqrt(dLat * dLat + dLng * dLng);
}

/**
 * Computes safety-first cost using multi-dataset formula:
 * Cost = distance * (1.0 - 0.40*Illumination - 0.35*HavenProximity - 0.15*Vibrancy + 1.50*Hazard)
 */
export function calculateShieldCost(
  distMeters: number,
  lightingFactor: number,
  shelterDistanceMeters: number,
  activityFactor: number = 0.85,
  hazardPenalty: number = 0.0
): number {
  const havenScore = shelterDistanceMeters <= 200 
    ? 1.0 
    : Math.max(0.15, 1.0 - (shelterDistanceMeters - 200) / 800);
  const factor = 1.0 - (0.40 * lightingFactor) - (0.35 * havenScore) - (0.15 * activityFactor) + (1.50 * hazardPenalty);
  return Math.max(1, Math.round(distMeters * Math.max(0.2, factor)));
}

/**
 * Computes SwiftSafe Pareto-optimal cost balancing duration and hazard exposure
 */
export function calculateSwiftSafeCost(
  durationMinutes: number,
  hazardPenalty: number = 0.0,
  lightingFactor: number = 0.80
): number {
  const factor = 1.0 + (0.80 * hazardPenalty) - (0.20 * lightingFactor);
  return Number((durationMinutes * factor).toFixed(2));
}

/**
 * Computes minimum distance from a coordinate polyline to any verified safe haven
 * Dynamically queries all live discovered Overpass shelters + verified directory
 */
export function getMinDistanceToHavens(coords: [number, number][]): number {
  let minD = Infinity;
  const step = Math.max(1, Math.floor(coords.length / 30));
  const centerPoint = coords.length > 0 ? coords[Math.floor(coords.length / 2)] : undefined;
  const allHavens = getKnownSafeHavensSync(centerPoint);
  const havensList = allHavens.length > 0 ? allHavens : PUNE_SAFE_HAVENS;

  for (let i = 0; i < coords.length; i += step) {
    const pt = coords[i];
    for (const h of havensList) {
      if (!h.coordinates) continue;
      const d = getDistanceMeters(pt, h.coordinates);
      if (d < minD) minD = d;
      if (minD < 100) return minD;
    }
  }
  return minD === Infinity ? 450 : minD;
}

/**
 * Checks for proximity to verified active community hazards (never unsourced static dark spots).
 */
export function calculateHazardPenalty(coords: [number, number][], activeEvents: DynamicEvent[] = []): number {
  let penalty = 0.0;
  const step = Math.max(1, Math.floor(coords.length / 30));

  for (let i = 0; i < coords.length; i += step) {
    const pt = coords[i];
    for (const evt of activeEvents) {
      if (evt.active && getDistanceMeters(pt, evt.coordinates) < 120) {
        penalty += evt.severity * 0.15;
      }
    }
  }

  return Number(Math.min(0.65, penalty).toFixed(2));
}

/**
 * Splits a full road polyline into cohesive semantic segments for navigation inspection
 */
export function createSemanticSegments(
  routeId: string,
  routeName: string,
  coords: [number, number][],
  totalDistance: number,
  baseFactors: FactorBreakdown,
  roadClass: RoadClass = 'primary'
): SegmentDetail[] {
  const numSegments = coords.length > 200 ? 4 : coords.length > 60 ? 3 : 2;
  const segLength = Math.floor(coords.length / numSegments);
  const segments: SegmentDetail[] = [];

  for (let s = 0; s < numSegments; s++) {
    const startIdx = s * segLength;
    const endIdx = s === numSegments - 1 ? coords.length : (s + 1) * segLength + 1;
    const segCoords = coords.slice(startIdx, endIdx);
    const segDist = Math.round(totalDistance / numSegments);

    const segName = numSegments > 1 ? `${routeName} · Section ${s + 1} of ${numSegments}` : routeName;
    const lightingPct = Math.round(baseFactors.lighting * 100);

    segments.push({
      edgeId: `${routeId}_seg_${s + 1}`,
      name: segName,
      roadClass,
      lengthMeters: segDist,
      factors: {
        ...baseFactors,
        compositeScore: baseFactors.compositeScore
      },
      coordinates: segCoords,
      illuminationSource: 'OSM & Facility Coverage Estimate',
      keySafetyNotes: [
        `Estimated lighting sub-score: ${lightingPct}% (computed from tagged OSM ways where mapped; does not verify working street lights)`
      ]
    });
  }

  return segments;
}

/**
 * Calculates geographic bearing in degrees between two coordinates
 */
export function calculateBearing(p1: [number, number], p2: [number, number]): number {
  const dLng = (p2[1] - p1[1]) * Math.PI / 180;
  const lat1 = p1[0] * Math.PI / 180;
  const lat2 = p2[0] * Math.PI / 180;
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}

/**
 * Generates realistic turn maneuvers along a road polyline by analyzing heading changes
 */
export function generateRouteManeuvers(coords: [number, number][], roadName: string): RouteManeuver[] {
  if (coords.length < 2) return [];
  const maneuvers: RouteManeuver[] = [];

  // 1. Departure Maneuver
  maneuvers.push({
    id: `m_start_${Date.now()}`,
    type: 'depart',
    instruction: `Head out towards ${roadName}`,
    roadName,
    coordinates: coords[0],
    distanceMeters: Math.round(getDistanceMeters(coords[0], coords[Math.min(5, coords.length - 1)])),
    durationSeconds: 45,
    safetyScore: 0, // not scored per turn by the online engines
    lightingLux: 0, // no street-level light measurement exists
    isRecommended: true
  });

  // 2. Intermediate Turn Detection based on heading delta (> 30 degrees)
  let lastManeuverIdx = 0;
  const sampleStride = Math.max(3, Math.floor(coords.length / 25));

  for (let i = sampleStride; i < coords.length - sampleStride; i += sampleStride) {
    const prevPt = coords[i - sampleStride];
    const currPt = coords[i];
    const nextPt = coords[i + sampleStride];

    const bearing1 = calculateBearing(prevPt, currPt);
    const bearing2 = calculateBearing(currPt, nextPt);
    let diff = bearing2 - bearing1;
    while (diff > 180) diff -= 360;
    while (diff < -180) diff += 360;

    // Detect noticeable turn (at least 28 degree heading deviation)
    if (Math.abs(diff) >= 28 && (i - lastManeuverIdx) >= sampleStride * 2) {
      const isRight = diff > 0;
      const isSharp = Math.abs(diff) > 75;
      const modifier = isSharp ? (isRight ? 'sharp right' : 'sharp left') : (isRight ? 'right' : 'left');
      const distFromLast = Math.round(getDistanceMeters(coords[lastManeuverIdx], currPt));

      maneuvers.push({
        id: `m_turn_${i}`,
        type: 'turn',
        modifier: modifier as any,
        instruction: `Turn ${modifier} onto ${roadName}`,
        roadName,
        coordinates: currPt,
        distanceMeters: distFromLast,
        durationSeconds: Math.round(distFromLast / 7),
        safetyScore: 0, // not scored per turn by the online engines
        lightingLux: 0, // no street-level light measurement exists
        isRecommended: true
      });

      lastManeuverIdx = i;
    }
  }

  // 3. Arrival Maneuver
  const distFromLastTurn = Math.round(getDistanceMeters(coords[lastManeuverIdx], coords[coords.length - 1]));
  maneuvers.push({
    id: `m_end_${Date.now()}`,
    type: 'arrive',
    instruction: 'Arrive at destination corridor',
    roadName: 'Destination Way',
    coordinates: coords[coords.length - 1],
    distanceMeters: distFromLastTurn,
    durationSeconds: Math.round(distFromLastTurn / 7),
    safetyScore: 0, // not scored per turn by the online engines
    lightingLux: 0, // no street-level light measurement exists
    isRecommended: true
  });

  return maneuvers;
}

/**
 * Calculates a lateral perpendicular waypoint along the route axis
 * Guaranteed to generate an offset of at least minOffsetMeters (default 200m)
 * so candidate routes escape the highway median and snap to parallel service roads.
 */
export function calculateLateralCorridorWaypoint(
  origin: [number, number],
  dest: [number, number],
  side: 'left' | 'right' = 'left',
  factor: number = 0.22,
  minOffsetMeters: number = 220
): [number, number] {
  const dLatMeters = (dest[0] - origin[0]) * 111320;
  const dLngMeters = (dest[1] - origin[1]) * 105000;
  const directDist = Math.hypot(dLatMeters, dLngMeters);
  const midLat = (origin[0] + dest[0]) / 2;
  const midLng = (origin[1] + dest[1]) / 2;

  if (directDist < 10) return origin;

  const sign = side === 'left' ? 1 : -1;
  const desiredOffset = Math.max(minOffsetMeters, Math.min(450, directDist * factor));

  const perpLatUnit = (-dLngMeters / directDist) * sign;
  const perpLngUnit = (dLatMeters / directDist) * sign;

  const offsetLat = (perpLatUnit * desiredOffset) / 111320;
  const offsetLng = (perpLngUnit * desiredOffset) / 105000;

  return [
    Number((midLat + offsetLat).toFixed(5)),
    Number((midLng + offsetLng).toFixed(5))
  ];
}

function getHavenFacilityBonus(type: SafeHaven['type']): number {
  if (type === 'police' || type === 'hospital') return 12;
  if (type === 'pharmacy_247' || type === 'women_shelter') return 8;
  return 4;
}

/**
 * Selects an intermediate waypoint between origin and destination ONLY from real verified places
 * (safe havens or known landmarks). Returns null when no real place qualifies (never invents lateral offsets).
 */
export function findCorridorWaypoint(
  origin: [number, number],
  dest: [number, number],
  strategy: 'safe_haven' | 'necessity',
  havensOverride?: SafeHaven[]
): [number, number] | null {
  const directDist = getDistanceMeters(origin, dest);
  const candidateHavens = havensOverride ?? getKnownSafeHavensSync(origin);

  // Micro trips under 120m do not need an intermediate waypoint
  if (directDist < 120) {
    return null;
  }

  if (strategy === 'safe_haven') {
    let bestHaven: [number, number] | null = null;
    let bestScore = -Infinity;

    for (const h of candidateHavens) {
      if (!h.coordinates) continue;
      const dOrigin = getDistanceMeters(origin, h.coordinates);
      const dDest = getDistanceMeters(h.coordinates, dest);
      const totalDetour = dOrigin + dDest;
      const ratio = totalDetour / directDist;

      if (ratio >= 1.05 && ratio <= 1.55 && dOrigin >= directDist * 0.10 && dDest >= directDist * 0.10) {
        // Rank strictly by facility type and minimal detour (never unverified trustScore)
        const score = getHavenFacilityBonus(h.type) - ratio * 15;
        if (score > bestScore) {
          bestScore = score;
          bestHaven = h.coordinates;
        }
      }
    }

    if (bestHaven) return bestHaven;

    for (const lm of PAN_INDIA_LANDMARKS) {
      const dOrigin = getDistanceMeters(origin, lm.coordinates);
      const dDest = getDistanceMeters(lm.coordinates, dest);
      const ratio = (dOrigin + dDest) / directDist;
      if (ratio >= 1.05 && ratio <= 1.45 && dOrigin >= directDist * 0.10 && dDest >= directDist * 0.10) {
        return lm.coordinates;
      }
    }

    return null;
  }

  // strategy === 'necessity' (Swift & Safe / Balanced)
  for (const lm of PAN_INDIA_LANDMARKS) {
    if (lm.category === 'it_hub' || lm.category === 'landmark') {
      const dOrigin = getDistanceMeters(origin, lm.coordinates);
      const dDest = getDistanceMeters(lm.coordinates, dest);
      const ratio = (dOrigin + dDest) / directDist;
      if (ratio >= 1.04 && ratio <= 1.40 && dOrigin >= directDist * 0.10 && dDest >= directDist * 0.10) {
        return lm.coordinates;
      }
    }
  }

  return null;
}

/**
 * Selects up to `maxCount` distinct real places (safe havens or curated landmarks) near the
 * corridor between origin and destination. Never invents lateral coordinate offsets.
 */
export function findCorridorWaypoints(
  origin: [number, number],
  dest: [number, number],
  maxCount: number = 5,
  havensOverride?: SafeHaven[]
): [number, number][] {
  const directDist = getDistanceMeters(origin, dest);
  if (directDist < 120 || maxCount <= 0) return [];

  const candidateHavens = havensOverride ?? getKnownSafeHavensSync(origin);

  const scored: Array<{ coords: [number, number]; priority: number }> = [];
  const seenCells = new Set<string>();

  const tryAdd = (coords: [number, number], basePriority: number, maxRatio: number) => {
    const dOrigin = getDistanceMeters(origin, coords);
    const dDest = getDistanceMeters(coords, dest);
    const ratio = (dOrigin + dDest) / directDist;
    if (ratio < 1.04 || ratio > maxRatio || dOrigin < directDist * 0.10 || dDest < directDist * 0.10) {
      return;
    }
    const cell = `${Math.round(coords[0] * 700)},${Math.round(coords[1] * 700)}`; // ~150 m dedup
    if (seenCells.has(cell)) return;
    seenCells.add(cell);
    scored.push({ coords, priority: basePriority - ratio * 20 });
  };

  for (const h of candidateHavens) {
    if (!h.coordinates) continue;
    // Rank strictly by facility type and minimal detour (never unverified trustScore)
    tryAdd(h.coordinates, 80 + getHavenFacilityBonus(h.type), 1.45);
  }

  for (const lm of PAN_INDIA_LANDMARKS) {
    tryAdd(lm.coordinates, 70, 1.40);
  }

  scored.sort((a, b) => b.priority - a.priority);
  return scored.slice(0, maxCount).map(item => item.coords);
}

export interface PoolCandidate {
  coordinates: [number, number][];
  distanceMeters: number;
  durationMinutes: number;
  score: number | null;
}

export interface PoolSelectionResult<T extends PoolCandidate> {
  fastest: T;
  safest: T | null;
  balanced: T;
  sameRoadReason?: string;
  noSafestReason?: string;
  rejected: Array<{ candidate: T; reason: string }>;
}

/**
 * Picks Fastest, Safest, and Balanced from a single candidate pool:
 * - Fastest = lowest durationMinutes (tie-break distanceMeters)
 * - Safest  = highest safety score within 1.3x fastest time (or null when no route has a score)
 * - Balanced = lowest (1 - w) * (time / fastestTime) + w * (1 - score / 100), where w = beta / 1.5
 */
export function selectRoutesFromPool<T extends PoolCandidate>(
  pool: T[],
  beta: number = 0.8
): PoolSelectionResult<T> {
  if (!pool || pool.length === 0) {
    throw new Error('Cannot select routes from an empty candidate pool.');
  }

  const byTime = [...pool].sort(
    (a, b) => a.durationMinutes - b.durationMinutes || a.distanceMeters - b.distanceMeters
  );
  const fastest = byTime[0];
  const fastestTime = Math.max(0.1, fastest.durationMinutes);
  const maxSafeTime = fastestTime * 1.3;

  const rejected: Array<{ candidate: T; reason: string }> = [];
  const distinctCorridors: T[] = [];
  for (const c of byTime) {
    if (!distinctCorridors.some(d => isSameCorridor(d.coordinates, c.coordinates))) {
      distinctCorridors.push(c);
    }
  }

  const scoredWithinCap: T[] = [];
  let anyScored = false;
  let hadOtherTooLong = false;

  for (const c of pool) {
    const onFastestRoad = isSameCorridor(c.coordinates, fastest.coordinates);
    if (c.durationMinutes > maxSafeTime) {
      if (!onFastestRoad) hadOtherTooLong = true;
      rejected.push({ candidate: c, reason: `too long (${c.durationMinutes} min > 1.3x fastest ${fastestTime} min)` });
      continue;
    }
    if (c.score === null || !Number.isFinite(c.score)) {
      rejected.push({ candidate: c, reason: 'no safety score available' });
      continue;
    }
    anyScored = true;
    scoredWithinCap.push(c);
  }

  let safest: T | null = null;
  let noSafestReason: string | undefined;
  if (scoredWithinCap.length > 0) {
    safest = [...scoredWithinCap].sort(
      (a, b) =>
        (b.score as number) - (a.score as number) ||
        a.durationMinutes - b.durationMinutes ||
        a.distanceMeters - b.distanceMeters
    )[0];
  } else {
    noSafestReason = anyScored
      ? 'No scored road alternative was within 1.3x of the fastest travel time, so Safest is omitted.'
      : 'Safety unknown — fewer than 50% of roads have street-lighting data, so no Safest option was picked.';
  }

  const w = Math.max(0, Math.min(1, beta / 1.5));
  let balanced: T;
  if (scoredWithinCap.length === 0 || w === 0) {
    balanced = fastest;
  } else {
    balanced = [...scoredWithinCap].sort((a, b) => {
      const costA = (1 - w) * (a.durationMinutes / fastestTime) + w * (1 - (a.score as number) / 100);
      const costB = (1 - w) * (b.durationMinutes / fastestTime) + w * (1 - (b.score as number) / 100);
      if (Math.abs(costA - costB) > 1e-6) return costA - costB;
      return a.durationMinutes - b.durationMinutes || (b.score as number) - (a.score as number);
    })[0];
  }

  let sameRoadReason: string | undefined;
  const safestMatchesFastest = !safest || isSameCorridor(safest.coordinates, fastest.coordinates);
  const balancedMatchesFastest = isSameCorridor(balanced.coordinates, fastest.coordinates);
  if (safestMatchesFastest && balancedMatchesFastest) {
    if (distinctCorridors.length <= 1) {
      sameRoadReason = 'The routing provider returned only one road between these points.';
    } else if (!anyScored) {
      sameRoadReason = 'Safety is unknown on these roads (under 50% lighting data), so no Safest route is rated; distinct corridors remain listed unranked.';
    } else if (hadOtherTooLong && scoredWithinCap.every(c => isSameCorridor(c.coordinates, fastest.coordinates))) {
      sameRoadReason = 'Other road alternatives were too long (over 1.3x fastest time).';
    } else {
      sameRoadReason = 'Other road alternatives did not score higher on safety factors.';
    }
  }

  return { fastest, safest, balanced, sameRoadReason, noSafestReason, rejected };
}

/**
 * Validates a waypoint-routed candidate against a direct baseline:
 * (a) total distance <= 1.30x direct distance
 * (b) no U-turn: heading reversal > 150 degrees within 60 m of path
 * (c) no repeated stretch: same 30 m spatial cell visited more than twice
 */
export function validateWaypointRoute(
  candidate: { coordinates: [number, number][]; distanceMeters: number },
  direct?: { distanceMeters: number } | null
): boolean {
  if (!candidate.coordinates || candidate.coordinates.length < 2) return false;

  // (a) Distance cap
  if (direct && direct.distanceMeters > 0 && candidate.distanceMeters > direct.distanceMeters * 1.30) {
    return false;
  }

  // (b) No U-turn (>150 deg heading change within 60 m of path)
  const segments: Array<{ bearing: number; len: number }> = [];
  for (let i = 0; i < candidate.coordinates.length - 1; i++) {
    const len = getDistanceMeters(candidate.coordinates[i], candidate.coordinates[i + 1]);
    if (len >= 5) {
      segments.push({
        bearing: calculateBearing(candidate.coordinates[i], candidate.coordinates[i + 1]),
        len
      });
    }
  }

  for (let i = 0; i < segments.length; i++) {
    let cumDist = 0;
    for (let j = i + 1; j < segments.length; j++) {
      cumDist += segments[j - 1].len;
      if (cumDist > 60) break;
      const diff = Math.abs(((segments[j].bearing - segments[i].bearing + 540) % 360) - 180);
      if (diff > 150) {
        return false;
      }
    }
  }

  // (c) After resampling every 5 m, reject if > 50 m of corridor is travelled twice (within 10 m, either direction)
  const STEP_M = 5;
  const resampled = resamplePolylineMeters(candidate.coordinates, STEP_M);
  const MIN_ARC_GAP_SAMPLES = 4; // skip 20 m along the path around corners/tips
  let matchedSamples = 0;

  for (let i = 0; i < resampled.length; i++) {
    const pt = resampled[i];
    let matched = false;
    for (let j = 0; j < resampled.length - 1; j++) {
      if (Math.abs(j - i) < MIN_ARC_GAP_SAMPLES && Math.abs(j + 1 - i) < MIN_ARC_GAP_SAMPLES) {
        continue;
      }
      if (distanceToPolylineMeters(pt, [resampled[j], resampled[j + 1]]) <= 10) {
        matched = true;
        break;
      }
    }
    if (matched) matchedSamples++;
  }

  // Both passes along a repeated stretch match each other, so matchedSamples * STEP_M / 2 is the doubled length.
  const repeatedCorridorMeters = (matchedSamples * STEP_M) / 2;
  if (repeatedCorridorMeters > 50) {
    return false;
  }

  // (d) Reject circular/square/lollipop loops: any revisit within 25 m after >= 80 m of arc length
  const loopResampled = resamplePolylineMeters(candidate.coordinates, 10);
  const MIN_LOOP_ARC_GAP = 8; // 8 * 10 m = 80 m along path
  for (let i = 0; i < loopResampled.length; i++) {
    for (let j = i + MIN_LOOP_ARC_GAP; j < loopResampled.length; j++) {
      if (getDistanceMeters(loopResampled[i], loopResampled[j]) <= 25) {
        return false;
      }
    }
  }

  return true;
}

/**
 * Accurate local-projection distance (meters) between two [lat, lng] coordinates.
 */
function segmentLengthMeters(a: [number, number], b: [number, number]): number {
  const midLatRad = (((a[0] + b[0]) / 2) * Math.PI) / 180;
  const dy = (b[0] - a[0]) * 111320;
  const dx = (b[1] - a[1]) * 111320 * Math.cos(midLatRad);
  return Math.sqrt(dx * dx + dy * dy);
}

/**
 * Resamples a polyline uniformly every `intervalMeters` along its arc length,
 * always keeping the start and end points.
 */
export function resamplePolylineMeters(
  coords: [number, number][],
  intervalMeters: number = 15
): [number, number][] {
  if (!coords || coords.length === 0) return [];
  if (coords.length === 1 || intervalMeters <= 0) return coords.map(c => [c[0], c[1]]);

  const out: [number, number][] = [[coords[0][0], coords[0][1]]];
  let cumDist = 0;
  let nextSampleAt = intervalMeters;

  for (let i = 0; i < coords.length - 1; i++) {
    const a = coords[i];
    const b = coords[i + 1];
    const segLen = segmentLengthMeters(a, b);
    if (segLen <= 1e-6) continue;

    while (cumDist + segLen >= nextSampleAt) {
      const t = (nextSampleAt - cumDist) / segLen;
      out.push([
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t
      ]);
      nextSampleAt += intervalMeters;
    }
    cumDist += segLen;
  }

  const last = coords[coords.length - 1];
  const prev = out[out.length - 1];
  if (segmentLengthMeters(prev, last) > 0.5) {
    out.push([last[0], last[1]]);
  }
  return out;
}

/**
 * Exact distance (meters) from a point to the nearest SEGMENT of a polyline (local equirectangular
 * projection; accurate to well under 1% at city scale).
 */
export function distanceToPolylineMeters(pt: [number, number], line: [number, number][]): number {
  if (!line || line.length === 0) return Infinity;
  const latRad = (pt[0] * Math.PI) / 180;
  const mPerDegLat = 111320;
  const mPerDegLon = 111320 * Math.cos(latRad);
  if (line.length === 1) {
    const dx = (line[0][1] - pt[1]) * mPerDegLon;
    const dy = (line[0][0] - pt[0]) * mPerDegLat;
    return Math.sqrt(dx * dx + dy * dy);
  }
  let best = Infinity;
  for (let i = 0; i < line.length - 1; i++) {
    const ax = (line[i][1] - pt[1]) * mPerDegLon;
    const ay = (line[i][0] - pt[0]) * mPerDegLat;
    const bx = (line[i + 1][1] - pt[1]) * mPerDegLon;
    const by = (line[i + 1][0] - pt[0]) * mPerDegLat;
    const sx = bx - ax;
    const sy = by - ay;
    const lenSq = sx * sx + sy * sy;
    const t = lenSq === 0 ? 0 : Math.max(0, Math.min(1, -(ax * sx + ay * sy) / lenSq));
    const cx = ax + t * sx;
    const cy = ay + t * sy;
    const d = Math.sqrt(cx * cx + cy * cy);
    if (d < best) {
      best = d;
      if (best < 1) return best;
    }
  }
  return best;
}

function fractionWithinMeters(samples: [number, number][], targetLine: [number, number][], maxMeters: number): number {
  if (samples.length === 0) return 0;
  let inside = 0;
  for (const pt of samples) {
    if (distanceToPolylineMeters(pt, targetLine) <= maxMeters) inside++;
  }
  return inside / samples.length;
}

/**
 * Shared corridor comparison: resamples both lines every 15 m and checks point-to-segment
 * distance <= 20 m across >= 95% of length in BOTH directions.
 */
export function isSameCorridor(
  coordsA: [number, number][],
  coordsB: [number, number][]
): boolean {
  if (!coordsA || !coordsB || coordsA.length === 0 || coordsB.length === 0) return false;
  const resA = resamplePolylineMeters(coordsA, 15);
  const resB = resamplePolylineMeters(coordsB, 15);
  return fractionWithinMeters(resA, coordsB, 20) >= 0.95 &&
    fractionWithinMeters(resB, coordsA, 20) >= 0.95;
}

/**
 * Counts distinct physical corridors among candidate geometries using isSameCorridor.
 */
export function countDistinctCorridors(candidates: Array<{ coordinates: [number, number][] }>): number {
  const unique: Array<{ coordinates: [number, number][] }> = [];
  for (const cand of candidates) {
    if (!cand.coordinates || cand.coordinates.length < 2) continue;
    const matchesExisting = unique.some(u => isSameCorridor(cand.coordinates, u.coordinates));
    if (!matchesExisting) {
      unique.push(cand);
    }
  }
  return unique.length;
}

/**
 * Inverse of the single shared corridor comparator so all callers agree on corridor equality.
 */
export function areRouteCoordinatesDistinct(
  coordsA: [number, number][],
  coordsB: [number, number][],
  _minDeviationMeters?: number
): boolean {
  if (!coordsA || !coordsB || coordsA.length === 0 || coordsB.length === 0) return false;
  return !isSameCorridor(coordsA, coordsB);
}

/**
 * Accurately analyzes where two routes diverge and converge, and generates human-readable reasoning
 */
export function analyzeRouteDivergence(
  coordsA: [number, number][],
  coordsB: [number, number][],
  minDeviationThresholdMeters: number = 35
): RouteDivergenceAnalysis {
  if (!coordsA || !coordsB || coordsA.length === 0 || coordsB.length === 0) {
    return { isIdentical: true, sameRouteReason: 'Insufficient route geometry for divergence comparison.' };
  }

  if (isSameCorridor(coordsA, coordsB)) {
    return {
      isIdentical: true,
      sameRouteReason: 'The routing provider returned only one practical road path between these points, so the Safe and Fastest options follow the same roads.'
    };
  }

  let divergenceIdx = -1;
  let convergenceIdx = -1;
  let maxDev = 0;

  for (let i = 0; i < coordsA.length; i++) {
    const minD = distanceToPolylineMeters(coordsA[i], coordsB);

    if (minD > maxDev) maxDev = minD;

    if (minD >= minDeviationThresholdMeters && divergenceIdx === -1) {
      divergenceIdx = i;
    }
  }

  if (divergenceIdx === -1 || maxDev < minDeviationThresholdMeters) {
    // Routes differ on >5% of length at 20..35m scale; summarize full differing stretch
    divergenceIdx = 0;
  }

  for (let i = divergenceIdx; i < coordsA.length; i++) {
    const minD = distanceToPolylineMeters(coordsA[i], coordsB);

    if (minD <= 25 && i > divergenceIdx + 2) {
      convergenceIdx = i;
      break;
    }
  }

  if (convergenceIdx === -1) convergenceIdx = coordsA.length - 1;

  let divergentDist = 0;
  for (let i = divergenceIdx; i < convergenceIdx; i++) {
    divergentDist += getDistanceMeters(coordsA[i], coordsA[i + 1]);
  }

  const roundedDist = Math.round(divergentDist);
  const divPoint = coordsA[divergenceIdx];
  const convPoint = coordsA[convergenceIdx];

  return {
    isIdentical: false,
    divergencePoint: divPoint,
    convergencePoint: convPoint,
    divergentDistanceMeters: roundedDist,
    divergenceSummary: `Takes a different road for ${roundedDist >= 1000 ? (roundedDist / 1000).toFixed(1) + ' km' : roundedDist + ' m'} before rejoining.`
  };
}

export interface OsrmRouteResult {
  coordinates: [number, number][];
  distanceMeters: number;
  durationMinutes: number;
  maneuvers?: RouteManeuver[];
  source?: 'osrm' | 'mappls' | 'valhalla';
}

/**
 * Parses raw OSRM turn maneuvers into structured RouteManeuver objects
 */
export function parseOsrmSteps(route: any): RouteManeuver[] {
  if (!route.legs || !Array.isArray(route.legs) || route.legs.length === 0) {
    return [];
  }

  const maneuvers: RouteManeuver[] = [];
  const totalLegs = route.legs.length;

  for (let legIdx = 0; legIdx < totalLegs; legIdx++) {
    const leg = route.legs[legIdx];
    const steps: any[] = Array.isArray(leg?.steps) ? leg.steps : [];
    const isFinalLeg = legIdx === totalLegs - 1;

    for (const step of steps) {
      const loc = step.maneuver?.location;
      const coords: [number, number] = loc ? [Number(loc[1].toFixed(5)), Number(loc[0].toFixed(5))] : [0, 0];
      const rawType = step.maneuver?.type || 'turn';
      const modifier = step.maneuver?.modifier;
      const roadName = step.name || 'Connecting Road';
      const stepDist = Math.round(step.distance || 0);

      // Suppress intermediate waypoint arrive/depart artifacts between legs
      if (rawType === 'arrive' && !isFinalLeg) {
        continue;
      }
      if (rawType === 'depart' && legIdx > 0 && stepDist === 0) {
        continue;
      }

      const mType = rawType === 'depart' && legIdx > 0 ? 'continue' : rawType;

      let instruction = '';
      if (mType === 'depart') {
        instruction = `Head out on ${roadName}`;
      } else if (mType === 'arrive') {
        instruction = `Arrive at destination corridor`;
      } else if (mType === 'turn' || mType === 'fork' || mType === 'end of road') {
        const dir = modifier ? modifier.replace('_', ' ') : 'ahead';
        instruction = `Turn ${dir} onto ${roadName}`;
      } else if (mType === 'roundabout' || mType === 'rotary') {
        instruction = `At the roundabout, take exit onto ${roadName}`;
      } else if (mType === 'merge') {
        instruction = `Merge onto ${roadName}`;
      } else if (mType === 'on ramp' || mType === 'off ramp') {
        instruction = `Take the ramp onto ${roadName}`;
      } else {
        instruction = `Continue onto ${roadName}`;
      }

      maneuvers.push({
        id: `osrm_m_${maneuvers.length}_${legIdx}`,
        type: mType === 'depart' ? 'depart' : mType === 'arrive' ? 'arrive' : 'turn',
        modifier: modifier as any,
        instruction,
        roadName,
        coordinates: coords,
        distanceMeters: stepDist,
        durationSeconds: Math.round(step.duration || 0),
        safetyScore: 0, // not scored per turn by the online engines
        lightingLux: 0, // no street-level light measurement exists
        isRecommended: true
      });
    }
  }

  return maneuvers;
}

const MAX_OSRM_CACHE_ENTRIES = 64;
const OSRM_CACHE_TTL_MS = 5 * 60 * 1000;
const OSRM_ROUTE_CACHE = new BoundedTtlCache<string, OsrmRouteResult[]>(MAX_OSRM_CACHE_ENTRIES, OSRM_CACHE_TTL_MS);
const OSRM_IN_FLIGHT = new Map<string, Promise<OsrmRouteResult[]>>();
let osrmBackoffUntil = 0;
let osrmBackoffMs = 5000;

export function clearOsrmRouteCache(): void {
  OSRM_ROUTE_CACHE.clear();
  OSRM_IN_FLIGHT.clear();
  osrmBackoffUntil = 0;
  osrmBackoffMs = 5000;
}

export function getOsrmRouteCacheSizeForTests(): number {
  return OSRM_ROUTE_CACHE.size;
}

/**
 * Multi-mirror OSRM road route fetcher with caching, in-flight deduplication, and 429 backoff.
 */
export async function fetchOsrmRoutes(
  waypoints: [number, number][],
  mode: string = 'driving',
  alternatives: boolean = true,
  signal?: AbortSignal
): Promise<OsrmRouteResult[]> {
  if (signal?.aborted) {
    const err = new Error('The operation was aborted.');
    err.name = 'AbortError';
    throw err;
  }
  const coordString = waypoints.map(w => `${w[1].toFixed(5)},${w[0].toFixed(5)}`).join(';');
  const cacheKey = `${mode}|${alternatives ? 'alt' : 'one'}|${coordString}`;
  const now = Date.now();

  const cached = OSRM_ROUTE_CACHE.get(cacheKey);
  if (cached) {
    return cached;
  }

  const inflight = OSRM_IN_FLIGHT.get(cacheKey);
  if (inflight) return inflight;

  if (now < osrmBackoffUntil) return [];

  const promise = (async (): Promise<OsrmRouteResult[]> => {
    const osmDeProfile = mode === 'foot'
      ? 'routed-foot/route/v1/foot'
      : mode === 'bike'
      ? 'routed-bike/route/v1/bicycle'
      : 'routed-car/route/v1/driving';
    const url1 = `https://routing.openstreetmap.de/${osmDeProfile}/${coordString}?overview=full&geometries=geojson&alternatives=${alternatives ? '3' : 'false'}&steps=true`;

    // Public router.project-osrm.org serves driving only; never route foot or bike on driving.
    // Foot and bike must use routing.openstreetmap.de only, failing over to labelled offline estimate if unavailable.
    const url2 = `https://router.project-osrm.org/route/v1/driving/${coordString}?overview=full&geometries=geojson&alternatives=${alternatives ? '3' : 'false'}&steps=true`;
    const candidateUrls = mode === 'driving' ? [url1, url2] : [url1];

    for (const url of candidateUrls) {
      if (signal?.aborted) break;
      try {
        const controller = new AbortController();
        const onExtAbort = () => controller.abort();
        signal?.addEventListener('abort', onExtAbort, { once: true });
        const timeoutId = setTimeout(() => controller.abort(), 4500);

        const response = await fetch(url, {
          signal: controller.signal,
          headers: { 'Accept': 'application/json' }
        });
        clearTimeout(timeoutId);
        signal?.removeEventListener('abort', onExtAbort);

        if (response.status === 429) {
          osrmBackoffUntil = Date.now() + osrmBackoffMs;
          osrmBackoffMs = Math.min(60000, osrmBackoffMs * 2);
          return [];
        }
        if (!response.ok) continue;
        const data = await response.json();
        if (!data.routes || !Array.isArray(data.routes) || data.routes.length === 0) continue;

        osrmBackoffMs = 5000;
        const parsed: OsrmRouteResult[] = data.routes.map((r: any) => ({
          coordinates: r.geometry.coordinates.map((c: [number, number]) => [
            Number(c[1].toFixed(5)),
            Number(c[0].toFixed(5))
          ]) as [number, number][],
          distanceMeters: Math.round(r.distance),
          durationMinutes: Math.max(1, Math.round(r.duration / 60)),
          maneuvers: parseOsrmSteps(r),
          source: 'osrm'
        }));
        OSRM_ROUTE_CACHE.set(cacheKey, parsed);
        return parsed;
      } catch {
        continue;
      }
    }
    return [];
  })();

  OSRM_IN_FLIGHT.set(cacheKey, promise);
  try {
    return await promise;
  } finally {
    OSRM_IN_FLIGHT.delete(cacheKey);
  }
}

/**
 * NOT IMPLEMENTED, returns input unchanged (no longer called by routing engines).
 */
export async function snapToNearestRoad(
  coords: [number, number],
  _mode: string = 'driving'
): Promise<[number, number]> {
  return coords;
}

const MAX_REALISTIC_CITY_SPEED_KMH: Record<TravelProfile, number> = {
  pedestrian: 6.0,
  two_wheeler: 48,
  four_wheeler: 45,
};

/**
 * Prevents fantasy free-flow ETAs from upstream routers (e.g. OSRM returning 13 min / 59 km/h
 * for a 12.8 km Pune city drive). Keeps the provider's raw duration whenever it is already
 * realistic or slower (e.g. steep ghats, rural tracks, heavy congestion).
 */
export function normalizeProviderDurationMinutes(
  distanceMeters: number,
  rawMinutes: number,
  profile: TravelProfile
): number {
  const safeRaw = Number.isFinite(rawMinutes) && rawMinutes > 0 ? rawMinutes : 1;
  if (!Number.isFinite(distanceMeters) || distanceMeters <= 0) {
    return Math.max(1, Math.round(safeRaw));
  }
  const maxSpeedKmh = MAX_REALISTIC_CITY_SPEED_KMH[profile] ?? 26;
  const floorMinutes = ((distanceMeters / 1000) / maxSpeedKmh) * 60;
  return Math.max(1, Math.round(Math.max(safeRaw, floorMinutes)));
}

/**
 * When two physically distinct corridors share the exact same default "via A & B" label
 * (common when they start on the same arterial road), picks the longest unique road name
 * from maneuvers so users can immediately tell the two routes apart.
 */
export function disambiguateRouteLabel(
  candidateName: string,
  candidateManeuvers: RouteManeuver[] | undefined,
  takenNames: Set<string>,
  referenceManeuvers: RouteManeuver[] | undefined
): string {
  const norm = (s: string) => s.trim().toLowerCase();
  if (!takenNames.has(norm(candidateName))) return candidateName;

  const refRoads = new Set(
    (referenceManeuvers || [])
      .map(m => norm(m.roadName || ''))
      .filter(Boolean)
  );
  const ignored = new Set(['', 'unnamed road', 'unnamed', 'road', 'destination', 'origin']);
  const distByRoad = new Map<string, { label: string; dist: number }>();
  for (const m of candidateManeuvers || []) {
    const raw = (m.roadName || '').trim();
    const key = norm(raw);
    if (!key || ignored.has(key) || refRoads.has(key)) continue;
    const prev = distByRoad.get(key);
    distByRoad.set(key, { label: raw, dist: (prev?.dist ?? 0) + (m.distanceMeters || 0) });
  }
  const best = [...distByRoad.values()].sort((a, b) => b.dist - a.dist)[0];
  if (best) {
    const label = `via ${best.label}`;
    if (!takenNames.has(norm(label))) return label;
  }
  return `${candidateName} (alt corridor)`;
}
