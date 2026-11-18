import { useState, useEffect } from 'react';
import { SafeHaven, SafeHavenType } from '../types/routing';
import { PUNE_SAFE_HAVENS } from '../data/safeHavens';
import PAN_INDIA_OPEN_DATA from '../data/panIndiaOpenData.json';

interface OsmElement {
  id: number;
  type?: string;
  lat?: number;
  lon?: number;
  center?: {
    lat: number;
    lon: number;
  };
  tags?: {
    name?: string;
    'name:en'?: string;
    amenity?: string;
    emergency?: string;
    social_facility?: string;
    'addr:street'?: string;
    'addr:suburb'?: string;
    'addr:city'?: string;
    'addr:district'?: string;
    'addr:state'?: string;
    phone?: string;
    'contact:phone'?: string;
    opening_hours?: string;
    wheelchair?: string;
    operator?: string;
    healthcare?: string;
    brand?: string;
  };
}

// In-memory cache with timestamp
interface CachedShelters {
  timestamp: number;
  havens: SafeHaven[];
}

const shelterMemoryCache = new Map<string, CachedShelters>();
const inFlightShelterRequests = new Map<string, Promise<SafeHaven[]>>();
const CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes
let overpassBackoffUntil = 0;
let overpassBackoffMs = 30000; // 30s initial cooldown on HTTP 429

// Overpass API mirrors for maximum resilience
const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://lz4.overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter'
];

// Subscribers for real-time updates
type ShelterSubscriber = (havens: SafeHaven[]) => void;
const subscribers = new Set<ShelterSubscriber>();

function notifySubscribers(havens: SafeHaven[]) {
  subscribers.forEach(cb => {
    try {
      cb(havens);
    } catch (e) {
      console.error('Error in shelter subscriber:', e);
    }
  });
}

/**
 * Calculates Euclidean distance between two [lat, lng] coordinates in meters
 */
function getDistanceMeters(c1: [number, number], c2: [number, number]): number {
  const dLat = (c2[0] - c1[0]) * 111000;
  const dLng = (c2[1] - c1[1]) * 105000;
  return Math.round(Math.sqrt(dLat * dLat + dLng * dLng));
}

/**
 * Maps OSM tags to our internal SafeHavenType with pan-India taxonomy
 */
function mapOsmAmenityToSafeHavenType(tags?: OsmElement['tags']): SafeHavenType | null {
  if (!tags) return null;
  const amenity = tags.amenity?.toLowerCase();
  const social = tags.social_facility?.toLowerCase();
  const emergency = tags.emergency?.toLowerCase();

  if (amenity === 'police') return 'police';
  if (social === 'shelter' || social === 'crisis_centre' || social === 'women_shelter') return 'women_shelter';
  if (emergency === 'ambulance_station') return 'hospital';
  if (amenity === 'hospital' || amenity === 'clinic' || amenity === 'doctors') return 'hospital';
  if (amenity === 'pharmacy') return 'pharmacy';
  if (amenity === 'place_of_worship') return 'temple_sanctuary';
  if (amenity === 'bus_station') return 'transit_hub';
  if (amenity === 'fuel' && tags.opening_hours === '24/7') return 'supermart_247';

  return null;
}

/**
 * Normalizes an OSM node or way into a verified SafeHaven record with honest hours confidence.
 * Never fabricates "24/7" timing when OpenStreetMap lacks an opening_hours tag.
 */
function normalizeOsmNodeToSafeHaven(node: OsmElement): SafeHaven | null {
  const type = mapOsmAmenityToSafeHavenType(node.tags);
  if (!type) return null;

  const lat = node.lat ?? node.center?.lat;
  const lon = node.lon ?? node.center?.lon;
  if (lat === undefined || lon === undefined) return null;

  const street = node.tags?.['addr:street'];
  const suburb = node.tags?.['addr:suburb'];
  const city = node.tags?.['addr:city'] || node.tags?.['addr:district'] || node.tags?.['addr:state'] || 'Local Area';

  const rawName = node.tags?.name || node.tags?.['name:en'] || (
    type === 'police'
      ? (node.tags?.operator || `${suburb || city} Police Post`)
      : type === 'hospital'
        ? (node.tags?.healthcare ? `Healthcare (${node.tags.healthcare})` : `${suburb || city} Hospital`)
        : type === 'pharmacy'
          ? `Pharmacy (${suburb || city})`
          : type === 'women_shelter'
            ? 'Women Shelter / Crisis Centre'
            : type === 'supermart_247'
              ? (node.tags?.brand ? `${node.tags.brand} Fuel Station` : 'Fuel Station')
              : 'Community Place'
  );

  const addressParts = [street, suburb, city].filter(Boolean);
  const address = addressParts.length > 0
    ? addressParts.join(', ')
    : `Near coordinates (${lat.toFixed(4)}, ${lon.toFixed(4)}), ${city}`;

  const rawHours = node.tags?.opening_hours?.trim();
  let hoursConfidence: 'verified_24_7' | 'likely' | 'unknown' = 'unknown';
  let timing = 'Operating hours unknown';
  let is24x7 = false;

  if (rawHours) {
    timing = rawHours;
    if (/24\/7/i.test(rawHours)) {
      hoursConfidence = 'verified_24_7';
      is24x7 = true;
    } else {
      hoursConfidence = 'unknown';
    }
  } else if (type === 'police' || type === 'hospital' || type === 'women_shelter') {
    hoursConfidence = 'likely';
    timing = 'Hours unverified (likely open)';
  }

  const contact = node.tags?.phone || node.tags?.['contact:phone'] || (
    type === 'police' ? '112' : type === 'hospital' ? '108' : type === 'women_shelter' ? '181' : undefined
  );

  const facilities: string[] = ['OpenStreetMap Node'];
  if (node.tags?.wheelchair === 'yes') facilities.push('Wheelchair Accessible');
  if (is24x7) facilities.push('OSM opening_hours=24/7');

  const trustScore = hoursConfidence === 'verified_24_7' ? 92 : hoursConfidence === 'likely' ? 78 : 65;

  return {
    id: `osm_${node.id}`,
    name: rawName,
    type,
    coordinates: [Number(lat.toFixed(5)), Number(lon.toFixed(5))],
    address,
    timing,
    hoursConfidence,
    is24x7,
    contact,
    trustScore,
    verifiedBy: 'OpenStreetMap (Overpass)',
    facilities
  };
}

/**
 * Merges live OSM havens with verified curated seed havens (deduplicating by coordinate proximity < 80m).
 * Never synthesizes fake havens or emits unverified placeholders.
 */
function mergeWithCuratedHavens(liveHavens: SafeHaven[], center?: [number, number]): SafeHaven[] {
  const isNearPune = Boolean(
    center &&
    center[0] >= 18.2 && center[0] <= 18.9 &&
    center[1] >= 73.5 && center[1] <= 74.2
  );

  const verifiedPmbjpHavens: SafeHaven[] = (PAN_INDIA_OPEN_DATA.pmbjp_247_pharmacies || [])
    .filter((p: any) => p.verified === true && (!center || getDistanceMeters(center, p.coordinates) <= 8000))
    .map((p: any) => ({
      id: p.id,
      name: p.name,
      type: 'pharmacy' as SafeHavenType,
      coordinates: p.coordinates as [number, number],
      address: p.address,
      timing: p.timing || 'Operating hours unknown',
      hoursConfidence: (p.hoursConfidence || 'unknown') as 'verified_24_7' | 'likely' | 'unknown',
      is24x7: p.hoursConfidence === 'verified_24_7',
      trustScore: p.trustScore || 75,
      verifiedBy: 'PMBJP Registry'
    }));

  const basePool: SafeHaven[] = [
    ...(isNearPune ? PUNE_SAFE_HAVENS : []),
    ...verifiedPmbjpHavens
  ];

  // Start with live havens as highest priority
  const merged: SafeHaven[] = [...liveHavens];

  for (const base of basePool) {
    const isDuplicate = merged.some(existing => {
      const dist = getDistanceMeters(existing.coordinates, base.coordinates);
      const nameMatch = existing.name.toLowerCase().includes(base.name.toLowerCase().slice(0, 10)) ||
                        base.name.toLowerCase().includes(existing.name.toLowerCase().slice(0, 10));
      return dist < 80 || (dist < 300 && nameMatch);
    });

    if (!isDuplicate) {
      merged.push(base);
    }
  }

  return merged;
}

/**
 * Fetches live safe havens in real-time around the specified coordinates
 * Queries Overpass API with multi-mirror failover and local caching.
 */
export async function fetchLiveSafeHavens(
  center: [number, number] = [18.5204, 73.8567],
  radiusMeters: number = 6500
): Promise<SafeHaven[]> {
  const cacheKey = `${center[0].toFixed(2)}_${center[1].toFixed(2)}_${radiusMeters}`;
  const now = Date.now();

  const cached = shelterMemoryCache.get(cacheKey);
  if (cached && (now - cached.timestamp < CACHE_TTL_MS)) {
    return cached.havens;
  }

  const inflight = inFlightShelterRequests.get(cacheKey);
  if (inflight) {
    return inflight;
  }

  if (now < overpassBackoffUntil) {
    return mergeWithCuratedHavens([], center);
  }

  const requestPromise = (async (): Promise<SafeHaven[]> => {
    // 1. Primary: Backend Geofabrik/SQLite Spatial Store (/api/safe-havens) — avoids public Overpass 429 storms
    const apiBase = (import.meta as any).env?.VITE_API_BASE_URL || 'http://127.0.0.1:8000';
    try {
      const ctrl = new AbortController();
      const tid = setTimeout(() => ctrl.abort(), 3000);
      const backendRes = await fetch(
        `${apiBase}/api/safe-havens?lat=${center[0].toFixed(5)}&lon=${center[1].toFixed(5)}&radius_meters=${radiusMeters}`,
        { signal: ctrl.signal, headers: { Accept: 'application/json' } }
      );
      clearTimeout(tid);
      if (backendRes.ok) {
        const bData = await backendRes.json();
        if (Array.isArray(bData?.havens) && bData.havens.length > 0) {
          shelterMemoryCache.set(cacheKey, { timestamp: Date.now(), havens: bData.havens });
          notifySubscribers(bData.havens);
          return bData.havens;
        }
      }
    } catch {
      // Backend offline — fall through to Overpass mirror with dedup & 429 backoff
    }

    // 2. Fallback: Overpass QL query around center coordinate (deduplicated + 429 backoff)
    const query = `
      [out:json][timeout:15];
      (
        node["amenity"="police"](around:${radiusMeters},${center[0]},${center[1]});
        way["amenity"="police"](around:${radiusMeters},${center[0]},${center[1]});
        node["amenity"="hospital"](around:${radiusMeters},${center[0]},${center[1]});
        way["amenity"="hospital"](around:${radiusMeters},${center[0]},${center[1]});
        node["amenity"="pharmacy"](around:${radiusMeters},${center[0]},${center[1]});
        node["social_facility"="shelter"](around:${radiusMeters},${center[0]},${center[1]});
        node["social_facility"="women_shelter"](around:${radiusMeters},${center[0]},${center[1]});
        node["amenity"="bus_station"](around:${radiusMeters},${center[0]},${center[1]});
        node["amenity"="place_of_worship"](around:${radiusMeters},${center[0]},${center[1]});
      );
      out center 120;
    `.trim();

    for (const endpoint of OVERPASS_ENDPOINTS) {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 10000);

        const response = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: `data=${encodeURIComponent(query)}`,
          signal: controller.signal
        });

        clearTimeout(timeoutId);

        if (response.status === 429) {
          // Respect rate limit immediately: engage exponential backoff and stop hammering mirrors
          overpassBackoffUntil = Date.now() + overpassBackoffMs;
          overpassBackoffMs = Math.min(5 * 60 * 1000, overpassBackoffMs * 2);
          break;
        }

        if (response.ok) {
          overpassBackoffMs = 30000;
          const data = await response.json();
          const elements: OsmElement[] = data.elements || [];

          const normalizedLive: SafeHaven[] = [];
          for (const el of elements) {
            const norm = normalizeOsmNodeToSafeHaven(el);
            if (norm) normalizedLive.push(norm);
          }

          const consolidated = mergeWithCuratedHavens(normalizedLive, center);
          shelterMemoryCache.set(cacheKey, { timestamp: Date.now(), havens: consolidated });

          try {
            localStorage.setItem(`surakshit_shelters_${cacheKey}`, JSON.stringify({ timestamp: Date.now(), havens: consolidated }));
          } catch {
            // ignore storage quota exhaustion
          }

          notifySubscribers(consolidated);
          return consolidated;
        }
      } catch {
        continue;
      }
    }

    try {
      const rawLocal = localStorage.getItem(`surakshit_shelters_${cacheKey}`);
      if (rawLocal) {
        const parsed = JSON.parse(rawLocal);
        if (parsed?.havens?.length > 0) {
          return parsed.havens;
        }
      }
    } catch {
      // continue to curated fallback
    }

    return mergeWithCuratedHavens([], center);
  })();

  inFlightShelterRequests.set(cacheKey, requestPromise);
  try {
    return await requestPromise;
  } finally {
    inFlightShelterRequests.delete(cacheKey);
  }
}

/**
 * Returns latest known safe havens synchronously (uses memory cache, offline localStorage, or seed)
 */
export function getKnownSafeHavensSync(center?: [number, number]): SafeHaven[] {
  if (center) {
    const key = `${center[0].toFixed(2)}_${center[1].toFixed(2)}_6500`;
    const cached = shelterMemoryCache.get(key);
    if (cached) return cached.havens;

    try {
      const rawLocal = localStorage.getItem(`surakshit_shelters_${key}`);
      if (rawLocal) {
        const parsed = JSON.parse(rawLocal);
        if (parsed?.havens) return parsed.havens;
      }
    } catch {
      // ignore
    }
  }

  const isNearPune = Boolean(
    center &&
    center[0] >= 18.2 && center[0] <= 18.9 &&
    center[1] >= 73.5 && center[1] <= 74.2
  );
  return isNearPune ? PUNE_SAFE_HAVENS : [];
}

/**
 * Subscribe to live safe haven updates
 */
export function subscribeToLiveShelters(cb: ShelterSubscriber): () => void {
  subscribers.add(cb);
  return () => {
    subscribers.delete(cb);
  };
}

/**
 * Custom React Hook to consume live safe havens with automatic background refresh
 */
export function useLiveShelters(centerCoords?: [number, number], radiusMeters: number = 6500) {
  const [havens, setHavens] = useState<SafeHaven[]>(() => getKnownSafeHavensSync(centerCoords));
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isLiveOverpass, setIsLiveOverpass] = useState<boolean>(false);

  useEffect(() => {
    let isMounted = true;
    const center: [number, number] = centerCoords || [18.5204, 73.8567];

    // Immediate sync check
    const current = getKnownSafeHavensSync(center);
    setHavens(current);

    // Fetch live from Overpass
    setIsLoading(true);
    fetchLiveSafeHavens(center, radiusMeters)
      .then(liveList => {
        if (isMounted) {
          setHavens(liveList);
          setIsLoading(false);
          setIsLiveOverpass(liveList.some(h => h.id.startsWith('osm_')));
        }
      })
      .catch(() => {
        if (isMounted) setIsLoading(false);
      });

    // Subscribe to external updates
    const unsubscribe = subscribeToLiveShelters(updatedHavens => {
      if (isMounted) {
        setHavens(updatedHavens);
        setIsLiveOverpass(updatedHavens.some(h => h.id.startsWith('osm_')));
      }
    });

    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, [centerCoords?.[0], centerCoords?.[1], radiusMeters]);

  return { havens, isLoading, isLiveOverpass };
}
