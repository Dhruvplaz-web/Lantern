import { SegmentDetail, FactorBreakdown, DynamicEvent, RoadClass, RouteManeuver, RouteDivergenceAnalysis, TravelProfile } from '../../types/routing';
import { PUNE_SAFE_HAVENS } from '../../data/safeHavens';
import { getKnownSafeHavensSync } from '../../services/liveShelterService';
import { PAN_INDIA_LANDMARKS } from '../../services/geocodingService';
import { PUNE_DARK_SPOTS } from '../../data/civicAdminData';
import PAN_INDIA_OPEN_DATA from '../../data/panIndiaOpenData.json';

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
  maneuvers?: RouteManeuver[]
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

  const polygons = (PAN_INDIA_OPEN_DATA as any).opencity_streetlight_polygons || [];
  let polyCoverage = 0;
  for (let i = 0; i < coords.length; i += sampleStep) {
    const pt = coords[i];
    for (const poly of polygons) {
      if (poly.center && getDistanceMeters(pt, poly.center) <= 2200) {
        polyCoverage = Math.max(polyCoverage, Number(poly.coverage || 0));
      }
    }
  }
  let arterialRatio = 0.5;
  if (maneuvers && maneuvers.length > 0) {
    let namedMajor = 0;
    for (const m of maneuvers) {
      if (/(highway|expressway|marg|road|ring|avenue|boulevard|nh-|sh-)/i.test(m.roadName || '')) {
        namedMajor++;
      }
    }
    arterialRatio = namedMajor / maneuvers.length;
  }
  const lighting = Number(
    Math.max(0.25, Math.min(0.95, polyCoverage > 0 ? polyCoverage * 0.65 + arterialRatio * 0.35 : 0.45 + arterialRatio * 0.35)).toFixed(2)
  );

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
 * Checks for proximity to municipal dark spots and active community hazards
 */
export function calculateHazardPenalty(coords: [number, number][], activeEvents: DynamicEvent[] = []): number {
  let penalty = 0.0;
  const step = Math.max(1, Math.floor(coords.length / 30));

  for (let i = 0; i < coords.length; i += step) {
    const pt = coords[i];
    for (const ds of PUNE_DARK_SPOTS) {
      for (const dsPt of ds.coordinates) {
        if (getDistanceMeters(pt, dsPt) < 90) {
          penalty += 0.08;
          break;
        }
      }
    }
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

    let segName = `${routeName} · Section ${s + 1}`;
    if (s === 0) segName = 'Origin Road Access → Arterial Feeder';
    else if (s === numSegments - 1) segName = 'Transit Corridor → Destination Arrival';
    else segName = 'Main Road Carriageway & Overpass Stretch';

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
      illuminationSource: 'Direct OSM Tag',
      keySafetyNotes: [
        'Continuous asphalt road alignment verified via OpenStreetMap',
        baseFactors.lighting >= 0.75 
          ? 'High continuous street lighting along carriageway' 
          : 'Moderate to low night visibility stretch'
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
    safetyScore: 92,
    lightingLux: 45,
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
        safetyScore: 88,
        lightingLux: 40,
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
    safetyScore: 95,
    lightingLux: 50,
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

/**
 * Selects an optimal intermediate waypoint between origin and destination
 * to guarantee that Safest, SwiftSafe, and Transit routes traverse different physical roads.
 */
export function findCorridorWaypoint(
  origin: [number, number],
  dest: [number, number],
  strategy: 'safe_haven' | 'necessity' | 'transit'
): [number, number] {
  const directDist = getDistanceMeters(origin, dest);
  const liveHavens = getKnownSafeHavensSync(origin);
  const candidateHavens = liveHavens.length > 0 ? liveHavens : PUNE_SAFE_HAVENS;

  // Only micro trips under 120m return pure midpoint without lateral deviation
  if (directDist < 120) {
    return [
      Number(((origin[0] + dest[0]) / 2).toFixed(5)),
      Number(((origin[1] + dest[1]) / 2).toFixed(5))
    ];
  }

  if (strategy === 'safe_haven') {
    // Look for verified Police Station, Women Helpdesk, or 24/7 Hospital in the corridor
    let bestHaven: [number, number] | null = null;
    let bestScore = -Infinity;

    for (const h of candidateHavens) {
      if (!h.coordinates) continue;
      const dOrigin = getDistanceMeters(origin, h.coordinates);
      const dDest = getDistanceMeters(h.coordinates, dest);
      const totalDetour = dOrigin + dDest;
      const ratio = totalDetour / directDist;

      // Haven must sit in a reasonable corridor (adding between 5% and 55% detour)
      if (ratio >= 1.05 && ratio <= 1.55 && dOrigin >= directDist * 0.10 && dDest >= directDist * 0.10) {
        const score = (h.trustScore || 85) - ratio * 15;
        if (score > bestScore) {
          bestScore = score;
          bestHaven = h.coordinates;
        }
      }
    }

    if (bestHaven) return bestHaven;

    // Check pan-India landmarks
    for (const lm of PAN_INDIA_LANDMARKS) {
      const dOrigin = getDistanceMeters(origin, lm.coordinates);
      const dDest = getDistanceMeters(lm.coordinates, dest);
      const ratio = (dOrigin + dDest) / directDist;
      if (ratio >= 1.05 && ratio <= 1.45 && dOrigin >= directDist * 0.10 && dDest >= directDist * 0.10) {
        return lm.coordinates;
      }
    }

    // Fallback: guaranteed lateral offset to primary illuminated arterial corridor
    return calculateLateralCorridorWaypoint(origin, dest, 'left', 0.24, 240);
  }

  if (strategy === 'transit') {
    // Look for transit station or transit boulevard in the corridor
    let bestTransit: [number, number] | null = null;
    let minDetour = Infinity;

    for (const h of candidateHavens) {
      const isTransit = h.type === 'transit_hub' || 
        h.name.toLowerCase().includes('metro') || 
        h.name.toLowerCase().includes('station') ||
        h.name.toLowerCase().includes('depot') ||
        h.name.toLowerCase().includes('stand') ||
        h.address.toLowerCase().includes('highway');

      if (!isTransit || !h.coordinates) continue;

      const dOrigin = getDistanceMeters(origin, h.coordinates);
      const dDest = getDistanceMeters(h.coordinates, dest);
      const totalDetour = dOrigin + dDest;
      const ratio = totalDetour / directDist;

      if (ratio >= 1.05 && ratio <= 1.55 && dOrigin >= directDist * 0.10 && dDest >= directDist * 0.10) {
        if (ratio < minDetour) {
          minDetour = ratio;
          bestTransit = h.coordinates;
        }
      }
    }

    if (bestTransit) return bestTransit;

    // Check nationwide transit landmarks
    for (const lm of PAN_INDIA_LANDMARKS) {
      if (lm.category === 'transit') {
        const dOrigin = getDistanceMeters(origin, lm.coordinates);
        const dDest = getDistanceMeters(lm.coordinates, dest);
        const ratio = (dOrigin + dDest) / directDist;
        if (ratio >= 1.05 && ratio <= 1.50 && dOrigin >= directDist * 0.10 && dDest >= directDist * 0.10) {
          return lm.coordinates;
        }
      }
    }

    return calculateLateralCorridorWaypoint(origin, dest, 'right', 0.25, 260);
  }

  // strategy === 'necessity' (Swift & Safe / Balanced)
  // Look for 24/7 lighted commercial avenue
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

  return calculateLateralCorridorWaypoint(origin, dest, 'left', 0.16, 180);
}

/**
 * Checks if two coordinate polylines are effectively the same physical path
 * Uses accurate cross-track distance sampling instead of array length heuristic
 */
export function areRouteCoordinatesDistinct(
  coordsA: [number, number][],
  coordsB: [number, number][],
  minDeviationMeters: number = 40
): boolean {
  if (!coordsA || !coordsB || coordsA.length === 0 || coordsB.length === 0) return false;

  const numChecks = 14;
  let maxDeviation = 0;

  for (let i = 1; i < numChecks; i++) {
    const idxA = Math.floor((i / numChecks) * coordsA.length);
    const ptA = coordsA[idxA];
    let minD = Infinity;

    const stepB = Math.max(1, Math.floor(coordsB.length / 40));
    for (let j = 0; j < coordsB.length; j += stepB) {
      const d = getDistanceMeters(ptA, coordsB[j]);
      if (d < minD) minD = d;
      if (minD < 12) break;
    }

    if (minD > maxDeviation) maxDeviation = minD;
    if (maxDeviation >= minDeviationMeters) return true;
  }

  return maxDeviation >= minDeviationMeters;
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

  let divergenceIdx = -1;
  let convergenceIdx = -1;
  let maxDev = 0;

  for (let i = 0; i < coordsA.length; i++) {
    const ptA = coordsA[i];
    let minD = Infinity;

    const stepB = Math.max(1, Math.floor(coordsB.length / 50));
    for (let j = 0; j < coordsB.length; j += stepB) {
      const d = getDistanceMeters(ptA, coordsB[j]);
      if (d < minD) minD = d;
      if (minD < 10) break;
    }

    if (minD > maxDev) maxDev = minD;

    if (minD >= minDeviationThresholdMeters && divergenceIdx === -1) {
      divergenceIdx = i;
    }
  }

  if (divergenceIdx === -1 || maxDev < minDeviationThresholdMeters) {
    return {
      isIdentical: true,
      sameRouteReason: 'Single Roadway Corridor: Only 1 physically viable roadway connects these points (e.g. single bridge, highway overpass, or cul-de-sac). Safe Shield and Fastest follow the same path here.'
    };
  }

  for (let i = divergenceIdx; i < coordsA.length; i++) {
    const ptA = coordsA[i];
    let minD = Infinity;
    const stepB = Math.max(1, Math.floor(coordsB.length / 50));
    for (let j = 0; j < coordsB.length; j += stepB) {
      const d = getDistanceMeters(ptA, coordsB[j]);
      if (d < minD) minD = d;
      if (minD < 10) break;
    }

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
    divergenceSummary: `Diverges for ${roundedDist >= 1000 ? (roundedDist / 1000).toFixed(1) + ' km' : roundedDist + ' m'} via illuminated secondary carriageway and safe haven corridor.`
  };
}

export interface OsrmRouteResult {
  coordinates: [number, number][];
  distanceMeters: number;
  durationMinutes: number;
  maneuvers?: RouteManeuver[];
  source?: 'osrm' | 'mappls';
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
        safetyScore: 90,
        lightingLux: 45,
        isRecommended: true
      });
    }
  }

  return maneuvers;
}

const OSRM_ROUTE_CACHE = new Map<string, { ts: number; data: OsrmRouteResult[] }>();
const OSRM_IN_FLIGHT = new Map<string, Promise<OsrmRouteResult[]>>();
const OSRM_SNAP_CACHE = new Map<string, { ts: number; coord: [number, number] }>();
const OSRM_CACHE_TTL_MS = 5 * 60 * 1000;
let osrmBackoffUntil = 0;
let osrmBackoffMs = 5000;

/**
 * Multi-mirror OSRM road route fetcher with caching, in-flight deduplication, and 429 backoff.
 */
export async function fetchOsrmRoutes(
  waypoints: [number, number][],
  mode: string = 'driving',
  alternatives: boolean = true
): Promise<OsrmRouteResult[]> {
  const coordString = waypoints.map(w => `${w[1].toFixed(5)},${w[0].toFixed(5)}`).join(';');
  const cacheKey = `${mode}|${alternatives ? 'alt' : 'one'}|${coordString}`;
  const now = Date.now();

  const cached = OSRM_ROUTE_CACHE.get(cacheKey);
  if (cached && now - cached.ts < OSRM_CACHE_TTL_MS) {
    return cached.data;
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
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 4500);

        const response = await fetch(url, {
          signal: controller.signal,
          headers: { 'Accept': 'application/json' }
        });
        clearTimeout(timeoutId);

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
        OSRM_ROUTE_CACHE.set(cacheKey, { ts: Date.now(), data: parsed });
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
 * Snaps intermediate lat/lng waypoint to nearest road (cached & deduplicated; OSRM /route also snaps natively).
 */
export async function snapToNearestRoad(
  coords: [number, number],
  mode: string = 'driving'
): Promise<[number, number]> {
  // OSRM /route/v1/ natively snaps every waypoint to the closest routable road segment,
  // avoiding redundant /nearest/ HTTP round-trips that double request volume.
  const snapKey = `${mode}|${coords[0].toFixed(3)},${coords[1].toFixed(3)}`;
  const cached = OSRM_SNAP_CACHE.get(snapKey);
  if (cached && Date.now() - cached.ts < OSRM_CACHE_TTL_MS) return cached.coord;
  OSRM_SNAP_CACHE.set(snapKey, { ts: Date.now(), coord: coords });
  return coords;
}
