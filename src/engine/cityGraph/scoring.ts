/**
 * Night-aware safety scoring for every road piece in a city road file.
 *
 * Each road gets five factors in [0, 1], then a weighted safety score that depends on the
 * hour of travel: lighting matters most after dark, people and open places matter all day.
 *   lighting  – mapped lighting / street lamps, otherwise an estimate from the road type
 *               plus light from places that are open at that hour (marked as estimated)
 *   activity  – how many places along the road are open at that hour, plus typical traffic
 *   help      – how close the road comes to a police station or hospital
 *   transit   – how close to a bus stop or station
 *   isolation – underpasses, steps, dirt paths and tracks
 * Citizen reports near a road lower its score.
 *
 * These are estimates from OpenStreetMap, not guarantees; the route explanation says so.
 */
import type { DynamicEvent, TravelProfile } from '../../types/routing';
import { CityGraph, FLAG, NO_FACILITY, isOpenAt, edgeCoordinates } from './format';

// Index = road class number in the file (see ROAD_CLASSES).
//                        mwy  trk  pri  sec  ter  unc  res  liv  svc  ped  foot path trck stps cyc
const LIGHT_PRIOR =      [0.6, .65, .65, .55, .45, .30, .35, .35, .25, .50, .30, .10, .05, .30, .30];
const NIGHT_TRAFFIC =    [0.3, .55, .60, .50, .40, .25, .25, .25, .10, .40, .10, .03, .02, .10, .10];
const SPEED_TWO_KMH =    [0,   50,  38,  32,  28,  24,  20,  12,  14,  0,   0,   0,   10,  0,   0];
const SPEED_CAR_KMH =    [70,  50,  36,  30,  26,  22,  18,  10,  12,  0,   0,   0,   8,   0,   0];
const WALK_MPS = 1.3;
/** Lighting below this counts as "probably dark" in explanations and warnings. */
export const DARK_BELOW = 0.3;
const STEPS_MPS = 0.6;

export type GraphMode = 'foot' | 'two_wheeler' | 'car';

export function graphModeFor(profile: TravelProfile): GraphMode {
  if (profile === 'two_wheeler') return 'two_wheeler';
  if (profile === 'four_wheeler') return 'car';
  return 'foot'; // pedestrian, and the walking parts of transit trips
}

/** Hour of the week (Monday 00:00 = 0) in India Standard Time. */
export function hourOfWeekIST(date: Date): number {
  const ist = new Date(date.getTime() + 5.5 * 3600000);
  const day = (ist.getUTCDay() + 6) % 7; // Monday = 0
  return day * 24 + ist.getUTCHours();
}

/** 0 = full daylight, 1 = full night (IST hours; India's sunset is roughly 18:00–19:00). */
export function darkness(hourOfDay: number): number {
  if (hourOfDay >= 7 && hourOfDay <= 17) return 0;
  if (hourOfDay === 6 || hourOfDay === 18) return 0.5;
  return 1;
}

export interface EdgeScores {
  hourOfWeek: number;
  darkness: number;
  mode: GraphMode;
  /** Travel time in seconds, or Infinity when the mode may not use the road. */
  seconds: Float32Array;
  safety: Float32Array;
  lighting: Float32Array;
  activity: Float32Array;
  help: Float32Array;
  transit: Float32Array;
  isolation: Float32Array;
  incident: Float32Array;
  /** Places open at that hour along the road (weighted by how sure the hours are). */
  openPlaces: Float32Array;
  lightingMapped: Uint8Array;
  /** 1 where the satellite sees (almost) no light at night. */
  satelliteDark: Uint8Array;
  /** 1 where the road runs through open country (no buildings nearby). */
  openCountry: Uint8Array;
}

const LN = Math.log1p;
/** Satellite night radiance (nW/cm²/sr) to 0–1: ≤1 is dark countryside, ≥40 a bright city centre. */
export function radianceToLight(rad: number): number {
  return Math.max(0, Math.min(1, (LN(rad) - LN(1)) / (LN(40) - LN(1))));
}

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

function metersBetween(a: [number, number], b: [number, number]): number {
  const kx = 111320 * Math.cos((a[0] * Math.PI) / 180);
  return Math.hypot((b[1] - a[1]) * kx, (b[0] - a[0]) * 110540);
}

function distanceToEdge(g: CityGraph, e: number, p: [number, number]): number {
  const pts = edgeCoordinates(g, e);
  const kx = 111320 * Math.cos((p[0] * Math.PI) / 180);
  const ky = 110540;
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const ax = (pts[i][1] - p[1]) * kx, ay = (pts[i][0] - p[0]) * ky;
    const bx = (pts[i + 1][1] - p[1]) * kx, by = (pts[i + 1][0] - p[0]) * ky;
    const dx = bx - ax, dy = by - ay;
    const L = dx * dx + dy * dy;
    const t = L === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L));
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}

/**
 * Live events near a road (citizen reports confirmed by several people, OSM roadworks):
 *   crowd_alert         – lowers the safety score of roads within 150 m
 *   streetlight_outage  – the road within 80 m counts as dark (also used for "deserted stretch"
 *                         reports, so it lowers the score a little too)
 *   road_closure        – roadworks/potholes: the road within 30 m becomes much slower
 */
interface EventEffects {
  incident: Float32Array;
  darkened: Uint8Array;
  slowdown: Float32Array;
}

function eventEffects(g: CityGraph, events: DynamicEvent[], now: number): EventEffects {
  const E = g.header.edges;
  const out: EventEffects = { incident: new Float32Array(E), darkened: new Uint8Array(E), slowdown: new Float32Array(E).fill(1) };
  const active = events.filter(ev => ev.active && Array.isArray(ev.coordinates) && Number.isFinite(ev.coordinates[0]));
  if (active.length === 0) return out;
  const tau = 14 * 86400 * 1000;
  for (let e = 0; e < g.header.edges; e++) {
    const mid: [number, number] = [
      (g.nodeLat[g.edgeU[e]] + g.nodeLat[g.edgeV[e]]) / 2,
      (g.nodeLon[g.edgeU[e]] + g.nodeLon[g.edgeV[e]]) / 2,
    ];
    let total = 0;
    for (const ev of active) {
      // Cheap reject before the exact distance.
      if (metersBetween(mid, ev.coordinates) > g.edgeLen[e] / 2 + 200) continue;
      const d = distanceToEdge(g, e, ev.coordinates);
      if (d > 150) continue;
      const sev = Math.max(0, Math.min(1, ev.severity));
      const age = Math.max(0, now - (ev.timestamp || now));
      const fresh = Math.exp(-age / tau);
      if (ev.type === 'road_closure') {
        if (d <= 30) out.slowdown[e] = Math.max(out.slowdown[e], 1 + 4 * sev);
        continue;
      }
      if (ev.type === 'streetlight_outage') {
        if (d <= 80) out.darkened[e] = 1;
        total += 0.4 * sev * (d <= 40 ? 1 : 1 - (d - 40) / 110) * fresh;
        continue;
      }
      total += sev * (d <= 40 ? 1 : 1 - (d - 40) / 110) * fresh;
    }
    out.incident[e] = Math.min(1, total);
  }
  return out;
}

export function scoreEdges(
  g: CityGraph,
  profile: TravelProfile,
  when: Date,
  events: DynamicEvent[] = []
): EdgeScores {
  const E = g.header.edges;
  const mode = graphModeFor(profile);
  const how = hourOfWeekIST(when);
  const dark = darkness(how % 24);

  const seconds = new Float32Array(E);
  const safety = new Float32Array(E);
  const lighting = new Float32Array(E);
  const activity = new Float32Array(E);
  const help = new Float32Array(E);
  const transit = new Float32Array(E);
  const isolation = new Float32Array(E);
  const openPlaces = new Float32Array(E);
  const lightingMapped = new Uint8Array(E);
  const satelliteDark = new Uint8Array(E);
  const openCountry = new Uint8Array(E);
  const effects = eventEffects(g, events, when.getTime());
  const incident = effects.incident;

  const vehicle = mode !== 'foot';
  // Weights: [lighting, activity, help, transit, not-isolated]
  const wNight = vehicle ? [0.40, 0.30, 0.15, 0.00, 0.15] : [0.35, 0.30, 0.15, 0.05, 0.15];
  const wDay = vehicle ? [0.05, 0.45, 0.20, 0.00, 0.30] : [0.05, 0.45, 0.20, 0.10, 0.20];
  const w = wNight.map((n, i) => lerp(wDay[i], n, dark));

  for (let e = 0; e < E; e++) {
    const cls = g.edgeClass[e];
    const flags = g.edgeFlags[e];
    const len = Math.max(1, g.edgeLen[e]);

    // Travel time for this mode.
    let speed = 0;
    if (mode === 'foot') {
      speed = flags & FLAG.FOOT ? (cls === 13 ? STEPS_MPS : WALK_MPS) : 0;
    } else if (mode === 'two_wheeler') {
      speed = flags & FLAG.TWO_WHEELER ? (SPEED_TWO_KMH[cls] || 15) / 3.6 : 0;
    } else {
      speed = flags & FLAG.CAR ? (SPEED_CAR_KMH[cls] || 12) / 3.6 : 0;
    }
    seconds[e] = speed > 0 ? (len / speed) * effects.slowdown[e] : Infinity;

    // Places open now along the road.
    let open = 0;
    for (let k = g.edgePlaceOff[e]; k < g.edgePlaceOff[e + 1]; k++) {
      const p = g.placeProfile[k];
      if (isOpenAt(g, p, how)) open += g.placeCount[k] * (g.profileWeight[p] / 100);
    }
    openPlaces[e] = open;
    const openPer100m = (open / Math.max(len, 50)) * 100;
    const placesTerm = 1 - Math.exp(-openPer100m / 1.5);

    // Lighting.
    const lamps = g.edgeLamps[e];
    const lampsPer100m = (lamps / len) * 100;
    let L: number;
    if (flags & FLAG.LIT_YES || lampsPer100m >= 1.5) {
      L = 0.95;
      lightingMapped[e] = 1;
    } else if (lamps > 0) {
      L = 0.7 + 0.2 * Math.min(1, lampsPer100m / 1.5);
      lightingMapped[e] = 1;
    } else if (flags & FLAG.LIT_NO) {
      L = 0.1;
      lightingMapped[e] = 1;
    } else {
      L = LIGHT_PRIOR[cls] ?? 0.3;
      if (flags & FLAG.TUNNEL) L = Math.min(L, 0.2);
      L = Math.min(0.9, L + Math.min(0.25, 0.05 * open)); // shop fronts and signs light the street
      const rad = g.edgeNight ? g.edgeNight[e] : 255;
      if (rad !== 255) {
        // The satellite (~500 m squares) cannot see single lanes, but when it sees no light at
        // all, the road cannot be well lit; in bright areas, roads for vehicles are usually lit.
        const sat = radianceToLight(rad);
        L = Math.min(L, 0.15 + 0.85 * sat);
        if (cls <= 8) L = Math.max(L, 0.2 + 0.4 * sat);
        if (rad < 1) satelliteDark[e] = 1;
      }
    }
    if (effects.darkened[e]) {
      L = Math.min(L, 0.15);
      lightingMapped[e] = 1; // reported by people, not estimated
    }
    lighting[e] = L;

    // Activity: typical traffic at this hour plus open places.
    const trafficPrior = Math.min(0.9, (NIGHT_TRAFFIC[cls] ?? 0.2) * lerp(1.4, 1, dark));
    const A = 1 - (1 - trafficPrior) * (1 - placesTerm);
    activity[e] = A;

    // Help nearby.
    const pol = g.edgePoliceM[e];
    const hos = g.edgeHospitalM[e];
    const Hp = pol === NO_FACILITY ? 0 : Math.exp(-pol / 800);
    const Hh = hos === NO_FACILITY ? 0 : 0.7 * Math.exp(-hos / 1200);
    help[e] = Math.max(Hp, Hh);

    const tr = g.edgeTransitM[e];
    transit[e] = tr === NO_FACILITY ? 0 : Math.exp(-tr / 400);

    // Isolation.
    let I = 0;
    if (mode === 'foot') {
      if (flags & FLAG.TUNNEL) I += 0.5;
      if (cls === 13) I += 0.25; // steps
      if (cls === 11) I += 0.35; // path
      if (cls === 12) I += 0.45; // track
      if (flags & FLAG.UNPAVED) I += 0.15;
    } else {
      if (cls === 12) I += 0.3;
      if (flags & FLAG.UNPAVED) I += 0.2;
    }
    const builtPct = g.edgeBuilt ? g.edgeBuilt[e] : 255;
    if (builtPct !== 255 && builtPct < 10) {
      // Open country (fields, ghats, forest): nobody around to help after dark.
      openCountry[e] = 1;
      I += mode === 'foot' ? 0.3 : 0.15;
    }
    I = Math.min(1, I * lerp(0.5, 1, dark));
    isolation[e] = I;

    const base = w[0] * L + w[1] * A + w[2] * help[e] + w[3] * transit[e] + w[4] * (1 - I);
    safety[e] = Math.max(0, Math.min(1, base - 0.6 * incident[e]));
  }

  return { hourOfWeek: how, darkness: dark, mode, seconds, safety, lighting, activity, help, transit, isolation, incident, openPlaces, lightingMapped, satelliteDark, openCountry };
}

/** Routing cost of an edge: travel time made heavier the less safe it is. */
export function edgeCost(scores: EdgeScores, e: number, beta: number): number {
  const t = scores.seconds[e];
  if (beta <= 0) return t;
  const danger = 1 - scores.safety[e];
  return t * (1 + beta * 3 * Math.pow(danger, 1.5));
}
