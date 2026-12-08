/**
 * Joins several road files (detail tiles and/or the main-roads map) into one routable graph.
 * Junctions are matched by their OpenStreetMap node id; a road piece that appears in two tiles
 * (roads crossing a tile edge are kept whole in both) is kept once.
 */
import { CityGraph, CityGraphHeader, withAdjacency } from './format';

export class MergeError extends Error {}

export function mergeGraphs(parts: CityGraph[], name = 'merged'): CityGraph {
  if (parts.length === 0) throw new MergeError('Nothing to merge.');
  if (parts.length === 1) return parts[0];
  for (const p of parts) {
    if (!p.nodeOsm) throw new MergeError('Road file is too old to join with others (rebuild it).');
  }

  // 1. Nodes, matched by OSM id.
  const nodeIndex = new Map<number, number>();
  const lat: number[] = [];
  const lon: number[] = [];
  const osm: number[] = [];
  const nodeMaps: Uint32Array[] = parts.map(p => {
    const map = new Uint32Array(p.nodeLat.length);
    for (let i = 0; i < p.nodeLat.length; i++) {
      const id = p.nodeOsm![i];
      let idx = nodeIndex.get(id);
      if (idx === undefined) {
        idx = lat.length;
        nodeIndex.set(id, idx);
        lat.push(p.nodeLat[i]);
        lon.push(p.nodeLon[i]);
        osm.push(id);
      }
      map[i] = idx;
    }
    return map;
  });

  // 2. Edges, skipping exact duplicates (same ends, same length, same name).
  const names: string[] = [''];
  const nameIdx = new Map<string, number>([['', 0]]);
  const seen = new Set<string>();
  const eu: number[] = [], ev: number[] = [], elen: number[] = [], ename: number[] = [];
  const eflags: number[] = [], epol: number[] = [], ehos: number[] = [], etr: number[] = [];
  const ecls: number[] = [], elamps: number[] = [], enight: number[] = [], ebuilt: number[] = [];
  const geomOff: number[] = [0], gLat: number[] = [], gLon: number[] = [];
  const placeOff: number[] = [0], pProfile: number[] = [], pCount: number[] = [];
  const profBits: number[] = [], profWeight: number[] = [], profKind: number[] = [];
  const profileIndex = new Map<string, number>();

  parts.forEach((p, pi) => {
    const nm = nodeMaps[pi];
    // Opening-hours profiles repeat across tiles: share identical ones (ids must fit 16 bits).
    const profileMap = new Uint32Array(p.profileWeight.length);
    for (let k = 0; k < p.profileWeight.length; k++) {
      const bits = Array.from(p.profileBits.subarray(k * 21, k * 21 + 21));
      const key = `${p.profileWeight[k]}:${p.profileKind[k]}:${bits.join(',')}`;
      let idx = profileIndex.get(key);
      if (idx === undefined) {
        idx = profWeight.length;
        if (idx > 65535) throw new MergeError('Too many opening-hours patterns to join.');
        profileIndex.set(key, idx);
        profWeight.push(p.profileWeight[k]);
        profKind.push(p.profileKind[k]);
        for (const b of bits) profBits.push(b);
      }
      profileMap[k] = idx;
    }
    for (let e = 0; e < p.edgeU.length; e++) {
      const u = nm[p.edgeU[e]];
      const v = nm[p.edgeV[e]];
      const nmStr = p.header.names[p.edgeName[e]] ?? '';
      const key = `${Math.min(u, v)}:${Math.max(u, v)}:${Math.round(p.edgeLen[e])}:${nmStr}`;
      if (seen.has(key)) continue;
      seen.add(key);
      let ni = nameIdx.get(nmStr);
      if (ni === undefined) {
        ni = names.length;
        names.push(nmStr);
        nameIdx.set(nmStr, ni);
      }
      eu.push(u);
      ev.push(v);
      elen.push(p.edgeLen[e]);
      ename.push(ni);
      eflags.push(p.edgeFlags[e]);
      epol.push(p.edgePoliceM[e]);
      ehos.push(p.edgeHospitalM[e]);
      etr.push(p.edgeTransitM[e]);
      ecls.push(p.edgeClass[e]);
      elamps.push(p.edgeLamps[e]);
      enight.push(p.edgeNight ? p.edgeNight[e] : 255);
      ebuilt.push(p.edgeBuilt ? p.edgeBuilt[e] : 255);
      for (let k = p.edgeGeomOff[e]; k < p.edgeGeomOff[e + 1]; k++) {
        gLat.push(p.geomLat[k]);
        gLon.push(p.geomLon[k]);
      }
      geomOff.push(gLat.length);
      for (let k = p.edgePlaceOff[e]; k < p.edgePlaceOff[e + 1]; k++) {
        pProfile.push(profileMap[p.placeProfile[k]]);
        pCount.push(p.placeCount[k]);
      }
      placeOff.push(pProfile.length);
    }
  });

  const bbox: [number, number, number, number] = [
    Math.min(...parts.map(p => p.header.bbox[0])),
    Math.min(...parts.map(p => p.header.bbox[1])),
    Math.max(...parts.map(p => p.header.bbox[2])),
    Math.max(...parts.map(p => p.header.bbox[3])),
  ];
  const dates = parts.map(p => p.header.osmDataAt).filter((d): d is string => Boolean(d)).sort();
  const header: CityGraphHeader = {
    ...parts[0].header,
    city: name,
    name,
    kind: 'merged',
    tile: null,
    bbox,
    attribution: [...new Set(parts.flatMap(p => p.header.attribution.split('; ')))].join('; '),
    // Oldest data among the parts, so the explanation never overstates freshness.
    osmDataAt: dates[0] ?? null,
    nodes: lat.length,
    edges: eu.length,
    names,
    sections: [],
  };

  return withAdjacency({
    header,
    nodeLat: Float64Array.from(lat),
    nodeLon: Float64Array.from(lon),
    nodeOsm: Float64Array.from(osm),
    edgeU: Uint32Array.from(eu),
    edgeV: Uint32Array.from(ev),
    edgeLen: Float32Array.from(elen),
    edgeName: Uint32Array.from(ename),
    edgeGeomOff: Uint32Array.from(geomOff),
    geomLat: Int32Array.from(gLat),
    geomLon: Int32Array.from(gLon),
    edgePlaceOff: Uint32Array.from(placeOff),
    edgeFlags: Uint16Array.from(eflags),
    edgePoliceM: Uint16Array.from(epol),
    edgeHospitalM: Uint16Array.from(ehos),
    edgeTransitM: Uint16Array.from(etr),
    placeProfile: Uint16Array.from(pProfile),
    edgeClass: Uint8Array.from(ecls),
    edgeLamps: Uint8Array.from(elamps),
    edgeNight: Uint8Array.from(enight),
    edgeBuilt: Uint8Array.from(ebuilt),
    placeCount: Uint8Array.from(pCount),
    profileBits: Uint8Array.from(profBits),
    profileWeight: Uint8Array.from(profWeight),
    profileKind: Uint8Array.from(profKind),
  });
}
