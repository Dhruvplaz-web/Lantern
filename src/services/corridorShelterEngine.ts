import { SafeHaven } from '../types/routing';

export interface RouteCorridorShelter {
  haven: SafeHaven;
  detourMeters: number;
  detourMinutes: number;
  isDirectCorridor: boolean; // <= 500m
  isExtended: boolean;       // <= 1200m
}

export interface RouteShelterMetrics {
  directCount: number;
  extendedCount: number;
  shelters: RouteCorridorShelter[];
  closestShelter: RouteCorridorShelter | null;
  shelterDesert: {
    hasDesert: boolean;
    desertSpanKm: number;
    message?: string;
  };
}

/**
 * Calculates geodesic distance in meters between two [lat, lng] coordinates
 */
export function getDistanceMeters(c1: [number, number], c2: [number, number]): number {
  const dLat = (c2[0] - c1[0]) * 111000;
  const dLng = (c2[1] - c1[1]) * 105000;
  return Math.round(Math.sqrt(dLat * dLat + dLng * dLng));
}

/**
 * Calculates minimum distance from a point to a line segment [p1, p2]
 */
function distanceToSegment(p: [number, number], p1: [number, number], p2: [number, number]): number {
  const x = p[0], y = p[1];
  const x1 = p1[0], y1 = p1[1];
  const x2 = p2[0], y2 = p2[1];

  const dx = (x2 - x1) * 111000;
  const dy = (y2 - y1) * 105000;

  if (dx === 0 && dy === 0) {
    return getDistanceMeters(p, p1);
  }

  const px = (x - x1) * 111000;
  const py = (y - y1) * 105000;

  const t = Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy)));
  const projLat = x1 + t * (x2 - x1);
  const projLng = y1 + t * (y2 - y1);

  return getDistanceMeters(p, [projLat, projLng]);
}

/**
 * Calculates minimum perpendicular distance from a safe haven to any segment in the route polyline
 */
export function getMinDistanceToRoute(havenCoords: [number, number], routeCoords: [number, number][]): number {
  if (!routeCoords || routeCoords.length === 0) return 999999;
  if (routeCoords.length === 1) return getDistanceMeters(havenCoords, routeCoords[0]);

  let minDistance = Infinity;

  // Stride optimization if route has hundreds of vertices
  const step = routeCoords.length > 80 ? 2 : 1;

  for (let i = 0; i < routeCoords.length - 1; i += step) {
    const nextIdx = Math.min(i + step, routeCoords.length - 1);
    const dist = distanceToSegment(havenCoords, routeCoords[i], routeCoords[nextIdx]);
    if (dist < minDistance) {
      minDistance = dist;
    }
  }

  return Math.round(minDistance);
}

/**
 * Extracts and categorizes all safe havens along a route corridor
 */
export function analyzeRouteShelters(
  routeCoords: [number, number][],
  allHavens: SafeHaven[],
  directThresholdMeters = 550,
  extendedThresholdMeters = 1300
): RouteShelterMetrics {
  const locatedHavens = allHavens.filter((h): h is SafeHaven & { coordinates: [number, number] } => Boolean(h.coordinates));
  const analyzed: RouteCorridorShelter[] = locatedHavens.map(haven => {
    const detourMeters = getMinDistanceToRoute(haven.coordinates, routeCoords);
    const detourMinutes = Math.max(1, Math.ceil(detourMeters / 75)); // ~75m/min walking speed
    return {
      haven,
      detourMeters,
      detourMinutes,
      isDirectCorridor: detourMeters <= directThresholdMeters,
      isExtended: detourMeters <= extendedThresholdMeters
    };
  });

  // Sort by detour distance
  analyzed.sort((a, b) => a.detourMeters - b.detourMeters);

  const directShelters = analyzed.filter(s => s.isDirectCorridor);
  const extendedShelters = analyzed.filter(s => s.isExtended);

  // Analyze "Shelter Desert": Check gaps along the route polyline
  let hasDesert = false;
  let maxDesertGapKm = 0;

  if (routeCoords.length > 5) {
    // Sample along the route every ~1 km
    let currentDesertDistanceMeters = 0;
    let accumulatedDistanceMeters = 0;

    for (let i = 0; i < routeCoords.length - 1; i++) {
      const segLen = getDistanceMeters(routeCoords[i], routeCoords[i + 1]);
      accumulatedDistanceMeters += segLen;

      // Check if any shelter is within 650m of this coordinate
      const hasNearbyHaven = locatedHavens.some(h => getDistanceMeters(h.coordinates, routeCoords[i]) <= 650);

      if (!hasNearbyHaven) {
        currentDesertDistanceMeters += segLen;
        if (currentDesertDistanceMeters > maxDesertGapKm * 1000) {
          maxDesertGapKm = Number((currentDesertDistanceMeters / 1000).toFixed(1));
        }
      } else {
        currentDesertDistanceMeters = 0;
      }
    }

    if (maxDesertGapKm >= 2.5) {
      hasDesert = true;
    }
  }

  const desertMessage = hasDesert
    ? `⚠️ ${maxDesertGapKm} km Shelter Desert: Extended corridor with zero 24/7 havens within 650m`
    : undefined;

  return {
    directCount: directShelters.length,
    extendedCount: extendedShelters.length,
    shelters: analyzed,
    closestShelter: directShelters[0] || extendedShelters[0] || analyzed[0] || null,
    shelterDesert: {
      hasDesert,
      desertSpanKm: maxDesertGapKm,
      message: desertMessage
    }
  };
}

/**
 * Evenly samples points along a route polyline by cumulative arc length (always includes start & end).
 */
export function sampleCorridorPoints(
  routeCoords: [number, number][],
  maxSamples: number = 6
): [number, number][] {
  if (!routeCoords || routeCoords.length === 0) return [];
  if (routeCoords.length === 1 || maxSamples <= 1) return [routeCoords[0]];

  const cum: number[] = [0];
  let total = 0;
  for (let i = 1; i < routeCoords.length; i++) {
    total += getDistanceMeters(routeCoords[i - 1], routeCoords[i]);
    cum.push(total);
  }
  if (total === 0) return [routeCoords[0]];

  const count = Math.min(maxSamples, Math.max(2, Math.ceil(total / 2500) + 1));
  const out: [number, number][] = [];
  let cursor = 0;
  for (let s = 0; s < count; s++) {
    const target = (total * s) / (count - 1);
    while (cursor < cum.length - 1 && cum[cursor] < target) cursor++;
    out.push(routeCoords[cursor]);
  }
  return out;
}

const HAVEN_PRIORITY: Record<string, number> = {
  police: 0,
  women_shelter: 0,
  crisis_shelter: 0,
  helpline_centre: 0,
  hospital: 1,
  pharmacy_247: 2,
  pharmacy: 2,
  supermart_247: 3,
};

/**
 * Selects up to `maxCount` safe havens spread evenly along the ENTIRE route polyline
 * (instead of clustering all markers around the start point).
 */
export function selectSpreadCorridorHavens(
  routeCoords: [number, number][],
  havens: SafeHaven[],
  maxCount: number = 24,
  maxDistFromRouteM: number = 650,
  minSpacingM: number = 350
): SafeHaven[] {
  const valid = havens.filter((h): h is SafeHaven & { coordinates: [number, number] } => Boolean(h.coordinates));
  if (!routeCoords || routeCoords.length < 2) {
    return valid.slice(0, Math.min(12, maxCount));
  }

  // Only keep havens actually near the active corridor
  const onCorridor = valid
    .map(h => ({
      haven: h,
      routeDist: getMinDistanceToRoute(h.coordinates, routeCoords),
      priority: HAVEN_PRIORITY[h.type] ?? 4,
    }))
    .filter(x => x.routeDist <= maxDistFromRouteM);

  const chosen: Array<SafeHaven & { coordinates: [number, number] }> = [];
  const chosenIds = new Set<string>();
  const isWellSpaced = (coords: [number, number], spacing: number) =>
    chosen.every(c => getDistanceMeters(c.coordinates, coords) >= spacing);

  // Pass 1: pick one top-priority haven per evenly spaced corridor anchor (start -> end)
  const anchors = sampleCorridorPoints(routeCoords, Math.min(maxCount, 12));
  for (const anchor of anchors) {
    if (chosen.length >= maxCount) break;
    let best: typeof onCorridor[number] | null = null;
    let bestScore = Infinity;
    for (const item of onCorridor) {
      if (chosenIds.has(item.haven.id)) continue;
      const dAnchor = getDistanceMeters(item.haven.coordinates, anchor);
      if (dAnchor > 1600) continue;
      if (!isWellSpaced(item.haven.coordinates, minSpacingM)) continue;
      const rank = item.priority * 250 + item.routeDist * 0.6 + dAnchor * 0.4;
      if (rank < bestScore) {
        bestScore = rank;
        best = item;
      }
    }
    if (best) {
      chosen.push(best.haven);
      chosenIds.add(best.haven.id);
    }
  }

  // Pass 2: fill remaining slots along the route with well-spaced police/hospitals/shelters first
  const remaining = [...onCorridor].sort((a, b) => a.priority - b.priority || a.routeDist - b.routeDist);
  for (const item of remaining) {
    if (chosen.length >= maxCount) break;
    if (chosenIds.has(item.haven.id)) continue;
    if (isWellSpaced(item.haven.coordinates, minSpacingM)) {
      chosen.push(item.haven);
      chosenIds.add(item.haven.id);
    }
  }

  return chosen;
}
