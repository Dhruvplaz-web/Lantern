import { apiUrl } from '../../config/apiBase';
import { SAFETY_SCORE_CONFIG } from '../../config/safetyScoreConfig';
import type { DynamicEvent, FactorBreakdown, PedestrianAudit } from '../../types/routing';
import {
  calculateBearing,
  calculateHazardPenalty,
  distanceToPolylineMeters,
  getDistanceMeters,
  resamplePolylineMeters,
} from './routeHelpers';

export interface OsmWayFeature {
  lit: 'yes' | 'no' | 'unknown';
  highway: string;
  coords: [number, number][];
  foot?: string;
  sidewalk?: string;
  bridge?: boolean;
  motorroad?: boolean;
  access?: string;
}

export interface OsmPlaceFeature {
  amenity: 'police' | 'hospital' | 'pharmacy' | 'fuel';
  lat: number;
  lon: number;
  opening_hours?: string | null;
}

export interface OsmBarrierFeature {
  kind: string;
  lat: number;
  lon: number;
  foot?: string;
  access?: string;
}

export interface OsmSafetyContext {
  available: boolean;
  source: string;
  dataDate?: string;
  ways: OsmWayFeature[];
  places: OsmPlaceFeature[];
  barriers?: OsmBarrierFeature[];
  reason?: string;
}

export interface OsmRouteScoreResult {
  hasSafetyScore: boolean;
  score: number | null;
  litCoverage: number; // 0..1 share of route samples with lit=yes or lit=no
  litShareAmongKnown: number | null; // lit=yes / (lit=yes + lit=no)
  openPlaceShare: number;
  emergencyShare: number;
  mainRoadShare: number;
  factors: FactorBreakdown;
  source: string;
  reason?: string;
}

const DAYS = ['mo', 'tu', 'we', 'th', 'fr', 'sa', 'su'];
const RANGE_RE = /^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})\+?$/;
const DAY_PART_RE = /^[A-Za-z]{2}(\s*-\s*[A-Za-z]{2})?(\s*,\s*[A-Za-z]{2}(\s*-\s*[A-Za-z]{2})?)*$/;

function parseDayList(spec: string): number[] | null {
  const out: number[] = [];
  for (const rawPart of spec.split(',')) {
    const part = rawPart.trim().toLowerCase();
    if (part.includes('-')) {
      const [a, b] = part.split('-', 2).map(s => s.trim());
      const i = DAYS.indexOf(a);
      const j = DAYS.indexOf(b);
      if (i === -1 || j === -1) return null;
      let k = i;
      for (;;) {
        out.push(k);
        if (k === j) break;
        k = (k + 1) % 7;
      }
    } else {
      const idx = DAYS.indexOf(part);
      if (idx === -1) return null;
      out.push(idx);
    }
  }
  return out;
}

function parseTimeRanges(spec: string): Array<[number, number]> | null {
  const out: Array<[number, number]> = [];
  for (const part of spec.split(',')) {
    const m = RANGE_RE.exec(part.trim());
    if (!m) return null;
    const h1 = Number(m[1]), m1 = Number(m[2]), h2 = Number(m[3]), m2 = Number(m[4]);
    if (h1 > 24 || h2 > 48 || m1 > 59 || m2 > 59) return null;
    const start = h1 * 60 + m1;
    let end = h2 * 60 + m2;
    if (end <= start) end += 24 * 60;
    out.push([start, end]);
  }
  return out;
}

/**
 * Mirrors scripts/opening_hours.py: parses strict OSM opening_hours in IST.
 * Returns null when missing or unparseable (never guesses).
 */
export function isOsmOpeningHoursOpenAt(value: string | null | undefined, date: Date): boolean | null {
  if (!value || !value.trim()) return null;
  const text = value.trim();
  const lowerAll = text.toLowerCase();
  if (lowerAll === '24/7' || lowerAll === 'mo-su 00:00-24:00' || lowerAll === '00:00-24:00') {
    return true;
  }

  const week = new Array<boolean>(168).fill(false);
  let anyRule = false;
  for (const rawRule of text.split(';')) {
    const rule = rawRule.trim();
    if (!rule) continue;
    const lower = rule.toLowerCase();
    if (lower.startsWith('ph') || lower.startsWith('sh')) continue;

    const matchSpace = /^(\S+)\s+(.+)$/.exec(rule);
    let days: number[] | null;
    let rest: string;
    if (matchSpace && DAY_PART_RE.test(matchSpace[1]) && DAYS.includes(matchSpace[1].slice(0, 2).toLowerCase())) {
      days = parseDayList(matchSpace[1]);
      rest = matchSpace[2].trim();
    } else {
      days = [0, 1, 2, 3, 4, 5, 6];
      rest = rule;
    }
    if (!days) return null;

    if (rest.toLowerCase() === 'off' || rest.toLowerCase() === 'closed') {
      for (const d of days) for (let h = 0; h < 24; h++) week[d * 24 + h] = false;
      anyRule = true;
      continue;
    }
    if (!rest) return null;
    const ranges = parseTimeRanges(rest);
    if (!ranges) return null;

    for (const d of days) for (let h = 0; h < 24; h++) week[d * 24 + h] = false;
    for (const d of days) {
      for (const [start, end] of ranges) {
        for (let h = 0; h < 48; h++) {
          const overlap = Math.min(end, h * 60 + 60) - Math.max(start, h * 60);
          if (overlap >= 30) week[(d * 24 + h) % 168] = true;
        }
      }
    }
    anyRule = true;
  }

  if (!anyRule) return null;
  const ist = new Date(date.getTime() + 5.5 * 3600000);
  const day = (ist.getUTCDay() + 6) % 7; // Monday = 0
  return week[day * 24 + ist.getUTCHours()];
}

function undirectedAngleDiff(b1: number, b2: number): number {
  const diff = Math.abs(b1 - b2) % 180;
  return diff > 90 ? 180 - diff : diff;
}

const WAY_GRID_DEG = 0.01;

function buildWaySpatialIndex(ways: OsmWayFeature[]): Map<string, OsmWayFeature[]> {
  const index = new Map<string, OsmWayFeature[]>();
  for (const w of ways) {
    if (!w.coords || w.coords.length < 2) continue;
    const seen = new Set<string>();
    for (let i = 0; i < w.coords.length - 1; i++) {
      const a = w.coords[i];
      const b = w.coords[i + 1];
      const r0 = Math.floor(Math.min(a[0], b[0]) / WAY_GRID_DEG);
      const r1 = Math.floor(Math.max(a[0], b[0]) / WAY_GRID_DEG);
      const c0 = Math.floor(Math.min(a[1], b[1]) / WAY_GRID_DEG);
      const c1 = Math.floor(Math.max(a[1], b[1]) / WAY_GRID_DEG);
      for (let rr = r0; rr <= r1; rr++) {
        for (let cc = c0; cc <= c1; cc++) {
          const key = `${rr},${cc}`;
          if (!seen.has(key)) {
            seen.add(key);
            const bucket = index.get(key);
            if (bucket) bucket.push(w);
            else index.set(key, [w]);
          }
        }
      }
    }
  }
  return index;
}

function getNearbyWays(pt: [number, number], index: Map<string, OsmWayFeature[]>): OsmWayFeature[] {
  const r = Math.floor(pt[0] / WAY_GRID_DEG);
  const c = Math.floor(pt[1] / WAY_GRID_DEG);
  const out: OsmWayFeature[] = [];
  const seen = new Set<OsmWayFeature>();
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      const bucket = index.get(`${r + dr},${c + dc}`);
      if (!bucket) continue;
      for (const w of bucket) {
        if (!seen.has(w)) {
          seen.add(w);
          out.push(w);
        }
      }
    }
  }
  return out;
}

function matchWayAtSample(
  pt: [number, number],
  sampleBearing: number,
  ways: OsmWayFeature[]
): OsmWayFeature | null {
  let bestWay: OsmWayFeature | null = null;
  let bestDist = Infinity;

  for (const w of ways) {
    if (!w.coords || w.coords.length < 2) continue;
    const d = distanceToPolylineMeters(pt, w.coords);
    if (d > SAFETY_SCORE_CONFIG.wayMatchMaxDistanceMeters) continue;

    // Confirm at least one nearby segment on the way aligns within 45 deg (mod 180)
    let minSegDist = Infinity;
    let alignedBearingOk = false;
    for (let i = 0; i < w.coords.length - 1; i++) {
      const a = w.coords[i];
      const b = w.coords[i + 1];
      const segDist = distanceToPolylineMeters(pt, [a, b]);
      if (segDist <= SAFETY_SCORE_CONFIG.wayMatchMaxDistanceMeters) {
        const segBearing = calculateBearing(a, b);
        if (undirectedAngleDiff(sampleBearing, segBearing) <= SAFETY_SCORE_CONFIG.wayMatchMaxAngleDegrees) {
          if (segDist < minSegDist) minSegDist = segDist;
          alignedBearingOk = true;
        }
      }
    }

    if (alignedBearingOk && minSegDist < bestDist) {
      bestDist = minSegDist;
      bestWay = w;
    }
  }
  return bestWay;
}

const DEDICATED_PEDESTRIAN_HIGHWAYS = new Set(['footway', 'pedestrian', 'path', 'steps', 'living_street']);
const MOTORIZED_ONLY_HIGHWAYS = new Set(['motorway', 'motorway_link', 'busway', 'raceway']);
const FOOT_ALLOWED_VALUES = new Set(['yes', 'designated', 'permissive']);
const FOOT_PROHIBITED_VALUES = new Set(['no', 'prohibited', 'private', 'use_sidepath']);
const SIDEWALK_PRESENT_VALUES = new Set(['yes', 'both', 'left', 'right', 'separate']);

function isPedestrianProhibitedWay(way: OsmWayFeature): string | null {
  const foot = (way.foot || '').toLowerCase();
  const hw = (way.highway || '').toLowerCase();
  const access = (way.access || '').toLowerCase();

  if (FOOT_PROHIBITED_VALUES.has(foot)) {
    return `foot=${foot}`;
  }
  if (way.motorroad === true) {
    return 'motorroad=yes';
  }
  if (MOTORIZED_ONLY_HIGHWAYS.has(hw) && !FOOT_ALLOWED_VALUES.has(foot)) {
    return `highway=${hw}`;
  }
  if (access === 'no' && !FOOT_ALLOWED_VALUES.has(foot)) {
    return 'access=no';
  }
  return null;
}

function isRestrictedPrivateWay(way: OsmWayFeature): boolean {
  const access = (way.access || '').toLowerCase();
  const foot = (way.foot || '').toLowerCase();
  return access === 'private' && !FOOT_ALLOWED_VALUES.has(foot);
}

function isExplicitPedestrianWay(way: OsmWayFeature): boolean {
  const hw = (way.highway || '').toLowerCase();
  const foot = (way.foot || '').toLowerCase();
  const sw = (way.sidewalk || '').toLowerCase();
  return (
    DEDICATED_PEDESTRIAN_HIGHWAYS.has(hw) ||
    FOOT_ALLOWED_VALUES.has(foot) ||
    SIDEWALK_PRESENT_VALUES.has(sw)
  );
}

/**
 * Checks resampled route geometry against OSM pedestrian tags (foot, sidewalk, bridge, motorroad, access).
 * Never claims pedestrian safety without positive OSM evidence.
 */
export function auditPedestrianRoute(
  coords: [number, number][],
  ctx: OsmSafetyContext
): PedestrianAudit {
  if (!ctx.available || !coords || coords.length < 2) {
    return {
      status: 'unknown',
      prohibitedSamples: 0,
      unverifiedBridgeSamples: 0,
      verifiedPedestrianSamples: 0,
      unknownAccessSamples: 0,
      totalSamples: 0,
      verifiedPedestrianPct: 0,
      unknownAccessPct: 100,
      prohibitedReasons: [],
      warnings: [
        'Pedestrian access & sidewalks could not be verified (OpenStreetMap context unavailable) — not confirmed pedestrian-safe.',
      ],
      hasPedestrianEvidence: false,
    };
  }

  const samples = resamplePolylineMeters(coords, SAFETY_SCORE_CONFIG.sampleIntervalMeters);
  const totalSamples = Math.max(1, samples.length);
  const wayIndex = buildWaySpatialIndex(ctx.ways);

  let prohibitedSamples = 0;
  let unverifiedBridgeSamples = 0;
  let verifiedPedestrianSamples = 0;
  let unknownAccessSamples = 0;
  let privateAccessSamples = 0;
  const prohibitedReasonSet = new Set<string>();

  for (let i = 0; i < samples.length; i++) {
    const pt = samples[i];
    const prev = samples[Math.max(0, i - 1)];
    const next = samples[Math.min(samples.length - 1, i + 1)];
    const brg = calculateBearing(prev, next);

    const way = matchWayAtSample(pt, brg, getNearbyWays(pt, wayIndex));
    if (!way) {
      unknownAccessSamples++;
      continue;
    }

    const prohibitedReason = isPedestrianProhibitedWay(way);
    if (prohibitedReason) {
      prohibitedSamples++;
      prohibitedReasonSet.add(prohibitedReason);
    }

    const hasPedEvidence = isExplicitPedestrianWay(way);
    if (way.bridge === true && !hasPedEvidence) {
      unverifiedBridgeSamples++;
    }
    if (!prohibitedReason && isRestrictedPrivateWay(way)) {
      privateAccessSamples++;
    }

    if (prohibitedReason) {
      // Excluded from verified/unknown counts
    } else if (hasPedEvidence && !isRestrictedPrivateWay(way)) {
      verifiedPedestrianSamples++;
    } else {
      unknownAccessSamples++;
    }
  }

  const verifiedPedestrianPct = Math.round((verifiedPedestrianSamples / totalSamples) * 100);
  const unknownAccessPct = Math.round((unknownAccessSamples / totalSamples) * 100);
  const hasPedestrianEvidence =
    prohibitedSamples === 0 &&
    unverifiedBridgeSamples === 0 &&
    verifiedPedestrianPct >= 50;

  const warnings: string[] = [];
  if (prohibitedSamples > 0) {
    warnings.push(`Prohibited walking segment(s) detected: ${Array.from(prohibitedReasonSet).join(', ')}.`);
  }
  if (unverifiedBridgeSamples > 0) {
    const estMeters = unverifiedBridgeSamples * SAFETY_SCORE_CONFIG.sampleIntervalMeters;
    warnings.push(`Crosses bridge/flyover segments (~${estMeters} m) without OSM footway or sidewalk tags — verify footpath access.`);
  }
  if (privateAccessSamples > 0) {
    const estMeters = privateAccessSamples * SAFETY_SCORE_CONFIG.sampleIntervalMeters;
    warnings.push(`Touches/parallels ~${estMeters} m tagged access=private in OpenStreetMap — verify public gate/through-access.`);
  }
  if (!hasPedestrianEvidence) {
    warnings.push(`Pedestrian access & sidewalks unverified on ${unknownAccessPct}% of this route in OpenStreetMap — proceed with caution.`);
  }

  // G2: Audit OSM barrier/gate nodes along the route (within 15 m).
  let ambiguousGates = 0;
  for (const br of ctx.barriers || []) {
    if (!Number.isFinite(br.lat) || !Number.isFinite(br.lon)) continue;
    const d = distanceToPolylineMeters([br.lat, br.lon], coords);
    if (d > SAFETY_SCORE_CONFIG.wayMatchMaxDistanceMeters) continue;

    const kind = (br.kind || 'gate').toLowerCase();
    const bFoot = (br.foot || '').toLowerCase();
    const bAccess = (br.access || '').toLowerCase();

    if (FOOT_PROHIBITED_VALUES.has(bFoot) || (bAccess === 'no' && !FOOT_ALLOWED_VALUES.has(bFoot))) {
      prohibitedSamples++;
      prohibitedReasonSet.add(`barrier=${kind} (${bFoot ? `foot=${bFoot}` : 'access=no'})`);
      continue;
    }
    if (kind === 'wicket_gate' || kind === 'kissing_gate' || FOOT_ALLOWED_VALUES.has(bFoot)) {
      continue;
    }
    if (kind === 'gate' || kind === 'lift_gate' || kind === 'swing_gate' || bAccess === 'private') {
      ambiguousGates++;
    }
  }
  const updatedProhibitedReasons = Array.from(prohibitedReasonSet);
  const updatedStatus: PedestrianAudit['status'] =
    prohibitedSamples > 0
      ? 'prohibited'
      : hasPedestrianEvidence
        ? 'verified'
        : verifiedPedestrianSamples > 0
          ? 'partial'
          : 'unknown';
  if (ambiguousGates > 0) {
    warnings.push(
      `Passes ${ambiguousGates} gate/barrier node(s) without explicit foot=yes permission — possible locked gate or private access at night.`
    );
  }
  const gateBlockedWarnings = prohibitedSamples > 0 && updatedProhibitedReasons.some(r => r.startsWith('barrier='))
    ? [`Prohibited gate/barrier detected: ${updatedProhibitedReasons.filter(r => r.startsWith('barrier=')).join(', ')}.`]
    : [];

  return {
    status: updatedStatus,
    prohibitedSamples,
    unverifiedBridgeSamples,
    verifiedPedestrianSamples,
    unknownAccessSamples,
    totalSamples,
    verifiedPedestrianPct,
    unknownAccessPct,
    prohibitedReasons: updatedProhibitedReasons,
    warnings: [...gateBlockedWarnings, ...warnings],
    hasPedestrianEvidence: prohibitedSamples === 0 && hasPedestrianEvidence,
  };
}

/**
 * Evaluates a candidate route against OpenStreetMap ways & amenities using SAFETY_SCORE_CONFIG.
 */
export function evaluateRouteWithOsmContext(
  coords: [number, number][],
  ctx: OsmSafetyContext,
  departure: Date = new Date(),
  activeEvents: DynamicEvent[] = []
): OsmRouteScoreResult {
  const source = ctx.source || 'OpenStreetMap Overpass';
  const incidentPenalty = calculateHazardPenalty(coords, activeEvents);

  if (!ctx.available || !coords || coords.length < 2) {
    return {
      hasSafetyScore: false,
      score: null,
      litCoverage: 0,
      litShareAmongKnown: null,
      openPlaceShare: 0,
      emergencyShare: 0,
      mainRoadShare: 0,
      factors: { lighting: 0, activity: 0, transit: 0, emergency: 0, incidentPenalty, compositeScore: 0 },
      source,
      reason: 'Safety unknown — Not enough data to rate (OpenStreetMap lighting data unavailable).',
    };
  }

  const samples = resamplePolylineMeters(coords, SAFETY_SCORE_CONFIG.sampleIntervalMeters);
  const n = Math.max(1, samples.length);

  let litYes = 0;
  let litNo = 0;
  let openHits = 0;
  let emergencyHits = 0;
  let mainRoadHits = 0;

  const wayIndex = buildWaySpatialIndex(ctx.ways);
  const openPlaces = ctx.places.filter(p => isOsmOpeningHoursOpenAt(p.opening_hours, departure) === true);
  const emergencyPlaces = ctx.places.filter(p => p.amenity === 'police' || p.amenity === 'hospital');

  for (let i = 0; i < samples.length; i++) {
    const pt = samples[i];
    const prev = samples[Math.max(0, i - 1)];
    const next = samples[Math.min(samples.length - 1, i + 1)];
    const brg = calculateBearing(prev, next);

    const way = matchWayAtSample(pt, brg, getNearbyWays(pt, wayIndex));
    if (way) {
      if (way.lit === 'yes') litYes++;
      else if (way.lit === 'no') litNo++;
      if (SAFETY_SCORE_CONFIG.mainRoadTypes.has(way.highway)) mainRoadHits++;
    }

    if (openPlaces.some(p => getDistanceMeters(pt, [p.lat, p.lon]) <= SAFETY_SCORE_CONFIG.openPlaceRadiusMeters)) {
      openHits++;
    }
    if (emergencyPlaces.some(p => getDistanceMeters(pt, [p.lat, p.lon]) <= SAFETY_SCORE_CONFIG.emergencyRadiusMeters)) {
      emergencyHits++;
    }
  }

  const litKnown = litYes + litNo;
  const litCoverage = litKnown / n;
  const litShareAmongKnown = litKnown > 0 ? litYes / litKnown : null;
  const openPlaceShare = openHits / n;
  const emergencyShare = emergencyHits / n;
  const mainRoadShare = mainRoadHits / n;

  if (litCoverage < SAFETY_SCORE_CONFIG.minLitKnownShare || litShareAmongKnown === null) {
    return {
      hasSafetyScore: false,
      score: null,
      litCoverage,
      litShareAmongKnown,
      openPlaceShare,
      emergencyShare,
      mainRoadShare,
      factors: {
        lighting: litShareAmongKnown !== null ? Number(litShareAmongKnown.toFixed(2)) : 0,
        activity: Number(openPlaceShare.toFixed(2)),
        transit: Number(mainRoadShare.toFixed(2)),
        emergency: Number(emergencyShare.toFixed(2)),
        incidentPenalty,
        compositeScore: 0,
      },
      source,
      reason: `Safety unknown — Not enough data to rate (lit status known for ${Math.round(litCoverage * 100)}% of route; ${Math.round(SAFETY_SCORE_CONFIG.minLitKnownShare * 100)}% required).`,
    };
  }

  const w = SAFETY_SCORE_CONFIG.weights;
  const raw =
    w.litKnownShare * litShareAmongKnown +
    w.openPlaceShare * openPlaceShare +
    w.emergencyShare * emergencyShare +
    w.mainRoadShare * mainRoadShare -
    0.25 * incidentPenalty;

  const score = Math.max(0, Math.min(100, Math.round(raw * 100)));

  return {
    hasSafetyScore: true,
    score,
    litCoverage,
    litShareAmongKnown,
    openPlaceShare,
    emergencyShare,
    mainRoadShare,
    factors: {
      lighting: Number(litShareAmongKnown.toFixed(2)),
      activity: Number(openPlaceShare.toFixed(2)),
      transit: Number(mainRoadShare.toFixed(2)),
      emergency: Number(emergencyShare.toFixed(2)),
      incidentPenalty,
      compositeScore: score,
    },
    source,
  };
}

/**
 * Fetches OSM ways and amenities around ALL candidate routes in one backend query.
 */
export async function fetchOsmSafetyContext(
  candidates: Array<{ coordinates: [number, number][] }>,
  signal?: AbortSignal
): Promise<OsmSafetyContext> {
  if (signal?.aborted) {
    const err = new Error('The operation was aborted.');
    err.name = 'AbortError';
    throw err;
  }
  const endpoint = apiUrl('/api/safety/osm-context');
  if (!endpoint) {
    return { available: false, source: 'OpenStreetMap Overpass', ways: [], places: [], reason: 'Backend API unavailable.' };
  }

  let minLat = Infinity, minLon = Infinity, maxLat = -Infinity, maxLon = -Infinity;
  for (const c of candidates) {
    for (const pt of c.coordinates || []) {
      if (pt[0] < minLat) minLat = pt[0];
      if (pt[0] > maxLat) maxLat = pt[0];
      if (pt[1] < minLon) minLon = pt[1];
      if (pt[1] > maxLon) maxLon = pt[1];
    }
  }
  if (!Number.isFinite(minLat)) {
    return { available: false, source: 'OpenStreetMap Overpass', ways: [], places: [], reason: 'No coordinates.' };
  }

  const bbox = [
    Math.max(6.0, minLat - 0.005),
    Math.max(68.0, minLon - 0.005),
    Math.min(38.0, maxLat + 0.005),
    Math.min(98.0, maxLon + 0.005),
  ];

  const controller = new AbortController();
  const onExtAbort = () => controller.abort();
  signal?.addEventListener('abort', onExtAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), 13000);
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ bbox }),
      signal: controller.signal,
    });
    if (!res.ok) {
      return { available: false, source: 'OpenStreetMap Overpass', ways: [], places: [] };
    }
    const data = await res.json();
    const rawDate =
      typeof data?.data_date === 'string' && data.data_date.trim()
        ? data.data_date.trim()
        : typeof data?.snapshot_date === 'string' && data.snapshot_date.trim()
          ? data.snapshot_date.trim()
          : undefined;
    return {
      available: Boolean(data?.available),
      source: String(data?.source || 'OpenStreetMap Overpass'),
      ...(rawDate ? { dataDate: rawDate } : {}),
      ways: Array.isArray(data?.ways) ? data.ways : [],
      places: Array.isArray(data?.places) ? data.places : [],
      ...(Array.isArray(data?.barriers) ? { barriers: data.barriers } : {}),
      reason: typeof data?.reason === 'string' ? data.reason : undefined,
    };
  } catch (err: any) {
    if (signal?.aborted || err?.name === 'AbortError') {
      if (signal?.aborted) {
        const abortErr = new Error('The operation was aborted.');
        abortErr.name = 'AbortError';
        throw abortErr;
      }
    }
    return { available: false, source: 'OpenStreetMap Overpass', ways: [], places: [] };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onExtAbort);
  }
}
