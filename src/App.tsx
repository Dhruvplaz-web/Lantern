import React, { useState, useEffect, useMemo, useRef, useCallback, Suspense, useLayoutEffect } from 'react';
import { useAuth } from './context/AuthContext';
import { Header } from './components/Common/Header';
import { ErrorBoundary } from './components/Common/ErrorBoundary';
import { RouteComparisonCard } from './components/Sidebar/RouteComparisonCard';
import { RideShieldCard } from './components/Sidebar/RideShieldCard';
import { SafetySlider } from './components/Sidebar/SafetySlider';
import { SegmentInspector } from './components/Sidebar/SegmentInspector';
import { LocationSearchBox } from './components/Sidebar/LocationSearchBox';
import { QuickSafeHavenButton } from './components/Sidebar/QuickSafeHavenButton';
import type { FilterCategory } from './components/Sidebar/SafeSheltersModal';
import { NearestPoliceCard } from './components/Sidebar/NearestPoliceCard';
import { ExplainabilityRadar } from './components/Sidebar/ExplainabilityRadar';
const RouteShareModal = React.lazy(() => import('./components/Sidebar/RouteShareModal').then(m => ({ default: m.RouteShareModal })));
import { MapCockpit } from './components/Map/MapCockpit';
import { getRoadAlignedRoutes } from './services/roadRoutingService';
import { calculateCrossTrackDistance, evaluateTelemetryAnomaly } from './engine/telemetryWatchdog';
import { TelematicsKalmanFilter } from './engine/kalmanFilter';
import { audioGuidance } from './services/audioGuidance';
import { offlineStore, saveOfflineCorridor } from './services/offlineRoutingStore';
import { DynamicEvent, TelemetryState, AnomalyCheckState, RouteOption, SafeHaven, UserRole, CitizenReport, AppLanguage, TravelProfile, RouteCollection } from './types/routing';
import { createDynamicEventFromReport } from './services/hazardService';
import { getClosureDetourAction } from './utils/routeVisuals';
import { isSameCorridor } from './engine/routing/routeHelpers';
import { parseRouteUrlParams } from './utils/routeUrlParams';
import { SachetAlertsBanner } from './components/Sidebar/SachetAlertsBanner';
import { getOverpassStatus, subscribeOverpassStatus } from './services/overpassClient';
import { submitCitizenReport, fetchNearbyReports, ReportSubmitOutcome } from './services/reportService';
import { locationShareService } from './services/locationShareService';
import { WorkspaceSwitcher } from './components/Org/WorkspaceSwitcher';
import { InviteAcceptBanner } from './components/Org/InviteAcceptBanner';
import { DepartureTimePicker } from './components/Sidebar/DepartureTimePicker';
import { realtimeTelemetry, LiveTelemetryPacket } from './services/realtimeTelemetryBridge';
import { INDIA_NEUTRAL_CENTER, PUNE_LANDMARKS, PAN_INDIA_LANDMARKS, PuneLocation, reverseGeocode, watchUserLiveLocation, startProgressiveUserLocation } from './services/geocodingService';
import { readCachedGps, computeDwellSeconds, formatCachedAge } from './services/gpsCache';
import { applyWeatherAdjustment } from './engine/routing/applyWeatherAdjustment';
import { installGlobalDialogA11y } from './utils/dialogA11y';

const isGpsDerivedOriginId = (id?: string | null): boolean => {
  if (!id) return false;
  return (
    id === 'last_known_gps' ||
    id === 'gps_pending' ||
    id === 'gps_unavailable' ||
    id === 'gps' ||
    id === 'gps_my_location' ||
    id.startsWith('gps_') ||
    id.startsWith('ip_')
  );
};
import { PUNE_SAFE_HAVENS } from './data/safeHavens';
import { getKnownSafeHavensSync, fetchLiveSafeHavens } from './services/liveShelterService';
import { fetchMapplsStatus, MapplsStatusResponse } from './services/mapplsRoutingService';

// High-Performance Lazy Loading of Heavy Role & Secondary Cockpits
// Loaded after the first screen appears (not needed to plan a route).
const SafeSheltersModal = React.lazy(() => import('./components/Sidebar/SafeSheltersModal').then(m => ({ default: m.SafeSheltersModal })));
const AuthModal = React.lazy(() => import('./components/Auth/AuthModal').then(m => ({ default: m.AuthModal })));
const TrustedGuardianModal = React.lazy(() => import('./components/Guardian/TrustedGuardianModal').then(m => ({ default: m.TrustedGuardianModal })));
const FakeCallModal = React.lazy(() => import('./components/Emergency/FakeCallModal').then(m => ({ default: m.FakeCallModal })));
const LocationShareModal = React.lazy(() => import('./components/Emergency/LocationShareModal').then(m => ({ default: m.LocationShareModal })));
const TripFeedbackModal = React.lazy(() => import('./components/Commuter/TripFeedbackModal').then(m => ({ default: m.TripFeedbackModal })));
const SafetyCheckModal = React.lazy(() => import('./components/Simulation/SafetyCheckModal').then(m => ({ default: m.SafetyCheckModal })));
const CivicAdminConsole = React.lazy(() => import('./components/Admin/CivicAdminConsole').then(m => ({ default: m.CivicAdminConsole })));
const CivicAdminDashboard = React.lazy(() => import('./components/Admin/CivicAdminDashboard').then(m => ({ default: m.CivicAdminDashboard })));
const OpeningPage = React.lazy(() => import('./components/Pages/OpeningPage'));
import { shouldShowOpeningPage, markOpeningPageSeen } from './components/Pages/openingPageState';
const EnterpriseCockpit = React.lazy(() => import('./components/Enterprise/EnterpriseCockpit').then(m => ({ default: m.EnterpriseCockpit })));
const VolunteerCockpit = React.lazy(() => import('./components/Volunteer/VolunteerCockpit').then(m => ({ default: m.VolunteerCockpit })));
const ZeroInstallGuardianView = React.lazy(() => import('./components/Guardian/ZeroInstallGuardianView').then(m => ({ default: m.ZeroInstallGuardianView })));
import {
  fetchLiveRoadClosures,
  detectClosureIntersections,
  convertClosuresToDynamicEvents,
  LiveRoadClosure
} from './services/liveClosureService';
import { WeatherRiskProfile, WEATHER_PROFILES } from './components/Commuter/NocturnalWeatherCard';
import { AlertCircle, ArrowRight, ChevronDown, ChevronUp, Sliders, ListFilter, PanelLeftClose, PanelLeftOpen, ShieldCheck, Cpu } from 'lucide-react';
const PrivacyPolicyModal = React.lazy(() => import('./components/Legal/PrivacyPolicyModal').then(m => ({ default: m.PrivacyPolicyModal })));
const TermsOfServiceModal = React.lazy(() => import('./components/Legal/TermsOfServiceModal').then(m => ({ default: m.TermsOfServiceModal })));
const CookiePolicyModal = React.lazy(() => import('./components/Legal/CookiePolicyModal').then(m => ({ default: m.CookiePolicyModal })));
import { ConsentBanner } from './components/Legal/ConsentBanner';
const AccessibilityStatementModal = React.lazy(() => import('./components/Legal/AccessibilityStatementModal').then(m => ({ default: m.AccessibilityStatementModal })));
const AboutUsModal = React.lazy(() => import('./components/Pages/AboutUsModal').then(m => ({ default: m.AboutUsModal })));
const ContactUsModal = React.lazy(() => import('./components/Pages/ContactUsModal').then(m => ({ default: m.ContactUsModal })));
import { NotFoundView } from './components/Pages/NotFoundView';
import { Footer } from './components/Common/Footer';
import { EmergencySosModal } from './components/Emergency/EmergencySosModal';
import { FloatingSosButton } from './components/Emergency/FloatingSosButton';
import { EmergencyAssistCard } from './components/Emergency/EmergencyAssistCard';
import { SafeArrivalBar } from './components/Emergency/SafeArrivalBar';
import { OfflineBanner } from './components/Common/OfflineBanner';
import { FEATURES } from './config/features';
import { safetyText, setSafetyLanguage } from './i18n/safetyText';
import { StreetViewData } from './components/Map/StreetViewModal';
import { getStreetViewDataForSegment } from './data/streetViewData';

const ReportHazardModal = React.lazy(() => import('./components/Community/ReportHazardModal').then(m => ({ default: m.ReportHazardModal })));
const CabRideShieldModal = React.lazy(() => import('./components/Commuter/CabRideShieldModal').then(m => ({ default: m.CabRideShieldModal })));
const StreetViewModal = React.lazy(() => import('./components/Map/StreetViewModal').then(m => ({ default: m.StreetViewModal })));
const LanternHardwareCockpit = React.lazy(() => import('./components/Hardware/LanternHardwareCockpit').then(m => ({ default: m.LanternHardwareCockpit })));
import { KavachSosOverlay } from './components/Emergency/KavachSosOverlay';
import { kavachSosController } from './services/kavachSosController';
import { bleHardwareBridge } from './services/bleHardwareBridge';
import { subscribeKavachBridge } from './services/kavachBridgeChannel';
import { computeCorridorSupportScore } from './engine/routing/corridorSupportScore';

export const App: React.FC = () => {
  // Read initial state from URL parameters (URL-First State Architecture with Boundary Validation)
  const initialParams = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    const betaRaw = parseFloat(params.get('beta') || '0.8');
    const betaParam = isNaN(betaRaw) ? 0.8 : Math.max(0.0, Math.min(1.5, betaRaw));

    const rawRoute = params.get('route') || 'route_safe';
    const routeParam = ['route_safe', 'route_fastest', 'route_balanced'].includes(rawRoute) ? rawRoute : 'route_safe';

    const { originParam, destParam, profileParam } = parseRouteUrlParams(window.location.search);

    const validRoles: UserRole[] = ['commuter', 'guardian', 'volunteer', 'admin', 'enterprise'];
    const rawRole = params.get('role') as UserRole;
    const roleParam = validRoles.includes(rawRole) && (FEATURES.demoDashboards || (rawRole !== 'volunteer' && rawRole !== 'enterprise')) ? rawRole : 'commuter';

    const validLangs: AppLanguage[] = ['en', 'mr', 'hi'];
    const rawLang = params.get('lang') as AppLanguage;
    const langParam = validLangs.includes(rawLang) ? rawLang : 'en';

    const rawTheme = params.get('theme') || localStorage.getItem('surakshit_theme') || 'dark';
    const themeParam: 'dark' | 'light' = rawTheme === 'light' ? 'light' : 'dark';

    const resolveLocation = (id: string | null, fallback: PuneLocation, label?: string | null): PuneLocation => {
      if (!id) return fallback;
      const safeLabel = label && label.trim() ? label.trim().slice(0, 80) : null;
      if (id === 'gps' || id.startsWith('gps')) {
        return {
          id: 'gps_my_location',
          name: '📍 Your Current Location',
          subtitle: 'Live Device GPS Coordinates',
          coordinates: fallback.coordinates,
          category: 'landmark'
        };
      }
      if (id.startsWith('coord_') || id.startsWith('custom_') || id.startsWith('nom_')) {
        const clean = id.replace(/^(coord_|custom_|nom_)/, '');
        const parts = clean.split('_');
        if (parts.length >= 2) {
          const lat = parseFloat(parts[0]);
          const lng = parseFloat(parts[1]);
          if (!isNaN(lat) && !isNaN(lng)) {
            return {
              id,
              name: safeLabel || `📍 Location (${lat.toFixed(4)}, ${lng.toFixed(4)})`,
              subtitle: `Coordinates: ${lat.toFixed(5)}, ${lng.toFixed(5)}`,
              coordinates: [lat, lng],
              category: 'landmark'
            };
          }
        }
      }
      if (id.includes(',')) {
        const [latStr, lngStr] = id.split(',');
        const lat = parseFloat(latStr.trim());
        const lng = parseFloat(lngStr.trim());
        if (!isNaN(lat) && !isNaN(lng)) {
          // Match a known hub instantly (~450 m) so URL links display a real place name immediately
          const nearby = [...PAN_INDIA_LANDMARKS, ...PUNE_LANDMARKS].find(l => {
            const dLat = (l.coordinates[0] - lat) * 111000;
            const dLng = (l.coordinates[1] - lng) * 111000 * Math.cos((lat * Math.PI) / 180);
            return Math.hypot(dLat, dLng) <= 450;
          });
          if (nearby) return { ...nearby, coordinates: [lat, lng] };
          return {
            id: `coord_${lat.toFixed(5)}_${lng.toFixed(5)}`,
            name: `Resolving location…`,
            subtitle: `${lat.toFixed(4)}°N, ${lng.toFixed(4)}°E`,
            coordinates: [lat, lng],
            category: 'landmark'
          };
        }
      }
      const landmark = PAN_INDIA_LANDMARKS.find(l => l.id === id) || PUNE_LANDMARKS.find(l => l.id === id);
      if (landmark) return landmark;
      const haven = getKnownSafeHavensSync().find(h => h.id === id) || PUNE_SAFE_HAVENS.find(h => h.id === id);
      if (haven && haven.coordinates) {
        return {
          id: haven.id,
          name: haven.name,
          subtitle: `${haven.address} (${haven.timing})`,
          coordinates: haven.coordinates,
          category: 'landmark'
        };
      }
      return fallback;
    };

    // Default origin: use cached GPS as labelled placeholder while live GPS resolves; never default to a fake landmark city.
    const cachedGps = readCachedGps();
    const defaultOrigin: PuneLocation = cachedGps.entry
      ? {
        id: 'last_known_gps',
        name: cachedGps.isFresh ? '📍 Your Recent GPS' : '📍 Last known location (may be outdated)',
        subtitle: `${cachedGps.entry.coords[0].toFixed(4)}°N, ${cachedGps.entry.coords[1].toFixed(4)}°E (${cachedGps.isFresh ? 'Recent GPS' : 'Outdated cache — refreshing...'})`,
        coordinates: cachedGps.entry.coords,
        category: 'landmark'
      }
      : {
        id: 'gps_pending',
        name: 'Locating your position...',
        subtitle: 'Waiting for GPS permission',
        coordinates: INDIA_NEUTRAL_CENTER,
        category: 'landmark'
      };

    const originNameParam = params.get('originName');
    const destNameParam = params.get('destName');
    const originLoc = originParam && !isGpsDerivedOriginId(originParam)
      ? resolveLocation(originParam, defaultOrigin, originNameParam)
      : defaultOrigin;
    const destLoc = destParam ? resolveLocation(destParam, null as unknown as PuneLocation, destNameParam) : null;

    const isTrackingParam = window.location.pathname.startsWith('/track') || params.get('mode') === 'track';
    const tripIdParam = params.get('trip') || (window.location.pathname.startsWith('/track/') ? window.location.pathname.replace('/track/', '') : '');

    return {
      beta: betaParam,
      route: routeParam,
      origin: originLoc,
      destination: destLoc,
      role: roleParam,
      profile: profileParam,
      lang: langParam,
      theme: themeParam,
      isTracking: isTrackingParam,
      trackingHash: window.location.hash,
      tripId: tripIdParam
    };
  }, []);

  const [theme, setTheme] = useState<'dark' | 'light'>(initialParams.theme);
  // Organisation invite links: /?invite=<token>
  const [inviteToken, setInviteToken] = useState<string | null>(() => {
    try {
      const t = new URLSearchParams(window.location.search).get('invite');
      return t && /^[A-Za-z0-9_-]{20,200}$/.test(t) ? t : null;
    } catch {
      return null;
    }
  });
  const [membershipKey, setMembershipKey] = useState(0);
  const clearInviteParam = () => {
    setInviteToken(null);
    const url = new URL(window.location.href);
    url.searchParams.delete('invite');
    window.history.replaceState({}, '', url.toString());
  };
  const [userRole, setUserRole] = useState<UserRole>(initialParams.role);
  const [isCivicDemoMode, setIsCivicDemoMode] = useState(false);
  const { user, signOut } = useAuth();
  const isRealSignedInUser = Boolean(user && !user.isDemo && !user.isAnonymous);
  const showCivicDemo = userRole === 'admin' && !isRealSignedInUser && (isCivicDemoMode || Boolean(user?.isDemo && user?.role === 'admin'));

  const handleExitCivicDemo = useCallback(() => {
    setIsCivicDemoMode(false);
    if (user?.isDemo && user?.role === 'admin') {
      void signOut();
    }
  }, [user?.isDemo, user?.role, signOut]);

  // Instant synchronization: transition view whenever operational role is switched via AuthModal
  useEffect(() => {
    if (user?.role && user.role !== userRole) {
      setUserRole(user.role);
      const url = new URL(window.location.href);
      url.searchParams.set('role', user.role);
      window.history.replaceState({}, '', url.toString());
    }
  }, [user?.role, userRole]);

  const [travelProfile, setTravelProfile] = useState<TravelProfile>(initialParams.profile);
  // When the person is leaving (null = now). Safety scores depend on the hour of travel.
  const [departureTime, setDepartureTime] = useState<Date | null>(null);
  // Live user device clock: aligned to minute boundaries and re-synced on tab focus/visibility.
  const [liveNow, setLiveNow] = useState<Date>(() => new Date());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const syncAndSchedule = () => {
      const current = new Date();
      setLiveNow(current);
      const delay = Math.max(250, 60000 - (current.getTime() % 60000) + 50);
      timer = setTimeout(syncAndSchedule, delay);
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        if (timer) clearTimeout(timer);
        syncAndSchedule();
      }
    };
    const handleFocus = () => {
      if (timer) clearTimeout(timer);
      syncAndSchedule();
    };
    syncAndSchedule();
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleFocus);
    return () => {
      if (timer) clearTimeout(timer);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleFocus);
    };
  }, []);
  const clockHour = liveNow.getHours();
  const [isTrackingMode, setIsTrackingMode] = useState<boolean>(initialParams.isTracking);
  const [trackingTripId] = useState<string>(initialParams.tripId);
  const [currentLanguage, setCurrentLanguage] = useState<AppLanguage>(() => {
    setSafetyLanguage(initialParams.lang);
    return initialParams.lang;
  });
  useLayoutEffect(() => {
    setSafetyLanguage(currentLanguage);
  }, [currentLanguage]);
  const [origin, setOrigin] = useState<PuneLocation>(initialParams.origin);
  const [destination, setDestination] = useState<PuneLocation | null>(initialParams.destination);

  // Replace coordinate placeholders from shared/URL links with real human-readable area names
  useEffect(() => {
    const isCoordPlaceholder = (loc?: PuneLocation | null) =>
      Boolean(loc && (loc.id.startsWith('coord_') || /^(?:📍\s*)?(?:Coordinates|Location|Resolving location)/i.test(loc.name)));
    let cancelled = false;
    if (isCoordPlaceholder(origin)) {
      reverseGeocode(origin.coordinates, 14)
        .then(named => {
          if (cancelled || named.name.startsWith('Custom Location')) return;
          setOrigin(prev => (prev.id === origin.id ? { ...named, id: prev.id, coordinates: prev.coordinates } : prev));
        })
        .catch(() => { });
    }
    if (destination && isCoordPlaceholder(destination)) {
      const destId = destination.id;
      const destCoords = destination.coordinates;
      reverseGeocode(destCoords, 14)
        .then(named => {
          if (cancelled || named.name.startsWith('Custom Location')) return;
          setDestination(prev => (prev && prev.id === destId ? { ...named, id: prev.id, coordinates: prev.coordinates } : prev));
        })
        .catch(() => { });
    }
    return () => {
      cancelled = true;
    };
  }, [origin.id, destination?.id]);
  const [beta, setBeta] = useState<number>(initialParams.beta);
  const [activeRouteId, setActiveRouteId] = useState<string>(initialParams.route);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [isPickingOnMap, setIsPickingOnMap] = useState<'origin' | 'destination' | null>(null);
  const [isAudioMuted, setIsAudioMuted] = useState(false);
  const [isReportModalOpen, setIsReportModalOpen] = useState(false);
  const [isShareModalOpen, setIsShareModalOpen] = useState(false);
  const [isSosOpen, setIsSosOpen] = useState(false);
  const [isOpeningOpen, setIsOpeningOpen] = useState<boolean>(() => shouldShowOpeningPage());
  const [isCabShieldOpen, setIsCabShieldOpen] = useState(false);
  const [isFeedbackOpen, setIsFeedbackOpen] = useState(false);
  const [isStreetViewOpen, setIsStreetViewOpen] = useState(false);
  const [streetViewData, setStreetViewData] = useState<StreetViewData | null>(null);
  // Resume a live location share that was active before the page reloaded (not on the guardian page)
  useEffect(() => {
    if (!initialParams.isTracking) locationShareService.resumeIfActive();
  }, [initialParams.isTracking]);

  // Accessible focus-trap, focus restoration, and Escape handling for open modal dialogs
  useEffect(() => installGlobalDialogA11y(), []);

  // Real reports from the server only (previously seeded with hardcoded Pune sample reports shown as real).
  const [citizenReports, setCitizenReports] = useState<CitizenReport[]>([]);
  const [isSheltersModalOpen, setIsSheltersModalOpen] = useState(false);
  const [sheltersInitialCategory, setSheltersInitialCategory] = useState<FilterCategory>('all');
  const [isFakeCallOpen, setIsFakeCallOpen] = useState(false);
  const [isShareLocationModalOpen, setIsShareLocationModalOpen] = useState(false);
  const [isKavachModalOpen, setIsKavachModalOpen] = useState(false);
  // Keep Kavach panic button listener active even when the hardware screen is closed.
  useEffect(() => kavachSosController.attachToBleBridge(bleHardwareBridge), []);
  // Listen to live simulated events sent from the /kavach 3D Concept Explorer tab
  useEffect(() => subscribeKavachBridge((msg) => {
    if (msg.type === 'connect_sim') bleHardwareBridge.connectSimulatedCharm();
    else if (msg.type === 'disconnect_sim') bleHardwareBridge.disconnectCharm();
    else if (msg.type === 'panic_sos') bleHardwareBridge.simulateHardwareSqueezeSos();
    else if (msg.type === 'clasp_opened') bleHardwareBridge.simulateHostileDecoupling();
    else if (msg.type === 'connection_lost') bleHardwareBridge.simulateConnectionLost();
    else if (msg.type === 'lux_update') bleHardwareBridge.setAmbientLux(msg.lux);
  }), []);

  // Real-time Nocturnal Weather Risk Simulation Profile
  const [weatherProfile, setWeatherProfile] = useState<WeatherRiskProfile>(WEATHER_PROFILES.clear);
  const [gpsUnavailableMessage, setGpsUnavailableMessage] = useState<string | null>(null);
  const [userAccuracyMeters, setUserAccuracyMeters] = useState<number | null>(null);
  const [ipCenterHint, setIpCenterHint] = useState<{ coords: [number, number]; label: string } | null>(null);
  const [gpsBanner, setGpsBanner] = useState<{ title: string; message: string; isIpFallback?: boolean } | null>(null);
  const [gpsRetryTick, setGpsRetryTick] = useState(0);
  const stationarySinceRef = useRef<number | null>(null);

  // Closed-Loop Civic Resolution Notification Toast
  const [civicToast, setCivicToast] = useState<{
    title: string;
    detail: string;
    points: number;
    timestamp: number;
  } | null>(null);

  const handleOpenShelters = (category?: FilterCategory) => {
    if (category) {
      setSheltersInitialCategory(category);
    }
    setIsSheltersModalOpen(true);
  };

  // Legal & Core Page Modal States
  const [isPrivacyOpen, setIsPrivacyOpen] = useState(false);
  const [isTermsOpen, setIsTermsOpen] = useState(false);
  const [isCookiesOpen, setIsCookiesOpen] = useState(false);
  const [isA11yOpen, setIsA11yOpen] = useState(false);
  const [isAboutOpen, setIsAboutOpen] = useState(false);
  const [isContactOpen, setIsContactOpen] = useState(false);
  const [isNotFound, setIsNotFound] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [mobileSheetFull, setMobileSheetFull] = useState(false);
  const sheetDragStartY = useRef<number | null>(null);
  const lastAutoCollapsedRouteRef = useRef<string | null>(null);
  const lastWatchdogErrRef = useRef<string>('');
  const [isBetaOpen, setIsBetaOpen] = useState(false);
  const [isSegmentsOpen, setIsSegmentsOpen] = useState(false);
  const [isExplainOpen, setIsExplainOpen] = useState(false);

  // Synchronize data-theme on root HTML and URL/LocalStorage
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('surakshit_theme', theme);
    const url = new URL(window.location.href);
    url.searchParams.set('theme', theme);
    window.history.replaceState({}, '', url.toString());
  }, [theme]);

  // Progressive Startup Geolocation (instant network fix -> high-accuracy GPS refinement -> IP city fallback on timeout/unavailable):
  // Skips GPS only when user explicitly picked a non-GPS origin via URL or search.
  useEffect(() => {
    const urlOrigin = parseRouteUrlParams(window.location.search).originParam;
    if (urlOrigin && !isGpsDerivedOriginId(urlOrigin)) return;

    let cancelled = false;
    let firstFixCommitted = false;

    const stopProgressive = startProgressiveUserLocation({
      onPosition: (coords, accuracy, source) => {
        if (cancelled) return;
        setUserAccuracyMeters(accuracy);
        setIpCenterHint(null);
        setGpsBanner(null);
        setGpsUnavailableMessage(null);
        setTelemetry(prev => ({
          ...prev,
          currentPosition: coords
        }));

        const accLabel = `±${Math.round(accuracy)} m`;
        if (!firstFixCommitted) {
          firstFixCommitted = true;
          const initialLoc: PuneLocation = {
            id: `gps_${Date.now()}`,
            name: 'Your Live Location',
            subtitle: `${source === 'gps' ? 'Live GPS' : 'Fast network fix'} · ${accLabel}`,
            coordinates: coords,
            category: 'landmark'
          };
          setOrigin(prev => (isGpsDerivedOriginId(prev.id) ? initialLoc : prev));

          // Enrich street/area label once without blocking the instant map center
          reverseGeocode(coords)
            .then(enriched => {
              if (cancelled) return;
              setOrigin(prev =>
                isGpsDerivedOriginId(prev.id)
                  ? {
                    ...enriched,
                    id: prev.id,
                    subtitle: `${enriched.subtitle} (${source === 'gps' ? 'Live GPS' : 'Network fix'} · ${accLabel})`
                  }
                  : prev
              );
            })
            .catch(() => {
              // Keep readable coordinate-free fallback already set above
            });
        } else {
          // Smoothly update GPS-derived origin only when user has moved meaningfully (> 25m)
          setOrigin(prev => {
            if (!isGpsDerivedOriginId(prev.id)) return prev;
            const dLatM = (prev.coordinates[0] - coords[0]) * 111000;
            const dLngM = (prev.coordinates[1] - coords[1]) * 105000;
            if (Math.sqrt(dLatM * dLatM + dLngM * dLngM) < 25) return prev;
            return { ...prev, coordinates: coords };
          });
        }
      },
      onIpFallback: (coords, cityLabel) => {
        if (cancelled) return;
        const cached = readCachedGps();
        // If user already has a saved last location, keep it instead of jumping to an IP city center.
        if (cached.entry) {
          setGpsBanner({
            title: 'Location Fetching Failed',
            message: `Could not reach live GPS. Showing your last known location (saved ${formatCachedAge(cached.entry.ts)}).`,
            isIpFallback: false
          });
          return;
        }
        // Center map on approximate city ONLY — never set route origin from an IP guess.
        setIpCenterHint({ coords, label: cityLabel });
        setGpsBanner({
          title: 'Location Fetching Failed',
          message: `GPS unavailable — map centered near ${cityLabel} (approx. IP location). Pick a start point or retry GPS.`,
          isIpFallback: true
        });
      },
      onError: async (code) => {
        if (cancelled) return;
        const cached = readCachedGps();
        let permState: string | null = null;
        try {
          if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
            const res = await navigator.permissions.query({ name: 'geolocation' as PermissionName });
            permState = res.state;
          }
        } catch {
          permState = null;
        }
        if (cancelled) return;

        let reason: string;
        if (code === 1 || permState === 'denied') {
          reason = 'Location permission is blocked in your browser settings.';
        } else if (permState === 'granted') {
          reason = 'Your browser allowed location, but your device Location Service did not respond.';
        } else {
          reason = 'Could not lock onto a live GPS signal.';
        }

        if (cached.entry) {
          const age = formatCachedAge(cached.entry.ts);
          const lastLoc: PuneLocation = {
            id: 'last_known_gps',
            name: 'Last known location',
            subtitle: `${cached.entry.coords[0].toFixed(4)}°N, ${cached.entry.coords[1].toFixed(4)}°E · saved ${age} (not live)`,
            coordinates: cached.entry.coords,
            category: 'landmark'
          };
          setOrigin(prev => (isGpsDerivedOriginId(prev.id) ? lastLoc : prev));
          setGpsUnavailableMessage(null);
          setGpsBanner({
            title: 'Location Fetching Failed',
            message: `${reason} Showing your last known location (saved ${age}).`
          });
          return;
        }

        setGpsUnavailableMessage(`${reason} Search for a starting point or retry GPS.`);
        setGpsBanner(prev =>
          prev?.isIpFallback
            ? prev
            : {
              title: 'Location Fetching Failed',
              message: `${reason} Pick a start point or retry GPS.`
            }
        );
        setOrigin(prev =>
          isGpsDerivedOriginId(prev.id)
            ? {
              id: 'gps_unavailable',
              name: 'Location unavailable',
              subtitle: 'Allow location permission or search a starting point',
              coordinates: prev.id === 'last_known_gps' ? prev.coordinates : INDIA_NEUTRAL_CENTER,
              category: 'landmark'
            }
            : prev
        );
      }
    });

    return () => {
      cancelled = true;
      stopProgressive();
    };
  }, [gpsRetryTick]);

  // Silently retry GPS when the user returns to the tab or reconnects, if still without a live fix.
  const lastAutoRetryRef = useRef<number>(0);
  useEffect(() => {
    const needsRetry =
      origin.id === 'gps_unavailable' || origin.id === 'last_known_gps';
    if (!needsRetry) return;
    const maybeRetry = () => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastAutoRetryRef.current < 30000) return;
      lastAutoRetryRef.current = now;
      setGpsRetryTick(n => n + 1);
    };
    document.addEventListener('visibilitychange', maybeRetry);
    window.addEventListener('online', maybeRetry);
    return () => {
      document.removeEventListener('visibilitychange', maybeRetry);
      window.removeEventListener('online', maybeRetry);
    };
  }, [origin.id]);

  const handleToggleTheme = () => {
    setTheme(prev => (prev === 'dark' ? 'light' : 'dark'));
  };

  // Custom 404 route detection
  useEffect(() => {
    const path = window.location.pathname;
    if (path !== '/' && path !== '/index.html' && path !== '' && !path.startsWith('/track')) {
      setIsNotFound(true);
    }
  }, []);

  // Preload Offline Vector Tiles and POIs into IndexedDB
  useEffect(() => {
    offlineStore.syncOfflinePack();
  }, []);

  // Check Mappls backend proxy availability once on mount (used strictly for honest UI status)
  const [mapplsStatus, setMapplsStatus] = useState<MapplsStatusResponse | null>(null);
  useEffect(() => {
    let mounted = true;
    fetchMapplsStatus().then(status => {
      if (mounted) setMapplsStatus(status);
    });
    return () => {
      mounted = false;
    };
  }, []);


  // Real-time Road Construction & Closure State
  const [liveClosures, setLiveClosures] = useState<LiveRoadClosure[]>([]);
  const [overpassStatus, setOverpassStatus] = useState(getOverpassStatus());
  useEffect(() => subscribeOverpassStatus(setOverpassStatus), []);
  // When Overpass is backing off, schedule one retry for when the back-off ends.
  const [overpassRetryTick, setOverpassRetryTick] = useState(0);
  useEffect(() => {
    if (overpassStatus.available) return;
    const wait = Math.max(1000, overpassStatus.backoffUntil - Date.now() + 500);
    const t = setTimeout(() => setOverpassRetryTick(n => n + 1), wait);
    return () => clearTimeout(t);
  }, [overpassStatus]);

  const needsOriginInput = origin.id === 'gps_unavailable' || origin.id === 'gps_pending';

  // Warm up and refresh live safe havens only after a real starting point is known
  useEffect(() => {
    if (needsOriginInput) return;
    fetchLiveSafeHavens(origin.coordinates);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needsOriginInput, origin.coordinates[0], origin.coordinates[1], overpassRetryTick]);

  // OpenStreetMap roadworks around the current origin -> routing penalties (only after start point exists)
  const closureAreaKey = `${origin.coordinates[0].toFixed(2)},${origin.coordinates[1].toFixed(2)}`;
  useEffect(() => {
    if (needsOriginInput) { setLiveClosures([]); return; }
    let cancelled = false;
    fetchLiveRoadClosures(origin.coordinates).then(closures => {
      if (cancelled) return;
      setLiveClosures(closures);
      const closureEvents = convertClosuresToDynamicEvents(closures);
      setDynamicEvents(prev => {
        const others = prev.filter(e => !e.id.startsWith('event_closure_'));
        const prevIds = prev.filter(e => e.id.startsWith('event_closure_')).map(e => e.id).sort().join('|');
        const nextIds = closureEvents.map(e => e.id).sort().join('|');
        if (prevIds === nextIds) return prev;
        return [...others, ...closureEvents];
      });
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [closureAreaKey, overpassRetryTick]);

  // Dynamic simulation events (empty by default — real community events come from /api/reports)
  const [dynamicEvents, setDynamicEvents] = useState<DynamicEvent[]>([]);

  // Extended Kalman Filter for GPS Smoothing
  const kalmanFilterRef = useRef<TelematicsKalmanFilter>(new TelematicsKalmanFilter(origin.coordinates));

  // Reset Kalman Filter on origin change
  useEffect(() => {
    kalmanFilterRef.current.reset(origin.coordinates);
  }, [origin.coordinates]);

  // Audio Guidance toggle handler
  const handleToggleAudio = () => {
    setIsAudioMuted(prev => {
      const next = !prev;
      audioGuidance.setEnabled(!next);
      return next;
    });
  };

  // Sync state back to URL parameters (never write ?origin= for GPS-derived or last-known origins)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    params.set('role', userRole);
    params.set('lang', currentLanguage);
    params.set('beta', beta.toFixed(2));
    params.set('route', activeRouteId);
    params.set('profile', travelProfile);
    const serializeLocForUrl = (loc: PuneLocation): { id: string; name?: string } => {
      if (loc.id.startsWith('mappls_') || loc.id.startsWith('photon_')) {
        return {
          id: `coord_${loc.coordinates[0].toFixed(5)}_${loc.coordinates[1].toFixed(5)}`,
          name: loc.name.replace(/^📍\s*/, '').slice(0, 80)
        };
      }
      return { id: loc.id };
    };
    if (!isGpsDerivedOriginId(origin.id)) {
      const oSer = serializeLocForUrl(origin);
      params.set('origin', oSer.id);
      if (oSer.name) params.set('originName', oSer.name); else params.delete('originName');
      params.delete('from');
    } else {
      params.delete('origin');
      params.delete('originName');
      params.delete('from');
    }
    if (destination) {
      const dSer = serializeLocForUrl(destination);
      params.set('dest', dSer.id);
      if (dSer.name) params.set('destName', dSer.name); else params.delete('destName');
      params.delete('to');
    } else {
      params.delete('dest');
      params.delete('destName');
      params.delete('to');
    }
    params.delete('mode');
    // Keep the #fragment: guardian tracking links carry their secret key there.
    window.history.replaceState({}, '', `${window.location.pathname}?${params.toString()}${window.location.hash}`);
  }, [userRole, currentLanguage, beta, activeRouteId, origin, destination, travelProfile]);

  const [routes, setRoutes] = useState<RouteCollection | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [isCalculatingRoutes, setIsCalculatingRoutes] = useState<boolean>(false);
  const [routeRetryTick, setRouteRetryTick] = useState<number>(0);
  const [longWalkSuggestionKm, setLongWalkSuggestionKm] = useState<number | null>(null);

  useEffect(() => {
    if (!destination) {
      setRoutes(null);
      setRouteError(null);
      setIsCalculatingRoutes(false);
      setLongWalkSuggestionKm(null);
      return;
    }

    if (needsOriginInput) {
      setRoutes(null);
      setRouteError(null);
      setIsCalculatingRoutes(false);
      setLongWalkSuggestionKm(null);
      return;
    }

    let isCancelled = false;
    const abortController = new AbortController();
    setRouteError(null);
    setIsCalculatingRoutes(true);

    // Suggest two-wheeler for long walks (> 8 km); never switch automatically.
    const dLat = (destination.coordinates[0] - origin.coordinates[0]) * 111139;
    const dLng = (destination.coordinates[1] - origin.coordinates[1]) * 105000;
    const distKm = Math.sqrt(dLat * dLat + dLng * dLng) / 1000;
    if (distKm > 8 && distKm <= 3000 && travelProfile === 'pedestrian') {
      setLongWalkSuggestionKm(Math.round(distKm));
    } else {
      setLongWalkSuggestionKm(null);
    }

    // Debounce live route orchestration (250ms) and cancel stale in-flight searches immediately via AbortSignal
    const debounceTimer = setTimeout(() => {
      getRoadAlignedRoutes(
        origin.coordinates,
        destination.coordinates,
        beta,
        dynamicEvents,
        travelProfile,
        departureTime ?? liveNow,
        currentLanguage,
        abortController.signal
      )
        .then(liveRoutes => {
          if (!isCancelled && !abortController.signal.aborted && liveRoutes) {
            const adjustedRoutes = applyWeatherAdjustment(liveRoutes, weatherProfile);
            setRoutes(adjustedRoutes);
            setRouteError(null);
            setIsCalculatingRoutes(false);
            // On mobile, collapse the drawer once per new destination so map, A, B, route & Start stay visible.
            if (typeof window !== 'undefined' && window.innerWidth <= 960 && lastAutoCollapsedRouteRef.current !== destination.id) {
              lastAutoCollapsedRouteRef.current = destination.id;
              setIsSidebarCollapsed(true);
            }
          }
        })
        .catch((err: any) => {
          if (!isCancelled && err?.name !== 'AbortError' && !abortController.signal.aborted) {
            setRoutes(null);
            setRouteError(err?.message || 'Unable to compute safe route for the selected coordinates.');
            setIsCalculatingRoutes(false);
          }
        });
    }, 250);

    return () => {
      isCancelled = true;
      abortController.abort();
      clearTimeout(debounceTimer);
    };
  }, [beta, dynamicEvents, origin.coordinates, needsOriginInput, destination?.coordinates, travelProfile, weatherProfile, departureTime, departureTime === null ? clockHour : -1, currentLanguage, routeRetryTick]);

  const emptyRoute: RouteOption = useMemo(() => ({
    id: 'route_radar',
    name: 'No route selected',
    tagline: 'Pick a start point and destination to compare mapped routes',
    routeType: 'safe',
    distanceMeters: 0,
    durationMinutes: 0,
    safetyScore: 0,
    hasSafetyScore: false,
    betaUsed: 0.8,
    factors: { lighting: 0, activity: 0, transit: 0, emergency: 0, incidentPenalty: 0, compositeScore: 0 },
    coordinates: [],
    segments: [],
    reasons: ['No route selected yet. Mapped lighting and opening hours are often unknown.']
  }), []);

  // Active Route (Safest, Balanced, Fastest, or Alternative)
  const activeRoute: RouteOption = useMemo(() => {
    if (!destination || !routes) return emptyRoute;
    const all = [routes.safe, routes.fastest, routes.balanced, ...(routes.alternatives || [])];
    return all.find(r => r.id === activeRouteId) || (routes.safe.noSafetySelection ? routes.balanced : routes.safe);
  }, [activeRouteId, routes, destination, emptyRoute]);

  // Alternative Routes drawn faintly underneath active route (deduplicated by corridor, capped at 3 total)
  const alternativeRoutes = useMemo(() => {
    if (!destination || !routes) return [];
    const all = [
      ...(routes.safe.noSafetySelection ? [] : [routes.safe]),
      routes.fastest,
      routes.balanced,
      ...(routes.alternatives || [])
    ];
    const distinct: RouteOption[] = [];
    for (const r of all) {
      if (r.id === activeRoute.id || !r.coordinates || r.coordinates.length < 2) continue;
      if (activeRoute.coordinates.length > 1 && isSameCorridor(r.coordinates, activeRoute.coordinates)) continue;
      if (distinct.some(d => isSameCorridor(d.coordinates, r.coordinates))) continue;
      distinct.push(r);
    }
    return distinct.slice(0, 2);
  }, [routes, activeRoute.id, activeRoute.coordinates, destination]);

  // Reset highlighted segment whenever the active route changes (never highlight a segment by default)
  useEffect(() => {
    setSelectedEdgeId(null);
  }, [activeRoute.id]);

  // Auto-Persist Active Corridor to IndexedDB for 100% Zero-Signal Offline Navigation
  useEffect(() => {
    if (activeRoute.coordinates.length > 1) {
      const havens = getKnownSafeHavensSync(origin.coordinates);
      saveOfflineCorridor(activeRoute, havens, user?.trustedGuardians);
    }
  }, [activeRoute, origin.coordinates, user?.trustedGuardians]);

  const handleOpenStreetView = useCallback((edgeId: string) => {
    const seg = activeRoute.segments.find(s => s.edgeId === edgeId);
    const data = getStreetViewDataForSegment(
      edgeId,
      seg?.name,
      seg?.coordinates,
      seg?.factors.lighting
    );
    setStreetViewData(data);
    setIsStreetViewOpen(true);
  }, [activeRoute.segments]);

  // Telemetry & Commuter Simulation / Live GPS State
  const [isSimulating, setIsSimulating] = useState(false);
  const [isLiveGpsActive, setIsLiveGpsActive] = useState(false);
  const [telemetry, setTelemetry] = useState<TelemetryState>({
    currentPosition: origin.coordinates,
    activeSegmentIndex: 0,
    progressPercent: 0,
    speedKmh: 0,
    crossTrackDistanceMeters: 0,
    isDeviated: false,
    isStationary: false,
    dwellTimeSeconds: 0
  });

  // Real-time Active Commuter Coordinates:
  const activeUserCoordinates: [number, number] = useMemo(() => {
    if (isSimulating || isLiveGpsActive) {
      return telemetry.currentPosition;
    }
    return origin.coordinates;
  }, [isSimulating, isLiveGpsActive, telemetry.currentPosition, origin.coordinates]);

  // Synchronize telemetry position whenever origin location updates
  useEffect(() => {
    if (!isSimulating && !isLiveGpsActive) {
      setTelemetry(prev => ({
        ...prev,
        currentPosition: origin.coordinates
      }));
    }
  }, [origin.coordinates[0], origin.coordinates[1], isSimulating, isLiveGpsActive]);

  const [anomalyState, setAnomalyState] = useState<AnomalyCheckState>({
    isOpen: false,
    reason: 'deviation',
    countdownSeconds: 15,
    sosDispatched: false
  });

  const animationStepRef = useRef<number>(0);
  const simulationTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const anomalySnoozeUntilRef = useRef<number>(0);

  // Anomaly Evaluator with Proactive Audio Cue (Check-in Countdown; publishes NO SOS on open)
  const triggerAnomalyCheck = useCallback((reason: 'deviation' | 'stationary') => {
    if (Date.now() < anomalySnoozeUntilRef.current) return;
    setIsSimulating(false);
    setAnomalyState({
      isOpen: true,
      reason,
      countdownSeconds: 15,
      sosDispatched: false,
      timestamp: Date.now()
    });

    audioGuidance.speakSafetyCue(
      reason === 'deviation'
        ? 'Warning: Cross-track corridor deviation detected over 85 meters. Initiating 15-second safety check-in.'
        : 'Alert: Prolonged stationary dwell detected. Are you safe? Initiating 15-second safety check-in.',
      true
    );
  }, []);

  // Real-Time Live GPS Safety Radar & Corridor Watchdog (during active turn-by-turn navigation;
  // idle startup map positioning is handled by startProgressiveUserLocation above so only one watcher runs)
  useEffect(() => {
    const shouldTrackGps = isLiveGpsActive && !isSimulating;
    if (!shouldTrackGps) return;

    if (isLiveGpsActive) {
      audioGuidance.speakSafetyCue(
        `Live corridor watchdog active. 50-meter safety geofence armed along ${activeRoute.name.split('·')[0].trim()}.`
      );
    }

    const stopWatch = watchUserLiveLocation(
      (rawCoords: [number, number], accuracy: number) => {
        setUserAccuracyMeters(accuracy);
        const kalmanResult = kalmanFilterRef.current.update(rawCoords, accuracy);
        const smoothedPos = kalmanResult.smoothedCoords;
        const crossTrack = destination ? calculateCrossTrackDistance(smoothedPos, activeRoute) : 0;
        const speedKmh = kalmanResult.speedKmh > 0 ? kalmanResult.speedKmh : 0;
        const isStationary = speedKmh < 1.0;

        setTelemetry(prev => {
          // Micro-movement bail-out: If user moved < 2 meters and speed change is negligible, do not re-render
          const dLat = Math.abs(prev.currentPosition[0] - smoothedPos[0]);
          const dLng = Math.abs(prev.currentPosition[1] - smoothedPos[1]);
          if (dLat < 0.00002 && dLng < 0.00002 && prev.isStationary === isStationary && Math.abs(prev.speedKmh - speedKmh) < 0.5) {
            return prev;
          }
          const { dwellTimeSeconds: newDwell, nextStationarySince } = computeDwellSeconds(
            isStationary,
            stationarySinceRef.current,
            Date.now()
          );
          stationarySinceRef.current = nextStationarySince;
          return {
            ...prev,
            currentPosition: smoothedPos,
            speedKmh,
            crossTrackDistanceMeters: crossTrack,
            isDeviated: crossTrack > 85,
            isStationary,
            dwellTimeSeconds: newDwell
          };
        });

        // In Radar Aura mode, only update origin if commuter has moved > 250 meters away to prevent continuous re-rendering
        if (!destination) {
          setOrigin(prev => {
            const dLatM = (prev.coordinates[0] - smoothedPos[0]) * 111000;
            const dLngM = (prev.coordinates[1] - smoothedPos[1]) * 105000;
            const distM = Math.sqrt(dLatM * dLatM + dLngM * dLngM);
            if (distM > 250) {
              return {
                ...prev,
                coordinates: smoothedPos
              };
            }
            return prev;
          });
        }

        if (destination && crossTrack > 85 && !anomalyState.isOpen) {
          triggerAnomalyCheck('deviation');
        }
      },
      (err: GeolocationPositionError) => {
        const msg = err?.message || 'Geolocation unavailable';
        if (lastWatchdogErrRef.current !== msg) {
          lastWatchdogErrRef.current = msg;
          console.warn('[Watchdog] Geolocation error:', msg);
        }
      }
    );

    return () => {
      stopWatch();
    };
  }, [isLiveGpsActive, destination, isSimulating, activeRoute, anomalyState.isOpen, triggerAnomalyCheck]);

  // Stationary Dwell Anomaly Watchdog: 180s (3 minutes) in isolated segment
  useEffect(() => {
    if (!isLiveGpsActive || anomalyState.isOpen) return;
    if (telemetry.isStationary && telemetry.dwellTimeSeconds >= 240) {
      triggerAnomalyCheck('stationary');
    }
  }, [isLiveGpsActive, telemetry.isStationary, telemetry.dwellTimeSeconds, anomalyState.isOpen, triggerAnomalyCheck]);

  // Commuter Animation Loop with Extended Kalman Filter GPS Smoothing (for Simulation Mode)
  useEffect(() => {
    if (!isSimulating || anomalyState.isOpen) {
      if (simulationTimerRef.current) clearInterval(simulationTimerRef.current);
      return;
    }

    const coords = activeRoute.coordinates;
    if (coords.length < 2) return;

    simulationTimerRef.current = setInterval(() => {
      animationStepRef.current += 1;
      const totalSteps = coords.length * 6;
      const stepFraction = (animationStepRef.current % totalSteps) / totalSteps;
      const coordIndex = Math.min(
        coords.length - 1,
        Math.floor(stepFraction * (coords.length - 1))
      );

      const rawPos = coords[coordIndex];
      const kalmanResult = kalmanFilterRef.current.update(rawPos, 8);
      const smoothedPos = kalmanResult.smoothedCoords;
      const crossTrack = calculateCrossTrackDistance(smoothedPos, activeRoute);

      setTelemetry(prev => ({
        ...prev,
        currentPosition: smoothedPos,
        activeSegmentIndex: coordIndex,
        progressPercent: Math.round(stepFraction * 100),
        speedKmh: kalmanResult.speedKmh > 5 ? kalmanResult.speedKmh : 28.5 + (Math.sin(stepFraction * 10) * 4),
        crossTrackDistanceMeters: crossTrack,
        isStationary: false,
        dwellTimeSeconds: 0
      }));
    }, 1200);

    return () => {
      if (simulationTimerRef.current) clearInterval(simulationTimerRef.current);
    };
  }, [isSimulating, anomalyState.isOpen, activeRoute]);

  const handleDismissAnomaly = useCallback((snoozeDurationMs: number = 90000) => {
    anomalySnoozeUntilRef.current = Date.now() + snoozeDurationMs;
    setAnomalyState(prev => ({ ...prev, isOpen: false }));
    audioGuidance.speakSafetyCue('Safety check-in acknowledged. Corridor watchdog paused for 90 seconds.');
  }, []);

  useEffect(() => {
    if (Date.now() < anomalySnoozeUntilRef.current) return;
    const { hasAnomaly, reason } = evaluateTelemetryAnomaly(telemetry, isSimulating);
    if (hasAnomaly && reason && !anomalyState.isOpen && (isSimulating || isLiveGpsActive)) {
      triggerAnomalyCheck(reason);
    }
  }, [telemetry, anomalyState.isOpen, isSimulating, isLiveGpsActive, triggerAnomalyCheck]);

  // Broadcast continuous live telematics stream across cellular & cloud to Guardian devices
  useEffect(() => {
    if (!isSimulating && !isLiveGpsActive && !isCabShieldOpen) return;

    const packet: LiveTelemetryPacket = {
      tripId: trackingTripId || 'safe_commute_live',
      type: 'TELEMETRY_UPDATE',
      commuterName: user?.displayName || 'Citizen Commuter',
      coordinates: telemetry.currentPosition,
      speedKmh: telemetry.speedKmh,
      crossTrackMeters: telemetry.crossTrackDistanceMeters,
      isDeviated: telemetry.isDeviated,
      isStationary: telemetry.isStationary,
      activeRouteName: activeRoute.name,
      activeRouteCoordinates: activeRoute.coordinates,
      progressPercent: telemetry.progressPercent,
      timestamp: Date.now()
    };

    realtimeTelemetry.publishTelemetry(packet);
  }, [
    telemetry.currentPosition,
    telemetry.speedKmh,
    telemetry.crossTrackDistanceMeters,
    telemetry.isDeviated,
    telemetry.isStationary,
    telemetry.progressPercent,
    isSimulating,
    isLiveGpsActive,
    isCabShieldOpen,
    activeRoute.name,
    activeRoute.coordinates,
    trackingTripId,
    user?.displayName
  ]);

  // Location Handlers
  const handleSwapLocations = () => {
    if (destination) {
      const temp = origin;
      setOrigin(destination);
      setDestination(temp);
    }
  };

  const handleMapPickLocation = async (target: 'origin' | 'destination', coords: [number, number]) => {
    const coordId = `coord_${coords[0].toFixed(5)}_${coords[1].toFixed(5)}`;
    const customLocation: PuneLocation = {
      id: coordId,
      name: `📍 Location (${coords[0].toFixed(4)}, ${coords[1].toFixed(4)})`,
      subtitle: `${coords[0].toFixed(5)}°N, ${coords[1].toFixed(5)}°E`,
      coordinates: coords,
      category: 'landmark'
    };

    if (target === 'origin') {
      setOrigin(customLocation);
    } else {
      setDestination(customLocation);
    }
    setIsPickingOnMap(null);

    try {
      const enriched = await reverseGeocode(coords);
      enriched.id = coordId;
      if (target === 'origin') setOrigin(enriched);
      else setDestination(enriched);
    } catch {
      // keep coordinates
    }
  };

  const handleLockSafeHaven = (haven: SafeHaven) => {
    if (!haven.coordinates) return;
    const havenLocation: PuneLocation = {
      id: haven.id,
      name: haven.name,
      subtitle: `${haven.address} (${haven.timing})`,
      coordinates: haven.coordinates,
      category: 'landmark'
    };

    setDestination(havenLocation);
    setBeta(1.2);
    setActiveRouteId('route_safe');

    audioGuidance.speakSafetyCue(
      `Emergency safe haven locked: ${haven.name}. Calculating highest visibility corridor.`,
      true
    );
  };

  const handleRerouteToPolice = (station: SafeHaven) => {
    if (!station.coordinates) return;
    const policeLocation: PuneLocation = {
      id: station.id,
      name: `🚨 ${station.name}`,
      subtitle: `${station.address} · 24/7 Police Outpost`,
      coordinates: station.coordinates,
      category: 'landmark'
    };

    setDestination(policeLocation);
    setBeta(1.5);
    setActiveRouteId('route_safe');

    audioGuidance.speakSafetyCue(
      `Emergency police station route engaged to ${station.name}. Prioritizing fully illuminated arterials with direct police beat coverage.`,
      true
    );
  };

  // Only reports confirmed by several different people (server quorum) become routing penalties.
  const syncReportEvents = useCallback((reports: CitizenReport[]) => {
    const confirmed = reports.filter(r => r.affectsRouting);
    setDynamicEvents(prev => {
      const others = prev.filter(e => !e.id.startsWith('ev_rep_'));
      const prevIds = prev.filter(e => e.id.startsWith('ev_rep_')).map(e => e.id).sort().join('|');
      const nextEvents = confirmed.map(r => createDynamicEventFromReport(r));
      const nextIds = nextEvents.map(e => e.id).sort().join('|');
      if (prevIds === nextIds) return prev; // avoid needless route recomputation
      return [...nextEvents, ...others];
    });
  }, []);

  const serverReportsRef = useRef<CitizenReport[]>([]);
  const mergeReports = useCallback((incoming: CitizenReport[]) => {
    const byId = new Map(serverReportsRef.current.map(r => [r.id, r] as const));
    incoming.forEach(r => byId.set(r.id, r));
    const merged = Array.from(byId.values()).sort((x, y) => y.reportedAt - x.reportedAt).slice(0, 300);
    serverReportsRef.current = merged;
    setCitizenReports(merged);
    syncReportEvents(merged);
  }, [syncReportEvents]);

  const reportAreaKey = `${origin.coordinates[0].toFixed(2)},${origin.coordinates[1].toFixed(2)}`;
  useEffect(() => {
    if (needsOriginInput) return;
    let cancelled = false;
    fetchNearbyReports(origin.coordinates, 15000).then(reports => {
      if (!cancelled && reports) mergeReports(reports);
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needsOriginInput, reportAreaKey, mergeReports]);

  const handleNewCitizenReport = async (report: CitizenReport): Promise<ReportSubmitOutcome> => {
    const outcome = await submitCitizenReport(report);
    if (!outcome.ok) return outcome;
    mergeReports([outcome.report]);
    // A new report can complete a cluster's quorum: refresh nearby reports so all of them update.
    const nearby = await fetchNearbyReports(outcome.report.coordinates, 2000);
    if (nearby) mergeReports(nearby);
    audioGuidance.speakSafetyCue(
      outcome.affectsRouting
        ? `Report saved. Several people have reported this spot, so nearby routes will avoid it.`
        : `Report saved. It will affect routes once more people confirm it.`
    );
    return outcome;
  };

  const activeDegradingEvent = dynamicEvents.find(
    e => e.active && activeRoute.segments.some(seg => e.affectedEdgeIds.includes(seg.edgeId))
  );

  const activeRouteClosures = useMemo(() => {
    return detectClosureIntersections(activeRoute.coordinates, liveClosures);
  }, [activeRoute.coordinates, liveClosures]);

  if (isNotFound) {
    return (
      <div className="app-container">
        <Header
          currentRole={userRole}
          onSelectRole={setUserRole}
          isAudioMuted={isAudioMuted}
          onToggleAudio={handleToggleAudio}
          currentLanguage={currentLanguage}
          onSelectLanguage={setCurrentLanguage}
          onOpenReportModal={() => setIsReportModalOpen(true)}
          onOpenShareModal={() => setIsShareModalOpen(true)}
          onOpenSos={() => setIsSosOpen(true)}
          onOpenCabShield={FEATURES.demoDashboards ? () => setIsCabShieldOpen(true) : undefined}
          onOpenShelters={handleOpenShelters}
          onOpenFakeCall={() => setIsFakeCallOpen(true)}
          onOpenKavachCockpit={FEATURES.hardwareCharm ? () => setIsKavachModalOpen(true) : undefined}
          onLockSafeHaven={handleLockSafeHaven}
          currentCoordinates={telemetry.currentPosition}
          userCoordinates={telemetry.currentPosition}
          onSelectDestination={setDestination}
          theme={theme}
          onToggleTheme={handleToggleTheme}
        />
        <NotFoundView
          onReturnHome={() => {
            window.history.pushState({}, '', '/');
            setIsNotFound(false);
          }}
        />
        <Footer
          onOpenPrivacy={() => setIsPrivacyOpen(true)}
          onOpenTerms={() => setIsTermsOpen(true)}
          onOpenCookies={() => setIsCookiesOpen(true)}
          onOpenA11y={() => setIsA11yOpen(true)}
          onOpenAbout={() => setIsAboutOpen(true)}
          onOpenContact={() => setIsContactOpen(true)}
          originName={origin.name}
          destinationName={destination ? destination.name : 'Destination'}
        />
      </div>
    );
  }

  return (
    <div className="app-container">
      <OfflineBanner />
      <Header
        currentRole={userRole}
        onSelectRole={setUserRole}
        isAudioMuted={isAudioMuted}
        onToggleAudio={handleToggleAudio}
        currentLanguage={currentLanguage}
        onSelectLanguage={setCurrentLanguage}
        onOpenReportModal={() => setIsReportModalOpen(true)}
        onOpenShareModal={() => setIsShareModalOpen(true)}
        onOpenSos={() => setIsSosOpen(true)}
        onOpenCabShield={FEATURES.demoDashboards ? () => setIsCabShieldOpen(true) : undefined}
        onOpenShelters={handleOpenShelters}
        onOpenFakeCall={() => setIsFakeCallOpen(true)}
        onOpenKavachCockpit={FEATURES.hardwareCharm ? () => setIsKavachModalOpen(true) : undefined}
        onLockSafeHaven={handleLockSafeHaven}
        currentCoordinates={needsOriginInput ? null : (isSimulating ? activeUserCoordinates : origin.coordinates)}
        userCoordinates={needsOriginInput ? null : (isSimulating ? activeUserCoordinates : origin.coordinates)}
        onSelectDestination={setDestination}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        activeWeatherMode={weatherProfile.mode}
        onWeatherModeChange={(_, profile) => setWeatherProfile(profile)}
        onLogoClick={() => setIsOpeningOpen(true)}
      />

      {isOpeningOpen && (
        <ErrorBoundary fallback={null}>
          <Suspense fallback={null}>
            <OpeningPage
              onStartPlanning={() => {
                markOpeningPageSeen();
                setIsOpeningOpen(false);
              }}
              onOpenSos={() => setIsSosOpen(true)}
            />
          </Suspense>
        </ErrorBoundary>
      )}

      {/* Closed-Loop Civic Resolution Floating Toast */}
      {civicToast && (
        <div style={{
          position: 'fixed',
          top: '64px',
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 9999,
          backgroundColor: 'rgba(15, 23, 42, 0.94)',
          backdropFilter: 'blur(16px)',
          border: '1px solid rgba(16, 185, 129, 0.5)',
          borderRadius: '12px',
          padding: '10px 18px',
          boxShadow: '0 12px 32px rgba(0, 0, 0, 0.5), 0 0 20px rgba(16, 185, 129, 0.25)',
          display: 'flex',
          alignItems: 'center',
          gap: '12px',
          maxWidth: '560px',
          width: 'min(560px, 92vw)',
          animation: 'slideDown 0.3s cubic-bezier(0.16, 1, 0.3, 1)'
        }}>
          <div style={{
            width: '32px',
            height: '32px',
            borderRadius: '50%',
            backgroundColor: 'rgba(16, 185, 129, 0.2)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'var(--safe-emerald, #34d399)',
            flexShrink: 0
          }}>
            <ShieldCheck size={18} />
          </div>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: '13px', fontWeight: 800, color: '#ffffff', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span>{civicToast.title}</span>
              <span style={{
                fontSize: '10px',
                padding: '1px 6px',
                borderRadius: '9999px',
                backgroundColor: 'rgba(16, 185, 129, 0.25)',
                color: 'var(--safe-emerald)',
                fontWeight: 800
              }}>
                +{civicToast.points} PTS CONFIDENCE
              </span>
            </div>
            <div style={{ fontSize: '11px', color: '#cbd5e1', marginTop: '2px' }}>
              {civicToast.detail}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setCivicToast(null)}
            style={{
              background: 'transparent',
              border: 'none',
              color: '#94a3b8',
              cursor: 'pointer',
              padding: '4px',
              fontSize: '14px'
            }}
          >
            ✕
          </button>
        </div>
      )}

      {inviteToken && (
        <InviteAcceptBanner
          token={inviteToken}
          onAccepted={(m) => {
            setMembershipKey(k => k + 1);
            setUserRole(m.type === 'municipality' ? 'admin' : m.type === 'employer' ? 'enterprise' : 'volunteer');
          }}
          onDismiss={clearInviteParam}
        />
      )}

      <main
        className={`workspace-grid ${isSidebarCollapsed ? 'sidebar-collapsed' : ''} ${mobileSheetFull ? 'mobile-sheet-full' : ''} ${userRole === 'enterprise' ? 'enterprise-workspace-active' : ''} ${showCivicDemo ? 'civic-demo-workspace-active' : ''}`}
        style={{ ['--mobile-sheet-h' as string]: mobileSheetFull ? '84dvh' : '58dvh' }}
      >
        {/* Left Sidebar Drawer */}
        <aside className="sidebar-panel">
          {/* Mobile Bottom Sheet Grabber: drag up to expand, drag down to collapse, tap to toggle */}
          <div
            className="mobile-sheet-drag-handle-bar"
            role="button"
            tabIndex={0}
            aria-label={mobileSheetFull ? 'Collapse routes panel' : 'Expand or minimize routes panel'}
            onTouchStart={(e) => {
              sheetDragStartY.current = e.touches[0]?.clientY ?? null;
            }}
            onTouchEnd={(e) => {
              const startY = sheetDragStartY.current;
              sheetDragStartY.current = null;
              if (startY === null) return;
              const deltaY = (e.changedTouches[0]?.clientY ?? startY) - startY;
              if (deltaY > 40) {
                if (mobileSheetFull) setMobileSheetFull(false);
                else setIsSidebarCollapsed(true);
              } else if (deltaY < -40) {
                setMobileSheetFull(true);
              }
            }}
            onClick={() => {
              if (mobileSheetFull) setMobileSheetFull(false);
              else setIsSidebarCollapsed(true);
            }}
          >
            <div className="mobile-sheet-drag-pill" />
            <div className="mobile-sheet-drag-label" style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <span>{mobileSheetFull ? 'Swipe down or tap for map' : 'Swipe up · Tap for map'}</span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setMobileSheetFull(v => !v);
                }}
                style={{
                  background: 'rgba(245, 158, 11, 0.16)',
                  border: '1px solid rgba(245, 158, 11, 0.45)',
                  color: '#fde68a',
                  borderRadius: '999px',
                  padding: '2px 10px',
                  fontSize: '10px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {mobileSheetFull ? 'Half' : 'Expand'}
              </button>
            </div>
          </div>

          <WorkspaceSwitcher userRole={userRole} onChange={setUserRole} refreshKey={`${user?.uid ?? 'anon'}-${membershipKey}`} />

          {userRole === 'admin' && (
            <ErrorBoundary fallbackTitle="Civic Admin Error">
              <Suspense fallback={<div style={{ padding: '24px', textAlign: 'center', color: 'var(--text-muted)' }}>Loading Civic Admin...</div>}>
                {showCivicDemo ? (
                  <CivicAdminDashboard
                    onHighlightEdge={(edgeId) => setSelectedEdgeId(edgeId)}
                    onExitDemo={handleExitCivicDemo}
                  />
                ) : (
                  <>
                    <CivicAdminConsole />
                    {!isRealSignedInUser && (
                      <section className="sidebar-section" style={{ borderBottom: 'none', paddingTop: 0 }}>
                        <div className="civic-demo-entry-card">
                          <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-primary)' }}>
                            Preview Civic Admin (Demo)
                          </div>
                          <div style={{ fontSize: '11px', color: 'var(--text-muted)', lineHeight: 1.45 }}>
                            Explore the layout using bundled sample data as Demo Officer (DEMO-001 · demo@example.com). No /api/civic calls or real permissions.
                          </div>
                          <button
                            type="button"
                            data-testid="civic-console-demo-btn"
                            onClick={() => setIsCivicDemoMode(true)}
                            className="btn-civic btn-primary-amber"
                            style={{ alignSelf: 'flex-start', padding: '8px 12px', fontSize: '12px', fontWeight: 700 }}
                          >
                            Log in with Demo ID
                          </button>
                        </div>
                      </section>
                    )}
                  </>
                )}
              </Suspense>
            </ErrorBoundary>
          )}

          {userRole === 'volunteer' && (
            <section className="sidebar-section">
              <div role="note" data-testid="demo-data-banner" style={{ margin: '0 0 8px', padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--accent-amber)', backgroundColor: 'rgba(245,158,11,0.12)', fontSize: '11px', color: '#fde68a' }}>
                Local workspace: alerts and status changes are saved in this browser and are not connected to live dispatch.
              </div>
              <ErrorBoundary fallbackTitle="Volunteer Cockpit Error">
                <Suspense fallback={<div style={{ padding: '24px', textAlign: 'center', color: 'var(--text-muted)' }}>Loading Volunteer Cockpit...</div>}>
                  <VolunteerCockpit />
                </Suspense>
              </ErrorBoundary>
            </section>
          )}

          {userRole === 'enterprise' && (
            <section className="sidebar-section enterprise-section">
              <div role="note" data-testid="demo-data-banner" style={{ margin: '0 0 8px', padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--accent-amber)', backgroundColor: 'rgba(245,158,11,0.12)', fontSize: '11px', color: '#fde68a' }}>
                Local workspace: roster rows and status updates are saved in this browser (no live fleet GPS connected).
              </div>
              <ErrorBoundary fallbackTitle="Enterprise Transport Cockpit Error">
                <Suspense fallback={<div style={{ padding: '24px', textAlign: 'center', color: 'var(--text-muted)' }}>Loading Enterprise Cockpit...</div>}>
                  <EnterpriseCockpit />
                </Suspense>
              </ErrorBoundary>
            </section>
          )}

          {userRole === 'commuter' && (
            <>
              {/* Section: Origin & Destination Geocoding Search (Sticky Header) */}
              <section className="sidebar-section sidebar-sticky-header">
                <ErrorBoundary fallbackTitle="Search Error">
                  <LocationSearchBox
                    origin={origin}
                    destination={destination}
                    onSelectOrigin={(loc) => {
                      setGpsUnavailableMessage(null);
                      if (!isGpsDerivedOriginId(loc.id)) {
                        setGpsBanner(null);
                        setIpCenterHint(null);
                      }
                      setOrigin(loc);
                    }}
                    onSelectDestination={setDestination}
                    onSwapLocations={handleSwapLocations}
                    onPickOnMap={setIsPickingOnMap}
                    isPickingOnMap={isPickingOnMap}
                    travelProfile={travelProfile}
                    onSelectTravelProfile={setTravelProfile}
                    currentLanguage={currentLanguage}
                  />
                  <DepartureTimePicker value={departureTime} onChange={setDepartureTime} currentLanguage={currentLanguage} now={liveNow} />
                </ErrorBoundary>
                {gpsUnavailableMessage && !gpsBanner && (
                  <div
                    role="status"
                    style={{
                      marginTop: '8px',
                      padding: '8px 10px',
                      borderRadius: '8px',
                      backgroundColor: 'rgba(239, 68, 68, 0.12)',
                      border: '1px solid rgba(239, 68, 68, 0.35)',
                      color: '#fca5a5',
                      fontSize: '11px',
                      fontWeight: 600
                    }}
                  >
                    {gpsUnavailableMessage}
                  </div>
                )}
              </section>

              {/* Live Official NDMA SACHET Disaster Alerts */}
              <div style={{ padding: '10px 24px 0' }}>
                <ErrorBoundary fallbackTitle="Alerts Banner Error">
                  <SachetAlertsBanner originCoords={needsOriginInput ? null : origin.coordinates} />
                </ErrorBoundary>
              </div>

              {/* Live Road Closure / WIP Detour Alert Banner */}
              {activeRouteClosures.length > 0 && (
                <div style={{ padding: '12px 24px 0' }}>
                  <div style={{
                    backgroundColor: 'rgba(234, 88, 12, 0.15)',
                    border: '1px solid rgba(234, 88, 12, 0.45)',
                    borderRadius: 'var(--radius-md)',
                    padding: '10px 14px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    color: '#ffedd5',
                    boxShadow: '0 2px 10px rgba(234, 88, 12, 0.2)'
                  }}>
                    <span style={{ fontSize: '18px', flexShrink: 0 }}>🚧</span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: '12px', fontWeight: 800, color: '#fb923c', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        WIP Construction: {activeRouteClosures[0].name}
                      </div>
                      <div style={{ fontSize: '11px', color: '#fed7aa', marginTop: '2px', lineHeight: 1.3 }}>
                        {activeRouteClosures[0].reason}
                      </div>
                    </div>
                    {(() => {
                      const closureAction = getClosureDetourAction(routes, activeRoute.id);
                      if (!closureAction) return null;
                      return (
                        <button
                          data-testid="closure-detour-btn"
                          onClick={() => {
                            setActiveRouteId(closureAction.targetRouteId);
                            audioGuidance.speakSafetyCue(closureAction.speechCue, true);
                          }}
                          className="btn-civic"
                          style={{
                            padding: '6px 10px',
                            fontSize: '11px',
                            fontWeight: 800,
                            backgroundColor: '#ea580c',
                            color: '#ffffff',
                            border: 'none',
                            borderRadius: '6px',
                            cursor: 'pointer',
                            flexShrink: 0,
                            display: 'flex',
                            alignItems: 'center',
                            gap: '4px'
                          }}
                          title={closureAction.title}
                        >
                          <span>{closureAction.label}</span>
                          <ArrowRight size={11} />
                        </button>
                      );
                    })()}
                  </div>
                </div>
              )}

              {/* Dynamic Event Reroute Alert Banner */}
              {activeDegradingEvent && (
                <div style={{ padding: '12px 24px 0' }}>
                  <div className="event-alert-banner">
                    <AlertCircle size={18} style={{ flexShrink: 0 }} />
                    <div style={{ flex: 1 }}>
                      <strong>Hazard on Active Route:</strong> {activeDegradingEvent.title}
                      <div style={{ fontSize: '11px', marginTop: '2px' }}>
                        Segment degraded. A safer detour is recommended.
                      </div>
                    </div>
                    <button
                      onClick={() => setActiveRouteId('route_balanced')}
                      className="btn-civic"
                      style={{ padding: '4px 8px', fontSize: '11px', backgroundColor: '#fff', color: '#111' }}
                    >
                      Reroute <ArrowRight size={10} />
                    </button>
                  </div>
                </div>
              )}

              {/* Starting point needed when GPS failed/pending */}
              {destination && needsOriginInput && (
                <section className="sidebar-section" role="status">
                  <div style={{
                    padding: '12px 14px',
                    backgroundColor: 'rgba(245, 158, 11, 0.12)',
                    border: '1px solid rgba(245, 158, 11, 0.4)',
                    borderRadius: '10px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px'
                  }}>
                    <div style={{ fontSize: '12px', fontWeight: 800, color: '#fbbf24' }}>
                      Starting Point Required
                    </div>
                    <div style={{ fontSize: '11px', color: '#fde68a', lineHeight: 1.4 }}>
                      GPS location is unavailable. Please search or tap a starting point on the map before calculating routes.
                    </div>
                  </div>
                </section>
              )}

              {/* Long-walk suggestion (never switches mode automatically) */}
              {longWalkSuggestionKm !== null && travelProfile === 'pedestrian' && destination && !needsOriginInput && (
                <section className="sidebar-section" role="status">
                  <div style={{
                    padding: '10px 12px',
                    backgroundColor: 'rgba(59, 130, 246, 0.12)',
                    border: '1px solid rgba(59, 130, 246, 0.35)',
                    borderRadius: '10px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '8px',
                    fontSize: '11px',
                    color: '#bfdbfe'
                  }}>
                    <span>This trip is about {longWalkSuggestionKm} km on foot. Switch to Two-Wheeler?</span>
                    <button
                      type="button"
                      onClick={() => setTravelProfile('two_wheeler')}
                      className="btn-civic"
                      style={{ padding: '5px 10px', fontSize: '11px', fontWeight: 700, flexShrink: 0 }}
                    >
                      Use Two-Wheeler
                    </button>
                  </div>
                </section>
              )}

              {/* Explicit Route Calculation Error / Loading State */}
              {routeError && (
                <section className="sidebar-section" role="alert">
                  <div style={{
                    padding: '12px 14px',
                    backgroundColor: 'rgba(239, 68, 68, 0.14)',
                    border: '1px solid rgba(239, 68, 68, 0.45)',
                    borderRadius: '10px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px'
                  }}>
                    <div style={{ fontSize: '12px', fontWeight: 800, color: '#f87171' }}>
                      Route Unavailable
                    </div>
                    <div style={{ fontSize: '11px', color: '#fecaca', lineHeight: 1.4 }}>
                      {routeError}
                    </div>
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <button
                        type="button"
                        onClick={() => setRouteRetryTick(n => n + 1)}
                        className="btn-civic btn-primary-amber"
                        style={{ padding: '5px 10px', fontSize: '11px', fontWeight: 700 }}
                      >
                        Retry
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDestination(null);
                          setRouteError(null);
                        }}
                        className="btn-civic"
                        style={{ padding: '5px 10px', fontSize: '11px', fontWeight: 700 }}
                      >
                        Clear Destination
                      </button>
                    </div>
                  </div>
                </section>
              )}

              {isCalculatingRoutes && !routes && !routeError && destination && (
                <section className="sidebar-section">
                  <div style={{
                    padding: '14px',
                    backgroundColor: 'var(--surface-elevated)',
                    borderRadius: '10px',
                    border: '1px solid var(--border-subtle)',
                    fontSize: '12px',
                    color: 'var(--text-secondary)'
                  }}>
                    Calculating real-road routes within India...
                  </div>
                </section>
              )}

              {/* Section 1: Route Alternatives (When Destination Selected) or Safe Radar View */}
              {routes && destination ? (
                <section className="sidebar-section">
                  <div className="section-label">
                    <span>Candidate Routes Comparison</span>
                  </div>
                  {!overpassStatus.available && (
                    <div
                      role="status"
                      data-testid="overpass-unavailable-note"
                      style={{ fontSize: '10px', lineHeight: 1.35, color: 'var(--text-muted)', margin: '0 2px 6px' }}
                    >
                      Some OpenStreetMap data (nearby shelters, roadworks, transit stops) is temporarily unavailable
                      {overpassStatus.lastError === 'rate_limited' ? ' because the public service is busy' : ''}. Routes are shown without it; Lantern will retry automatically.
                    </div>
                  )}
                  <ErrorBoundary fallbackTitle="Route Comparison Error">
                    <RouteComparisonCard
                      routes={routes}
                      activeRouteId={activeRouteId}
                      onSelectRoute={(id) => {
                        setActiveRouteId(id);
                        const all = [routes.safe, routes.balanced, routes.fastest, ...(routes.alternatives || [])];
                        const selRoute = all.find(r => r.id === id) || routes.balanced;
                        const safetyLabel = selRoute.hasSafetyScore !== false
                          ? `Safety score: ${selRoute.safetyScore} out of 100.`
                          : 'Safety unknown.';
                        audioGuidance.speakSafetyCue(`Switched to ${selRoute.name}. ${safetyLabel}`);
                      }}
                      onOpenShelters={() => setIsSheltersModalOpen(true)}
                      onOpenRideShield={FEATURES.demoDashboards ? () => setIsCabShieldOpen(true) : undefined}
                      onStartNavigation={() => {
                        setIsLiveGpsActive(true);
                        setIsSidebarCollapsed(true);
                        audioGuidance.speakSafetyCue(`Live corridor watchdog engaged for ${activeRoute.name.split('·')[0].trim()}. 50-meter safety geofence armed.`);
                      }}
                      currentLanguage={currentLanguage}
                      mapplsStatus={mapplsStatus}
                    />
                  </ErrorBoundary>
                </section>
              ) : needsOriginInput ? (
                <section className="sidebar-section">
                  <div style={{
                    padding: '14px',
                    backgroundColor: 'var(--surface-elevated)',
                    borderRadius: '12px',
                    border: '1px solid var(--border-subtle)'
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                      <span style={{ fontSize: '16px' }}>🗺️</span>
                      <span style={{ fontSize: '13px', fontWeight: 800, color: 'var(--text-primary)' }}>
                        India Overview (No Start Point Yet)
                      </span>
                    </div>
                    <p style={{ fontSize: '11px', color: 'var(--text-muted)', lineHeight: 1.5, margin: 0 }}>
                      Nearby safe havens and road hazards stay unloaded until you allow location permission or pick a starting point above.
                    </p>
                  </div>
                </section>
              ) : origin.id === 'last_known_gps' ? (
                <section className="sidebar-section">
                  <div style={{
                    padding: '14px',
                    backgroundColor: 'var(--surface-elevated)',
                    borderRadius: '12px',
                    border: '1px solid rgba(245, 158, 11, 0.35)'
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '6px' }}>
                      <span style={{ fontSize: '13px', fontWeight: 800, color: '#fde68a' }}>
                        Last Known Location (Not Live)
                      </span>
                      <button
                        type="button"
                        onClick={() => setGpsRetryTick(n => n + 1)}
                        className="btn-civic"
                        style={{ padding: '4px 8px', fontSize: '10px', fontWeight: 700 }}
                      >
                        Retry GPS
                      </button>
                    </div>
                    <p style={{ fontSize: '11px', color: 'var(--text-muted)', lineHeight: 1.5, margin: 0 }}>
                      Showing your previous saved spot so you can keep planning right away. Search a destination above or tap Retry GPS anytime.
                    </p>
                  </div>
                </section>
              ) : (
                <section className="sidebar-section">
                  <div style={{
                    padding: '14px',
                    backgroundColor: 'var(--surface-elevated)',
                    borderRadius: '12px',
                    border: '1px solid var(--border-subtle)'
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                      <span style={{ fontSize: '13px', fontWeight: 800, color: 'var(--safe-emerald)' }}>
                        {origin.id.startsWith('gps_')
                          ? `Live Location Active${typeof userAccuracyMeters === 'number' ? ` · ±${Math.round(userAccuracyMeters)} m` : ''}`
                          : `Start: ${origin.name}`}
                      </span>
                    </div>
                    <p style={{ fontSize: '11px', color: 'var(--text-muted)', lineHeight: 1.5, margin: 0 }}>
                      Search or pick a destination above to compare available roads and nearby mapped help points.
                    </p>
                  </div>
                </section>
              )}

              {/* Ride Shield Card — Gated behind VITE_SHOW_DEMO_FEATURES */}
              {destination && FEATURES.demoDashboards && (
                <section className="sidebar-section">
                  <ErrorBoundary fallbackTitle="Ride Shield Error">
                    <RideShieldCard
                      activeRoute={activeRoute}
                      origin={origin}
                      destination={destination}
                      onOpenRideShield={() => setIsCabShieldOpen(true)}
                      currentLanguage={currentLanguage}
                    />
                  </ErrorBoundary>
                </section>
              )}

              {/* Section 2: Quick Action Police Station & Safe Haven Lock */}
              <section className="sidebar-section" style={{ paddingTop: '4px', paddingBottom: '8px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <ErrorBoundary fallbackTitle="Emergency Assist Error">
                  <EmergencyAssistCard
                    onTriggerFakeCall={() => setIsFakeCallOpen(true)}
                    onOpenShareLocationModal={() => setIsShareLocationModalOpen(true)}
                  />
                </ErrorBoundary>

                <ErrorBoundary fallbackTitle="Police Station Card Error">
                  <NearestPoliceCard
                    currentCoordinates={needsOriginInput ? null : (isSimulating ? activeUserCoordinates : origin.coordinates)}
                    onRerouteToPolice={handleRerouteToPolice}
                    currentLanguage={currentLanguage}
                  />
                </ErrorBoundary>

                <ErrorBoundary fallbackTitle="Safe Haven Error">
                  <QuickSafeHavenButton
                    currentCoordinates={needsOriginInput ? null : (isSimulating ? activeUserCoordinates : origin.coordinates)}
                    activeRoute={activeRoute}
                    onLockSafeHaven={handleLockSafeHaven}
                    onOpenSheltersModal={() => setIsSheltersModalOpen(true)}
                    currentLanguage={currentLanguage}
                  />
                </ErrorBoundary>
              </section>

              {/* Section 3: Collapsible Safety Preference (Everyday Mode) */}
              <section className="sidebar-section" style={{ padding: '8px 24px 12px' }}>
                <button
                  type="button"
                  className="accordion-toggle-btn"
                  onClick={() => setIsBetaOpen(!isBetaOpen)}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Sliders size={14} color="var(--accent-amber)" />
                    <span style={{ fontWeight: 700, fontSize: '12px' }}>Route Safety Priority</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span className="brand-badge" style={{ fontSize: '10px', textTransform: 'none' }}>
                      {activeRouteId === 'route_safe' ? '🛡️ Max Shield' : activeRouteId === 'route_balanced' ? '⚡ Swift & Safe' : '⏱️ Fastest'}
                    </span>
                    <ChevronDown size={14} style={{ transform: isBetaOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s ease', color: 'var(--text-muted)' }} />
                  </div>
                </button>

                {isBetaOpen && (
                  <div className="accordion-body">
                    <ErrorBoundary fallbackTitle="Slider Error">
                      <SafetySlider beta={beta} onBetaChange={setBeta} currentLanguage={currentLanguage} activeRouteId={activeRouteId} onSelectRouteId={setActiveRouteId} />
                    </ErrorBoundary>
                  </div>
                )}
              </section>

              {/* Section 4: Collapsible Micro-Segment Inspector */}
              <section className="sidebar-section" style={{ padding: '8px 24px 12px' }}>
                <button
                  type="button"
                  className="accordion-toggle-btn"
                  onClick={() => setIsSegmentsOpen(!isSegmentsOpen)}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <ListFilter size={14} color="var(--safe-emerald)" />
                    <span style={{ fontWeight: 600, fontSize: '12px' }}>Turn-by-Turn Segment Audit</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span className="brand-badge" style={{ fontSize: '10px' }}>{activeRoute.segments.length} Edges</span>
                    <ChevronDown size={14} style={{ transform: isSegmentsOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s ease', color: 'var(--text-muted)' }} />
                  </div>
                </button>

                {isSegmentsOpen && (
                  <div className="accordion-body">
                    <ErrorBoundary fallbackTitle="Segment Inspector Error">
                      <SegmentInspector
                        segments={activeRoute.segments}
                        selectedEdgeId={selectedEdgeId}
                        onSelectSegment={setSelectedEdgeId}
                        onOpenStreetView={handleOpenStreetView}
                        currentLanguage={currentLanguage}
                      />
                    </ErrorBoundary>
                  </div>
                )}
              </section>

              {/* Section 5: AI Safety Explainability & SHAP Waterfall */}
              <section className="sidebar-section" style={{ padding: '8px 24px 16px' }}>
                <button
                  type="button"
                  className="accordion-toggle-btn"
                  onClick={() => setIsExplainOpen(!isExplainOpen)}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Cpu size={14} color="var(--haven-blue)" />
                    <span style={{ fontWeight: 600, fontSize: '12px' }}>{safetyText(currentLanguage).whyRoutes}</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span className="brand-badge" style={{ fontSize: '10px' }}>Factor Breakdown</span>
                    <ChevronDown size={14} style={{ transform: isExplainOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s ease', color: 'var(--text-muted)' }} />
                  </div>
                </button>

                {isExplainOpen && (
                  <div className="accordion-body" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                    <ErrorBoundary fallbackTitle="Radar Error">
                      <ExplainabilityRadar
                        activeRoute={activeRoute}
                      />
                    </ErrorBoundary>
                  </div>
                )}
              </section>
            </>
          )}
        </aside>

        {/* Right Map Viewport */}
        <section className="map-viewport-section" style={{ position: 'relative', width: '100%', height: '100%' }}>
          {/* Floating Sidebar Dock Toggle (Full-Screen Map Freedom) */}
          <button
            onClick={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
            className="map-sidebar-dock-toggle"
            title={isSidebarCollapsed ? "Expand Navigation & Routes Sidebar" : "Hide Sidebar for Full-Screen Map Freedom"}
          >
            {isSidebarCollapsed ? <PanelLeftOpen size={14} color="var(--accent-amber)" /> : <PanelLeftClose size={14} />}
            <span>{isSidebarCollapsed ? "Show Routes" : "Full Map"}</span>
          </button>

          {/* Mobile Bottom Peek Card */}
          {isSidebarCollapsed && !isLiveGpsActive && (
            <div
              className="mobile-bottom-peek-card"
              onClick={() => setIsSidebarCollapsed(false)}
              role="button"
              tabIndex={0}
              title="Tap to view safe route choices and turn-by-turn navigation"
              aria-label="Tap to view safe route choices and turn-by-turn navigation"
            >
              <div className="mobile-peek-drag-pill" />
              <div className="mobile-peek-row">
                <div className="mobile-peek-info">
                  <div className="mobile-peek-badges">
                    <span className="badge-shield-score">
                      {!activeRoute.isOfflineSynthetic && activeRoute.hasSafetyScore !== false
                        ? `🛡️ ${activeRoute.safetyScore}/100 Safe`
                        : activeRoute.coordinates.length > 1
                          ? (() => {
                              const sup = computeCorridorSupportScore(activeRoute);
                              return sup ? `Safety unknown · ${sup.score} SUP` : 'Safety unknown';
                            })()
                          : 'No route selected'}
                    </span>
                    <span className="badge-eta">
                      {activeRoute.durationMinutes} min • {(activeRoute.distanceMeters / 1000).toFixed(1)} km
                    </span>
                  </div>
                  <div className="mobile-peek-name">
                    {!activeRoute.isOfflineSynthetic && activeRoute.hasSafetyScore !== false
                      ? activeRoute.name
                      : activeRoute.coordinates.length > 1
                        ? `${origin.name} → ${destination?.name || 'Destination'}`
                        : 'No route selected'}
                  </div>
                </div>
                <div className="mobile-peek-btn">
                  <span>Routes</span>
                  <ChevronUp size={16} />
                </div>
              </div>
            </div>
          )}

          <ErrorBoundary fallbackTitle="Map Cockpit Error">
            <MapCockpit
              userRole={userRole}
              origin={origin}
              hasOrigin={!needsOriginInput}
              destination={destination}
              activeRoute={activeRoute}
              alternativeRoutes={alternativeRoutes}
              activeEvents={dynamicEvents}
              telemetry={telemetry}
              selectedEdgeId={selectedEdgeId}
              onSelectSegment={setSelectedEdgeId}
              isPickingOnMap={isPickingOnMap}
              onMapPickLocation={handleMapPickLocation}
              onCancelPickOnMap={() => setIsPickingOnMap(null)}
              citizenReports={citizenReports}
              theme={theme}
              travelProfile={travelProfile}
              isSimulating={isSimulating}
              onToggleSimulation={() => setIsSimulating(!isSimulating)}
              isLiveNavigating={isLiveGpsActive}
              onToggleLiveNavigation={(active) => {
                setIsLiveGpsActive(active);
                if (active) {
                  setIsSidebarCollapsed(true);
                }
              }}
              onLockSafeHaven={handleLockSafeHaven}
              onSelectRoute={setActiveRouteId}
              currentLanguage={currentLanguage}
              userAccuracyMeters={userAccuracyMeters}
              ipCenterHint={ipCenterHint}
              gpsBanner={gpsBanner}
              onRetryGps={() => setGpsRetryTick(n => n + 1)}
              onDismissGpsBanner={() => setGpsBanner(null)}
              onOpenShareLive={() => setIsShareLocationModalOpen(true)}
              onOpenSos={() => setIsSosOpen(true)}
            />
          </ErrorBoundary>
        </section>
      </main>

      {/* Community Citizen Incident Reporting Modal */}
      <Suspense fallback={null}>
        <ReportHazardModal
          isOpen={isReportModalOpen}
          currentCoordinates={telemetry.currentPosition}
          onClose={() => setIsReportModalOpen(false)}
          onSubmitReport={handleNewCitizenReport}
          onTriggerSos={() => setIsSosOpen(true)}
        />
      </Suspense>

      {/* Share Safe Route Pass Modal (lazy-loaded) */}
      {isShareModalOpen && (
        <Suspense fallback={null}>
          <RouteShareModal
            isOpen={isShareModalOpen}
            activeRoute={activeRoute}
            origin={origin}
            destination={destination || origin}
            tripId={trackingTripId}
            onClose={() => setIsShareModalOpen(false)}
          />
        </Suspense>
      )}

      {/* Zero-Install Guardian Live Tracking Interface */}
      {isTrackingMode && (
        <Suspense fallback={<div style={{ padding: '40px', textAlign: 'center', color: 'var(--text-muted)' }}>Loading Guardian Interface...</div>}>
          <ZeroInstallGuardianView
            hash={initialParams.trackingHash}
            onExitTracking={() => {
              setIsTrackingMode(false);
              const url = new URL(window.location.href);
              url.searchParams.delete('mode');
              url.searchParams.delete('trip');
              url.hash = '';
              window.history.pushState({}, '', url.pathname.startsWith('/track') ? '/' : url.toString());
            }}
          />
        </Suspense>
      )}

      {/* Docked Civic Footer with Legal & A11y Links */}
      <Footer
        onOpenPrivacy={() => setIsPrivacyOpen(true)}
        onOpenTerms={() => setIsTermsOpen(true)}
        onOpenCookies={() => setIsCookiesOpen(true)}
        onOpenA11y={() => setIsA11yOpen(true)}
        onOpenAbout={() => setIsAboutOpen(true)}
        onOpenContact={() => setIsContactOpen(true)}
        originName={origin.name}
        destinationName={destination ? destination.name : 'Destination'}
      />

      {/* Zero-Ad Privacy & Essential Storage Consent Banner */}
      <ConsentBanner
        onOpenPrivacyPolicy={() => setIsPrivacyOpen(true)}
        onOpenCookiePolicy={() => setIsCookiesOpen(true)}
      />

      {/* Legal & Compliance Modals */}
      {isPrivacyOpen && (
        <Suspense fallback={null}>
          <PrivacyPolicyModal isOpen={isPrivacyOpen} onClose={() => setIsPrivacyOpen(false)} />
        </Suspense>
      )}
      {isTermsOpen && (
        <Suspense fallback={null}>
          <TermsOfServiceModal isOpen={isTermsOpen} onClose={() => setIsTermsOpen(false)} />
        </Suspense>
      )}
      {isCookiesOpen && (
        <Suspense fallback={null}>
          <CookiePolicyModal isOpen={isCookiesOpen} onClose={() => setIsCookiesOpen(false)} />
        </Suspense>
      )}
      {isA11yOpen && (
        <Suspense fallback={null}>
          <AccessibilityStatementModal isOpen={isA11yOpen} onClose={() => setIsA11yOpen(false)} />
        </Suspense>
      )}

      {/* Core Pages */}
      {isAboutOpen && (
        <Suspense fallback={null}>
          <AboutUsModal isOpen={isAboutOpen} onClose={() => setIsAboutOpen(false)} />
        </Suspense>
      )}
      {isContactOpen && (
        <Suspense fallback={null}>
          <ContactUsModal isOpen={isContactOpen} onClose={() => setIsContactOpen(false)} />
        </Suspense>
      )}

      {/* Industry-Grade Firebase Commuter Auth Modal */}
      <Suspense fallback={null}>
        <AuthModal />
      </Suspense>

      {/* Trusted Guardians Circle Management Modal */}
      <Suspense fallback={null}>
        <TrustedGuardianModal />
      </Suspense>

      {/* 24/7 Verified Safe Shelters & Emergency Refuges Modal */}
      <Suspense fallback={null}>
        <SafeSheltersModal
          isOpen={isSheltersModalOpen}
          onClose={() => setIsSheltersModalOpen(false)}
          currentCoordinates={needsOriginInput ? null : (isSimulating ? activeUserCoordinates : origin.coordinates)}
          activeRoute={activeRoute}
          onLockSafeHaven={handleLockSafeHaven}
          initialCategory={sheltersInitialCategory}
        />
      </Suspense>

      {/* Emergency 112 SOS Cockpit Modal (isolated with direct dial fallback so SOS can never black out the screen) */}
      <ErrorBoundary
        fallback={
          isSosOpen ? (
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Emergency SOS fallback"
              style={{
                position: 'fixed',
                inset: 0,
                zIndex: 100000,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: 'rgba(8, 12, 20, 0.9)',
                padding: '16px',
              }}
            >
              <div
                style={{
                  width: '100%',
                  maxWidth: '360px',
                  backgroundColor: '#12151e',
                  border: '1px solid rgba(239, 68, 68, 0.5)',
                  borderRadius: '14px',
                  padding: '20px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '12px',
                  color: '#f8fafc',
                }}
              >
                <div style={{ fontSize: '15px', fontWeight: 800, color: '#fca5a5' }}>
                  Emergency Quick Dial
                </div>
                <div style={{ fontSize: '12px', color: '#cbd5e1', lineHeight: 1.45 }}>
                  The SOS screen hit an unexpected error, but direct emergency calling still works right away:
                </div>
                <a href="tel:112" style={{ textAlign: 'center', padding: '12px', borderRadius: '10px', backgroundColor: '#dc2626', color: '#fff', fontWeight: 800, fontSize: '15px', textDecoration: 'none' }}>
                  Call 112 (Emergency)
                </a>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                  <a href="tel:181" style={{ textAlign: 'center', padding: '10px', borderRadius: '8px', backgroundColor: 'rgba(239, 68, 68, 0.16)', border: '1px solid rgba(239, 68, 68, 0.4)', color: '#fecaca', fontWeight: 700, fontSize: '13px', textDecoration: 'none' }}>
                    Women 181
                  </a>
                  <a href="tel:1091" style={{ textAlign: 'center', padding: '10px', borderRadius: '8px', backgroundColor: 'rgba(239, 68, 68, 0.16)', border: '1px solid rgba(239, 68, 68, 0.4)', color: '#fecaca', fontWeight: 700, fontSize: '13px', textDecoration: 'none' }}>
                    Women 1091
                  </a>
                </div>
                <button
                  type="button"
                  onClick={() => setIsSosOpen(false)}
                  style={{ padding: '8px', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.18)', backgroundColor: 'transparent', color: '#cbd5e1', cursor: 'pointer', fontSize: '12px', fontWeight: 600 }}
                >
                  Close
                </button>
              </div>
            </div>
          ) : null
        }
      >
        <EmergencySosModal
          isOpen={isSosOpen}
          onClose={() => setIsSosOpen(false)}
          currentPosition={activeUserCoordinates}
          activeRouteName={activeRoute.name}
          crossTrackDistanceMeters={telemetry.crossTrackDistanceMeters}
          tripId={trackingTripId}
        />
      </ErrorBoundary>

      {/* Safe Cab & Auto Ride Shield Modal (demo flag only) */}
      {FEATURES.demoDashboards && (
        <Suspense fallback={null}>
          <CabRideShieldModal
            isOpen={isCabShieldOpen}
            onClose={() => setIsCabShieldOpen(false)}
            origin={origin}
            destination={destination || origin}
            activeRoute={activeRoute}
            telemetry={telemetry}
            onTripCompleted={() => setIsFeedbackOpen(true)}
            onOpenSos={() => setIsSosOpen(true)}
            currentLanguage={currentLanguage}
          />
        </Suspense>
      )}

      {/* 2-Tier Commuter End-of-Trip Feedback Modal */}
      <Suspense fallback={null}>
        <TripFeedbackModal
          isOpen={isFeedbackOpen}
          onClose={() => setIsFeedbackOpen(false)}
          onOpenHazardReport={() => setIsReportModalOpen(true)}
          routeType={activeRoute.routeType}
          routeName={activeRoute.name}
          destinationName={destination ? destination.name.replace(/^📍\s*/, '') : ''}
          travelProfile={travelProfile}
          predictedScore={routes && !activeRoute.isOfflineSynthetic && activeRoute.hasSafetyScore !== false ? activeRoute.safetyScore : null}
          engine={routes ? activeRoute.engineSource : undefined}
          tripTime={departureTime ?? undefined}
          coordinates={destination?.coordinates ?? (origin?.coordinates ?? null)}
        />
      </Suspense>

      {/* Ground-Level Street Audit 360° Modal */}
      <Suspense fallback={null}>
        <StreetViewModal
          isOpen={isStreetViewOpen}
          data={streetViewData}
          onClose={() => setIsStreetViewOpen(false)}
        />
      </Suspense>

      {/* Simulated Incoming Decoy Fake Call Screen */}
      <Suspense fallback={null}>
        <FakeCallModal
          isOpen={isFakeCallOpen}
          onClose={() => setIsFakeCallOpen(false)}
        />
      </Suspense>

      {/* Consent-Based Live GPS Location Sharing Modal */}
      <Suspense fallback={null}>
        <LocationShareModal
          isOpen={isShareLocationModalOpen}
          onClose={() => setIsShareLocationModalOpen(false)}
          suggestedReachByMinutes={destination && routes ? Math.min(480, Math.max(5, Math.ceil((activeRoute.durationMinutes + 10) / 5) * 5)) : undefined}
        />
      </Suspense>

      {!isTrackingMode && <SafeArrivalBar onSos={() => setIsSosOpen(true)} onArrived={() => setTimeout(() => setIsFeedbackOpen(true), 1500)} />}

      {/* Global Kavach panic button SOS countdown & status overlay (works with hardware screen closed) */}
      <KavachSosOverlay onStartSharing={() => setIsShareLocationModalOpen(true)} />

      {/* Lantern Kavach BLE safety charm */}
      <Suspense fallback={null}>
        <LanternHardwareCockpit
          isOpen={isKavachModalOpen}
          onClose={() => setIsKavachModalOpen(false)}
          onTriggerSos={() => setIsSosOpen(true)}
        />
      </Suspense>

      {/* Active Corridor Safety Check-in Anomaly Modal */}
      {anomalyState.isOpen && (
        <Suspense fallback={null}>
          <SafetyCheckModal
            anomalyState={anomalyState}
            telemetry={telemetry}
            activeRoute={activeRoute}
            tripId={trackingTripId}
            onDismiss={() => handleDismissAnomaly(90000)}
            onSosDispatched={() => {
              setAnomalyState(prev => ({ ...prev, sosDispatched: true }));
              setIsSosOpen(true);
            }}
          />
        </Suspense>
      )}

      {/* Floating 1-Tap Emergency SOS Trigger Button for Commuters */}
      {userRole === 'commuter' && !isTrackingMode && (
        <FloatingSosButton onClick={() => setIsSosOpen(true)} />
      )}
    </div>
  );
};

export default App;
