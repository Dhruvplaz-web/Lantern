import { useState, useEffect, useRef } from 'react';
import { SafeHaven, SafeHavenType } from '../types/routing';
import { PUNE_SAFE_HAVENS } from '../data/safeHavens';
import { PUNE_CATEGORIZED_POIS } from '../data/punePois';
import PAN_INDIA_OPEN_DATA from '../data/panIndiaOpenData.json';
import { fetchMapplsNearbySafeHavens } from './mapplsRoutingService';
import { apiUrl } from '../config/apiBase';
import { useMovementThresholdCoords } from '../utils/movementThreshold';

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
    'social_facility:for'?: string;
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
    'healthcare:speciality'?: string;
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

/**
 * Separate "Open places nearby" list: pharmacies & fuel stations with SOURCED 24-hour opening.
 * Pharmacies and fuel stations are NEVER treated as safety shelters.
 */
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
 * Maps OSM tags to our internal SafeHavenType with strict quality filtering.
 */
function mapOsmAmenityToSafeHavenType(tags?: OsmElement['tags']): SafeHavenType | null {
  if (!tags) return null;
  const amenity = tags.amenity?.toLowerCase();
  const social = tags.social_facility?.toLowerCase();
  const socialFor = tags['social_facility:for']?.toLowerCase() || '';
  const name = (tags.name || tags['name:en'] || '').toLowerCase();
  const rawHours = (tags.opening_hours || '').trim();
  const isConfirmed24_7 = /24\/7/i.test(rawHours);

  if (amenity === 'police') return 'police';
  if (amenity === 'hospital') {
    return isDoubtfulHospitalName(tags.name || tags['name:en'] || '', tags['healthcare:speciality'])
      ? null
      : 'hospital';
  }
  if (
    social === 'women_shelter' ||
    social === 'crisis_centre' ||
    (social === 'shelter' && /(women|girl|victim|domestic|sakhi|one stop|crisis)/.test(`${socialFor} ${name}`))
  ) {
    return NON_SHELTER_NAME_RE.test(name) ? null : 'women_shelter';
  }
  if (amenity === 'pharmacy') {
    if (!name && !tags.brand) return null;
    return isConfirmed24_7 ? 'pharmacy_247' : 'pharmacy';
  }
  if (amenity === 'fuel' && isConfirmed24_7 && name) return 'supermart_247';

  return null;
}

/**
 * Normalizes an OSM node or way into a SafeHaven record with honest hours confidence.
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
      ? (node.tags?.operator || 'Unnamed police point')
      : type === 'hospital'
        ? null
        : type === 'pharmacy' || type === 'pharmacy_247'
          ? (node.tags?.brand || `Pharmacy (${suburb || city})`)
          : type === 'women_shelter'
            ? 'Women Shelter / Crisis Centre'
            : null
  );
  if (!rawName) return null;
  if (type === 'hospital' && isDoubtfulHospitalName(rawName, node.tags?.['healthcare:speciality'])) return null;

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

// Never fabricate 112/108/181 as a station's or hospital's direct phone number
  const contact = node.tags?.phone || node.tags?.['contact:phone'] || undefined;

  const facilities: string[] = ['OpenStreetMap Node'];
  if (node.tags?.wheelchair === 'yes') facilities.push('Wheelchair Accessible');
  if (is24x7) facilities.push('OSM opening_hours=24/7');

  const trustScore = hoursConfidence === 'verified_24_7' ? 92 : hoursConfidence === 'likely' ? 78 : 65;

  const isEmergency = node.tags?.emergency?.toLowerCase() === 'yes';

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
    contact,
    trustScore,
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

function canonicalFacilityStem(name: string): string {
  const core = name
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(
      /\b(er\s*trauma\s*cent(?:re|er)|trauma\s*cent(?:re|er)|24\s*7|24\s*x\s*7|super\s*special(?:i)?ty|multi\s*special(?:i)?ty|multispecialty|women\s*helpdesk|pink\s*chowki|damini\s*squad|senior\s*inspector|police\s*(?:station|chowki|chowky|outpost|post|headquarters|hq)|phase\s*1|phase\s*i|general|hospital|clinic)\b/g,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();
  const trimmed = core
    .replace(/\b(city|deccan|baner|wakad|hinjawadi|kothrud|pimpri)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return trimmed.length >= 4 ? trimmed : core;
}

function isDuplicateHaven(a: SafeHaven, b: SafeHaven): boolean {
  if (a.id && b.id && a.id === b.id) return true;
  if (a.coordinates && b.coordinates) {
    const dist = getDistanceMeters(a.coordinates, b.coordinates);
    if (dist <= 60) return true;
    const normA = normalizeHavenName(a.name);
    const normB = normalizeHavenName(b.name);
    const nameMatch =
      normA === normB ||
      (normA.length >= 10 && normB.includes(normA.slice(0, 12))) ||
      (normB.length >= 10 && normA.includes(normB.slice(0, 12)));
    if (dist < 250 && nameMatch) return true;
    if (a.type === b.type && dist < 3000 && normA && normA === normB) return true;
    if (a.type === b.type && dist <= 1800) {
      const stemA = canonicalFacilityStem(a.name);
      const stemB = canonicalFacilityStem(b.name);
      if (stemA.length >= 4 && stemB.length >= 4 && (stemA === stemB || stemA.includes(stemB) || stemB.includes(stemA))) {
        return true;
      }
    }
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
    sourceLabel: 'Mappls (MapmyIndia) Nearby',
    trustScore: hoursConfidence === 'likely' ? 76 : 64,
    facilities: raw.eLoc ? [`Mappls eLoc: ${raw.eLoc}`] : ['Mappls Nearby POI'],
  };
}

export function dedupeHavens(primary: SafeHaven[], secondary: SafeHaven[]): SafeHaven[] {
  const merged: SafeHaven[] = primary.map(p => ({ ...p }));
  for (const item of secondary) {
    const existing = merged.find(ex => isDuplicateHaven(ex, item));
    if (existing) {
      // Merge sourced metadata across duplicates (preserving contact, emergency tag, and official sourceUrl)
      existing.isEmergency = Boolean(existing.isEmergency || item.isEmergency);
      existing.is24x7 = Boolean(existing.is24x7 || item.is24x7);
      if (!existing.contact && item.contact) existing.contact = item.contact;
      if (!existing.sourceUrl && item.sourceUrl) existing.sourceUrl = item.sourceUrl;
      if (!existing.confirmationStatus && item.confirmationStatus) existing.confirmationStatus = item.confirmationStatus;
    } else {
      merged.push({ ...item });
    }
  }
  return merged;
}

function isNearPuneRegion(center?: [number, number]): boolean {
  return Boolean(
    center &&
    center[0] >= 18.2 && center[0] <= 18.9 &&
    center[1] >= 73.5 && center[1] <= 74.2
  );
}

function getCuratedPunePoisAsHavens(): SafeHaven[] {
  const fromSafeHavens = PUNE_SAFE_HAVENS
    .filter((h) => !h.coordinates || isNearPuneRegion(h.coordinates))
    .map(h => ({
      ...h,
      source: 'curated' as const,
      sourceLabel: h.sourceLabel || 'Pune Reference Directory'
    }));
  const fromCategorized: SafeHaven[] = PUNE_CATEGORIZED_POIS
    .filter((p) => isNearPuneRegion(p.coordinates))
    .map((p) => {
    const mappedType: SafeHavenType =
      p.category === 'transit'
        ? 'transit_hub'
        : p.category === 'cafe' || p.category === 'fuel'
          ? 'commercial_refuge'
          : p.category;
    const isConfirmed24 = /(?:^|\b)(24\/7|open 24 hours|24 hours\s*(?:open|active|operational|pharmacy|emergency|casualty|icu))/i.test(p.openHours || '');
    return {
      id: p.id,
      name: p.name,
      type: mappedType,
      coordinates: p.coordinates,
      address: p.address,
      timing: p.openHours || 'Operating hours unknown',
      hoursConfidence: isConfirmed24 ? 'verified_24_7' : 'unknown',
      is24x7: isConfirmed24,
      isEmergency: mappedType === 'hospital',
      contact: p.phone,
      source: 'curated' as const,
      sourceLabel: p.sourceLabel,
      sourceUrl: p.sourceUrl,
      confirmationStatus: p.confirmationStatus
    };
  });
  return dedupeHavens(fromSafeHavens, fromCategorized).filter((h) => h.type !== 'hospital' || isValidRealHospital(h));
}

/**
 * Merges live havens with verified curated seed havens (deduplicating by coordinate proximity <= 50m / name).
 * Never synthesizes fake havens or emits unverified placeholders.
 */
function mergeWithCuratedHavens(liveHavens: SafeHaven[], center?: [number, number]): SafeHaven[] {
  const isNearPune = isNearPuneRegion(center);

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
      trustScore: p.trustScore || 75,
      verifiedBy: 'PMBJP Registry'
    }));

  const curatedPune: SafeHaven[] = isNearPune ? getCuratedPunePoisAsHavens() : [];

  const basePool: SafeHaven[] = [
    ...curatedPune,
    ...verifiedPmbjpHavens
  ];

  return dedupeHavens(liveHavens, basePool).filter((h) => {
    if (NON_SHELTER_NAME_RE.test(h.name || '')) return false;
    if (h.type === 'hospital' && !isValidRealHospital(h)) return false;
    return true;
  });
}

export function isOverpassRateLimited(): boolean {
  return Date.now() < overpassBackoffUntil;
}

export function computeHavenDistanceMeters(haven: SafeHaven, origin: [number, number]): number | null {
  if (haven.coordinates) {
    return getDistanceMeters(origin, haven.coordinates);
  }
  if (typeof haven.distanceMeters === 'number' && Number.isFinite(haven.distanceMeters)) {
    return Math.round(haven.distanceMeters);
  }
  return null;
}

/**
 * Returns up to `limit` nearest havens matching `filterFn`, sorted by distance from `origin`.
 * When `prioritizeEmergency` is true, `isEmergency` entries rank first, keeping others sorted by distance.
 */
export function getNearestHavensByFilter(
  havens: SafeHaven[],
  origin: [number, number],
  filterFn: (h: SafeHaven) => boolean,
  limit: number = 5,
  prioritizeEmergency: boolean = false
): Array<SafeHaven & { computedDistanceMeters: number }> {
  return havens
    .filter(filterFn)
    .map((h) => ({
      haven: h,
      dist: computeHavenDistanceMeters(h, origin)
    }))
    .filter((entry): entry is { haven: SafeHaven; dist: number } => entry.dist !== null)
    .sort((a, b) => {
      if (prioritizeEmergency) {
        const emDiff = (b.haven.isEmergency ? 1 : 0) - (a.haven.isEmergency ? 1 : 0);
        if (emDiff !== 0) return emDiff;
      }
      return a.dist - b.dist;
    })
    .slice(0, limit)
    .map(({ haven, dist }) => ({ ...haven, computedDistanceMeters: dist }));
}

async function queryBackendSpatialHavens(center: [number, number], radiusMeters: number): Promise<SafeHaven[]> {
  const spatialUrl = apiUrl(
    `/api/safe-havens?lat=${center[0].toFixed(5)}&lon=${center[1].toFixed(5)}&radius_meters=${radiusMeters}`
  );
  if (!spatialUrl) return [];
  try {
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), 3000);
    const backendRes = await fetch(spatialUrl, {
      signal: ctrl.signal,
      headers: { Accept: 'application/json' }
    });
    clearTimeout(tid);
    if (backendRes.ok) {
      const bData = await backendRes.json();
      if (Array.isArray(bData?.havens) && bData.havens.length > 0) {
        return bData.havens
          .map((h: SafeHaven) => ({
            ...h,
            name: h.name === 'Police (OSM)' ? 'Unnamed police point' : h.name,
            source: 'spatial_store',
            sourceLabel: h.sourceLabel || (typeof h.source === 'string' && h.source !== 'spatial_store' ? h.source : 'Backend Spatial Store'),
            verifiedBy: h.verifiedBy || undefined
          }))
          .filter((h: SafeHaven) => {
            if (NON_SHELTER_NAME_RE.test(h.name || '')) return false;
            if (h.type === 'hospital' && !isValidRealHospital(h)) return false;
            return true;
          });
      }
    }
  } catch {
    // Backend spatial store unreachable
  }
  return [];
}

/**
 * Fetches live safe havens in real-time around the specified coordinates.
 * Widens search radius in steps (initial -> 12km -> 25km) when police or hospital results are sparse (< 5),
 * merges backend spatial store + Mappls + Overpass + Pune curated POIs, and gracefully handles 429/406 errors.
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

  const requestPromise = (async (): Promise<SafeHaven[]> => {
    const mapplsRadius = Math.min(Math.max(100, radiusMeters), 10000);
    const radiusSteps = Array.from(new Set([radiusMeters, Math.max(radiusMeters, 12000), Math.max(radiusMeters, 25000)])).sort((a, b) => a - b);

    const mapplsNearbyPromise = (async (): Promise<SafeHaven[]> => {
      try {
        const [policeRaw, hospitalRaw, pharmacyRaw] = await Promise.all([
          fetchMapplsNearbySafeHavens(center[0], center[1], 'police', mapplsRadius),
          fetchMapplsNearbySafeHavens(center[0], center[1], 'hospital', mapplsRadius),
          fetchMapplsNearbySafeHavens(center[0], center[1], 'pharmacy', mapplsRadius)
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

    let spatialHavens: SafeHaven[] = [];
    const [initialSpatial, mapplsHavens] = await Promise.all([
      queryBackendSpatialHavens(center, radiusSteps[0]),
      mapplsNearbyPromise
    ]);
    spatialHavens = initialSpatial;

    const countEmergencyCoverage = (list: SafeHaven[]) => ({
      police: list.filter((h) => h.type === 'police').length,
      hospital: list.filter((h) => h.type === 'hospital').length
    });

    // Stepwise radius widening on backend spatial store if police or hospital results are sparse (< 5)
    let combined = dedupeHavens(spatialHavens, mapplsHavens);
    let coverage = countEmergencyCoverage(mergeWithCuratedHavens(combined, center));

    if (spatialHavens.length > 0 || isNearPuneRegion(center)) {
      for (const widerRadius of radiusSteps.slice(1)) {
        if (coverage.police >= 5 && coverage.hospital >= 5) break;
        const widerSpatial = await queryBackendSpatialHavens(center, widerRadius);
        if (widerSpatial.length > spatialHavens.length) {
          spatialHavens = dedupeHavens(spatialHavens, widerSpatial);
          combined = dedupeHavens(spatialHavens, mapplsHavens);
          coverage = countEmergencyCoverage(mergeWithCuratedHavens(combined, center));
        }
      }
    }

    if (spatialHavens.length > 0 || mapplsHavens.length > 0) {
      const mergedBackend = mergeWithCuratedHavens(combined, center);
      shelterMemoryCache.set(cacheKey, { timestamp: Date.now(), havens: mergedBackend });
      notifySubscribers(mergedBackend);
      return mergedBackend;
    }

    if (Date.now() < overpassBackoffUntil) {
      const fallbackCurated = mergeWithCuratedHavens([], center);
      if (fallbackCurated.length > 0) {
        shelterMemoryCache.set(cacheKey, { timestamp: Date.now(), havens: fallbackCurated });
      }
      return fallbackCurated;
    }

    // 2. Fallback: Overpass QL query around center coordinate (real hospitals, police, women shelters, confirmed 24/7 pharmacies)
    const runOverpassStep = async (queryRadius: number): Promise<{ elements: OsmElement[]; rateLimited: boolean }> => {
      const query = `
        [out:json][timeout:15];
        (
          node["amenity"="police"](around:${queryRadius},${center[0]},${center[1]});
          way["amenity"="police"](around:${queryRadius},${center[0]},${center[1]});
          node["amenity"="hospital"](around:${queryRadius},${center[0]},${center[1]});
          way["amenity"="hospital"](around:${queryRadius},${center[0]},${center[1]});
          node["amenity"="pharmacy"]["opening_hours"~"24/7"](around:${queryRadius},${center[0]},${center[1]});
          node["social_facility"="women_shelter"](around:${queryRadius},${center[0]},${center[1]});
          node["social_facility"="crisis_centre"](around:${queryRadius},${center[0]},${center[1]});
        );
        out center 120;
      `.trim();

      for (const endpoint of OVERPASS_ENDPOINTS) {
        try {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 10000);

          const headers: Record<string, string> = {
            'Content-Type': 'application/x-www-form-urlencoded',
            Accept: 'application/json'
          };
          if (typeof window === 'undefined') {
            headers['User-Agent'] = 'SurakshitPath-SafeHavenFallback/1.0';
          }

          const response = await fetch(endpoint, {
            method: 'POST',
            headers,
            body: `data=${encodeURIComponent(query)}`,
            signal: controller.signal
          });

          clearTimeout(timeoutId);

          if (response.status === 429) {
            const retryAfterSec = Number(response.headers?.get?.('retry-after') || 0);
            const waitMs = Math.max(overpassBackoffMs, Number.isFinite(retryAfterSec) && retryAfterSec > 0 ? retryAfterSec * 1000 : 0);
            overpassBackoffUntil = Date.now() + waitMs;
            overpassBackoffMs = Math.min(5 * 60 * 1000, overpassBackoffMs * 2);
            return { elements: [], rateLimited: true };
          }

          if (response.ok) {
            overpassBackoffMs = 30000;
            const data = await response.json();
            return { elements: data.elements || [], rateLimited: false };
          }
        } catch {
          continue;
        }
      }
      return { elements: [], rateLimited: false };
    };

    const firstOverpass = await runOverpassStep(radiusSteps[0]);
    let normalizedLive: SafeHaven[] = [];
    for (const el of firstOverpass.elements) {
      const norm = normalizeOsmNodeToSafeHaven(el);
      if (norm) normalizedLive.push(norm);
    }

    // If Overpass succeeded cleanly (not rate-limited) and results are sparse (<5 police or <5 hospitals), widen once to 25km
    if (!firstOverpass.rateLimited && firstOverpass.elements.length > 0) {
      const osmCov = countEmergencyCoverage(normalizedLive);
      if ((osmCov.police < 5 || osmCov.hospital < 5) && radiusSteps[radiusSteps.length - 1] > radiusSteps[0]) {
        const widerOverpass = await runOverpassStep(radiusSteps[radiusSteps.length - 1]);
        for (const el of widerOverpass.elements) {
          const norm = normalizeOsmNodeToSafeHaven(el);
          if (norm) normalizedLive.push(norm);
        }
        normalizedLive = dedupeHavens(normalizedLive, []);
      }
    }

    if (normalizedLive.length > 0) {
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

    try {
      const rawLocal = localStorage.getItem(`surakshit_shelters_${cacheKey}`);
      if (rawLocal) {
        const parsed = JSON.parse(rawLocal);
        if (parsed?.havens?.length > 0) {
          return mergeWithCuratedHavens(parsed.havens, center);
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
        if (parsed?.havens) return mergeWithCuratedHavens(parsed.havens, center);
      }
    } catch {
      // ignore
    }
  }

  return isNearPuneRegion(center) ? getCuratedPunePoisAsHavens() : [];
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
  const anchoredCoords = useMovementThresholdCoords(centerCoords, 500);
  const [havens, setHavens] = useState<SafeHaven[]>(() => getKnownSafeHavensSync(anchoredCoords));
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isLiveOverpass, setIsLiveOverpass] = useState<boolean>(false);
  const [overpassLimited, setOverpassLimited] = useState<boolean>(() => isOverpassRateLimited());
  const lastForegroundSyncRef = useRef<number>(0);

  useEffect(() => {
    let isMounted = true;
    const center: [number, number] = anchoredCoords;

    // Immediate sync check
    const current = getKnownSafeHavensSync(center);
    setHavens(current);

    const runFetch = () => {
      setIsLoading(true);
      fetchLiveSafeHavens(center, radiusMeters)
        .then(liveList => {
          if (isMounted) {
            setHavens(liveList);
            setIsLoading(false);
            setIsLiveOverpass(liveList.some(h => h.id.startsWith('osm_')));
            setOverpassLimited(isOverpassRateLimited());
          }
        })
        .catch(() => {
          if (isMounted) {
            setIsLoading(false);
            setOverpassLimited(isOverpassRateLimited());
          }
        });
    };

    runFetch();

    const handleVisibilityChange = () => {
      if (typeof document === 'undefined' || document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastForegroundSyncRef.current < 1500) return;
      lastForegroundSyncRef.current = now;
      runFetch();
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    // Subscribe to external updates
    const unsubscribe = subscribeToLiveShelters(updatedHavens => {
      if (isMounted) {
        setHavens(updatedHavens);
        setIsLiveOverpass(updatedHavens.some(h => h.id.startsWith('osm_')));
        setOverpassLimited(isOverpassRateLimited());
      }
    });

    return () => {
      isMounted = false;
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      unsubscribe();
    };
  }, [anchoredCoords[0], anchoredCoords[1], radiusMeters]);

  return { havens, isLoading, isLiveOverpass, overpassLimited };
}
