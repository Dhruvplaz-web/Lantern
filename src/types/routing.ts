export type RoadClass =
  | 'trunk'
  | 'primary'
  | 'secondary'
  | 'tertiary'
  | 'residential'
  | 'service'
  | 'alley';

export interface GraphNode {
  id: string;
  name: string;
  coordinates: [number, number]; // [lat, lng]
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  name: string;
  roadClass: RoadClass;
  lengthMeters: number;
  explicitLit?: boolean; // OSM lit=yes/no
  spilloverPoiCount: number; // 24/7 petrol pumps, pharmacies, ATMs within 30m
  activeNightPois: number; // operational pharmacies, transit, dhabas
  transitDistanceMeters: number; // distance to nearest PMPML/metro node
  emergencyDistanceMeters: number; // distance to nearest police station/hospital
  coordinates: [number, number][]; // path geometry [[lat, lng], ...]
}

export interface FactorBreakdown {
  lighting: number; // L_e in [0, 1]
  activity: number; // A_e in [0, 1]
  transit: number; // T_e in [0, 1]
  emergency: number; // E_e in [0, 1]
  incidentPenalty: number; // R_e in [0, 1]
  compositeScore: number; // S_e clamped [0, 100]
}

export interface SegmentDetail {
  edgeId: string;
  name: string;
  roadClass: RoadClass;
  lengthMeters: number;
  factors: FactorBreakdown;
  coordinates: [number, number][];
  illuminationSource: 'OSM Lit Tag (Static)' | 'OSM & Facility Coverage Estimate' | 'Hierarchical Baseline & Spillover Proxy';
  keySafetyNotes: string[];
}

export type TravelProfile = 'pedestrian' | 'two_wheeler' | 'four_wheeler';

export type ManeuverType =
  | 'depart'
  | 'turn'
  | 'roundabout'
  | 'straight'
  | 'fork'
  | 'merge'
  | 'on ramp'
  | 'off ramp'
  | 'uturn'
  | 'arrive';

export interface RouteManeuver {
  id: string;
  type: ManeuverType;
  modifier?: 'left' | 'right' | 'slight left' | 'slight right' | 'sharp left' | 'sharp right' | 'straight' | 'uturn';
  instruction: string;
  roadName: string;
  coordinates: [number, number]; // [lat, lng]
  distanceMeters: number;
  durationSeconds: number;
  safetyScore: number; // 0-100
  lightingLux: number; // 0 to 60+ lx
  isRecommended: boolean;
  warningAlert?: string;
  bearing?: number; // 0 to 360 degrees
}

export interface RouteOption {
  id: string;
  name: string;
  tagline: string;
  routeType: 'fastest' | 'safe' | 'balanced' | 'alternative';
  travelProfile?: TravelProfile;
  distanceMeters: number;
  durationMinutes: number;
  safetyScore: number; // 0-100
  betaUsed: number;
  factors: FactorBreakdown;
  coordinates: [number, number][];
  segments: SegmentDetail[];
  reasons: string[];
  maneuvers?: RouteManeuver[];
  isRecommendedNightRoute?: boolean;
  warningNotice?: string;
  isIdenticalToOtherRoutes?: boolean;
  sameCorridorAsFastest?: boolean;
  alternativesFound?: number;
  sameRouteReason?: string;
  divergencePoint?: [number, number]; // [lat, lng] where this route splits from fastest/safe
  convergencePoint?: [number, number]; // [lat, lng] where this route rejoins
  divergentDistanceMeters?: number; // length of divergent stretch
  divergenceSummary?: string; // e.g. "Diverges for 1.2 km via Lighted Service Road"
  bifurcationManeuverIndex?: number; // index of the maneuver where divergence happens
  engineSource?: 'mappls' | 'osrm' | 'valhalla' | 'nasa_blended' | 'offline_fallback' | 'lantern_city_graph';
  isOfflineSynthetic?: boolean;
  hasSafetyScore?: boolean;
  osmContextAvailable?: boolean;
  scoreUnavailableReason?: string;
  noSafetySelection?: boolean;
  litCoveragePct?: number;
  dataSourceLabel?: string;
  sharedRoles?: Array<'safe' | 'balanced' | 'fastest'>;
  pedestrianAudit?: PedestrianAudit;
  isMoreHelpNearby?: boolean;
  helpNearbySummary?: {
    openPlacePct: number;
    emergencyPct: number;
    source: string;
    dataDate?: string;
  };
}

export interface PedestrianAudit {
  status: 'verified' | 'partial' | 'unknown' | 'prohibited';
  prohibitedSamples: number;
  unverifiedBridgeSamples: number;
  verifiedPedestrianSamples: number;
  unknownAccessSamples: number;
  totalSamples: number;
  verifiedPedestrianPct: number;
  unknownAccessPct: number;
  prohibitedReasons: string[];
  warnings: string[];
  hasPedestrianEvidence: boolean;
}

export interface RouteDivergenceAnalysis {
  isIdentical: boolean;
  sameRouteReason?: string;
  divergencePoint?: [number, number];
  convergencePoint?: [number, number];
  divergentDistanceMeters?: number;
  divergenceSummary?: string;
  routePairCompared?: string; // e.g. "Safest vs Fastest"
}

export interface CandidateRejectionRecord {
  source: string;
  distanceMeters: number;
  durationMinutes: number;
  reason: string;
}

export interface CandidatePoolSummary {
  totalFound: number;
  distinctCorridors: number;
  rejected: CandidateRejectionRecord[];
}

export interface RouteCollection {
  safe: RouteOption;        // 🛡️ Maximum Shield
  swiftSafe: RouteOption;   // ⚡ Swift & Safe
  fastest: RouteOption;     // ⏱️ Fastest Direct
  balanced: RouteOption;    // Backward-compatible alias for swiftSafe
  alternatives?: RouteOption[]; // Distinct alternative roads when safety is unknown or >2 roads exist
  candidateSummary?: CandidatePoolSummary;
  divergenceAnalysis?: RouteDivergenceAnalysis;
  safeUnavailableReason?: string;
  helpDataAvailable?: boolean;
  moreHelpNearbyRouteId?: string;
  helpDataSource?: string;
  helpDataDate?: string;
}

export type SafeHavenType =
  | 'police'
  | 'pharmacy'
  | 'pharmacy_247'
  | 'hospital'
  | 'transit_hub'
  | 'commercial_refuge'
  | 'women_shelter'
  | 'crisis_shelter'
  | 'community_sanctuary'
  | 'temple_sanctuary'
  | 'helpline_centre'
  | 'supermart_247';

export interface SafeHaven {
  id: string;
  name: string;
  type: SafeHavenType;
  coordinates: [number, number] | null;
  address: string;
  timing: string;
  hoursConfidence?: 'verified_24_7' | 'likely' | 'unknown';
  source?: 'mappls' | 'spatial_store' | 'overpass' | 'places_db' | 'curated';
  sourceLabel?: string;
  sourceUrl?: string;
  confirmationStatus?: 'confirmed' | 'unconfirmed';
  isEmergency?: boolean;
  isPhoneFallback?: boolean;
  eLoc?: string;
  distanceMeters?: number;
  contact?: string;
  trustScore?: number;
  verifiedBy?: string;
  facilities?: string[];
  is24x7?: boolean;
  askForAngelaTrained?: boolean;
  hasPhoneCharger?: boolean;
  safeWaitingArea?: boolean;
  securityStaffOnDuty?: boolean;
  accreditationBadge?: string;
}

export type DynamicEventType = 'streetlight_outage' | 'crowd_alert' | 'road_closure';

export interface DynamicEvent {
  id: string;
  title: string;
  description: string;
  type: DynamicEventType;
  coordinates: [number, number];
  affectedEdgeIds: string[];
  severity: number; // 0.1 to 1.0
  timestamp: number;
  active: boolean;
}

export interface TelemetryState {
  currentPosition: [number, number];
  activeSegmentIndex: number;
  progressPercent: number; // 0 to 100
  speedKmh: number;
  crossTrackDistanceMeters: number;
  isDeviated: boolean;
  isStationary: boolean;
  dwellTimeSeconds: number;
}

export interface AnomalyCheckState {
  isOpen: boolean;
  reason: 'deviation' | 'stationary';
  countdownSeconds: number;
  sosDispatched: boolean;
  timestamp?: number;
}

export type UserRole = 'commuter' | 'admin' | 'guardian' | 'volunteer' | 'enterprise';

export type AppLanguage = 'en' | 'mr' | 'hi';

export interface CitizenReport {
  id: string;
  category: 'broken_lamp' | 'deserted_stretch' | 'harassment_crowd' | 'cctv_blindspot' | 'pothole_hazard' | 'other';
  otherCategoryDetail?: string;
  title: string;
  description: string;
  coordinates: [number, number];
  reportedAt: number;
  status: 'pending' | 'verified' | 'investigating' | 'resolved';
  upvotes: number;
  urgency: 'high' | 'medium' | 'low';
  landmarkName: string;
  photoUrl?: string;
  audioNote?: string;
  aiRiskScore?: number;
  aiRiskRationale?: string;
  /** Set from the server: true only once enough DIFFERENT people reported this spot. */
  affectsRouting?: boolean;
  quorumCount?: number;
  quorumRequired?: number;
}

export interface VolunteerAlert {
  id: string;
  commuterAlias: string;
  emergencyType: 'corridor_deviation' | 'prolonged_stall' | 'sos_panic';
  coordinates: [number, number];
  distanceMeters: number;
  reportedTime: number;
  status: 'active' | 'responding' | 'resolved';
  nearestLandmark: string;
  responderCount: number;
}

export interface DarkSpotRecord {
  edgeId: string;
  name: string;
  roadClass: RoadClass;
  lengthMeters: number;
  lightingFactor: number;
  nightTrafficVolume: 'High' | 'Medium' | 'Low';
  priorityScore: number; // 0-100
  ward: string;
  suggestedAction: string;
  coordinates: [number, number][];
}

export interface MunicipalTicket {
  id: string;
  title: string;
  category: 'broken_lamp' | 'dark_stretch' | 'vegetation_block' | 'power_trip';
  locationName: string;
  ward: string;
  reportedAt: string;
  status: 'pending' | 'in_progress' | 'resolved';
  upvotes: number;
  edgeId: string;
}

export interface GuardianSession {
  studentName: string;
  batteryPercent?: number; // only a real reading; omitted when unknown
  signalStrength: '5G Excellent' | '4G Good' | 'Low Coverage';
  lastPingTime: string;
  activeRouteName: string;
  guardianPhone: string;
}

export interface MunicipalRoadProject {
  id: string;
  name: string;
  ward: string;
  status: 'planning' | 'in_progress' | 'tender_floated' | 'completed';
  budgetINR: string;
  completionPercent: number;
  contractor: string;
  roadQualityIndex: number; // 0-100 Pavement Condition Index
  targetDate: string;
  edgeId: string;
  coordinates: [number, number][];
}

export interface CrimeProneZone {
  id: string;
  zoneName: string;
  ward: string;
  policeChowki: string;
  riskLevel: 'critical' | 'high' | 'moderate';
  incidentTypes: string[];
  pastIncidents30d: number;
  patrolFrequency: string;
  safetyAction: string;
  coordinates: [number, number][];
  edgeId: string;
}

// ----------------------------------------------------------------------------
// RIDE SHIELD TYPES (Provider Abstraction, Sessions, Redirection, Monitoring)
// ----------------------------------------------------------------------------

export type RideProviderId = 'uber' | 'ola' | 'rapido' | 'generic';

export type RideSessionStatus =
  | 'initiated'
  | 'provider_redirected'
  | 'monitoring_started'
  | 'completed'
  | 'cancelled';

export interface RideProviderInfo {
  id: RideProviderId;
  name: string;
  logo: string;
  tagline: string;
  description: string;
  deepLinkSupported: boolean;
  supportedParameters: string[];
  isConfigured: boolean;
  notice: string;
  brandColor: string;
  webUrl: string;
  appScheme?: string;
}

export interface RideLinkParams {
  pickupCoords: [number, number];
  pickupName: string;
  destCoords: [number, number];
  destName: string;
  routeId?: string;
  routeName?: string;
  safetyScore?: number;
}

export interface RideProviderRedirectResult {
  providerId: RideProviderId;
  providerName: string;
  universalUrl: string;
  deepLinkUrl: string;
  fallbackUrl: string;
  parametersPassed: {
    pickupLat: number;
    pickupLng: number;
    pickupName: string;
    destLat: number;
    destLng: number;
    destName: string;
  };
  instructions: string;
  disclaimer: string;
}

export interface RideSession {
  ride_id: string;
  user_id: string;
  route_id: string;
  route_name: string;
  provider: RideProviderId;
  pickup_lat: number;
  pickup_lng: number;
  destination_lat: number;
  destination_lng: number;
  pickup_name: string;
  destination_name: string;
  started_at: number;
  provider_redirected_at?: number;
  monitoring_enabled: boolean;
  monitoring_started_at?: number;
  status: RideSessionStatus;
  vehicle_number?: string;
  driver_name?: string;
  notes?: string;
  safety_score?: number;
}

