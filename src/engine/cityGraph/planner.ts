/**
 * Plans Fastest, Safest and Balanced routes on a city road file and explains them in plain words.
 *
 *  - Fastest: least travel time.
 *  - Safest: strongly avoids roads that score low for the hour of travel, but never takes more
 *    than 1.6× the fastest time (and at most 20 minutes longer).
 *  - Balanced: mildly avoids low-scoring roads, at most 1.25× the fastest time (+8 minutes).
 * When a cap cannot be met, the planner relaxes how strongly it avoids risk, step by step, and
 * finally falls back to the fastest route, saying so.
 */
import type {
  DynamicEvent, FactorBreakdown, RoadClass, RouteCollection, RouteManeuver, RouteOption, SegmentDetail, TravelProfile,
} from '../../types/routing';
import { CityGraph, FLAG, NO_FACILITY, edgeClassName } from './format';
import { DARK_BELOW, EdgeScores, scoreEdges } from './scoring';
import { GraphPath, PathStep, Snap, edgeSlice, findPath, snapToRoad } from './router';

const SAFEST_BETAS = [3, 2, 1.2, 0.7, 0.4];
const BALANCED_BETAS = [1.0, 0.6, 0.35, 0.2];

export class CityRouteError extends Error {
  constructor(message: string, readonly code: 'no_road_near_start' | 'no_road_near_end' | 'no_path') {
    super(message);
  }
}

interface Variant {
  path: GraphPath;
  beta: number;
  capped: boolean;
}

function within(path: GraphPath, fastest: GraphPath, ratio: number, extraSeconds: number) {
  return path.seconds <= Math.min(fastest.seconds * ratio, fastest.seconds + extraSeconds) + 1;
}

function pickVariant(g: CityGraph, s: EdgeScores, a: Snap, b: Snap, fastest: GraphPath, betas: number[], ratio: number, extra: number): Variant {
  for (const beta of betas) {
    const p = findPath(g, s, a, b, beta);
    if (p && within(p, fastest, ratio, extra)) return { path: p, beta, capped: beta !== betas[0] };
  }
  return { path: fastest, beta: 0, capped: true };
}

// --------------------------------------------------------------------------- statistics

interface PathStats {
  meters: number;
  seconds: number;
  avgSafety: number;
  p10Safety: number;
  factors: FactorBreakdown;
  darkMeters: number;       // estimated or mapped lighting below 0.35
  litMappedMeters: number;  // mapped as lit (tag or street lamps)
  unknownLightMeters: number;
  openPlaces: number;
  minPoliceM: number;
  tunnels: number;
  steps: number;
  unpavedMeters: number;
  incidentMeters: number;
  noSidewalkBusyMeters: number;
  satelliteDarkMeters: number;
  openCountryMeters: number;
}

function statsFor(g: CityGraph, s: EdgeScores, path: GraphPath): PathStats {
  let meters = 0, sumS = 0, sumL = 0, sumA = 0, sumH = 0, sumT = 0, sumI = 0;
  let dark = 0, litMapped = 0, unknownLight = 0, open = 0, tunnels = 0, steps = 0, unpaved = 0, incidentM = 0, noSidewalk = 0;
  let minPolice = Infinity, satDark = 0, openCountry = 0;
  const pieces: Array<[number, number]> = [];
  for (const st of path.steps) {
    const e = st.edge;
    const m = g.edgeLen[e] * Math.abs(st.to - st.from);
    meters += m;
    sumS += s.safety[e] * m;
    sumL += s.lighting[e] * m;
    sumA += s.activity[e] * m;
    sumH += s.help[e] * m;
    sumT += s.transit[e] * m;
    sumI += s.incident[e] * m;
    pieces.push([s.safety[e], m]);
    if (s.lighting[e] < DARK_BELOW) dark += m;
    if (s.lightingMapped[e] && s.lighting[e] >= 0.7) litMapped += m;
    if (!s.lightingMapped[e]) unknownLight += m;
    open += s.openPlaces[e] * Math.abs(st.to - st.from);
    const f = g.edgeFlags[e];
    if (f & FLAG.TUNNEL) tunnels++;
    if (g.edgeClass[e] === 13) steps++;
    if (f & FLAG.UNPAVED) unpaved += m;
    if (s.incident[e] > 0.05) incidentM += m;
    if (s.satelliteDark[e]) satDark += m;
    if (s.openCountry[e]) openCountry += m;
    if (s.mode === 'foot' && f & FLAG.SIDEWALK_NO && g.edgeClass[e] <= 3) noSidewalk += m;
    if (g.edgePoliceM[e] !== NO_FACILITY) minPolice = Math.min(minPolice, g.edgePoliceM[e]);
  }
  const M = Math.max(1, meters);
  pieces.sort((x, y) => x[0] - y[0]);
  let acc = 0, p10 = pieces.length ? pieces[0][0] : 0;
  for (const [sv, m] of pieces) {
    acc += m;
    p10 = sv;
    if (acc >= 0.1 * M) break;
  }
  const avg = sumS / M;
  return {
    meters, seconds: path.seconds, avgSafety: avg, p10Safety: p10,
    factors: {
      lighting: round2(sumL / M), activity: round2(sumA / M), transit: round2(sumT / M), emergency: round2(sumH / M),
      incidentPenalty: round2(sumI / M), compositeScore: routeScore(avg, p10),
    },
    darkMeters: dark, litMappedMeters: litMapped, unknownLightMeters: unknownLight, openPlaces: Math.round(open),
    minPoliceM: minPolice, tunnels, steps, unpavedMeters: unpaved, incidentMeters: incidentM, noSidewalkBusyMeters: noSidewalk,
    satelliteDarkMeters: satDark, openCountryMeters: openCountry,
  };
}

/** Route score 0–100: mostly the average, but the worst stretches pull it down. */
function routeScore(avg: number, p10: number) {
  return Math.max(0, Math.min(100, Math.round(100 * (0.8 * avg + 0.2 * p10))));
}

function round2(v: number) {
  return Math.round(v * 100) / 100;
}

function km(m: number) {
  return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 10) * 10} m`;
}

export function formatHour(hourOfWeek: number) {
  const h = hourOfWeek % 24;
  const suffix = h < 12 ? 'am' : 'pm';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12} ${suffix}`;
}

// --------------------------------------------------------------------------- geometry & instructions

function pathCoordinates(g: CityGraph, path: GraphPath): [number, number][] {
  const out: [number, number][] = [];
  for (const st of path.steps) {
    const pts = edgeSlice(g, st.edge, st.from, st.to);
    for (const p of pts) {
      const last = out[out.length - 1];
      if (!last || Math.abs(last[0] - p[0]) > 1e-7 || Math.abs(last[1] - p[1]) > 1e-7) out.push(p);
    }
  }
  return out;
}

function bearing(a: [number, number], b: [number, number]) {
  const y = Math.sin(((b[1] - a[1]) * Math.PI) / 180) * Math.cos((b[0] * Math.PI) / 180);
  const x = Math.cos((a[0] * Math.PI) / 180) * Math.sin((b[0] * Math.PI) / 180)
    - Math.sin((a[0] * Math.PI) / 180) * Math.cos((b[0] * Math.PI) / 180) * Math.cos(((b[1] - a[1]) * Math.PI) / 180);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function roadLabel(g: CityGraph, e: number) {
  const name = g.header.names[g.edgeName[e]];
  if (name) return name;
  const cls = edgeClassName(g, e);
  if (cls === 'footway' || cls === 'pedestrian') return 'footpath';
  if (cls === 'path' || cls === 'track') return 'unpaved path';
  if (cls === 'steps') return 'steps';
  if (cls === 'service') return 'service lane';
  return 'unnamed road';
}

function legacyRoadClass(cls: string): RoadClass {
  switch (cls) {
    case 'motorway': case 'trunk': return 'trunk';
    case 'primary': return 'primary';
    case 'secondary': return 'secondary';
    case 'tertiary': return 'tertiary';
    case 'service': return 'service';
    case 'path': case 'track': case 'steps': return 'alley';
    default: return 'residential';
  }
}

function lightingWords(s: EdgeScores, e: number) {
  const L = s.lighting[e];
  if (s.lightingMapped[e]) return L >= 0.7 ? 'mapped as lit' : 'mapped as unlit';
  return L >= 0.55 ? 'probably lit (estimate)' : L >= DARK_BELOW ? 'lighting unknown' : 'probably dark (estimate)';
}

function buildSegments(g: CityGraph, s: EdgeScores, path: GraphPath): SegmentDetail[] {
  const segs: SegmentDetail[] = [];
  let cur: { key: string; edges: PathStep[] } | null = null;
  const flush = () => {
    if (!cur) return;
    const fake: GraphPath = { steps: cur.edges, seconds: 0, meters: 0, cost: 0 };
    const st = statsFor(g, s, fake);
    const e0 = cur.edges[0].edge;
    const notes = [`Lighting: ${lightingWords(s, e0)}`];
    if (st.openPlaces > 0) notes.push(`${st.openPlaces} place${st.openPlaces === 1 ? '' : 's'} likely open at ${formatHour(s.hourOfWeek)}`);
    if (st.tunnels) notes.push('Underpass or covered passage');
    if (st.steps) notes.push('Steps');
    if (st.incidentMeters > 0) notes.push('Recent citizen report nearby');
    segs.push({
      edgeId: `e${e0}`,
      name: roadLabel(g, e0),
      roadClass: legacyRoadClass(edgeClassName(g, e0)),
      lengthMeters: Math.round(st.meters),
      factors: st.factors,
      coordinates: pathCoordinates(g, fake),
      illuminationSource: s.lightingMapped[e0] ? 'Direct OSM Tag' : 'Hierarchical Baseline & Spillover Proxy',
      keySafetyNotes: notes,
    });
    cur = null;
  };
  for (const st of path.steps) {
    const key = `${g.edgeName[st.edge]}|${g.edgeClass[st.edge]}|${s.lightingMapped[st.edge]}|${s.lighting[st.edge] >= 0.55 ? 1 : 0}`;
    if (!cur || cur.key !== key) {
      flush();
      cur = { key, edges: [] };
    }
    cur.edges.push(st);
  }
  flush();
  return segs;
}

function buildManeuvers(g: CityGraph, s: EdgeScores, path: GraphPath, coords: [number, number][]): RouteManeuver[] {
  const out: RouteManeuver[] = [];
  if (coords.length < 2) return out;
  const steps = path.steps;
  const legStart = (i: number) => edgeSlice(g, steps[i].edge, steps[i].from, steps[i].to);
  let pending = { meters: 0, seconds: 0 };
  let current = legStart(0);
  out.push({
    id: 'm0', type: 'depart', instruction: `Head off on ${roadLabel(g, steps[0].edge)}`, roadName: roadLabel(g, steps[0].edge),
    coordinates: current[0], distanceMeters: 0, durationSeconds: 0, safetyScore: Math.round(s.safety[steps[0].edge] * 100),
    lightingLux: 0, isRecommended: true, bearing: Math.round(bearing(current[0], current[Math.min(1, current.length - 1)])),
  });
  for (let i = 0; i < steps.length; i++) {
    const part = Math.abs(steps[i].to - steps[i].from);
    pending.meters += g.edgeLen[steps[i].edge] * part;
    pending.seconds += s.seconds[steps[i].edge] * part;
    if (i === steps.length - 1) break;
    const next = legStart(i + 1);
    const inB = bearing(current[Math.max(0, current.length - 2)], current[current.length - 1]);
    const outB = bearing(next[0], next[Math.min(1, next.length - 1)]);
    let diff = outB - inB;
    while (diff > 180) diff -= 360;
    while (diff < -180) diff += 360;
    const sameName = g.edgeName[steps[i].edge] === g.edgeName[steps[i + 1].edge] && g.edgeName[steps[i].edge] !== 0;
    if (Math.abs(diff) >= 35 || (!sameName && Math.abs(diff) >= 15)) {
      const abs = Math.abs(diff);
      const side = diff > 0 ? 'right' : 'left';
      const modifier = (abs > 150 ? 'uturn' : abs > 110 ? `sharp ${side}` : abs < 35 ? `slight ${side}` : side) as RouteManeuver['modifier'];
      const name = roadLabel(g, steps[i + 1].edge);
      const e = steps[i + 1].edge;
      out[out.length - 1].distanceMeters = Math.round(pending.meters);
      out[out.length - 1].durationSeconds = Math.round(pending.seconds);
      out.push({
        id: `m${out.length}`, type: modifier === 'uturn' ? 'uturn' : 'turn', modifier,
        instruction: modifier === 'uturn' ? `Turn around onto ${name}` : `Turn ${modifier} onto ${name}`,
        roadName: name, coordinates: next[0], distanceMeters: 0, durationSeconds: 0,
        safetyScore: Math.round(s.safety[e] * 100), lightingLux: 0, isRecommended: true, bearing: Math.round(outB),
        warningAlert: s.darkness > 0.4 && s.lighting[e] < DARK_BELOW ? 'Next stretch is likely dark' : undefined,
      });
      pending = { meters: 0, seconds: 0 };
    }
    current = next;
  }
  out[out.length - 1].distanceMeters = Math.round(pending.meters);
  out[out.length - 1].durationSeconds = Math.round(pending.seconds);
  const end = coords[coords.length - 1];
  out.push({
    id: `m${out.length}`, type: 'arrive', instruction: 'Arrive at your destination', roadName: roadLabel(g, steps[steps.length - 1].edge),
    coordinates: end, distanceMeters: 0, durationSeconds: 0, safetyScore: Math.round(s.safety[steps[steps.length - 1].edge] * 100),
    lightingLux: 0, isRecommended: true,
  });
  return out;
}

// --------------------------------------------------------------------------- explanation

function explain(s: EdgeScores, st: PathStats, kind: 'fastest' | 'safe' | 'balanced', fastest: PathStats, capped: boolean): { reasons: string[]; warning?: string } {
  const reasons: string[] = [];
  const at = formatHour(s.hourOfWeek);
  const night = s.darkness >= 0.5;

  if (kind !== 'fastest') {
    const extraMin = Math.round((st.seconds - fastest.seconds) / 60);
    const darkSaved = fastest.darkMeters - st.darkMeters;
    if (st.seconds - fastest.seconds < 30 && Math.abs(st.meters - fastest.meters) < 50) {
      reasons.push('Same as the fastest route: no safer option nearby that stays within the time limit.');
    } else {
      const bits: string[] = [];
      if (night && darkSaved > 50) bits.push(`avoids ${km(darkSaved)} of likely-dark road`);
      if (st.openPlaces > fastest.openPlaces) bits.push(`passes ${st.openPlaces - fastest.openPlaces} more open places`);
      if (fastest.tunnels > st.tunnels) bits.push('skips an underpass');
      if (fastest.incidentMeters > st.incidentMeters + 20) bits.push('stays away from recent citizen reports');
      const time = extraMin <= 0 ? 'no extra time' : `about ${extraMin} min longer`;
      reasons.push(bits.length ? `Compared with the fastest route: ${bits.join(', ')} (${time}).` : `Scores higher for safety than the fastest route (${time}).`);
    }
    if (capped && kind === 'safe') reasons.push('A safer path may exist, but it would take much longer, so this one is kept within 1.6× the fastest time.');
  }

  if (st.litMappedMeters > 0) reasons.push(`${km(st.litMappedMeters)} of ${km(st.meters)} is on roads mapped as lit.`);
  if (night && st.darkMeters > 50) reasons.push(`${km(st.darkMeters)} is on roads that are unlit or probably dark.`);
  if (st.openPlaces > 0) reasons.push(`Passes about ${st.openPlaces} place${st.openPlaces === 1 ? '' : 's'} likely open at ${at} (shops, eateries, fuel, pharmacies).`);
  else if (night) reasons.push(`No places along this route are known to be open at ${at}.`);
  if (Number.isFinite(st.minPoliceM) && st.minPoliceM < 1500) reasons.push(`Comes within ${km(st.minPoliceM)} of a police station.`);
  if (st.tunnels) reasons.push('Includes an underpass or covered passage.');
  if (st.steps) reasons.push('Includes steps.');
  if (st.unpavedMeters > 50) reasons.push(`${km(st.unpavedMeters)} is unpaved.`);
  if (st.noSidewalkBusyMeters > 100) reasons.push(`${km(st.noSidewalkBusyMeters)} is along a busy road with no footpath mapped.`);
  if (st.incidentMeters > 0) reasons.push('Passes near a recent citizen report.');
  if (night && st.satelliteDarkMeters > 200) reasons.push(`${km(st.satelliteDarkMeters)} shows no light in NASA satellite images at night.`);
  if (night && st.openCountryMeters > 500) reasons.push(`${km(st.openCountryMeters)} runs through open country with no buildings nearby.`);
  if (st.unknownLightMeters > st.meters * 0.5) reasons.push('Lighting is not mapped for most of this route, so it is estimated from the road type and open places.');

  let warning: string | undefined;
  if (night && st.darkMeters > 150) warning = `Includes ${km(st.darkMeters)} of road that is unlit or probably dark at ${at}.`;
  else if (st.tunnels && night) warning = 'Includes an underpass at night.';
  return { reasons, warning };
}

// --------------------------------------------------------------------------- public

export interface CityRouteOptions {
  departure?: Date;
  events?: DynamicEvent[];
}

const NAMES: Record<'fastest' | 'safe' | 'balanced', { id: string; name: string; tagline: string }> = {
  fastest: { id: 'route_fastest', name: 'Fastest', tagline: 'Least travel time; not chosen for safety' },
  safe: { id: 'route_safe', name: 'Safest', tagline: 'Prefers lit, busy roads with places open at this hour' },
  balanced: { id: 'route_swift_safe', name: 'Balanced', tagline: 'A little longer for a better safety score' },
};

export function planCityRoutes(
  g: CityGraph,
  origin: [number, number],
  dest: [number, number],
  profile: TravelProfile,
  options: CityRouteOptions = {}
): RouteCollection {
  const when = options.departure ?? new Date();
  const s = scoreEdges(g, profile, when, options.events ?? []);
  const a = snapToRoad(g, origin, s);
  if (!a) throw new CityRouteError('No road found within 400 m of the starting point.', 'no_road_near_start');
  const b = snapToRoad(g, dest, s);
  if (!b) throw new CityRouteError('No road found within 400 m of the destination.', 'no_road_near_end');

  const fastestPath = findPath(g, s, a, b, 0);
  if (!fastestPath) throw new CityRouteError('These two points are not connected by roads this travel mode can use.', 'no_path');
  const safeV = pickVariant(g, s, a, b, fastestPath, SAFEST_BETAS, 1.6, 20 * 60);
  const balV = pickVariant(g, s, a, b, fastestPath, BALANCED_BETAS, 1.25, 8 * 60);

  const fastestStats = statsFor(g, s, fastestPath);
  const sources = ['OpenStreetMap'];
  if (g.edgeNight && g.edgeNight.some(v => v !== 255)) sources.push('NASA night-light satellite data');
  if (g.edgeBuilt && g.edgeBuilt.some(v => v !== 255)) sources.push('EU built-up area maps');
  if (/Mapillary/.test(g.header.attribution)) sources.push('streetlights seen in Mapillary photos');
  const dataNote = `Safety estimate for ${formatHour(s.hourOfWeek)} from ${sources.join(', ')}${g.header.osmDataAt ? ` (map data ${g.header.osmDataAt.slice(0, 10)})` : ''}. It is a guide, not a guarantee.`;

  const make = (kind: 'fastest' | 'safe' | 'balanced', v: Variant): RouteOption => {
    const st = kind === 'fastest' ? fastestStats : statsFor(g, s, v.path);
    const coords = pathCoordinates(g, v.path);
    const { reasons, warning } = explain(s, st, kind, fastestStats, v.capped);
    reasons.push(dataNote);
    return {
      id: NAMES[kind].id,
      name: NAMES[kind].name,
      tagline: NAMES[kind].tagline,
      routeType: kind,
      travelProfile: profile,
      distanceMeters: Math.round(st.meters + a.distanceM + b.distanceM),
      durationMinutes: Math.max(1, Math.round(st.seconds / 60)),
      safetyScore: st.factors.compositeScore,
      betaUsed: v.beta,
      factors: st.factors,
      coordinates: coords,
      segments: buildSegments(g, s, v.path),
      reasons,
      maneuvers: buildManeuvers(g, s, v.path, coords),
      isRecommendedNightRoute: kind === 'safe' && s.darkness >= 0.5,
      warningNotice: warning,
      engineSource: 'lantern_city_graph',
      isOfflineSynthetic: false,
      alternativesFound: 0,
    };
  };

  const fastest = make('fastest', { path: fastestPath, beta: 0, capped: false });
  const safe = make('safe', safeV);
  const balanced = make('balanced', balV);
  const sameSafe = safe.coordinates.length === fastest.coordinates.length && Math.abs(safe.distanceMeters - fastest.distanceMeters) < 5;
  const sameBal = balanced.coordinates.length === fastest.coordinates.length && Math.abs(balanced.distanceMeters - fastest.distanceMeters) < 5;
  if (sameSafe) {
    safe.sameCorridorAsFastest = true;
    safe.isIdenticalToOtherRoutes = true;
    safe.sameRouteReason = 'No safer path within the time limit; the fastest route is also the best-scoring one.';
  }
  if (sameBal) {
    balanced.sameCorridorAsFastest = true;
    balanced.isIdenticalToOtherRoutes = true;
    balanced.sameRouteReason = 'No safer path within the time limit for a balanced route.';
  }
  const distinct = 1 + (sameSafe ? 0 : 1) + (sameBal || (Math.abs(balanced.distanceMeters - safe.distanceMeters) < 5 && balanced.coordinates.length === safe.coordinates.length) ? 0 : 1);
  for (const r of [fastest, safe, balanced]) r.alternativesFound = distinct;

  const transit: RouteOption = {
    ...balanced,
    id: 'route_transit',
    name: 'Road route',
    routeType: 'transit',
    tagline: 'Road route; no live bus or train times',
    reasons: ['Live bus and train times are not available yet; this is the balanced road route.', ...balanced.reasons],
  };

  return { safe, swiftSafe: balanced, fastest, transit, balanced };
}
