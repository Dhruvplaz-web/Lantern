import { apiUrl } from '../config/apiBase';

export interface FlaggedPolyline {
  osm_id: number;
  reason: string;
  coordinates: [number, number][];
}

export interface WalkCheckResult {
  available: boolean;
  source: string | null;
  candidateWaysChecked: number;
  checkedLengthM: number;
  flaggedLengthM: number;
  flaggedPct: number;
  reasonsM: Record<string, number>;
  flaggedPolylines: FlaggedPolyline[];
  note?: string;
}

const MAX_CACHE = 40;
const _cache = new Map<string, WalkCheckResult>();

function cacheKey(coords: [number, number][]): string {
  const first = coords[0];
  const last = coords[coords.length - 1];
  const mid = coords[Math.floor(coords.length / 2)];
  return [
    coords.length,
    first[0].toFixed(4), first[1].toFixed(4),
    mid[0].toFixed(4), mid[1].toFixed(4),
    last[0].toFixed(4), last[1].toFixed(4),
  ].join(':');
}

function downsample(coords: [number, number][], maxPts = 500): [number, number][] {
  if (coords.length <= maxPts) return coords;
  const out: [number, number][] = [coords[0]];
  const step = (coords.length - 1) / (maxPts - 1);
  for (let i = 1; i < maxPts - 1; i++) {
    out.push(coords[Math.round(i * step)]);
  }
  out.push(coords[coords.length - 1]);
  return out;
}

/**
 * Checks a walking route against Lantern's pan-India OSM `no_walk_ways` R-Tree index
 * (`POST /api/walk/check`). Returns null when offline or unavailable — never blocks routing.
 */
export async function checkRouteNoWalkWays(
  coordinates: [number, number][],
  signal?: AbortSignal
): Promise<WalkCheckResult | null> {
  if (!coordinates || coordinates.length < 2) return null;
  const url = apiUrl('/api/walk/check');
  if (!url) return null;

  const key = cacheKey(coordinates);
  const cached = _cache.get(key);
  if (cached) {
    // Refresh insertion order for simple LRU eviction.
    _cache.delete(key);
    _cache.set(key, cached);
    return cached;
  }

  const timeoutCtrl = new AbortController();
  const timer = setTimeout(() => timeoutCtrl.abort(), 5000);
  const onOuterAbort = () => timeoutCtrl.abort();
  signal?.addEventListener('abort', onOuterAbort, { once: true });

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ points: downsample(coordinates) }),
      signal: timeoutCtrl.signal,
    });
    if (!res.ok) return null;
    const raw = await res.json();
    if (!raw || !raw.available) return null;
    const polylines: FlaggedPolyline[] = Array.isArray(raw.flagged_polylines)
      ? raw.flagged_polylines
          .filter((fp: any) => fp && Array.isArray(fp.coordinates) && fp.coordinates.length >= 2)
          .slice(0, 15)
          .map((fp: any) => ({
            osm_id: Number(fp.osm_id) || 0,
            reason: String(fp.reason || 'restricted'),
            coordinates: fp.coordinates.filter(
              (c: any) => Array.isArray(c) && c.length === 2 && Number.isFinite(c[0]) && Number.isFinite(c[1])
            ),
          }))
          .filter((fp: FlaggedPolyline) => fp.coordinates.length >= 2)
      : [];
    const result: WalkCheckResult = {
      available: true,
      source: raw.source || null,
      candidateWaysChecked: Number(raw.candidate_ways_checked) || 0,
      checkedLengthM: Number(raw.checked_length_m) || 0,
      flaggedLengthM: Number(raw.flagged_length_m) || 0,
      flaggedPct: Number(raw.flagged_pct) || 0,
      reasonsM: raw.reasons_m && typeof raw.reasons_m === 'object' ? raw.reasons_m : {},
      flaggedPolylines: polylines,
      note: typeof raw.note === 'string' ? raw.note : undefined,
    };
    if (_cache.size >= MAX_CACHE) {
      const oldest = _cache.keys().next().value;
      if (oldest !== undefined) _cache.delete(oldest);
    }
    _cache.set(key, result);
    return result;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onOuterAbort);
  }
}

export function hasHardNoWalkBan(reasonsM: Record<string, number>): boolean {
  return Boolean(
    (reasonsM['foot=no'] ?? 0) > 0 ||
    (reasonsM['access=no'] ?? 0) > 0 ||
    (reasonsM['highway=motorway'] ?? 0) > 0 ||
    (reasonsM['highway=motorway_link'] ?? 0) > 0 ||
    (reasonsM['highway=busway'] ?? 0) > 0
  );
}
