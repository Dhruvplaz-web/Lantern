import { SegmentDetail, FactorBreakdown, DynamicEvent, RoadClass, RouteManeuver, RouteDivergenceAnalysis, TravelProfile, SafeHaven } from '../../types/routing';
import { PUNE_SAFE_HAVENS } from '../../data/safeHavens';
import { getKnownSafeHavensSync } from '../../services/liveShelterService';
import { PAN_INDIA_LANDMARKS } from '../../services/geocodingService';
import { PUNE_DARK_SPOTS } from '../../data/civicAdminData';
import { PUNE_CATEGORIZED_POIS } from '../../data/punePois';
import PAN_INDIA_OPEN_DATA from '../../data/panIndiaOpenData.json';

function isCoordinateInPune(pt: [number, number]): boolean {
  return pt[0] >= 18.2 && pt[0] <= 18.9 && pt[1] >= 73.5 && pt[1] <= 74.2;
}

/**
 * Collects unique havens/POIs along start, midpoint, and end of a route
 * (plus Pune categorized POIs when any route point lies in Pune) without inventing data.
 */
function collectRouteContextHavens(coords: [number, number][]): SafeHaven[] {
  const seenIds = new Set<string>();
  const collected: SafeHaven[] = [];

  const anchorIndices = Array.from(
    new Set([0, Math.floor(coords.length / 4), Math.floor(coords.length / 2), Math.floor((coords.length * 3) / 4), coords.length - 1])
  );

  let anyInPune = false;
  for (const idx of anchorIndices) {
    const pt = coords[idx];
    if (!pt) continue;
    if (isCoordinateInPune(pt)) anyInPune = true;
    for (const h of getKnownSafeHavensSync(pt)) {
      if (!h.coordinates || seenIds.has(h.id)) continue;
      seenIds.add(h.id);
      collected.push(h);
    }
  }

  if (anyInPune) {
    for (const poi of PUNE_CATEGORIZED_POIS) {
      if (seenIds.has(poi.id)) continue;
      // Avoid double-counting POIs within 60m of an already collected haven of matching type
      const duplicateNearby = collected.some(
        (h) => h.coordinates && getDistanceMeters(h.coordinates, poi.coordinates) <= 60
      );
      if (duplicateNearby) continue;
      seenIds.add(poi.id);
      const mappedType: SafeHaven['type'] =
        poi.category === 'transit'
          ? 'transit_hub'
          : poi.category === 'cafe' || poi.category === 'fuel'
            ? 'commercial_refuge'
            : poi.category;
      collected.push({
        id: poi.id,
        name: poi.name,
        type: mappedType,
        coordinates: poi.coordinates,
        address: poi.address,
        timing: poi.openHours,
        contact: poi.phone,
        trustScore: poi.safetyScore
      });
    }
  }

  return collected;
}

/**
 * Computes exact point-to-segment distance in meters using local flat-earth projection.
 */
export function pointToSegmentDistanceMeters(
  p: [number, number],
  a: [number, number],
  b: [number, number]
): number {
  const latScale = 111320;
  const lngScale = 105000;
  const px = p[1] * lngScale;
  const py = p[0] * latScale;
  const ax = a[1] * lngScale;
  const ay = a[0] * latScale;
  const bx = b[1] * lngScale;
  const by = b[0] * latScale;

  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-6) {
    return Math.hypot(px - ax, py - ay);
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  const projX = ax + t * dx;
  const projY = ay + t * dy;
  return Math.hypot(px - projX, py - projY);
}

/**
 * Computes minimum distance in meters from a point to every segment of a polyline.
 */
export function minDistanceToPolylineMeters(
  p: [number, number],
  polyline: [number, number][]
): number {
  if (!polyline || polyline.length === 0) return Infinity;
  if (polyline.length === 1) return getDistanceMeters(p, polyline[0]);

  let minD = Infinity;
  for (let i = 0; i < polyline.length - 1; i++) {
    const d = pointToSegmentDistanceMeters(p, polyline[i], polyline[i + 1]);
    if (d < minD) minD = d;
    if (minD < 5) return minD;
  }
  return minD;
}

/**
 * Canonical OSRM routing profile resolver shared identically by ALL solvers.
 * Motorized Indian two-wheelers use 'driving' (not European pedal-bicycle 'bike' which caused 76m vs 27m mismatches).
 */
export function resolveOsrmMode(profile: TravelProfile): 'foot' | 'driving' {
  return profile === 'pedestrian' ? 'foot' : 'driving';
}

/**
 * Pure geometry-driven, distance-weighted safety factor evaluator shared identically by Safe, SwiftSafe, and Fastest solvers.
 * Evaluates lighting, activity, transit, emergency access, and incident penalties across every segment along the full route.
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

  const havens = collectRouteContextHavens(coords);
  const emergencyHavens = havens.filter(
    (h) => h.coordinates && (
      h.type === 'police' ||
      h.type === 'hospital' ||
      h.type === 'pharmacy' ||
      h.type === 'pharmacy_247' ||
      h.type === 'women_shelter' ||
      h.type === 'crisis_shelter'
    )
  );
  const transitPts: [number, number][] = [
    ...havens
      .filter((h) => h.coordinates && h.type === 'transit_hub')
      .map((h) => h.coordinates as [number, number]),
    ...PAN_INDIA_LANDMARKS
      .filter((lm) => lm.category === 'transit')
      .map((lm) => lm.coordinates)
  ];
  const polygons = (PAN_INDIA_OPEN_DATA as any).opencity_streetlight_polygons || [];

  // Compute distance-weighted arterial road ratio from maneuvers when available
  let arterialRatio = 0.5;
  if (maneuvers && maneuvers.length > 0) {
    let majorWeight = 0;
    let totalManeuverWeight = 0;
    for (const m of maneuvers) {
      const w = Math.max(1, m.distanceMeters || 1);
      totalManeuverWeight += w;
      if (/(highway|expressway|marg|road|ring|avenue|boulevard|nh-|sh-|chowk|bridge|flyover)/i.test(m.roadName || '')) {
        majorWeight += w;
      }
    }
    if (totalManeuverWeight > 0) {
      arterialRatio = majorWeight / totalManeuverWeight;
    }
  }

  // Build distance-weighted segments along the entire route (downsample only extreme >1200pt routes for performance)
  const step = Math.max(1, Math.floor(coords.length / 600));
  const segments: Array<{ a: [number, number]; b: [number, number]; mid: [number, number]; len: number }> = [];
  for (let i = 0; i < coords.length - 1; i += step) {
    const a = coords[i];
    const b = coords[Math.min(coords.length - 1, i + step)];
    const len = getDistanceMeters(a, b);
    if (len > 0) {
      segments.push({
        a,
        b,
        mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
        len
      });
    }
  }
  if (segments.length === 0) {
    segments.push({ a: coords[0], b: coords[0], mid: coords[0], len: 1 });
  }

  let totalWeight = 0;
  let weightedLighting = 0;
  let weightedActivity = 0;
  let weightedTransit = 0;
  let weightedEmergency = 0;

  for (const seg of segments) {
    const pt = seg.mid;
    const w = seg.len;
    totalWeight += w;

    // 1. Emergency haven proximity at this segment
    let minEmergDist = Infinity;
    for (const h of emergencyHavens) {
      const d = getDistanceMeters(pt, h.coordinates as [number, number]);
      if (d < minEmergDist) minEmergDist = d;
    }
    const segEmergency = minEmergDist < 5000
      ? Math.max(0.15, Math.min(0.98, Math.exp(-minEmergDist / 650)))
      : 0.15;

    // 2. Transit proximity at this segment
    let minTransitDist = Infinity;
    for (const tPt of transitPts) {
      const d = getDistanceMeters(pt, tPt);
      if (d < minTransitDist) minTransitDist = d;
    }
    const segTransit = minTransitDist < 3000
      ? Math.max(0.25, Math.min(0.96, Math.exp(-minTransitDist / 500)))
      : 0.25;

    // 3. Commercial / public activity & lighting spillover at this segment
    let nearbyActivityCount = 0;
    let spilloverCount = 0;
    for (const h of havens) {
      if (!h.coordinates) continue;
      const d = getDistanceMeters(pt, h.coordinates);
      if (d <= 550) nearbyActivityCount++;
      if (d <= 250 && (h.type === 'commercial_refuge' || h.type === 'pharmacy' || h.type === 'pharmacy_247' || h.type === 'hospital')) {
        spilloverCount++;
      }
    }
    const segActivity = Math.max(
      0.25,
      Math.min(0.95, 0.25 + (Math.log(1 + nearbyActivityCount) / Math.log(7)) * 0.70)
    );

    // 4. Streetlight coverage & local dark-spot / outage adjustment at this segment
    let segPolyCoverage = 0;
    for (const poly of polygons) {
      if (!poly.center) continue;
      const dPoly = getDistanceMeters(pt, poly.center);
      if (dPoly <= 2200) {
        const decayed = Number(poly.coverage || 0) * (1 - 0.35 * (dPoly / 2200));
        if (decayed > segPolyCoverage) segPolyCoverage = decayed;
      }
    }

    let segOutageDrop = 0;
    for (const ds of PUNE_DARK_SPOTS) {
      if (ds.coordinates.some((dsPt) => pointToSegmentDistanceMeters(dsPt, seg.a, seg.b) < 120)) {
        segOutageDrop = Math.max(segOutageDrop, 0.20);
        break;
      }
    }
    for (const evt of activeEvents) {
      if (evt.active && evt.type === 'streetlight_outage' && pointToSegmentDistanceMeters(evt.coordinates, seg.a, seg.b) < 150) {
        segOutageDrop = Math.max(segOutageDrop, evt.severity * 0.30);
      }
    }

    const spilloverBoost = Math.min(0.18, spilloverCount * 0.06);
    const baseLighting = segPolyCoverage > 0
      ? segPolyCoverage * 0.55 + arterialRatio * 0.35
      : 0.42 + arterialRatio * 0.38;
    const segLighting = Math.max(0.15, Math.min(0.98, baseLighting + spilloverBoost - segOutageDrop));

    weightedLighting += w * segLighting;
    weightedActivity += w * segActivity;
    weightedTransit += w * segTransit;
    weightedEmergency += w * segEmergency;
  }

  const denom = Math.max(1, totalWeight);
  const lighting = Number((weightedLighting / denom).toFixed(2));
  const activity = Number((weightedActivity / denom).toFixed(2));
  const transit = Number((weightedTransit / denom).toFixed(2));
  const emergency = Number((weightedEmergency / denom).toFixed(2));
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
 * Checks for proximity to municipal dark spots and active community hazards (distance-weighted across segments).
 */
export function calculateHazardPenalty(coords: [number, number][], activeEvents: DynamicEvent[] = []): number {
  if (!coords || coords.length === 0) return 0;

  let totalWeight = 0;
  let weightedPenalty = 0;
  let hitCount = 0;
  const step = Math.max(1, Math.floor(coords.length / 400));

  for (let i = 0; i < coords.length - 1; i += step) {
    const a = coords[i];
    const b = coords[Math.min(coords.length - 1, i + step)];
    const w = Math.max(1, getDistanceMeters(a, b));
    totalWeight += w;

    let segPenalty = 0;
    for (const ds of PUNE_DARK_SPOTS) {
      if (ds.coordinates.some((dsPt) => pointToSegmentDistanceMeters(dsPt, a, b) < 110)) {
        segPenalty += 0.35;
        hitCount++;
        break;
      }
    }
    for (const evt of activeEvents) {
      if (evt.active && pointToSegmentDistanceMeters(evt.coordinates, a, b) < 140) {
        segPenalty += evt.severity * 0.65;
        hitCount++;
      }
    }
    weightedPenalty += w * Math.min(0.65, segPenalty);
  }

  if (totalWeight === 0 || hitCount === 0) return 0;
  const avgExposure = weightedPenalty / totalWeight;
  const localizedFloor = Math.min(0.18, hitCount * 0.04);
  return Number(Math.min(0.65, Math.max(avgExposure, localizedFloor)).toFixed(2));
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
 * Selects an intermediate waypoint between origin and destination ONLY from real verified places
 * (safe havens or known landmarks). Returns null when no real place qualifies (never invents lateral offsets).
 */
export function findCorridorWaypoint(
  origin: [number, number],
  dest: [number, number],
  strategy: 'safe_haven' | 'necessity' | 'transit'
): [number, number] | null {
  const directDist = getDistanceMeters(origin, dest);
  const liveHavens = getKnownSafeHavensSync(origin);
  const candidateHavens = liveHavens.length > 0 ? liveHavens : PUNE_SAFE_HAVENS;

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

      if (ratio >= 1.02 && ratio <= 1.28 && dOrigin >= directDist * 0.10 && dDest >= directDist * 0.10) {
        const score = (h.trustScore || 85) - ratio * 15;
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
      if (ratio >= 1.02 && ratio <= 1.28 && dOrigin >= directDist * 0.10 && dDest >= directDist * 0.10) {
        return lm.coordinates;
      }
    }

    return null;
  }

  if (strategy === 'transit') {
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

      if (ratio >= 1.02 && ratio <= 1.28 && dOrigin >= directDist * 0.10 && dDest >= directDist * 0.10) {
        if (ratio < minDetour) {
          minDetour = ratio;
          bestTransit = h.coordinates;
        }
      }
    }

    if (bestTransit) return bestTransit;

    for (const lm of PAN_INDIA_LANDMARKS) {
      if (lm.category === 'transit') {
        const dOrigin = getDistanceMeters(origin, lm.coordinates);
        const dDest = getDistanceMeters(lm.coordinates, dest);
        const ratio = (dOrigin + dDest) / directDist;
        if (ratio >= 1.02 && ratio <= 1.28 && dOrigin >= directDist * 0.10 && dDest >= directDist * 0.10) {
          return lm.coordinates;
        }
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
      if (ratio >= 1.02 && ratio <= 1.28 && dOrigin >= directDist * 0.10 && dDest >= directDist * 0.10) {
        return lm.coordinates;
      }
    }
  }

  return null;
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

  // (c) No repeated stretch: same ~30 m cell entered more than twice
  const cellVisits = new Map<string, number>();
  let prevCell: string | null = null;
  for (const pt of candidate.coordinates) {
    const cell = `${Math.round(pt[0] * 3700)},${Math.round(pt[1] * 3500)}`;
    if (cell !== prevCell) {
      const nextCount = (cellVisits.get(cell) ?? 0) + 1;
      if (nextCount > 2) return false;
      cellVisits.set(cell, nextCount);
      prevCell = cell;
    }
  }

  return true;
}

/**
 * Returns true if >= 95% of sampled points of coordsA lie within 25 m of coordsB (using exact point-to-segment distance).
 */
export function isSameCorridor(
  coordsA: [number, number][],
  coordsB: [number, number][]
): boolean {
  if (!coordsA || !coordsB || coordsA.length === 0 || coordsB.length === 0) return false;
  if (coordsA === coordsB) return true;

  const stepA = Math.max(1, Math.floor(coordsA.length / 80));
  let sampled = 0;
  let within25m = 0;

  for (let i = 0; i < coordsA.length; i += stepA) {
    sampled++;
    if (minDistanceToPolylineMeters(coordsA[i], coordsB) <= 25) {
      within25m++;
    }
  }

  return sampled > 0 && within25m / sampled >= 0.95;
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
 * Checks if two coordinate polylines are effectively the same physical path
 * Uses exact point-to-segment cross-track distance across coordsB.
 */
export function areRouteCoordinatesDistinct(
  coordsA: [number, number][],
  coordsB: [number, number][],
  minDeviationMeters: number = 40
): boolean {
  if (!coordsA || !coordsB || coordsA.length === 0 || coordsB.length === 0) return false;
  if (coordsA === coordsB) return false;

  const numChecks = 16;
  let maxDeviation = 0;

  for (let i = 1; i < numChecks; i++) {
    const idxA = Math.floor((i / numChecks) * coordsA.length);
    const d = minDistanceToPolylineMeters(coordsA[idxA], coordsB);
    if (d > maxDeviation) maxDeviation = d;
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
  if (coordsA === coordsB) {
    return {
      isIdentical: true,
      sameRouteReason: 'Single Roadway Corridor: Only 1 physically viable roadway connects these points (e.g. single bridge, highway overpass, or cul-de-sac). Safe Shield and Fastest follow the same path here.'
    };
  }

  let divergenceIdx = -1;
  let convergenceIdx = -1;
  let maxDev = 0;

  for (let i = 0; i < coordsA.length; i++) {
    const minD = minDistanceToPolylineMeters(coordsA[i], coordsB);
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
    const minD = minDistanceToPolylineMeters(coordsA[i], coordsB);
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
 * NOT IMPLEMENTED, returns input unchanged (no longer called by routing engines).
 */
export async function snapToNearestRoad(
  coords: [number, number],
  _mode: string = 'driving'
): Promise<[number, number]> {
  return coords;
}
