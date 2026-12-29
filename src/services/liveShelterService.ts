import { useState, useEffect, useRef } from 'react';
import { SafeHaven, SafeHavenType } from '../types/routing';
import { PUNE_SAFE_HAVENS } from '../data/safeHavens';
import PAN_INDIA_OPEN_DATA from '../data/panIndiaOpenData.json';
import { fetchMapplsNearbySafeHavens } from './mapplsRoutingService';
import { apiUrl } from '../config/apiBase';
import { overpassQuery } from './overpassClient';
import { BoundedTtlCache } from '../utils/boundedCache';
import { isOsmOpeningHoursOpenAt } from '../engine/routing/safetyScoring';
import { hasMovedBeyondMeters, DEFAULT_MOVEMENT_THRESHOLD_METERS } from '../utils/movementThreshold';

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

const MAX_SHELTER_CACHE_ENTRIES = 40;
const CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes
const shelterMemoryCache = new BoundedTtlCache<string, SafeHaven[]>(MAX_SHELTER_CACHE_ENTRIES, CACHE_TTL_MS);
const latestKeyByCell = new BoundedTtlCache<string, string>(MAX_SHELTER_CACHE_ENTRIES, CACHE_TTL_MS);
const inFlightShelterRequests = new Map<string, Promise<SafeHaven[]>>();

export function clearLiveShelterCacheForTests(): void {
  shelterMemoryCache.clear();
  latestKeyByCell.clear();
  inFlightShelterRequests.clear();
}

export function getLiveShelterCacheSizeForTests(): number {
  return shelterMemoryCache.size;
}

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

const DOUBTFUL_HOSPITAL_RE =
  /\b(clinic|clinics|polyclinic|polyclinics|dent|dental|dentist|orthodont|endodont|skin|hair|derma|dermatology|cosmetic|trichology|laser|aesthetic|beauty|physiotherapy|physio|pathology|sonography|laboratory|optician|optical|homeopathy|homeopathic|ayurved|ayurvedic|unani|ivf|fertility|dispensary|chemist|medicals|nephrocare|nutrition|wellness|eye\s+care|eye\s+clinic|eye\s+hospital|eye\s+institute|cardiac\s+clinic|kidney|joint\s+replacement|orthopaedic|orthopedic|fracture|ent\s+hospital|ent\s+clinic|rehabilitation|specialist\s+surgeon|liver\s+transplant)\b/i;

const NON_SHELTER_NAME_RE =
  /\b(slum|katta|gazebo|guest\s*house|guest\s*houe|hostel|pg|paying\s*guest|vruddhashram|old[\s-]*age|senior|balsangopan|orphanage|bhavan|nivara|athashree|unclassified)\b|वसतिगृह|वृद्धाश्रम/i;

export function isDoubtfulHospitalName(name: string, speciality?: string): boolean {
  const low = (name || '').trim().toLowerCase();
  if (!low || low === 'xyz hospital') return true;
  if (low.includes('ruby hall clinic')) return false;
  if (DOUBTFUL_HOSPITAL_RE.test(low)) {
    const isExplicitGeneralHospital =
      low.includes('general hospital') &&
      !/(dent|skin|hair|clinic|eye|laser)/i.test(low);
    if (!isExplicitGeneralHospital) return true;
  }
  if (/(diagnostic|diagnostics)/i.test(low) && !low.includes('hospital')) return true;
  if (/^dr\.?\s/i.test(low) && !/(hospital|memorial|medical college|institute)/i.test(low)) return true;
  if (low.endsWith(' medical') && !low.includes('hospital')) return true;
  if (speciality) {
    const spec = speciality.toLowerCase();
    if (/(dental|dermatology|ophthalmology|cosmetic|ayurveda|homeopathy)/.test(spec) && !/(general|emergency)/.test(spec)) {
      return true;
    }
  }
  return false;
}

export function isValidRealHospital(haven: SafeHaven): boolean {
  if (haven.type !== 'hospital') return false;
  return !isDoubtfulHospitalName(haven.name);
}

export function isEligibleSafetyShelter(haven: SafeHaven): boolean {
  if (!haven?.name) return false;
  if (NON_SHELTER_NAME_RE.test(haven.name)) return false;
  if (haven.type === 'police') return true;
  if (haven.type === 'hospital') return isValidRealHospital(haven);
  if (haven.type === 'women_shelter' || haven.type === 'helpline_centre') return true;
  return false;
}

export function isOpenPlaceNearby(haven: SafeHaven): boolean {
  if (!haven?.name) return false;
  if (NON_SHELTER_NAME_RE.test(haven.name)) return false;
  const isRetailOrFuel =
    haven.type === 'pharmacy' ||
    haven.type === 'pharmacy_247' ||
    haven.type === 'supermart_247' ||
    haven.type === 'commercial_refuge' ||
    (haven.type as string) === 'fuel';
  if (!isRetailOrFuel) return false;
  const hasConfirmed24 = haven.hoursConfidence === 'verified_24_7' || haven.is24x7 === true;
  const hasSource = Boolean(haven.sourceUrl || haven.sourceLabel || haven.source);
  return hasConfirmed24 && hasSource;
}

/**
 * Maps OSM tags to our internal SafeHavenType with strict quality filtering:
 * - Only real hospitals (amenity=hospital or emergency=ambulance_station), never clinics/doctors
 * - Never treats place_of_worship or bus_station as walk-in emergency shelters
 */
function mapOsmAmenityToSafeHavenType(tags?: OsmElement['tags']): SafeHavenType | null {
  if (!tags) return null;
  const amenity = tags.amenity?.toLowerCase();
  const social = tags.social_facility?.toLowerCase();
  const emergency = tags.emergency?.toLowerCase();

  if (amenity === 'police') return 'police';
  if (social === 'shelter' || social === 'crisis_centre' || social === 'women_shelter') return 'women_shelter';
  if (emergency === 'ambulance_station') return 'hospital';
  if (amenity === 'hospital') return 'hospital';
  if (amenity === 'pharmacy') return 'pharmacy';
  if (amenity === 'fuel' && /24\/7/i.test(tags.opening_hours || '')) return 'supermart_247';

  return null;
}

/**
 * Normalizes an OSM node or way into a SafeHaven record with honest hours confidence and source labeling.
 * Never fabricates "24/7" timing or station phone numbers when OpenStreetMap lacks them.
 */
export function normalizeOsmNodeToSafeHaven(node: OsmElement, atTime: Date = new Date()): SafeHaven | null {
  const type = mapOsmAmenityToSafeHavenType(node.tags);
  if (!type) return null;

  const lat = node.lat ?? node.center?.lat;
  const lon = node.lon ?? node.center?.lon;
  if (lat === undefined || lon === undefined) return null;

  const street = node.tags?.['addr:street'];
  const suburb = node.tags?.['addr:suburb'];
  const city = node.tags?.['addr:city'] || node.tags?.['addr:district'] || node.tags?.['addr:state'] || 'Local Area';

  const rawName = (node.tags?.name || node.tags?.['name:en'] || '').trim() || (
    type === 'police'
      ? (node.tags?.operator?.trim() || 'Unnamed police point')
      : type === 'hospital'
        ? 'Unnamed hospital'
        : type === 'pharmacy'
          ? 'Unnamed 24h pharmacy'
          : type === 'women_shelter'
            ? 'Unnamed shelter'
            : 'Unnamed 24h open place'
  );

  if (NON_SHELTER_NAME_RE.test(rawName)) return null;
  if (type === 'hospital' && isDoubtfulHospitalName(rawName, node.tags?.healthcare)) return null;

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
      const openNow = isOsmOpeningHoursOpenAt(rawHours, atTime);
      if (openNow === true) {
        timing = `${rawHours} (Open now)`;
        hoursConfidence = 'likely';
      } else if (openNow === false) {
        timing = `${rawHours} (Closed now)`;
        hoursConfidence = 'unknown';
      } else {
        hoursConfidence = 'unknown';
      }
    }
  } else if (type === 'police' || type === 'hospital' || type === 'women_shelter') {
    hoursConfidence = 'likely';
    timing = 'Hours unverified (likely open)';
  }

  const realPhone = (node.tags?.phone || node.tags?.['contact:phone'] || '').trim() || undefined;
  const isEmergency = type === 'hospital' && node.tags?.emergency?.toLowerCase() === 'yes';

  const facilities: string[] = ['OpenStreetMap Node'];
  if (node.tags?.wheelchair === 'yes') facilities.push('Wheelchair Accessible');
  if (is24x7) facilities.push('OSM opening_hours=24/7');
  if (isEmergency) facilities.push('OSM emergency=yes');

  return {
    id: `osm_${node.id}`,
    name: rawName,
    type,
    coordinates: [Number(lat.toFixed(5)), Number(lon.toFixed(5))],
    address,
    timing,
    hoursConfidence,
    source: 'overpass',
    sourceLabel: 'OpenStreetMap (Overpass)',
    is24x7,
    isEmergency,
    contact: realPhone,
    isPhoneFallback: !realPhone,
    verifiedBy: 'OpenStreetMap (Overpass)',
    facilities
  };
}

function normalizeHavenName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isDuplicateHaven(a: SafeHaven, b: SafeHaven): boolean {
  if (a.coordinates && b.coordinates) {
    const dist = getDistanceMeters(a.coordinates, b.coordinates);
    if (dist <= 50) return true;
    const normA = normalizeHavenName(a.name);
    const normB = normalizeHavenName(b.name);
    const nameMatch =
      normA === normB ||
      (normA.length >= 10 && normB.includes(normA.slice(0, 12))) ||
      (normB.length >= 10 && normA.includes(normB.slice(0, 12)));
    if (dist < 250 && nameMatch) return true;
  } else {
    // When one entry has no lat/lng (e.g. Mappls static-key Nearby eLoc-only), deduplicate strictly by name + type
    const normA = normalizeHavenName(a.name);
    const normB = normalizeHavenName(b.name);
    if (normA && normB && (normA === normB || (normA.length >= 12 && normB.includes(normA)) || (normB.length >= 12 && normA.includes(normB)))) {
      return a.type === b.type;
    }
  }
  return false;
}

function normalizeMapplsHaven(raw: {
  id: string;
  eLoc?: string;
  name: string;
  type: string;
  coordinates: [number, number] | null;
  address: string;
  distanceMeters?: number;
  timing?: string;
  hoursConfidence?: 'verified_24_7' | 'likely' | 'unknown';
  is24x7?: boolean;
  verifiedBy?: string;
}): SafeHaven | null {
  if (!raw?.name) return null;
  const validType: SafeHavenType =
    raw.type === 'police'
      ? 'police'
      : raw.type === 'hospital'
        ? 'hospital'
        : raw.type === 'pharmacy'
          ? 'pharmacy'
          : raw.type === 'supermart_247'
            ? 'supermart_247'
            : 'commercial_refuge';

  // Never fabricate coordinates: preserve null if Mappls did not return lat/lng
  const coords: [number, number] | null =
    Array.isArray(raw.coordinates) &&
    raw.coordinates.length === 2 &&
    Number.isFinite(raw.coordinates[0]) &&
    Number.isFinite(raw.coordinates[1])
      ? [Number(raw.coordinates[0].toFixed(5)), Number(raw.coordinates[1].toFixed(5))]
      : null;

  // Never claim verified_24_7 from Mappls Nearby alone (no opening_hours returned)
  const hoursConfidence: 'likely' | 'unknown' =
    validType === 'police' || validType === 'hospital' ? 'likely' : 'unknown';
  const timing =
    hoursConfidence === 'likely'
      ? 'Hours unverified by Mappls (likely open)'
      : 'Operating hours unknown';

  return {
    id: raw.id || `mappls_${raw.eLoc || normalizeHavenName(raw.name)}`,
    eLoc: raw.eLoc,
    name: raw.name,
    type: validType,
    coordinates: coords,
    address: raw.address || 'India',
    distanceMeters: typeof raw.distanceMeters === 'number' ? Math.round(raw.distanceMeters) : undefined,
    timing,
    hoursConfidence,
    is24x7: false,
    source: 'mappls',
    verifiedBy: 'Mappls (MapmyIndia) Nearby',
    facilities: raw.eLoc ? [`Mappls eLoc: ${raw.eLoc}`] : ['Mappls Nearby POI'],
  };
}

export function dedupeHavens(primary: SafeHaven[], secondary: SafeHaven[]): SafeHaven[] {
  const merged: SafeHaven[] = [...primary];
  for (const item of secondary) {
    if (!merged.some(existing => isDuplicateHaven(existing, item))) {
      merged.push(item);
    }
  }
  return merged;
}

/**
 * Merges live OSM havens with verified curated seed havens (deduplicating by coordinate proximity <= 50m / name).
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
      source: 'curated' as const,
      is24x7: p.hoursConfidence === 'verified_24_7',
      verifiedBy: 'PMBJP Registry'
    }));

  const curatedPune: SafeHaven[] = isNearPune
    ? PUNE_SAFE_HAVENS.map(h => ({ ...h, source: 'curated' as const }))
    : [];

  const basePool: SafeHaven[] = [
    ...curatedPune,
    ...verifiedPmbjpHavens
  ];

  return dedupeHavens(liveHavens, basePool);
}

/**
 * Fetches live safe havens in real-time around the specified coordinates
 * Queries Overpass API with multi-mirror failover and local caching.
 */
export async function fetchLiveSafeHavens(
  center?: [number, number],
  radiusMeters: number = 6500
): Promise<SafeHaven[]> {
  if (!center || !Number.isFinite(center[0]) || !Number.isFinite(center[1])) {
    return [];
  }
  const cellKey = `${center[0].toFixed(2)}_${center[1].toFixed(2)}`;
  const cacheKey = `${cellKey}_${radiusMeters}`;
  const cached = shelterMemoryCache.get(cacheKey);
  if (cached) {
    latestKeyByCell.set(cellKey, cacheKey);
    return cached;
  }

  const inflight = inFlightShelterRequests.get(cacheKey);
  if (inflight) {
    return inflight;
  }

  const requestPromise = (async (): Promise<SafeHaven[]> => {
    // 1. Primary: Query Backend Spatial Store (/api/safe-havens) AND Mappls Nearby (police/hospital/pharmacy) concurrently
    const mapplsRadius = Math.min(Math.max(100, radiusMeters), 10000);

    const spatialStorePromise = (async (): Promise<SafeHaven[]> => {
      const spatialUrl = apiUrl(
        `/api/safe-havens?lat=${center[0].toFixed(5)}&lon=${center[1].toFixed(5)}&radius_meters=${radiusMeters}`
      );
      if (!spatialUrl) return [];
      try {
        const ctrl = new AbortController();
        const tid = setTimeout(() => ctrl.abort(), 3000);
        const backendRes = await fetch(
          spatialUrl,
          { signal: ctrl.signal, headers: { Accept: 'application/json' } }
        );
        clearTimeout(tid);
        if (backendRes.ok) {
          const bData = await backendRes.json();
          if (Array.isArray(bData?.havens) && bData.havens.length > 0) {
            return bData.havens.map((h: SafeHaven) => ({
              ...h,
              source: h.source || 'spatial_store',
            }));
          }
        }
      } catch {
        // Backend spatial store unreachable
      }
      return [];
    })();

    const mapplsNearbyPromise = (async (): Promise<SafeHaven[]> => {
      try {
        const [policeRaw, hospitalRaw, pharmacyRaw] = await Promise.all([
          fetchMapplsNearbySafeHavens(center[0], center[1], 'police', mapplsRadius),
          fetchMapplsNearbySafeHavens(center[0], center[1], 'hospital', mapplsRadius),
          fetchMapplsNearbySafeHavens(center[0], center[1], 'pharmacy', mapplsRadius),
        ]);
        const normalized: SafeHaven[] = [];
        for (const item of [...policeRaw, ...hospitalRaw, ...pharmacyRaw]) {
          const h = normalizeMapplsHaven(item);
          if (h) normalized.push(h);
        }
        return normalized;
      } catch {
        return [];
      }
    })();

    const [spatialHavens, mapplsHavens] = await Promise.all([spatialStorePromise, mapplsNearbyPromise]);

    if (spatialHavens.length > 0 || mapplsHavens.length > 0) {
      // Spatial store first (exact OSM coords + verified opening_hours), then deduplicated Mappls POIs
      const mergedBackend = dedupeHavens(spatialHavens, mapplsHavens);
      shelterMemoryCache.set(cacheKey, mergedBackend);
      latestKeyByCell.set(cellKey, cacheKey);
      notifySubscribers(mergedBackend);
      return mergedBackend;
    }

    // 2. Fallback: Overpass QL query around center coordinate (deduplicated + 429 backoff)
    const query = `
      [out:json][timeout:15];
      (
        node["amenity"="police"](around:${radiusMeters},${center[0]},${center[1]});
        way["amenity"="police"](around:${radiusMeters},${center[0]},${center[1]});
        node["amenity"="hospital"](around:${radiusMeters},${center[0]},${center[1]});
        way["amenity"="hospital"](around:${radiusMeters},${center[0]},${center[1]});
        node["amenity"="pharmacy"]["opening_hours"~"24/7"](around:${radiusMeters},${center[0]},${center[1]});
        node["social_facility"="shelter"](around:${radiusMeters},${center[0]},${center[1]});
        node["social_facility"="women_shelter"](around:${radiusMeters},${center[0]},${center[1]});
        node["social_facility"="crisis_centre"](around:${radiusMeters},${center[0]},${center[1]});
      );
      out center 120;
    `.trim();

    // Shared client: serialised, de-duplicated, cached, with one back-off for every Overpass caller
    const overpass = await overpassQuery(query, { cacheTtlMs: CACHE_TTL_MS, timeoutMs: 10000 });
    if (overpass.ok) {
      const normalizedLive: SafeHaven[] = [];
      for (const el of overpass.elements as OsmElement[]) {
        const norm = normalizeOsmNodeToSafeHaven(el);
        if (norm) normalizedLive.push(norm);
      }

      const consolidated = mergeWithCuratedHavens(normalizedLive, center);
      shelterMemoryCache.set(cacheKey, consolidated);
      latestKeyByCell.set(cellKey, cacheKey);

      try {
        localStorage.setItem(`surakshit_shelters_${cacheKey}`, JSON.stringify({ timestamp: Date.now(), havens: consolidated }));
      } catch {
        // ignore storage quota exhaustion
      }

      notifySubscribers(consolidated);
      return consolidated;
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
    const cellKey = `${center[0].toFixed(2)}_${center[1].toFixed(2)}`;
    const resolvedKey = latestKeyByCell.get(cellKey) || `${cellKey}_6500`;
    const cached = shelterMemoryCache.get(resolvedKey);
    if (cached) return cached;

    try {
      const rawLocal = localStorage.getItem(`surakshit_shelters_${resolvedKey}`);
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
 * Fetches live safe havens with progressive radius widening when police or hospital results are sparse.
 */
export const RADIUS_WIDEN_STEPS = [6500, 12000, 20000] as const;

export function countEligibleByType(havens: SafeHaven[], type: 'police' | 'hospital'): number {
  return havens.filter(h => (type === 'hospital' ? isValidRealHospital(h) : h.type === 'police')).length;
}

/**
 * Custom React Hook to consume live safe havens with >500m movement gating,
 * progressive radius widening, and automatic foreground refresh.
 */
export function useLiveShelters(centerCoords?: [number, number] | null, radiusMeters: number = 6500) {
  const [havens, setHavens] = useState<SafeHaven[]>(() => (centerCoords ? getKnownSafeHavensSync(centerCoords) : []));
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isLiveOverpass, setIsLiveOverpass] = useState<boolean>(false);
  const [effectiveRadius, setEffectiveRadius] = useState<number>(radiusMeters);
  const anchorRef = useRef<[number, number] | null>(centerCoords ? [centerCoords[0], centerCoords[1]] : null);
  const [anchoredCoords, setAnchoredCoords] = useState<[number, number] | null>(
    centerCoords ? [centerCoords[0], centerCoords[1]] : null
  );

  // Only re-anchor coordinates when moving strictly beyond 500 m (or transitioning null <-> non-null)
  useEffect(() => {
    if (!centerCoords) {
      anchorRef.current = null;
      setAnchoredCoords(null);
      return;
    }
    if (!anchorRef.current || hasMovedBeyondMeters(anchorRef.current, centerCoords, DEFAULT_MOVEMENT_THRESHOLD_METERS)) {
      const next: [number, number] = [centerCoords[0], centerCoords[1]];
      anchorRef.current = next;
      setAnchoredCoords(next);
    }
  }, [centerCoords?.[0], centerCoords?.[1]]);

  useEffect(() => {
    if (!anchoredCoords) {
      setHavens([]);
      setIsLoading(false);
      setIsLiveOverpass(false);
      setEffectiveRadius(radiusMeters);
      return;
    }

    let isMounted = true;
    const center: [number, number] = anchoredCoords;

    // Immediate sync check
    const current = getKnownSafeHavensSync(center);
    setHavens(current);

    const runFetchWithWidening = async () => {
      setIsLoading(true);
      const steps = Array.from(new Set([radiusMeters, ...RADIUS_WIDEN_STEPS.filter(r => r >= radiusMeters)])).sort((a, b) => a - b);
      let best: SafeHaven[] = [];
      let usedRadius = radiusMeters;
      try {
        for (const stepRadius of steps) {
          if (!isMounted) return;
          const liveList = await fetchLiveSafeHavens(center, stepRadius);
          best = liveList;
          usedRadius = stepRadius;
          const policeCount = countEligibleByType(liveList, 'police');
          const hospCount = countEligibleByType(liveList, 'hospital');
          if (policeCount >= 5 && hospCount >= 5) break;
          // Stop widening if Overpass/backend returned nothing extra beyond 12km and offline
          if (typeof navigator !== 'undefined' && navigator.onLine === false) break;
        }
        if (isMounted) {
          setHavens(best);
          setEffectiveRadius(usedRadius);
          setIsLiveOverpass(best.some(h => h.id.startsWith('osm_')));
        }
      } catch {
        // Keep last known list without clearing
      } finally {
        if (isMounted) setIsLoading(false);
      }
    };

    runFetchWithWidening();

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
  }, [anchoredCoords?.[0], anchoredCoords?.[1], radiusMeters]);

  return { havens, isLoading, isLiveOverpass, effectiveRadius };
}
