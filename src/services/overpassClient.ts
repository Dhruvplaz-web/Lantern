/**
 * Shared, polite client for the public OpenStreetMap Overpass API.
 *
 * Every Overpass caller in the app goes through here so that:
 *  - requests are serialised (public instances allow ~2 concurrent slots per IP),
 *  - identical queries in flight are shared, and successful answers are cached,
 *  - a 429 from any mirror (or every mirror failing) puts ALL callers into one exponential back-off,
 *  - failures are reported (status + subscribers), never silently turned into fake data.
 */

export const OVERPASS_MIRRORS = [
  'https://overpass-api.de/api/interpreter',
  'https://lz4.overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter'
];

export type OverpassResult =
  | { ok: true; elements: any[]; fromCache: boolean }
  | { ok: false; reason: 'backoff' | 'rate_limited' | 'unavailable' };

export interface OverpassStatus {
  available: boolean;
  backoffUntil: number;
  lastError: 'rate_limited' | 'unavailable' | null;
}

const INITIAL_BACKOFF_MS = 30_000;
const MAX_BACKOFF_MS = 5 * 60_000;
const DEFAULT_CACHE_TTL_MS = 15 * 60_000;
const MAX_CACHE_ENTRIES = 60;

let backoffUntil = 0;
let backoffMs = INITIAL_BACKOFF_MS;
let lastError: OverpassStatus['lastError'] = null;
let queue: Promise<unknown> = Promise.resolve();
const inflight = new Map<string, Promise<OverpassResult>>();
const cache = new Map<string, { at: number; elements: any[] }>();
const subscribers = new Set<(s: OverpassStatus) => void>();

export function getOverpassStatus(): OverpassStatus {
  return { available: lastError === null && Date.now() >= backoffUntil, backoffUntil, lastError };
}

export function subscribeOverpassStatus(fn: (s: OverpassStatus) => void): () => void {
  subscribers.add(fn);
  return () => subscribers.delete(fn);
}

function publish() {
  const s = getOverpassStatus();
  subscribers.forEach(fn => {
    try { fn(s); } catch { /* subscriber errors must not break fetching */ }
  });
}

function enterBackoff(reason: 'rate_limited' | 'unavailable') {
  backoffUntil = Date.now() + backoffMs;
  backoffMs = Math.min(MAX_BACKOFF_MS, backoffMs * 2);
  lastError = reason;
  publish();
}

async function runQuery(query: string, timeoutMs: number): Promise<OverpassResult> {
  let sawRateLimit = false;
  for (const endpoint of OVERPASS_MIRRORS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `data=${encodeURIComponent(query)}`,
        signal: controller.signal
      });
      if (res.status === 429) {
        // Rate limited: stop immediately (do not hammer other mirrors) and back off for everyone.
        enterBackoff('rate_limited');
        return { ok: false, reason: 'rate_limited' };
      }
      if (res.status === 504) {
        sawRateLimit = true; // gateway timeout = overloaded; another mirror may still answer
        continue;
      }
      if (!res.ok) continue;
      const data = await res.json();
      const elements = Array.isArray(data?.elements) ? data.elements : [];
      backoffMs = INITIAL_BACKOFF_MS;
      if (lastError !== null) {
        lastError = null;
        publish();
      }
      return { ok: true, elements, fromCache: false };
    } catch {
      continue;
    } finally {
      clearTimeout(timer);
    }
  }
  const reason = sawRateLimit ? 'rate_limited' : 'unavailable';
  enterBackoff(reason);
  return { ok: false, reason };
}

/**
 * Runs an Overpass QL query. Resolves (never rejects) with elements or a failure reason.
 */
export function overpassQuery(
  query: string,
  opts: { cacheTtlMs?: number; timeoutMs?: number } = {}
): Promise<OverpassResult> {
  const key = query.replace(/\s+/g, ' ').trim();
  const ttl = opts.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttl) {
    return Promise.resolve({ ok: true, elements: hit.elements, fromCache: true });
  }
  if (Date.now() < backoffUntil) {
    return Promise.resolve({ ok: false, reason: 'backoff' });
  }
  const pending = inflight.get(key);
  if (pending) return pending;

  const run = queue.then(async () => {
    if (Date.now() < backoffUntil) return { ok: false, reason: 'backoff' } as OverpassResult;
    const result = await runQuery(key, opts.timeoutMs ?? 10_000);
    if (result.ok) {
      cache.set(key, { at: Date.now(), elements: result.elements });
      if (cache.size > MAX_CACHE_ENTRIES) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) cache.delete(oldest);
      }
    }
    return result;
  });
  queue = run.catch(() => undefined);
  const tracked = run.finally(() => inflight.delete(key));
  inflight.set(key, tracked);
  return tracked;
}

export function resetOverpassClientForTests() {
  backoffUntil = 0;
  backoffMs = INITIAL_BACKOFF_MS;
  lastError = null;
  queue = Promise.resolve();
  inflight.clear();
  cache.clear();
  subscribers.clear();
}
