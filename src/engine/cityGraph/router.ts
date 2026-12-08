/**
 * Shortest-path search over a city road file (A* with a binary heap).
 * Works for walking (ignores one-way rules), two-wheelers and cars (follow one-way rules).
 */
import { CityGraph, FLAG, edgeCoordinates } from './format';
import { EdgeScores, GraphMode, edgeCost } from './scoring';

const MAX_SPEED_MPS: Record<GraphMode, number> = { foot: 1.3, two_wheeler: 50 / 3.6, car: 70 / 3.6 };
const SNAP_LIMIT_M = 400;

export interface Snap {
  edge: number;
  /** Position along the edge from node u (0) to node v (1), by length. */
  frac: number;
  point: [number, number];
  distanceM: number;
}

export interface PathStep {
  edge: number;
  /** Traversed from u to v. */
  forward: boolean;
  /** Fraction of the edge used at the start/end of the trip (1 for whole edges). */
  from: number;
  to: number;
}

export interface GraphPath {
  steps: PathStep[];
  seconds: number;
  meters: number;
  cost: number;
}

// --------------------------------------------------------------------------- spatial index

interface SpatialIndex {
  cell: number;
  cells: Map<number, number[]>;
}
const INDEX_CACHE = new WeakMap<CityGraph, SpatialIndex>();
const CELL_DEG = 0.002; // about 220 m

function cellKey(ix: number, iy: number) {
  return ix * 1_000_003 + iy;
}

function spatialIndex(g: CityGraph): SpatialIndex {
  const cached = INDEX_CACHE.get(g);
  if (cached) return cached;
  const cells = new Map<number, number[]>();
  for (let e = 0; e < g.header.edges; e++) {
    const pts = edgeCoordinates(g, e);
    const seen = new Set<number>();
    for (let i = 0; i < pts.length - 1; i++) {
      const [aLat, aLon] = pts[i];
      const [bLat, bLon] = pts[i + 1];
      const steps = Math.max(1, Math.ceil(Math.max(Math.abs(bLat - aLat), Math.abs(bLon - aLon)) / (CELL_DEG / 2)));
      for (let s = 0; s <= steps; s++) {
        const lat = aLat + ((bLat - aLat) * s) / steps;
        const lon = aLon + ((bLon - aLon) * s) / steps;
        const key = cellKey(Math.floor(lon / CELL_DEG), Math.floor(lat / CELL_DEG));
        if (seen.has(key)) continue;
        seen.add(key);
        let list = cells.get(key);
        if (!list) cells.set(key, (list = []));
        list.push(e);
      }
    }
  }
  const idx = { cell: CELL_DEG, cells };
  INDEX_CACHE.set(g, idx);
  return idx;
}

function projectOnEdge(g: CityGraph, e: number, p: [number, number]) {
  const pts = edgeCoordinates(g, e);
  const kx = 111320 * Math.cos((p[0] * Math.PI) / 180);
  const ky = 110540;
  let best = { d: Infinity, along: 0, point: pts[0] as [number, number] };
  let walked = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const ax = (pts[i][1] - p[1]) * kx, ay = (pts[i][0] - p[0]) * ky;
    const bx = (pts[i + 1][1] - p[1]) * kx, by = (pts[i + 1][0] - p[0]) * ky;
    const dx = bx - ax, dy = by - ay;
    const L2 = dx * dx + dy * dy;
    const segLen = Math.sqrt(L2);
    const t = L2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L2));
    const d = Math.hypot(ax + t * dx, ay + t * dy);
    if (d < best.d) {
      best = {
        d,
        along: walked + t * segLen,
        point: [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t],
      };
    }
    walked += segLen;
  }
  return { distanceM: best.d, frac: walked > 0 ? best.along / walked : 0, point: best.point };
}

/** Nearest road the given mode may use, within 400 m. */
export function snapToRoad(g: CityGraph, p: [number, number], scores: EdgeScores): Snap | null {
  const idx = spatialIndex(g);
  const ix = Math.floor(p[1] / idx.cell);
  const iy = Math.floor(p[0] / idx.cell);
  let best: Snap | null = null;
  for (let ring = 0; ring <= 2; ring++) {
    for (let i = ix - ring; i <= ix + ring; i++) {
      for (let j = iy - ring; j <= iy + ring; j++) {
        if (Math.max(Math.abs(i - ix), Math.abs(j - iy)) !== ring) continue;
        for (const e of idx.cells.get(cellKey(i, j)) ?? []) {
          if (!Number.isFinite(scores.seconds[e])) continue;
          const pr = projectOnEdge(g, e, p);
          if (pr.distanceM <= SNAP_LIMIT_M && (!best || pr.distanceM < best.distanceM)) {
            best = { edge: e, frac: pr.frac, point: pr.point, distanceM: pr.distanceM };
          }
        }
      }
    }
    // A road found in ring r is within r+1 cells; nothing in the next ring can beat it by much.
    if (best !== null && (best as Snap).distanceM < ring * 200) break;
  }
  return best;
}

// --------------------------------------------------------------------------- A*

function canTraverse(flags: number, mode: GraphMode, forward: boolean): boolean {
  if (mode === 'foot') return true;
  if (forward) return (flags & FLAG.ONEWAY_REV) === 0;
  return (flags & FLAG.ONEWAY_FWD) === 0;
}

class Heap {
  private keys: number[] = [];
  private vals: number[] = [];
  get size() {
    return this.keys.length;
  }
  push(key: number, val: number) {
    const k = this.keys, v = this.vals;
    let i = k.length;
    k.push(key);
    v.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= key) break;
      k[i] = k[p];
      v[i] = v[p];
      i = p;
    }
    k[i] = key;
    v[i] = val;
  }
  pop(): number {
    const k = this.keys, v = this.vals;
    const top = v[0];
    const lastK = k.pop()!;
    const lastV = v.pop()!;
    if (k.length > 0) {
      let i = 0;
      const n = k.length;
      while (true) {
        const l = 2 * i + 1;
        if (l >= n) break;
        const r = l + 1;
        const c = r < n && k[r] < k[l] ? r : l;
        if (k[c] >= lastK) break;
        k[i] = k[c];
        v[i] = v[c];
        i = c;
      }
      k[i] = lastK;
      v[i] = lastV;
    }
    return top;
  }
}

function metersApprox(lat1: number, lon1: number, lat2: number, lon2: number) {
  const kx = 111320 * Math.cos(((lat1 + lat2) / 2) * (Math.PI / 180));
  return Math.hypot((lon2 - lon1) * kx, (lat2 - lat1) * 110540);
}

/**
 * Lowest-cost path between two snapped points. beta = 0 gives the fastest path; higher beta
 * trades time for safety.
 */
export function findPath(g: CityGraph, scores: EdgeScores, from: Snap, to: Snap, beta: number): GraphPath | null {
  const N = g.header.nodes;
  const mode = scores.mode;
  const vmax = MAX_SPEED_MPS[mode];
  const cost = (e: number) => edgeCost(scores, e, beta);

  const dist = new Float64Array(N).fill(Infinity);
  const prevEdge = new Int32Array(N).fill(-1);
  const prevNode = new Int32Array(N).fill(-1);
  const closed = new Uint8Array(N);
  const heap = new Heap();
  const tLat = to.point[0], tLon = to.point[1];
  const h = (n: number) => (metersApprox(g.nodeLat[n], g.nodeLon[n], tLat, tLon) * 0.98) / vmax;

  // Leaving the start point: towards u (backwards) and/or towards v (forwards).
  const sf = g.edgeFlags[from.edge];
  const sc = cost(from.edge);
  if (canTraverse(sf, mode, false)) {
    const n = g.edgeU[from.edge];
    const c = sc * from.frac;
    if (c < dist[n]) { dist[n] = c; heap.push(c + h(n), n); }
  }
  if (canTraverse(sf, mode, true)) {
    const n = g.edgeV[from.edge];
    const c = sc * (1 - from.frac);
    if (c < dist[n]) { dist[n] = c; heap.push(c + h(n), n); }
  }

  // Same road: going straight along it may be best.
  let best = Infinity;
  let bestEnd: { node: number; forward: boolean } | null = null;
  let direct: PathStep | null = null;
  if (from.edge === to.edge) {
    const forward = to.frac >= from.frac;
    if (canTraverse(sf, mode, forward)) {
      best = sc * Math.abs(to.frac - from.frac);
      direct = { edge: from.edge, forward, from: from.frac, to: to.frac };
    }
  }

  // Arriving at the target point: from u going forwards, or from v going backwards.
  const tf = g.edgeFlags[to.edge];
  const tc = cost(to.edge);
  const tu = g.edgeU[to.edge];
  const tv = g.edgeV[to.edge];
  const arriveFromU = canTraverse(tf, mode, true) ? tc * to.frac : Infinity;
  const arriveFromV = canTraverse(tf, mode, false) ? tc * (1 - to.frac) : Infinity;

  while (heap.size > 0) {
    const n = heap.pop();
    if (closed[n]) continue;
    closed[n] = 1;
    const dn = dist[n];
    if (dn + h(n) >= best) break;
    if (n === tu && dn + arriveFromU < best) {
      best = dn + arriveFromU;
      bestEnd = { node: n, forward: true };
      direct = null;
    }
    if (n === tv && dn + arriveFromV < best) {
      best = dn + arriveFromV;
      bestEnd = { node: n, forward: false };
      direct = null;
    }
    for (let k = g.adjOff[n]; k < g.adjOff[n + 1]; k++) {
      const e = g.adjEdge[k];
      const m = g.adjTo[k];
      if (closed[m]) continue;
      const forward = g.edgeU[e] === n;
      if (!canTraverse(g.edgeFlags[e], mode, forward)) continue;
      const c = cost(e);
      if (!Number.isFinite(c)) continue;
      const nd = dn + c;
      if (nd < dist[m]) {
        dist[m] = nd;
        prevEdge[m] = e;
        prevNode[m] = n;
        heap.push(nd + h(m), m);
      }
    }
  }

  if (!Number.isFinite(best)) return null;

  let steps: PathStep[];
  if (direct) {
    steps = [direct];
  } else {
    const end = bestEnd!;
    const middle: PathStep[] = [];
    let n = end.node;
    while (prevEdge[n] !== -1) {
      const e = prevEdge[n];
      const p = prevNode[n];
      const fwd = g.edgeU[e] === p;
      middle.unshift({ edge: e, forward: fwd, from: fwd ? 0 : 1, to: fwd ? 1 : 0 });
      n = p;
    }
    // n is now the node reached first from the start point.
    const startForward = n === g.edgeV[from.edge];
    const first: PathStep = startForward
      ? { edge: from.edge, forward: true, from: from.frac, to: 1 }
      : { edge: from.edge, forward: false, from: from.frac, to: 0 };
    const last: PathStep = end.forward
      ? { edge: to.edge, forward: true, from: 0, to: to.frac }
      : { edge: to.edge, forward: false, from: 1, to: to.frac };
    steps = [first, ...middle, last].filter(s => Math.abs(s.to - s.from) > 1e-6);
  }

  let seconds = 0;
  let meters = 0;
  for (const s of steps) {
    const part = Math.abs(s.to - s.from);
    seconds += scores.seconds[s.edge] * part;
    meters += g.edgeLen[s.edge] * part;
  }
  return { steps, seconds, meters, cost: best };
}

/** Coordinates of part of an edge, from fraction a to fraction b (b < a walks it backwards). */
export function edgeSlice(g: CityGraph, e: number, a: number, b: number): [number, number][] {
  const pts = edgeCoordinates(g, e);
  const cum = [0];
  for (let i = 1; i < pts.length; i++) {
    cum.push(cum[i - 1] + metersApprox(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]));
  }
  const total = cum[cum.length - 1] || 1;
  const at = (f: number): [number, number] => {
    const target = f * total;
    for (let i = 1; i < pts.length; i++) {
      if (cum[i] >= target) {
        const seg = cum[i] - cum[i - 1] || 1;
        const t = (target - cum[i - 1]) / seg;
        return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t];
      }
    }
    return pts[pts.length - 1];
  };
  const lo = Math.min(a, b), hi = Math.max(a, b);
  const out: [number, number][] = [at(lo)];
  for (let i = 1; i < pts.length - 1; i++) {
    const f = cum[i] / total;
    if (f > lo && f < hi) out.push(pts[i]);
  }
  out.push(at(hi));
  return b < a ? out.reverse() : out;
}
