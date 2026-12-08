/**
 * Reads a Lantern city road file (.lsg) produced by scripts/build_safety_graph.py.
 *
 * Layout: "LSG1" | uint32 header length | JSON header | data block of typed arrays.
 * All numbers are little-endian; every array starts on a 4-byte boundary of the data block.
 */

export const ROAD_CLASSES = [
  'motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential',
  'living_street', 'service', 'pedestrian', 'footway', 'path', 'track', 'steps', 'cycleway',
] as const;
export type CityRoadClass = (typeof ROAD_CLASSES)[number];

export const PLACE_KINDS = ['food', 'shop', 'fuel', 'pharmacy', 'hospital', 'police', 'lodging', 'transit', 'entertainment'] as const;
export type PlaceKind = (typeof PLACE_KINDS)[number];

export const FLAG = {
  LIT_YES: 1 << 0,
  LIT_NO: 1 << 1,
  FOOT: 1 << 2,
  TWO_WHEELER: 1 << 3,
  CAR: 1 << 4,
  ONEWAY_FWD: 1 << 5,
  ONEWAY_REV: 1 << 6,
  TUNNEL: 1 << 7,
  BRIDGE: 1 << 8,
  SIDEWALK_YES: 1 << 9,
  SIDEWALK_NO: 1 << 10,
  UNPAVED: 1 << 11,
  LINK: 1 << 12,
} as const;

export const NO_FACILITY = 65535;

export interface CityGraphHeader {
  format: 'lantern-safety-graph';
  version: number;
  city: string;
  name: string;
  kind?: 'city' | 'tile' | 'main' | 'merged';
  tile?: string | null;
  bbox: [number, number, number, number]; // minLon, minLat, maxLon, maxLat
  builtAt: string;
  osmDataAt: string | null;
  attribution: string;
  enrichment?: {
    nightLights?: { source?: string; date?: string } | null;
    builtUp?: { source?: string; date?: string } | null;
    extraLamps?: { source?: string; added?: number } | null;
  };
  nodes: number;
  edges: number;
  classes: string[];
  placeKinds: string[];
  names: string[];
  stats?: Record<string, number>;
  sections: Array<{ name: string; type: string; offset: number; count: number }>;
}

export interface CityGraph {
  header: CityGraphHeader;
  nodeLat: Float64Array;
  nodeLon: Float64Array;
  /** OpenStreetMap node ids (version 2 files), used to join tiles. */
  nodeOsm: Float64Array | null;
  edgeU: Uint32Array;
  edgeV: Uint32Array;
  edgeLen: Float32Array;
  edgeName: Uint32Array;
  edgeGeomOff: Uint32Array;
  geomLat: Int32Array;
  geomLon: Int32Array;
  edgePlaceOff: Uint32Array;
  edgeFlags: Uint16Array;
  edgePoliceM: Uint16Array;
  edgeHospitalM: Uint16Array;
  edgeTransitM: Uint16Array;
  placeProfile: Uint16Array;
  edgeClass: Uint8Array;
  edgeLamps: Uint8Array;
  /** Average satellite night radiance along the road (nW/cm²/sr, 255 = no data), or null. */
  edgeNight: Uint8Array | null;
  /** Share of the road (0–100) with buildings nearby (255 = no data), or null. */
  edgeBuilt: Uint8Array | null;
  placeCount: Uint8Array;
  profileBits: Uint8Array;
  profileWeight: Uint8Array;
  profileKind: Uint8Array;
  /** Adjacency (both directions): for node n, entries adjOff[n]..adjOff[n+1] in adjEdge / adjTo. */
  adjOff: Uint32Array;
  adjEdge: Uint32Array;
  adjTo: Uint32Array;
}

const TYPED: Record<string, { ctor: { new (buf: ArrayBuffer, off: number, len: number): ArrayBufferView }; size: number }> = {
  i: { ctor: Int32Array, size: 4 },
  I: { ctor: Uint32Array, size: 4 },
  f: { ctor: Float32Array, size: 4 },
  H: { ctor: Uint16Array, size: 2 },
  B: { ctor: Uint8Array, size: 1 },
};

export class CityGraphFormatError extends Error {}

export function decodeCityGraph(buffer: ArrayBuffer): CityGraph {
  if (buffer.byteLength < 8) throw new CityGraphFormatError('Road file is empty or cut off.');
  const magic = new TextDecoder().decode(new Uint8Array(buffer, 0, 4));
  if (magic !== 'LSG1') throw new CityGraphFormatError('Not a Lantern road file.');
  const headerLen = new DataView(buffer).getUint32(4, true);
  if (8 + headerLen > buffer.byteLength) throw new CityGraphFormatError('Road file header is cut off.');
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, headerLen))) as CityGraphHeader;
  if (header.format !== 'lantern-safety-graph' || (header.version !== 1 && header.version !== 2)) {
    throw new CityGraphFormatError(`Unsupported road file version ${header.version}.`);
  }
  const base = 8 + headerLen;
  // Typed arrays need aligned offsets: copy the data block into a fresh buffer when the header
  // length leaves it unaligned (the builder pads, but be safe).
  let data = buffer;
  let dataBase = base;
  if (base % 4 !== 0) {
    data = buffer.slice(base);
    dataBase = 0;
  }
  const arrays: Record<string, ArrayBufferView> = {};
  for (const s of header.sections) {
    const t = TYPED[s.type];
    if (!t) throw new CityGraphFormatError(`Unknown array type ${s.type}.`);
    const start = dataBase + s.offset;
    if (start + s.count * t.size > data.byteLength) throw new CityGraphFormatError(`Road file is cut off (${s.name}).`);
    arrays[s.name] = new t.ctor(data, start, s.count);
  }
  const need = (name: string) => {
    const a = arrays[name];
    if (!a) throw new CityGraphFormatError(`Road file is missing ${name}.`);
    return a;
  };

  const latI = need('node_lat') as Int32Array;
  const lonI = need('node_lon') as Int32Array;
  const nodeLat = new Float64Array(latI.length);
  const nodeLon = new Float64Array(lonI.length);
  for (let i = 0; i < latI.length; i++) {
    nodeLat[i] = latI[i] / 1e6;
    nodeLon[i] = lonI[i] / 1e6;
  }

  let nodeOsm: Float64Array | null = null;
  if (arrays.node_osm_lo && arrays.node_osm_hi) {
    const lo = arrays.node_osm_lo as Uint32Array;
    const hi = arrays.node_osm_hi as Uint32Array;
    nodeOsm = new Float64Array(lo.length);
    for (let i = 0; i < lo.length; i++) nodeOsm[i] = hi[i] * 4294967296 + lo[i];
  }

  const edgeU = need('edge_u') as Uint32Array;
  const edgeV = need('edge_v') as Uint32Array;

  return withAdjacency({
    header,
    nodeLat,
    nodeLon,
    nodeOsm,
    edgeU,
    edgeV,
    edgeLen: need('edge_len') as Float32Array,
    edgeName: need('edge_name') as Uint32Array,
    edgeGeomOff: need('edge_geom_off') as Uint32Array,
    geomLat: need('geom_lat') as Int32Array,
    geomLon: need('geom_lon') as Int32Array,
    edgePlaceOff: need('edge_place_off') as Uint32Array,
    edgeFlags: need('edge_flags') as Uint16Array,
    edgePoliceM: need('edge_police_m') as Uint16Array,
    edgeHospitalM: need('edge_hospital_m') as Uint16Array,
    edgeTransitM: need('edge_transit_m') as Uint16Array,
    placeProfile: need('place_profile') as Uint16Array,
    edgeClass: need('edge_class') as Uint8Array,
    edgeLamps: need('edge_lamps') as Uint8Array,
    edgeNight: (arrays.edge_night as Uint8Array) ?? null,
    edgeBuilt: (arrays.edge_built as Uint8Array) ?? null,
    placeCount: need('place_count') as Uint8Array,
    profileBits: need('profile_bits') as Uint8Array,
    profileWeight: need('profile_weight') as Uint8Array,
    profileKind: need('profile_kind') as Uint8Array,
  });
}

/** Adds the both-directions adjacency lists used by the router. */
export function withAdjacency(g: Omit<CityGraph, 'adjOff' | 'adjEdge' | 'adjTo'>): CityGraph {
  const N = g.nodeLat.length;
  const E = g.edgeU.length;
  const degree = new Uint32Array(N + 1);
  for (let e = 0; e < E; e++) {
    degree[g.edgeU[e] + 1]++;
    degree[g.edgeV[e] + 1]++;
  }
  const adjOff = new Uint32Array(N + 1);
  for (let n = 0; n < N; n++) adjOff[n + 1] = adjOff[n] + degree[n + 1];
  const fill = adjOff.slice(0, N);
  const adjEdge = new Uint32Array(2 * E);
  const adjTo = new Uint32Array(2 * E);
  for (let e = 0; e < E; e++) {
    const u = g.edgeU[e];
    const v = g.edgeV[e];
    adjEdge[fill[u]] = e;
    adjTo[fill[u]++] = v;
    adjEdge[fill[v]] = e;
    adjTo[fill[v]++] = u;
  }
  return { ...g, adjOff, adjEdge, adjTo };
}

/** Full geometry of an edge as [lat, lng] points, from node u to node v. */
export function edgeCoordinates(g: CityGraph, e: number): [number, number][] {
  const pts: [number, number][] = [[g.nodeLat[g.edgeU[e]], g.nodeLon[g.edgeU[e]]]];
  for (let k = g.edgeGeomOff[e]; k < g.edgeGeomOff[e + 1]; k++) {
    pts.push([g.geomLat[k] / 1e6, g.geomLon[k] / 1e6]);
  }
  pts.push([g.nodeLat[g.edgeV[e]], g.nodeLon[g.edgeV[e]]]);
  return pts;
}

export function edgeClassName(g: CityGraph, e: number): CityRoadClass {
  return (ROAD_CLASSES[g.edgeClass[e]] ?? 'unclassified') as CityRoadClass;
}

export function isOpenAt(g: CityGraph, profile: number, hourOfWeek: number): boolean {
  const byte = g.profileBits[profile * 21 + (hourOfWeek >> 3)];
  return (byte & (1 << (hourOfWeek & 7))) !== 0;
}

export function containsPoint(g: CityGraph, p: [number, number]): boolean {
  const [minLon, minLat, maxLon, maxLat] = g.header.bbox;
  return p[0] >= minLat && p[0] <= maxLat && p[1] >= minLon && p[1] <= maxLon;
}
