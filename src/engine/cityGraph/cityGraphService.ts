/**
 * Finds, downloads, stores and routes on Lantern night maps.
 *
 * /graphs/index.json lists:
 *   - regions (e.g. Maharashtra): detail tiles of every road (0.25° squares) plus a main-roads map
 *     for long trips;
 *   - single-city files (older format, still supported).
 * For a trip, the app picks the files it needs:
 *   - short trips (≤ 25 km): the detail tiles between the two points;
 *   - long trips: detail tiles around each end + the main-roads map in between.
 * Files are kept on the device (IndexedDB, least-recently-used removed beyond a limit), so routing
 * in an area you have used works with no signal. Planning runs in a background thread when possible.
 * When no map covers a trip, callers fall back to the online routing services.
 */
import type { DynamicEvent, RouteCollection, TravelProfile } from '../../types/routing';
import { decodeCityGraph, CityGraph } from './format';
import { mergeGraphs } from './merge';
import { planCityRoutes, CityRouteError } from './planner';

type BBox = [number, number, number, number]; // minLon, minLat, maxLon, maxLat

export interface CityIndexEntry {
  city: string;
  name: string;
  bbox: BBox;
  file: string;
  bytes?: number;
  builtAt: string;
  osmDataAt?: string | null;
}

export interface RegionTile {
  id: string;
  bbox: BBox;
  file: string;
  bytes?: number;
  builtAt: string;
}

export interface RegionEntry {
  region: string;
  name: string;
  bbox: BBox;
  tileSize: number;
  builtAt: string;
  osmDataAt?: string | null;
  main?: { file: string; bytes?: number; builtAt: string };
  tiles: RegionTile[];
}

export interface MapIndex {
  cities: CityIndexEntry[];
  regions: RegionEntry[];
}

/** One downloadable file. key = file name (unique across the index). */
export interface MapFile {
  key: string;
  builtAt: string;
  bytes?: number;
}

export interface MapSelection {
  files: MapFile[];
  label: string;
  /** 'local' = all detail; 'long' = detail at the ends + main roads. */
  mode: 'city' | 'local' | 'long';
}

const INDEX_URL = '/graphs/index.json';
const DB_NAME = 'lantern_city_graphs';
const STORE = 'files';
const MAX_STORED_FILES = 40;
const SHORT_TRIP_KM = 25;
const MAX_LOCAL_TILES = 9;
const END_MARGIN_DEG = 0.025; // ≈ 2.5 km around each end

let indexPromise: Promise<MapIndex> | null = null;

// --------------------------------------------------------------------------- index

const SAFE_FILE = /^[A-Za-z0-9._-]+$/;
const isBox = (b: unknown): b is BBox => Array.isArray(b) && b.length === 4 && b.every(Number.isFinite);

function validCity(e: unknown): e is CityIndexEntry {
  const x = e as CityIndexEntry;
  return Boolean(x && typeof x.city === 'string' && /^[a-z0-9_-]{1,40}$/.test(x.city) && typeof x.file === 'string' &&
    SAFE_FILE.test(x.file) && isBox(x.bbox) && typeof x.builtAt === 'string');
}

function validRegion(e: unknown): RegionEntry | null {
  const r = e as RegionEntry;
  if (!r || typeof r.region !== 'string' || !isBox(r.bbox) || !(r.tileSize > 0) || !Array.isArray(r.tiles)) return null;
  const tiles = r.tiles.filter(t => t && typeof t.id === 'string' && isBox(t.bbox) && typeof t.file === 'string' && SAFE_FILE.test(t.file) && typeof t.builtAt === 'string');
  const main = r.main && typeof r.main.file === 'string' && SAFE_FILE.test(r.main.file) ? r.main : undefined;
  return { ...r, tiles, main };
}

export function parseIndex(data: unknown): MapIndex {
  const d = data as { cities?: unknown[]; regions?: unknown[] };
  return {
    cities: Array.isArray(d?.cities) ? d.cities.filter(validCity) : [],
    regions: Array.isArray(d?.regions) ? d.regions.map(validRegion).filter((r): r is RegionEntry => r !== null) : [],
  };
}

export async function getMapIndex(): Promise<MapIndex> {
  if (!indexPromise) {
    indexPromise = (async () => {
      try {
        const res = await fetch(INDEX_URL, { cache: 'no-cache' });
        if (!res.ok) throw new Error(String(res.status));
        // The site's fallback page is HTML; only accept real JSON.
        const index = parseIndex(JSON.parse(await res.text()));
        await saveStoredIndex(index);
        return index;
      } catch {
        // Offline (or no index on this server): use the last index seen on this device.
        return (await readStoredIndex()) ?? { cities: [], regions: [] };
      }
    })();
  }
  return indexPromise;
}

// --------------------------------------------------------------------------- choosing files

const inside = (b: BBox, p: [number, number], m = 0) =>
  p[0] >= b[1] - m && p[0] <= b[3] + m && p[1] >= b[0] - m && p[1] <= b[2] + m;

function km(a: [number, number], b: [number, number]) {
  const kx = 111.32 * Math.cos((((a[0] + b[0]) / 2) * Math.PI) / 180);
  return Math.hypot((b[1] - a[1]) * kx, (b[0] - a[0]) * 110.54);
}

export function cityCovering(cities: CityIndexEntry[], a: [number, number], b: [number, number]): CityIndexEntry | null {
  return cities.find(c => inside(c.bbox, a) && inside(c.bbox, b)) ?? null;
}

function tilesTouching(region: RegionEntry, box: BBox): RegionTile[] {
  return region.tiles.filter(t => t.bbox[0] < box[2] && t.bbox[2] > box[0] && t.bbox[1] < box[3] && t.bbox[3] > box[1]);
}

export function selectMapFiles(index: MapIndex, a: [number, number], b: [number, number]): MapSelection | null {
  const region = index.regions.find(r => inside(r.bbox, a) && inside(r.bbox, b));
  if (region && region.tiles.length > 0) {
    const m = END_MARGIN_DEG;
    const around = (p: [number, number]): BBox => [p[1] - m, p[0] - m, p[1] + m, p[0] + m];
    if (km(a, b) <= SHORT_TRIP_KM) {
      const box: BBox = [Math.min(a[1], b[1]) - m, Math.min(a[0], b[0]) - m, Math.max(a[1], b[1]) + m, Math.max(a[0], b[0]) + m];
      const tiles = tilesTouching(region, box);
      if (tiles.length > 0 && tiles.length <= MAX_LOCAL_TILES) {
        return { mode: 'local', label: region.name, files: tiles.map(t => ({ key: t.file, builtAt: t.builtAt, bytes: t.bytes })) };
      }
    }
    if (region.main) {
      const ends = new Map<string, RegionTile>();
      for (const t of [...tilesTouching(region, around(a)), ...tilesTouching(region, around(b))]) ends.set(t.id, t);
      return {
        mode: 'long',
        label: region.name,
        files: [
          { key: region.main.file, builtAt: region.main.builtAt, bytes: region.main.bytes },
          ...[...ends.values()].map(t => ({ key: t.file, builtAt: t.builtAt, bytes: t.bytes })),
        ],
      };
    }
  }
  const city = cityCovering(index.cities, a, b);
  if (city) return { mode: 'city', label: city.name, files: [{ key: city.file, builtAt: city.builtAt, bytes: city.bytes }] };
  return null;
}

// --------------------------------------------------------------------------- device storage

interface StoredFile {
  key: string;
  builtAt: string;
  lastUsed: number;
  buffer: ArrayBuffer;
}

function openDb(): Promise<IDBDatabase | null> {
  return new Promise(resolve => {
    try {
      if (typeof indexedDB === 'undefined') return resolve(null);
      const req = indexedDB.open(DB_NAME, 2);
      req.onupgradeneeded = () => {
        const db = req.result;
        // Version 1 stored whole-city files under a different key; start fresh.
        if (db.objectStoreNames.contains(STORE)) db.deleteObjectStore(STORE);
        db.createObjectStore(STORE, { keyPath: 'key' });
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function idb<T>(db: IDBDatabase, store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T | null> {
  return new Promise(resolve => {
    try {
      const req = fn(db.transaction(store, mode).objectStore(store));
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readStoredIndex(): Promise<MapIndex | null> {
  const db = await openDb();
  return db ? idb<MapIndex>(db, 'meta', 'readonly', s => s.get('index')) : null;
}

async function saveStoredIndex(index: MapIndex) {
  const db = await openDb();
  if (db) await idb(db, 'meta', 'readwrite', s => s.put(index, 'index'));
}

async function readStored(key: string): Promise<StoredFile | null> {
  const db = await openDb();
  return db ? idb<StoredFile>(db, STORE, 'readonly', s => s.get(key)) : null;
}

async function writeStored(file: StoredFile): Promise<void> {
  const db = await openDb();
  if (!db) return;
  await idb(db, STORE, 'readwrite', s => s.put(file));
  // Keep storage bounded: drop the least recently used files beyond the limit.
  const all = (await idb<StoredFile[]>(db, STORE, 'readonly', s => s.getAll())) ?? [];
  if (all.length > MAX_STORED_FILES) {
    const old = all.sort((x, y) => x.lastUsed - y.lastUsed).slice(0, all.length - MAX_STORED_FILES);
    for (const f of old) await idb(db, STORE, 'readwrite', s => s.delete(f.key));
  }
}

async function download(key: string): Promise<ArrayBuffer> {
  const res = await fetch(`/graphs/${key}`);
  if (!res.ok) throw new Error(`Map file ${key} is not available (${res.status}).`);
  const raw = await res.arrayBuffer();
  if (key.endsWith('.gz')) {
    // Some hosts already undo the compression; check for the gzip signature first.
    const head = new Uint8Array(raw, 0, Math.min(2, raw.byteLength));
    if (head[0] === 0x1f && head[1] === 0x8b) {
      if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot unpack the map file.');
      const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'));
      return new Response(stream).arrayBuffer();
    }
  }
  return raw;
}

async function fileBuffer(f: MapFile): Promise<ArrayBuffer> {
  const stored = await readStored(f.key);
  if (stored && stored.builtAt >= f.builtAt) {
    void writeStored({ ...stored, lastUsed: Date.now() });
    return stored.buffer;
  }
  try {
    const buffer = await download(f.key);
    decodeCityGraph(buffer); // reject broken files before keeping them
    await writeStored({ key: f.key, builtAt: f.builtAt, lastUsed: Date.now(), buffer: buffer.slice(0) });
    return buffer;
  } catch (err) {
    if (stored) return stored.buffer; // offline or download failed: the older copy still works
    throw err;
  }
}

// --------------------------------------------------------------------------- planning (shared by thread and main)

export class GraphStore {
  private graphs = new Map<string, CityGraph>();
  private merged: { key: string; graph: CityGraph } | null = null;

  has(key: string) {
    return this.graphs.has(key);
  }

  add(key: string, buffer: ArrayBuffer) {
    this.graphs.set(key, decodeCityGraph(buffer));
    // Keep memory bounded on phones: at most 16 decoded files.
    if (this.graphs.size > 16) {
      const first = this.graphs.keys().next().value as string;
      this.graphs.delete(first);
    }
  }

  graphFor(keys: string[]): CityGraph {
    const sorted = [...keys].sort();
    const mk = sorted.join('|');
    if (this.merged?.key === mk) return this.merged.graph;
    const parts = sorted.map(k => {
      const g = this.graphs.get(k);
      if (!g) throw new Error(`Map file ${k} is not loaded.`);
      return g;
    });
    const graph = mergeGraphs(parts);
    this.merged = { key: mk, graph };
    return graph;
  }
}

// --------------------------------------------------------------------------- background thread

let worker: Worker | null | undefined;
let nextId = 1;
const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
const workerHas = new Set<string>();
let localStore = new GraphStore();

function getWorker(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    if (typeof Worker === 'undefined') return (worker = null);
    worker = new Worker(new URL('./cityGraph.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (ev: MessageEvent) => {
      const m = ev.data;
      const p = pending.get(m.id);
      if (!p) return;
      pending.delete(m.id);
      if (m.type === 'error') p.reject(m.code ? new CityRouteError(m.message, m.code) : new Error(m.message));
      else p.resolve(m);
    };
    worker.onerror = () => {
      // The thread could not start (old browser, blocked script): plan on the main thread instead.
      for (const p of pending.values()) p.reject(new Error('Routing thread stopped.'));
      pending.clear();
      workerHas.clear();
      worker = null;
    };
  } catch {
    worker = null;
  }
  return worker;
}

function ask(w: Worker, msg: Record<string, unknown>, transfer: Transferable[] = []): Promise<any> {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    w.postMessage({ ...msg, id }, transfer);
  });
}

// --------------------------------------------------------------------------- public

export interface CityRoutingResult {
  routes: RouteCollection;
  selection: MapSelection;
}

/**
 * Plans routes on the night map when it covers both points. Returns null when no map covers the
 * trip (or its files cannot be loaded), so the caller can use online routing.
 * Throws CityRouteError when the map covers the trip but no route exists for this mode.
 */
export async function planOnCityGraph(
  origin: [number, number],
  dest: [number, number],
  profile: TravelProfile,
  events: DynamicEvent[],
  departure: Date = new Date(),
  language: 'en' | 'hi' | 'mr' = 'en'
): Promise<CityRoutingResult | null> {
  const index = await getMapIndex();
  const selection = selectMapFiles(index, origin, dest);
  if (!selection) return null;
  const keys = selection.files.map(f => f.key);
  const plainEvents = events.map(e => ({ ...e, affectedEdgeIds: [] as string[] }));
  const options = { origin, dest, profile, departure: departure.getTime(), events: plainEvents, keys, language };

  const w = getWorker();
  try {
    if (w) {
      for (const f of selection.files) {
        if (workerHas.has(f.key)) continue;
        const buffer = await fileBuffer(f);
        await ask(w, { type: 'load', key: f.key, buffer }, [buffer]);
        workerHas.add(f.key);
      }
      const res = await ask(w, { type: 'plan', ...options });
      return { routes: res.routes as RouteCollection, selection };
    }
    for (const f of selection.files) {
      if (!localStore.has(f.key)) localStore.add(f.key, await fileBuffer(f));
    }
  } catch (err) {
    if (err instanceof CityRouteError) throw err;
    return null; // files unavailable: use online routing
  }
  const g = localStore.graphFor(keys);
  return { routes: planCityRoutes(g, origin, dest, profile, { departure, events: plainEvents, language }), selection };
}

/** For tests. */
export function resetCityGraphServiceForTests() {
  indexPromise = null;
  localStore = new GraphStore();
  pending.clear();
  workerHas.clear();
  worker?.terminate?.();
  worker = undefined;
}

/** Kept for older callers. */
export async function getCityIndex(): Promise<CityIndexEntry[]> {
  return (await getMapIndex()).cities;
}
