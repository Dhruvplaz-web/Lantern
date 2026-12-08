/**
 * Finds, downloads, stores and routes on Lantern city road files.
 *
 *  - /graphs/index.json lists the cities with a road file (built weekly from OpenStreetMap).
 *  - A city's file is downloaded once and kept on the device (IndexedDB), so routing in that
 *    city keeps working with no signal. A newer file replaces it when the index says so.
 *  - Route planning runs in a background thread when the browser allows it.
 * When no city covers a trip, callers fall back to the online routing services.
 */
import type { DynamicEvent, RouteCollection, TravelProfile } from '../../types/routing';
import { decodeCityGraph, CityGraph } from './format';
import { planCityRoutes, CityRouteError } from './planner';

export interface CityIndexEntry {
  city: string;
  name: string;
  bbox: [number, number, number, number]; // minLon, minLat, maxLon, maxLat
  file: string;       // path under /graphs/, e.g. "pune.lsg.gz"
  bytes?: number;
  builtAt: string;
  osmDataAt?: string | null;
}

const INDEX_URL = '/graphs/index.json';
const DB_NAME = 'lantern_city_graphs';
const STORE = 'files';

let indexPromise: Promise<CityIndexEntry[]> | null = null;
const loaded = new Map<string, Promise<CityGraph | 'worker'>>();

// --------------------------------------------------------------------------- index

function validEntry(e: unknown): e is CityIndexEntry {
  const x = e as CityIndexEntry;
  return Boolean(
    x && typeof x.city === 'string' && /^[a-z0-9_-]{1,40}$/.test(x.city) && typeof x.file === 'string' &&
    /^[A-Za-z0-9._-]+$/.test(x.file) && Array.isArray(x.bbox) && x.bbox.length === 4 && x.bbox.every(Number.isFinite) &&
    typeof x.builtAt === 'string'
  );
}

export async function getCityIndex(): Promise<CityIndexEntry[]> {
  if (!indexPromise) {
    indexPromise = (async () => {
      try {
        const res = await fetch(INDEX_URL, { cache: 'no-cache' });
        if (!res.ok) return [];
        // The site's fallback page is HTML; only accept real JSON.
        const text = await res.text();
        const data = JSON.parse(text);
        const cities = Array.isArray(data?.cities) ? data.cities.filter(validEntry) : [];
        return cities as CityIndexEntry[];
      } catch {
        // Offline: use whatever cities are stored on the device.
        return storedEntries();
      }
    })();
  }
  return indexPromise;
}

export function cityCovering(cities: CityIndexEntry[], a: [number, number], b: [number, number]): CityIndexEntry | null {
  const inside = (c: CityIndexEntry, p: [number, number]) =>
    p[0] >= c.bbox[1] && p[0] <= c.bbox[3] && p[1] >= c.bbox[0] && p[1] <= c.bbox[2];
  return cities.find(c => inside(c, a) && inside(c, b)) ?? null;
}

// --------------------------------------------------------------------------- device storage

interface StoredFile {
  city: string;
  entry: CityIndexEntry;
  buffer: ArrayBuffer;
}

function openDb(): Promise<IDBDatabase | null> {
  return new Promise(resolve => {
    try {
      if (typeof indexedDB === 'undefined') return resolve(null);
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'city' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readStored(city: string): Promise<StoredFile | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise(resolve => {
    try {
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(city);
      req.onsuccess = () => resolve((req.result as StoredFile) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function storedEntries(): Promise<CityIndexEntry[]> {
  const db = await openDb();
  if (!db) return [];
  return new Promise(resolve => {
    try {
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).getAll();
      req.onsuccess = () => resolve(((req.result as StoredFile[]) ?? []).map(f => f.entry).filter(validEntry));
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

async function writeStored(file: StoredFile): Promise<void> {
  const db = await openDb();
  if (!db) return;
  await new Promise<void>(resolve => {
    try {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(file);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve(); // storage full or blocked: routing still works this session
    } catch {
      resolve();
    }
  });
}

async function download(entry: CityIndexEntry): Promise<ArrayBuffer> {
  const res = await fetch(`/graphs/${entry.file}`);
  if (!res.ok) throw new Error(`Road file for ${entry.name} is not available (${res.status}).`);
  if (entry.file.endsWith('.gz')) {
    // Some hosts already undo the compression; check for the gzip signature first.
    const raw = await res.arrayBuffer();
    const head = new Uint8Array(raw, 0, Math.min(2, raw.byteLength));
    if (head[0] === 0x1f && head[1] === 0x8b) {
      if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot unpack the road file.');
      const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'));
      return new Response(stream).arrayBuffer();
    }
    return raw;
  }
  return res.arrayBuffer();
}

async function fileFor(entry: CityIndexEntry): Promise<ArrayBuffer> {
  const stored = await readStored(entry.city);
  if (stored && stored.entry.builtAt >= entry.builtAt) return stored.buffer;
  try {
    const buffer = await download(entry);
    decodeCityGraph(buffer); // reject broken files before keeping them
    await writeStored({ city: entry.city, entry, buffer: buffer.slice(0) });
    return buffer;
  } catch (err) {
    if (stored) return stored.buffer; // offline or download failed: the older copy still works
    throw err;
  }
}

// --------------------------------------------------------------------------- background thread

let worker: Worker | null | undefined;
let nextId = 1;
const pending = new Map<number, { resolve: (v: RouteCollection) => void; reject: (e: Error) => void }>();
const workerLoads = new Map<string, { resolve: () => void; reject: (e: Error) => void }>();

function getWorker(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    if (typeof Worker === 'undefined') return (worker = null);
    worker = new Worker(new URL('./cityGraph.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (ev: MessageEvent) => {
      const m = ev.data;
      if (m.type === 'loaded') {
        workerLoads.get(m.city)?.resolve();
        workerLoads.delete(m.city);
      } else if (m.type === 'result') {
        pending.get(m.id)?.resolve(m.routes);
        pending.delete(m.id);
      } else if (m.type === 'error') {
        const err = m.code ? new CityRouteError(m.message, m.code) : new Error(m.message);
        if (m.id !== undefined && pending.has(m.id)) {
          pending.get(m.id)!.reject(err);
          pending.delete(m.id);
        } else if (m.city && workerLoads.has(m.city)) {
          workerLoads.get(m.city)!.reject(err);
          workerLoads.delete(m.city);
        }
      }
    };
    worker.onerror = () => {
      // The thread could not start (old browser, blocked script): plan on the main thread instead.
      for (const p of pending.values()) p.reject(new Error('Routing thread stopped.'));
      pending.clear();
      worker = null;
      loaded.clear();
    };
  } catch {
    worker = null;
  }
  return worker;
}

function loadCity(entry: CityIndexEntry): Promise<CityGraph | 'worker'> {
  const existing = loaded.get(entry.city);
  if (existing) return existing;
  const p = (async () => {
    const buffer = await fileFor(entry);
    const w = getWorker();
    if (w) {
      await new Promise<void>((resolve, reject) => {
        workerLoads.set(entry.city, { resolve, reject });
        w.postMessage({ type: 'load', city: entry.city, buffer }, [buffer]);
      });
      return 'worker' as const;
    }
    return decodeCityGraph(buffer);
  })();
  loaded.set(entry.city, p);
  p.catch(() => loaded.delete(entry.city));
  return p;
}

// --------------------------------------------------------------------------- public

export interface CityRoutingResult {
  routes: RouteCollection;
  city: CityIndexEntry;
}

/**
 * Plans routes on a city road file when one covers both points. Returns null when no city
 * covers the trip (or the file cannot be loaded), so the caller can use online routing.
 * Throws CityRouteError when the city map covers the trip but no route exists for this mode.
 */
export async function planOnCityGraph(
  origin: [number, number],
  dest: [number, number],
  profile: TravelProfile,
  events: DynamicEvent[],
  departure: Date = new Date()
): Promise<CityRoutingResult | null> {
  const cities = await getCityIndex();
  const city = cityCovering(cities, origin, dest);
  if (!city) return null;
  let g: CityGraph | 'worker';
  try {
    g = await loadCity(city);
  } catch {
    return null;
  }
  // Events cross to the thread as plain data.
  const plainEvents = events.map(e => ({ ...e, affectedEdgeIds: [] as string[] }));
  if (g === 'worker') {
    const w = getWorker();
    if (w) {
      const id = nextId++;
      const routes = await new Promise<RouteCollection>((resolve, reject) => {
        pending.set(id, { resolve, reject });
        w.postMessage({ id, type: 'plan', city: city.city, origin, dest, profile, departure: departure.getTime(), events: plainEvents });
      });
      return { routes, city };
    }
    // Thread died after loading: load again on the main thread.
    loaded.delete(city.city);
    g = decodeCityGraph(await fileFor(city));
    loaded.set(city.city, Promise.resolve(g));
  }
  return { routes: planCityRoutes(g, origin, dest, profile, { departure, events: plainEvents }), city };
}

/** For tests. */
export function resetCityGraphServiceForTests() {
  indexPromise = null;
  loaded.clear();
  pending.clear();
  workerLoads.clear();
  worker?.terminate?.();
  worker = undefined;
}
