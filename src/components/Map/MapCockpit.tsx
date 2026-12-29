import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { getStreetTileSources, getNightTileSources, shouldFailOver } from '../../config/mapTiles';
import { escapeHtml, isSafePhotoDataUrl } from '../../services/reportService';
import { RouteOption, SafeHaven, DynamicEvent, TelemetryState, UserRole, CitizenReport, TravelProfile, AppLanguage } from '../../types/routing';
import { getTranslation } from '../../services/localizationService';
import { useLiveShelters } from '../../services/liveShelterService';
import { PUNE_DARK_SPOTS } from '../../data/civicAdminData';
import { INDIA_NEUTRAL_CENTER, INDIA_NEUTRAL_ZOOM, PuneLocation } from '../../services/geocodingService';
import {
  MAHARASHTRA_STATE_BOUNDARY,
  PUNE_DISTRICT_BOUNDARY,
  PMC_PCMC_URBAN_BOUNDARY,
  MAJOR_CITIES_AND_DISTRICTS
} from '../../data/maharashtraBoundaries';
import { Layers, ChevronDown, Check, Compass, Navigation, X } from 'lucide-react';
import { NavigationCockpitHud } from '../Navigation/NavigationCockpitHud';
import { getRouteVisualStyle } from '../../utils/routeVisuals';
import { getComparableRouteScore, getRouteRankPalette } from '../../engine/routing/corridorSupportScore';
import { apiUrl } from '../../config/apiBase';
import { sampleCorridorPoints, selectSpreadCorridorHavens } from '../../services/corridorShelterEngine';
import { FEATURES } from '../../config/features';
import { checkRouteNoWalkWays, hasHardNoWalkBan } from '../../services/walkCheckService';

interface Props {
  userRole: UserRole;
  origin: PuneLocation;
  hasOrigin?: boolean;
  destination?: PuneLocation | null;
  activeRoute: RouteOption;
  alternativeRoutes: RouteOption[];
  activeEvents: DynamicEvent[];
  telemetry: TelemetryState;
  selectedEdgeId: string | null;
  onSelectSegment: (edgeId: string) => void;
  isPickingOnMap: 'origin' | 'destination' | null;
  onMapPickLocation: (target: 'origin' | 'destination', coords: [number, number]) => void;
  onCancelPickOnMap?: () => void;
  citizenReports?: CitizenReport[];
  theme?: 'dark' | 'light';
  travelProfile?: TravelProfile;
  isSimulating?: boolean;
  onToggleSimulation?: () => void;
  isLiveNavigating?: boolean;
  onToggleLiveNavigation?: (nav: boolean) => void;
  onLockSafeHaven?: (haven: SafeHaven) => void;
  onSelectRoute?: (id: string) => void;
  currentLanguage?: AppLanguage;
  userAccuracyMeters?: number | null;
  ipCenterHint?: { coords: [number, number]; label: string } | null;
  gpsBanner?: { title: string; message: string; isIpFallback?: boolean } | null;
  onRetryGps?: () => void;
  onDismissGpsBanner?: () => void;
  onOpenShareLive?: () => void;
  onOpenSos?: () => void;
}

export type MapTileStyle = 'osm' | 'osm_dark' | 'nasa_night';

export const MAP_STYLE_STORAGE_KEY = 'surakshit_map_style';
const VALID_MAP_TILE_STYLES: ReadonlySet<MapTileStyle> = new Set(['osm', 'osm_dark', 'nasa_night']);

export function resolveMapTileStyle(candidate: string | null | undefined, fallback: MapTileStyle = 'osm'): MapTileStyle {
  if (candidate && VALID_MAP_TILE_STYLES.has(candidate as MapTileStyle)) {
    return candidate as MapTileStyle;
  }
  return fallback;
}

function readInitialMapStyle(): MapTileStyle {
  try {
    const saved = typeof window !== 'undefined' ? window.localStorage.getItem(MAP_STYLE_STORAGE_KEY) : null;
    const resolved = resolveMapTileStyle(saved, 'osm');
    if (saved && saved !== resolved && typeof window !== 'undefined') {
      window.localStorage.setItem(MAP_STYLE_STORAGE_KEY, resolved);
    }
    return resolved;
  } catch {
    return 'osm';
  }
}

export const MapCockpit: React.FC<Props> = ({
  userRole,
  origin,
  hasOrigin = true,
  destination,
  activeRoute,
  alternativeRoutes,
  activeEvents,
  telemetry,
  selectedEdgeId,
  onSelectSegment,
  isPickingOnMap,
  onMapPickLocation,
  onCancelPickOnMap,
  citizenReports = [],
  theme = 'dark',
  travelProfile = 'pedestrian',
  isSimulating = false,
  onToggleSimulation,
  isLiveNavigating = false,
  onToggleLiveNavigation,
  onLockSafeHaven,
  onSelectRoute,
  currentLanguage = 'en',
  userAccuracyMeters = null,
  ipCenterHint = null,
  gpsBanner = null,
  onRetryGps,
  onDismissGpsBanner,
  onOpenShareLive,
  onOpenSos
}) => {
  const t = getTranslation(currentLanguage);
  const [mapStyle, setMapStyle] = useState<MapTileStyle>(() => readInitialMapStyle());
  const [showBoundaries, setShowBoundaries] = useState<boolean>(false);
  const [showCityLabels, setShowCityLabels] = useState<boolean>(false);
  const [isLayerMenuOpen, setIsLayerMenuOpen] = useState(false);
  const layerMenuRef = useRef<HTMLDivElement>(null);
  const originReady = hasOrigin && origin.id !== 'gps_pending' && origin.id !== 'gps_unavailable';
  const { havens: liveHavens } = useLiveShelters(originReady ? origin.coordinates : null);
  const [corridorHavens, setCorridorHavens] = useState<SafeHaven[]>([]);

  // Fetch safe havens along the ENTIRE active route corridor (not just near origin A)
  useEffect(() => {
    if (!activeRoute?.coordinates || activeRoute.coordinates.length < 2) {
      setCorridorHavens([]);
      return;
    }
    const anchors = sampleCorridorPoints(activeRoute.coordinates, 6);
    if (anchors.length <= 1) {
      setCorridorHavens([]);
      return;
    }
    const ctrl = new AbortController();
    Promise.all(
      anchors.map(async ([lat, lon]) => {
        try {
          const url = apiUrl(`/api/safe-havens?lat=${lat.toFixed(5)}&lon=${lon.toFixed(5)}&radius_meters=1400`);
          if (!url) return [] as SafeHaven[];
          const res = await fetch(url, { signal: ctrl.signal });
          if (!res.ok) return [] as SafeHaven[];
          const data = await res.json();
          const list = Array.isArray(data?.havens) ? data.havens : Array.isArray(data) ? data : [];
          return list as SafeHaven[];
        } catch {
          return [] as SafeHaven[];
        }
      })
    ).then((batches) => {
      if (ctrl.signal.aborted) return;
      const seen = new Set<string>();
      const merged: SafeHaven[] = [];
      for (const batch of batches) {
        for (const h of batch) {
          if (!h?.id || seen.has(h.id)) continue;
          seen.add(h.id);
          merged.push(h);
        }
      }
      setCorridorHavens(merged);
    });
    return () => ctrl.abort();
  }, [activeRoute?.id, activeRoute?.coordinates]);

  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);

  const boundariesLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const citiesLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const routesLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const noWalkLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const havensLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const eventsLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const markersLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const maneuversLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const commuterMarkerRef = useRef<L.Marker | null>(null);
  const accuracyCircleRef = useRef<L.Circle | null>(null);
  const lastFittedRouteKeyRef = useRef<string>('');
  const lastIpCenteredKeyRef = useRef<string>('');

  const [isNavigating, setIsNavigating] = useState(isLiveNavigating);
  const [isFollowMe, setIsFollowMe] = useState<boolean>(false);
  const [activeManeuverIndex, setActiveManeuverIndex] = useState(0);

  useEffect(() => {
    setIsNavigating(isLiveNavigating);
    if (isLiveNavigating) {
      setIsFollowMe(true);
      if (activeRoute.maneuvers && activeRoute.maneuvers.length > 0) {
        zoomToManeuver(0);
      }
    }
  }, [isLiveNavigating]);

  const zoomToManeuver = (idx: number) => {
    const map = mapInstanceRef.current;
    if (!map) return;
    const maneuvers = activeRoute.maneuvers;
    if (maneuvers && maneuvers[idx]) {
      const coord = maneuvers[idx].coordinates;
      map.flyTo(coord, 17.5, { animate: true, duration: 1.0 });
    }
  };

  const handleStartNavigation = () => {
    setIsNavigating(true);
    setIsFollowMe(true);
    setActiveManeuverIndex(0);
    zoomToManeuver(0);
    onToggleLiveNavigation?.(true);
  };

  // Initialize Map Instance
  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return;

    // Centered at user origin coordinates, or neutral India overview until start point exists
    const initialCenter: [number, number] = originReady ? origin.coordinates : INDIA_NEUTRAL_CENTER;
    const map = L.map(mapContainerRef.current, {
      center: initialCenter,
      zoom: originReady ? 14 : INDIA_NEUTRAL_ZOOM,
      zoomControl: false
    });

    L.control.zoom({ position: 'topright' }).addTo(map);

    // Initialize layer groups in proper z-order
    boundariesLayerGroupRef.current = L.layerGroup().addTo(map);
    citiesLayerGroupRef.current = L.layerGroup().addTo(map);
    routesLayerGroupRef.current = L.layerGroup().addTo(map);
    havensLayerGroupRef.current = L.layerGroup().addTo(map);
    eventsLayerGroupRef.current = L.layerGroup().addTo(map);
    maneuversLayerGroupRef.current = L.layerGroup().addTo(map);
    noWalkLayerGroupRef.current = L.layerGroup().addTo(map);
    markersLayerGroupRef.current = L.layerGroup().addTo(map);

    mapInstanceRef.current = map;

    // Release Follow-Me camera lock when user manually pans, drags, or zooms the map
    map.on('dragstart zoomstart', () => {
      setIsFollowMe(false);
    });

    // Fix: Automatically invalidate Leaflet size whenever container resizes or sidebar toggles
    const resizeObserver = new ResizeObserver(() => {
      map.invalidateSize();
    });
    if (mapContainerRef.current) {
      resizeObserver.observe(mapContainerRef.current);
    }

    // Also trigger immediate size invalidation after initial render
    const timer = setTimeout(() => {
      map.invalidateSize();
    }, 200);

    return () => {
      clearTimeout(timer);
      resizeObserver.disconnect();
      map.remove();
      mapInstanceRef.current = null;
    };
  }, []);

  // Phase 1 (D5): Draw flagged OSM `no_walk_ways` segments as dashed red/amber overlays
  // on a dedicated layer group (never mutates router polylines; clears on unmount/route switch).
  useEffect(() => {
    const group = noWalkLayerGroupRef.current;
    if (!group) return;
    group.clearLayers();
    if (!FEATURES.noWalkOverlay || activeRoute.travelProfile !== 'pedestrian' || activeRoute.isOfflineSynthetic) return;
    if (!activeRoute.coordinates || activeRoute.coordinates.length < 2) return;

    const ctrl = new AbortController();
    checkRouteNoWalkWays(activeRoute.coordinates, ctrl.signal).then(res => {
      if (ctrl.signal.aborted || !res || !res.available || !noWalkLayerGroupRef.current) return;
      noWalkLayerGroupRef.current.clearLayers();
      for (const fp of res.flaggedPolylines) {
        const isHard = hasHardNoWalkBan({ [fp.reason]: 1 });
        const color = isHard ? '#ef4444' : '#f59e0b';
        const line = L.polyline(fp.coordinates, {
          color,
          weight: 5,
          opacity: 0.9,
          dashArray: '8, 8',
          interactive: true,
        });
        const label = isHard ? 'Mapped no-walk ban' : 'Possible private/gated stretch';
        line.bindTooltip(
          `<div style="font-size:11px;line-height:1.35;"><strong>${escapeHtml(label)}</strong><br/>OSM: <code>${escapeHtml(fp.reason)}</code><br/>Verify on ground before walking.</div>`,
          { sticky: true, direction: 'top', className: 'safe-route-tooltip' }
        );
        noWalkLayerGroupRef.current.addLayer(line);
      }
    });
    return () => {
      ctrl.abort();
      noWalkLayerGroupRef.current?.clearLayers();
    };
  }, [activeRoute.id, activeRoute.travelProfile, activeRoute.isOfflineSynthetic, activeRoute.coordinates]);

  // Base tile layer for the selected style. Street and night styles have an ordered list of
  // free sources; if the current one keeps failing, switch to the next (see shouldFailOver).
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    let disposed = false;

    const mount = (layer: L.TileLayer) => {
      if (tileLayerRef.current) map.removeLayer(tileLayerRef.current);
      layer.addTo(map);
      tileLayerRef.current = layer;
      setTimeout(() => map.invalidateSize(), 50);
    };

    if (mapStyle === 'nasa_night') {
      // NASA GIBS Black Marble (VIIRS) nighttime radiance: public domain, ~500 m/px, zoom-8 native
      mount(L.tileLayer('https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/GoogleMapsCompatible_Level8/{z}/{y}/{x}.png', {
        attribution: 'NASA EOSDIS GIBS · VIIRS Black Marble',
        maxNativeZoom: 8,
        maxZoom: 19
      }));
      return () => { disposed = true; };
    }

    const sources = mapStyle === 'osm_dark' ? getNightTileSources() : getStreetTileSources();
    const useSource = (index: number) => {
      if (disposed || index >= sources.length) return;
      const src = sources[index];
      const layer = L.tileLayer(src.url, {
        attribution: src.attribution,
        maxZoom: src.maxZoom,
        ...(src.subdomains ? { subdomains: src.subdomains } : {}),
        ...(src.id.endsWith('_darkened') ? { className: 'leaflet-dark-tiles' } : {})
      });
      let errors = 0;
      let loads = 0;
      layer.on('tileload', (e: any) => {
        loads++;
        if (e?.tile && typeof e.tile.setAttribute === 'function') {
          e.tile.setAttribute('alt', '');
        }
      });
      layer.on('tileerror', () => {
        errors++;
        if (index + 1 < sources.length && shouldFailOver(errors, loads)) {
          layer.off('tileerror');
          useSource(index + 1);
        }
      });
      mount(layer);
    };
    useSource(0);

    return () => { disposed = true; };
  }, [mapStyle]);

  // Render Administrative Boundaries & District / City Labels
  useEffect(() => {
    const boundGroup = boundariesLayerGroupRef.current;
    const cityGroup = citiesLayerGroupRef.current;
    if (!boundGroup || !cityGroup) return;

    boundGroup.clearLayers();
    cityGroup.clearLayers();

    if (showBoundaries) {
      // 1. Maharashtra State Boundary Outline
      const statePoly = L.polygon(MAHARASHTRA_STATE_BOUNDARY.coordinates, {
        color: '#2563eb',
        fillColor: 'rgba(37, 99, 235, 0.03)',
        fillOpacity: 0.05,
        weight: 3.0,
        dashArray: '8, 8',
        interactive: false
      });
      boundGroup.addLayer(statePoly);

      // 2. Pune District Boundary (Official limits encompassing Mulshi, Haveli, Maval, Khed)
      const distPoly = L.polygon(PUNE_DISTRICT_BOUNDARY.coordinates, {
        color: '#d97706',
        fillColor: 'rgba(217, 119, 6, 0.05)',
        fillOpacity: 0.08,
        weight: 2.5,
        dashArray: '6, 6',
        interactive: false
      });
      boundGroup.addLayer(distPoly);

      // 3. PMC & PCMC Municipal Corporation Urban Twin Core
      const metroPoly = L.polygon(PMC_PCMC_URBAN_BOUNDARY.coordinates, {
        color: '#059669',
        fillColor: 'rgba(5, 150, 105, 0.08)',
        fillOpacity: 0.10,
        weight: 2.2,
        interactive: false
      });
      boundGroup.addLayer(metroPoly);
    }

    if (showCityLabels) {
      // 4. City & District Badges
      MAJOR_CITIES_AND_DISTRICTS.forEach(city => {
        const isPuneOrPCMC = city.id === 'city_pune' || city.id === 'city_pcmc';
        const isCapital = city.category === 'state_capital';

        const labelHtml = `
          <div style="
            background: ${isCapital ? 'rgba(30, 27, 75, 0.92)' : isPuneOrPCMC ? 'rgba(6, 78, 59, 0.92)' : 'rgba(15, 23, 42, 0.90)'};
            color: #ffffff;
            border: 1.5px solid ${isCapital ? '#818cf8' : isPuneOrPCMC ? '#34d399' : '#94a3b8'};
            padding: 3px 8px;
            border-radius: 6px;
            font-size: 11px;
            font-weight: 800;
            white-space: nowrap;
            box-shadow: 0 3px 10px rgba(0,0,0,0.35);
            display: flex;
            align-items: center;
            gap: 5px;
            backdrop-filter: blur(4px);
            letter-spacing: 0.2px;
          ">
            <span>${isCapital ? '⭐' : isPuneOrPCMC ? '🎯' : '📍'}</span>
            <span>${city.name}</span>
          </div>
        `;

        const icon = L.divIcon({
          className: 'city-district-badge',
          html: labelHtml,
          iconSize: [120, 26],
          iconAnchor: [60, 13]
        });

        const marker = L.marker(city.coordinates, { icon });
        marker.bindPopup(`
          <div style="font-family:'Inter',sans-serif; font-size:12px;">
            <strong>${city.name}</strong><br/>
            <span>${city.marathiName}</span><br/>
            <span style="color:#64748b; font-size:11px;">District: ${city.district} · State: ${city.state}</span>
          </div>
        `);
        cityGroup.addLayer(marker);
      });
    }
  }, [showBoundaries, showCityLabels]);

  // Map Click & Escape Key Listener for picking origin/destination
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    const handleMapClick = (e: L.LeafletMouseEvent) => {
      if (isPickingOnMap) {
        onMapPickLocation(isPickingOnMap, [e.latlng.lat, e.latlng.lng]);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isPickingOnMap) {
        onCancelPickOnMap?.();
      }
    };

    map.on('click', handleMapClick);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      map.off('click', handleMapClick);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isPickingOnMap, onMapPickLocation, onCancelPickOnMap]);

  // Close Layer Selector Menu on outside click or Escape key
  useEffect(() => {
    if (!isLayerMenuOpen) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (layerMenuRef.current && !layerMenuRef.current.contains(e.target as Node)) {
        setIsLayerMenuOpen(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsLayerMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    window.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [isLayerMenuOpen]);

  // Render Safe Havens with polished UI badges
  useEffect(() => {
    const layerGroup = havensLayerGroupRef.current;
    if (!layerGroup) return;

    layerGroup.clearLayers();
    if (!originReady) return;

    // Merge origin havens with full-corridor havens and spread markers evenly along the route (no pileup at A)
    const seenIds = new Set<string>();
    const combinedHavens: SafeHaven[] = [];
    for (const h of [...corridorHavens, ...liveHavens]) {
      if (!h?.id || !h.coordinates || seenIds.has(h.id)) continue;
      seenIds.add(h.id);
      combinedHavens.push(h);
    }
    const displayHavens =
      activeRoute?.coordinates && activeRoute.coordinates.length >= 2
        ? selectSpreadCorridorHavens(activeRoute.coordinates, combinedHavens, 24, 650, 350)
        : combinedHavens.slice(0, 12);

    displayHavens.forEach((haven: SafeHaven) => {
      if (!haven.coordinates) return;
      let iconSymbol = '🛡️';
      let iconBg = theme === 'dark' ? '#0f172a' : '#ffffff';
      let borderColor = '#3b82f6';
      let typeLabel = 'Safe Haven';

      if (haven.type === 'women_shelter' || haven.type === 'crisis_shelter') {
        borderColor = '#ec4899';
        iconSymbol = '🏠';
        typeLabel = haven.type === 'women_shelter' ? "Women's Safe Shelter" : 'Crisis Refuge';
      } else if (haven.type === 'helpline_centre') {
        borderColor = '#ec4899';
        iconSymbol = '📞';
        typeLabel = '24/7 Helpline Centre';
      } else if (haven.type === 'police') {
        borderColor = '#3b82f6';
        iconSymbol = '🛡️';
        typeLabel = 'Police Chowki';
      } else if (haven.type === 'pharmacy' || haven.type === 'pharmacy_247') {
        borderColor = '#10b981';
        iconSymbol = '💊';
        typeLabel = haven.hoursConfidence === 'verified_24_7' ? '24/7 Pharmacy' : 'Pharmacy';
      } else if (haven.type === 'hospital') {
        borderColor = '#ef4444';
        iconSymbol = '🏥';
        typeLabel = 'Emergency Hospital';
      } else if (haven.type === 'temple_sanctuary' || haven.type === 'community_sanctuary') {
        borderColor = '#f59e0b';
        iconSymbol = '🛕';
        typeLabel = haven.hoursConfidence === 'verified_24_7' ? '24/7 Temple / Sanctuary' : 'Temple / Sanctuary';
      } else if (haven.type === 'supermart_247') {
        borderColor = '#a855f7';
        iconSymbol = '🛒';
        typeLabel = '24/7 Staffed Supermart';
      } else {
        borderColor = '#3b82f6';
        iconSymbol = '🛟';
        typeLabel = 'Transit Haven';
      }

      const iconHtml = `
        <div style="background:${iconBg}; border:2px solid ${borderColor}; border-radius:50%; width:28px; height:28px; display:flex; align-items:center; justify-content:center; font-size:13px; box-shadow:0 3px 12px rgba(0,0,0,0.35); transition:transform 0.15s ease;">
          <span>${iconSymbol}</span>
        </div>
      `;

      const customIcon = L.divIcon({
        className: 'custom-haven-pin',
        html: iconHtml,
        iconSize: [28, 28],
        iconAnchor: [14, 14]
      });

      const marker = L.marker(haven.coordinates, { icon: customIcon });
      const popupHtml = `
        <div style="font-family:'Inter',system-ui,sans-serif; min-width:210px; max-width:260px; line-height:1.4; color:#0f172a; padding:2px;">
          <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:4px; gap:6px;">
            <span style="font-size:10px; font-weight:800; text-transform:uppercase; color:${borderColor}; background:rgba(0,0,0,0.06); padding:2px 6px; border-radius:4px;">
              ${iconSymbol} ${typeLabel}
            </span>
          </div>
          <div style="font-weight:700; font-size:13px; color:#0f172a; margin-bottom:2px;">${escapeHtml(haven.name)}</div>
          <div style="font-size:11px; color:#475569; margin-bottom:4px;">${escapeHtml(haven.address)}</div>
          ${haven.verifiedBy ? `<div style="font-size:10px; color:#64748b; margin-bottom:4px;">✓ Source: ${escapeHtml(haven.verifiedBy)}</div>` : ''}
          <div style="display:flex; align-items:center; justify-content:space-between; font-size:11px; margin-top:4px; border-top:1px solid #e2e8f0; padding-top:4px;">
            <span style="color:${haven.hoursConfidence === 'verified_24_7' ? '#059669' : '#64748b'}; font-weight:700;">${haven.hoursConfidence === 'verified_24_7' ? '🟢' : '⚪'} ${escapeHtml(haven.timing)}</span>
            ${haven.contact && String(haven.contact).replace(/[^0-9+]/g, '').length >= 3 ? `<a href="tel:${String(haven.contact).replace(/[^0-9+]/g, '')}" style="color:#2563eb; font-weight:700; text-decoration:none;">📞 ${escapeHtml(haven.contact)}</a>` : ''}
          </div>
          ${onLockSafeHaven ? `
            <button
              id="haven-btn-${String(haven.id).replace(/[^A-Za-z0-9_-]/g, '_')}"
              style="margin-top:8px; width:100%; display:flex; align-items:center; justify-content:center; gap:6px; background:#2563eb; color:#ffffff; border:none; padding:6px 10px; border-radius:6px; font-size:11px; font-weight:700; cursor:pointer; box-shadow:0 2px 6px rgba(37,99,235,0.3);"
            >
              🧭 Reroute to this Shelter
            </button>
          ` : ''}
        </div>
      `;

      marker.bindPopup(popupHtml);

      if (onLockSafeHaven) {
        marker.on('popupopen', () => {
          const btn = document.getElementById(`haven-btn-${String(haven.id).replace(/[^A-Za-z0-9_-]/g, '_')}`);
          if (btn) {
            btn.onclick = () => {
              onLockSafeHaven(haven);
              const map = mapInstanceRef.current;
              if (map) map.closePopup();
            };
          }
        });
      }

      layerGroup.addLayer(marker);
    });
  }, [theme, onLockSafeHaven, liveHavens, corridorHavens, activeRoute?.id, activeRoute?.coordinates, originReady]);

  // Render Routes and Custom Origin/Destination Markers
  useEffect(() => {
    const routesGroup = routesLayerGroupRef.current;
    const markersGroup = markersLayerGroupRef.current;
    const map = mapInstanceRef.current;
    if (!routesGroup || !markersGroup || !map) return;

    routesGroup.clearLayers();
    markersGroup.clearLayers();

    // Compute shared Green / Yellow / Red relative rank palette matching RouteComparisonCard
    const allDisplayedRoutes = [activeRoute, ...alternativeRoutes].filter(r => r.coordinates && r.coordinates.length > 1);
    const allDisplayedScores = allDisplayedRoutes.map(r => getComparableRouteScore(r));

    // 1. Draw Inactive Alternative Routes clearly underneath the active route using matching G/Y/R rank colors
    alternativeRoutes.forEach((alt) => {
      if (!alt.coordinates || alt.coordinates.length < 2) return;
      const altStyle = getRouteVisualStyle(alt);
      const altRank = getRouteRankPalette(getComparableRouteScore(alt), allDisplayedScores);
      const altLineColor = altRank.tier !== 'neutral' ? altRank.color : altStyle.altColor;
      const altScoreText = alt.isOfflineSynthetic
        ? 'no score (offline estimate)'
        : altStyle.isUnrated
          ? (altRank.badgeText ? `Safety unknown · ${altRank.badgeText} (${getComparableRouteScore(alt)} SUP)` : 'Safety unknown')
          : `safety estimate ${alt.safetyScore}/100`;
      const altPolyline = L.polyline(alt.coordinates, {
        color: altLineColor,
        weight: altRank.tier !== 'neutral' ? 5 : 3.5,
        dashArray: altRank.tier !== 'neutral' ? undefined : '5, 7',
        opacity: 0.45,
        lineCap: 'round',
        lineJoin: 'round'
      });
      if (onSelectRoute) {
        altPolyline.on('click', () => onSelectRoute(alt.id));
      }
      altPolyline.bindTooltip(`
        <div style="font-family:'Inter',sans-serif; font-size:12px;">
          <strong>${alt.name}</strong><br/>
          <span style="font-size:11px; opacity:0.8;">${alt.durationMinutes} min · ${altScoreText}</span><br/>
          <span style="font-size:10px; color:#38bdf8; font-weight:700;">👆 Click to switch to this route</span>
        </div>
      `, { direction: 'top', offset: [0, -6], sticky: true, interactive: false, className: 'safe-route-tooltip' });
      routesGroup.addLayer(altPolyline);
      altPolyline.bringToBack();
    });

    // 2. Active Route: drawn on top of unselected alternatives without modifying router geometry
    if (activeRoute.coordinates.length > 1) {
      if ((import.meta as any).env?.DEV) {
        console.debug('[Lantern Map] Drawing route:', {
          id: activeRoute.id,
          engineSource: activeRoute.engineSource,
          points: activeRoute.coordinates.length,
          distanceMeters: activeRoute.distanceMeters,
          durationMinutes: activeRoute.durationMinutes
        });
      }
      const routeStyle = getRouteVisualStyle(activeRoute);
      const activeRank = getRouteRankPalette(getComparableRouteScore(activeRoute), allDisplayedScores);
      const isUnrated = routeStyle.isUnrated;
      const isLowSafety = activeRank.tier === 'lowest' || routeStyle.isLowSafety;
      const mainColor = activeRank.tier !== 'neutral' ? activeRank.color : routeStyle.mainColor;
      const glowColor = activeRank.tier !== 'neutral' ? activeRank.glowColor : routeStyle.glowColor;

      // Glow Polyline (Visual ambient aura - non-interactive so dragging never blocks)
      const glowPolyline = L.polyline(activeRoute.coordinates, {
        color: glowColor,
        weight: isLowSafety ? 14 : 15,
        opacity: isUnrated ? 0.25 : isLowSafety ? 0.35 : 0.30,
        lineCap: 'round',
        lineJoin: 'round',
        interactive: false
      });
      routesGroup.addLayer(glowPolyline);

      // Contrast Casing Line (Visual stroke - non-interactive)
      const casingPolyline = L.polyline(activeRoute.coordinates, {
        color: '#0f172a',
        weight: 9,
        opacity: 0.95,
        lineCap: 'round',
        lineJoin: 'round',
        interactive: false
      });
      routesGroup.addLayer(casingPolyline);

      // Core polyline tracing the router's exact coordinates
      const corePolyline = L.polyline(activeRoute.coordinates, {
        color: mainColor,
        weight: 6,
        opacity: 1.0,
        dashArray: routeStyle.dashArray,
        lineCap: 'round',
        lineJoin: 'round'
      });

      const activeScoreText = activeRoute.isOfflineSynthetic
        ? 'none (offline estimate)'
        : isUnrated
          ? 'Safety unknown'
          : `${activeRoute.safetyScore}/100`;

      corePolyline.bindTooltip(`
        <div style="font-family:'Inter',sans-serif; font-size:12px; line-height:1.4;">
          <strong>${activeRoute.name}</strong><br/>
          <span>Duration: <strong>${activeRoute.durationMinutes} min</strong> (${(activeRoute.distanceMeters/1000).toFixed(1)} km)</span><br/>
          <span>Safety estimate: <strong>${activeScoreText}</strong></span>
        </div>
      `, { direction: 'top', offset: [0, -8], sticky: true, interactive: false, className: 'safe-route-tooltip' });
      routesGroup.addLayer(corePolyline);
      glowPolyline.bringToFront();
      casingPolyline.bringToFront();
      corePolyline.bringToFront();

      // 3. Route Divergence / Road Bifurcation Marker
      if (activeRoute.divergencePoint && !activeRoute.isIdenticalToOtherRoutes) {
        const divIcon = L.divIcon({
          className: 'route-divergence-marker',
          html: `
            <div style="
              background: #f59e0b;
              color: #0f172a;
              font-weight: 800;
              font-size: 11px;
              padding: 4px 10px;
              border-radius: 14px;
              border: 2px solid #ffffff;
              box-shadow: 0 4px 14px rgba(245, 158, 11, 0.6);
              display: flex;
              align-items: center;
              gap: 5px;
              white-space: nowrap;
              cursor: pointer;
            ">
              <span style="font-size: 12px;">🔀</span>
              <span>Route Splits Here</span>
            </div>
          `,
          iconSize: [126, 28],
          iconAnchor: [63, 14]
        });

        const divMarker = L.marker(activeRoute.divergencePoint, {
          icon: divIcon,
          zIndexOffset: 1200
        }).bindTooltip(`
          <div style="font-family:'Inter',sans-serif; font-size:12px; line-height:1.4;">
            <strong style="color:#f59e0b;">🔀 Road Divergence Point</strong><br/>
            <span>${activeRoute.divergenceSummary || 'Routes branch onto different roads here.'}</span>
          </div>
        `, { direction: 'top', offset: [0, -10] });

        routesGroup.addLayer(divMarker);
      }
    }

    // Admin Role: Highlight Municipal Dark Spots
    if (userRole === 'admin') {
      PUNE_DARK_SPOTS.forEach((spot) => {
        const darkPolyline = L.polyline(spot.coordinates, {
          color: '#ef4444',
          weight: 7,
          opacity: 0.95,
          dashArray: '4, 6',
          lineCap: 'round',
          lineJoin: 'round'
        });
        darkPolyline.bindTooltip(`
          <strong style="color:#ef4444;">⚠️ Municipal Dark Spot</strong><br/>
          <strong>${spot.name}</strong><br/>
          Illumination: ${(spot.lightingFactor * 100).toFixed(0)}% · Priority: ${spot.priorityScore}/100<br/>
          Ward: ${spot.ward}
        `, { direction: 'top' });
        routesGroup.addLayer(darkPolyline);
      });
    }

    // Draw 50m safe corridor geofence buffer (non-interactive, strictly visual)
    if ((isNavigating || isLiveNavigating || isSimulating) && activeRoute.coordinates.length > 0) {
      const bufferPolyline = L.polyline(activeRoute.coordinates, {
        color: '#10b981',
        weight: 26,
        opacity: 0.18,
        lineCap: 'round',
        lineJoin: 'round',
        interactive: false
      });
      routesGroup.addLayer(bufferPolyline);
    }

    // 3. Highlight actively inspected micro-segment if selected by user in Segment Inspector
    if (selectedEdgeId && activeRoute.segments && activeRoute.segments.length > 0) {
      const activeSeg = activeRoute.segments.find(s => s.edgeId === selectedEdgeId);
      if (activeSeg && activeSeg.coordinates && activeSeg.coordinates.length > 1) {
        const segHighlight = L.polyline(activeSeg.coordinates, {
          color: '#f59e0b',
          weight: 12,
          opacity: 0.90,
          lineCap: 'round',
          lineJoin: 'round',
          interactive: false
        });
        routesGroup.addLayer(segHighlight);
      }
    }

    // Origin marker (A), radar aura, and destination framing
    if (originReady) {
      const originIcon = L.divIcon({
        className: 'pro-marker-origin',
        html: `
          <div style="position:relative; width:34px; height:34px; display:flex; align-items:center; justify-content:center;">
            <div style="position:absolute; width:34px; height:34px; border-radius:50%; background:rgba(16,185,129,0.3); animation:proPulse 2.2s infinite;"></div>
            <div style="position:relative; background:#10b981; border:2.5px solid #ffffff; border-radius:50%; width:24px; height:24px; display:flex; align-items:center; justify-content:center; color:#ffffff; font-size:11px; font-weight:800; box-shadow:0 3px 10px rgba(0,0,0,0.35);">
              A
            </div>
          </div>
        `,
        iconSize: [34, 34],
        iconAnchor: [17, 17]
      });
      const originMarker = L.marker(origin.coordinates, { icon: originIcon }).bindPopup(`
        <div style="font-family:'Inter',sans-serif;">
          <strong>Start Point:</strong> ${escapeHtml(origin.name)}<br/>
          <span style="font-size:11px; opacity:0.8;">${escapeHtml(origin.subtitle)}</span>
        </div>
      `);
      markersGroup.addLayer(originMarker);
    }

    if (!destination || activeRoute.coordinates.length <= 1) {
      if (originReady) {
        const radarCircle = L.circle(origin.coordinates, {
          radius: 600,
          color: '#10b981',
          weight: 1.5,
          fillColor: '#10b981',
          fillOpacity: 0.12,
          dashArray: '4, 6',
          interactive: false
        });
        markersGroup.addLayer(radarCircle);

        if (!isNavigating) {
          map.setView(origin.coordinates, 15);
        }
      } else if (!isNavigating && !destination) {
        if (ipCenterHint) {
          const ipKey = `${ipCenterHint.coords[0].toFixed(3)},${ipCenterHint.coords[1].toFixed(3)}`;
          if (lastIpCenteredKeyRef.current !== ipKey) {
            lastIpCenteredKeyRef.current = ipKey;
            map.setView(ipCenterHint.coords, 11);
          }
        } else {
          map.setView(INDIA_NEUTRAL_CENTER, INDIA_NEUTRAL_ZOOM);
        }
      } else if (!isNavigating && destination) {
        const destIcon = L.divIcon({
          className: 'pro-marker-dest',
          html: `
            <div style="position:relative; width:34px; height:34px; display:flex; align-items:center; justify-content:center;">
              <div style="position:absolute; width:34px; height:34px; border-radius:50%; background:rgba(245,158,11,0.3); animation:proPulse 2.2s infinite;"></div>
              <div style="position:relative; background:#f59e0b; border:2.5px solid #ffffff; border-radius:50%; width:24px; height:24px; display:flex; align-items:center; justify-content:center; color:#000000; font-size:11px; font-weight:800; box-shadow:0 3px 10px rgba(0,0,0,0.35);">
                B
              </div>
            </div>
          `,
          iconSize: [34, 34],
          iconAnchor: [17, 17]
        });
        markersGroup.addLayer(L.marker(destination.coordinates, { icon: destIcon }));
        map.setView(INDIA_NEUTRAL_CENTER, INDIA_NEUTRAL_ZOOM);
      }
    } else {
      const destIcon = L.divIcon({
        className: 'pro-marker-dest',
        html: `
          <div style="position:relative; width:34px; height:34px; display:flex; align-items:center; justify-content:center;">
            <div style="position:absolute; width:34px; height:34px; border-radius:50%; background:rgba(245,158,11,0.3); animation:proPulse 2.2s infinite;"></div>
            <div style="position:relative; background:#f59e0b; border:2.5px solid #ffffff; border-radius:50%; width:24px; height:24px; display:flex; align-items:center; justify-content:center; color:#000000; font-size:11px; font-weight:800; box-shadow:0 3px 10px rgba(0,0,0,0.35);">
              B
            </div>
          </div>
        `,
        iconSize: [34, 34],
        iconAnchor: [17, 17]
      });
      const destMarker = L.marker(destination.coordinates, { icon: destIcon }).bindPopup(`
        <div style="font-family:'Inter',sans-serif;">
          <strong>Destination:</strong> ${escapeHtml(destination.name)}<br/>
          <span style="font-size:11px; opacity:0.8;">${escapeHtml(destination.subtitle)}</span>
        </div>
      `);
      markersGroup.addLayer(destMarker);

      // Fit map bounds cleanly to active route ONLY on new route / destination load (never during user dragging)
      const currentRouteKey = `${destination?.id || 'none'}_${activeRoute.id}_${activeRoute.coordinates.length}`;
      if (!isNavigating && destination && currentRouteKey !== lastFittedRouteKeyRef.current) {
        lastFittedRouteKeyRef.current = currentRouteKey;
        const bounds = L.latLngBounds([origin.coordinates, destination.coordinates, ...activeRoute.coordinates]);
        const maxAllowedZoom = activeRoute.distanceMeters < 1500 ? 17 : 15;
        const isMobile = typeof window !== 'undefined' && window.innerWidth <= 960;
        map.fitBounds(
          bounds,
          isMobile
            ? { paddingTopLeft: [40, 88], paddingBottomRight: [40, Math.round(window.innerHeight * 0.42) + 32], maxZoom: maxAllowedZoom }
            : { paddingTopLeft: [50, 50], paddingBottomRight: [50, 96], maxZoom: maxAllowedZoom }
        );
      }
    }
  }, [userRole, origin, originReady, destination, activeRoute, alternativeRoutes, selectedEdgeId, onSelectSegment, theme, isNavigating, ipCenterHint]);

  // Clean maneuver layer (turn arrow markers removed per user preference for uncluttered route line)
  useEffect(() => {
    const layerGroup = maneuversLayerGroupRef.current;
    if (!layerGroup) return;
    layerGroup.clearLayers();
  }, [activeRoute]);

  // Render Dynamic Event Markers
  useEffect(() => {
    const layerGroup = eventsLayerGroupRef.current;
    if (!layerGroup) return;

    layerGroup.clearLayers();

    const MAX_CONSTRUCTION_MARKERS = 8;
    let constructionShown = 0;

    activeEvents.forEach((ev) => {
      if (!ev.active) return;

      const isClosure = ev.type === 'road_closure';
      if (isClosure) {
        if (constructionShown >= MAX_CONSTRUCTION_MARKERS) return;
        constructionShown++;
      }
      const size = isClosure ? 20 : 28;
      const anchor = size / 2;
      const animStyle = isClosure ? '' : 'animation:pulse-ring 1.4s infinite;';
      const eventIcon = L.divIcon({
        className: 'event-marker',
        html: `<div style="background:${isClosure ? 'rgba(234,88,12,0.85)' : '#ef4444'}; border:1.5px solid #fff; border-radius:50%; width:${size}px; height:${size}px; display:flex; align-items:center; justify-content:center; color:#fff; font-size:${isClosure ? 10 : 14}px; box-shadow: 0 2px 6px rgba(0,0,0,0.4); ${animStyle}">${isClosure ? '🚧' : '⚠️'}</div>`,
        iconSize: [size, size],
        iconAnchor: [anchor, anchor]
      });

      const marker = L.marker(ev.coordinates, { icon: eventIcon });
      marker.bindPopup(`
        <div style="font-family:'Inter',sans-serif; color:#111; font-size:12px; min-width:200px;">
          <strong style="color:${isClosure ? '#c2410c' : '#ef4444'}; font-size:13px;">${escapeHtml(ev.title)}</strong><br/>
          <span style="display:block; margin:4px 0;">${escapeHtml(ev.description)}</span>
          <span style="color:${isClosure ? '#9a3412' : '#b91c1c'}; font-weight:700; font-size:11px;">Status: ${isClosure ? 'Active Construction / Road Closure' : 'Active Hazard Alert'}</span>
        </div>
      `);
      layerGroup.addLayer(marker);
    });

    // Render Citizen Community Reports
    citizenReports.forEach((rep) => {
      const reportIcon = L.divIcon({
        className: 'citizen-report-pin',
        html: `
          <div style="background:#f59e0b; border:2px solid #fff; border-radius:50%; width:28px; height:28px; display:flex; align-items:center; justify-content:center; font-size:13px; box-shadow:0 3px 8px rgba(0,0,0,0.4); animation:bounce 2s infinite;">
            📢
          </div>
        `,
        iconSize: [28, 28],
        iconAnchor: [14, 14]
      });

      // Reports come from other users: escape every field and allow only inline raster photos.
      const urgency = rep.urgency === 'high' || rep.urgency === 'low' ? rep.urgency : 'medium';
      const corroboration = rep.affectsRouting
        ? 'Confirmed by several people · affects routes'
        : `Unconfirmed (${Number(rep.quorumCount) || 1}/${Number(rep.quorumRequired) || 3} reports) · does not affect routes yet`;
      const marker = L.marker(rep.coordinates, { icon: reportIcon });
      marker.bindPopup(`
        <div style="font-family:'Inter',sans-serif; min-width:200px; max-width:250px;">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
            <span style="font-size:9px; font-weight:800; color:#b45309; text-transform:uppercase; background:rgba(245,158,11,0.15); padding:2px 5px; border-radius:4px;">Community Report</span>
            <span style="font-size:9px; font-weight:800; color:${urgency === 'high' ? '#ef4444' : '#f59e0b'}; text-transform:uppercase;">${urgency}</span>
          </div>
          <div style="font-weight:700; font-size:12px; margin:2px 0; color:#0f172a;">${escapeHtml(rep.title)}</div>
          <div style="font-size:11px; color:#475569; margin-bottom:6px;">${escapeHtml(rep.description)}</div>
          <div style="font-size:10px; color:#b45309; font-weight:700; margin-bottom:4px;">${escapeHtml(corroboration)}</div>
          ${isSafePhotoDataUrl(rep.photoUrl) ? `<div style="margin:4px 0;"><img src="${rep.photoUrl}" style="width:100%; height:90px; object-fit:cover; border-radius:4px;" alt="Reported photo" /></div>` : ''}
          <div style="font-size:10px; color:#64748b; border-top:1px solid #e2e8f0; padding-top:4px;">
            Near: <strong>${escapeHtml(rep.landmarkName)}</strong> · ${escapeHtml(new Date(rep.reportedAt).toLocaleString())}
          </div>
        </div>
      `);
      layerGroup.addLayer(marker);
    });
  }, [activeEvents, citizenReports]);

  // Update Commuter Blue Dot, Dynamic Accuracy Halo & Smooth Follow-Me Camera Pan
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    if (!originReady) {
      if (commuterMarkerRef.current) {
        map.removeLayer(commuterMarkerRef.current);
        commuterMarkerRef.current = null;
      }
      if (accuracyCircleRef.current) {
        map.removeLayer(accuracyCircleRef.current);
        accuracyCircleRef.current = null;
      }
      return;
    }

    if (!commuterMarkerRef.current) {
      const commuterIcon = L.divIcon({
        className: 'commuter-live-marker',
        html: `
          <div style="position:relative; width:28px; height:28px; display:flex; align-items:center; justify-content:center;">
            <div style="position:absolute; width:28px; height:28px; border-radius:50%; background:rgba(59,130,246,0.35); animation:pulse-ring 1.8s infinite;"></div>
            <div style="width:16px; height:16px; border-radius:50%; background:#2563eb; border:2.5px solid #ffffff; box-shadow:0 2px 8px rgba(0,0,0,0.4);"></div>
          </div>
        `,
        iconSize: [28, 28],
        iconAnchor: [14, 14]
      });

      commuterMarkerRef.current = L.marker(telemetry.currentPosition, { icon: commuterIcon }).addTo(map);
    } else {
      commuterMarkerRef.current.setLatLng(telemetry.currentPosition);
    }

    // Dynamic translucent blue accuracy halo matching position.coords.accuracy (in meters)
    if (typeof userAccuracyMeters === 'number' && Number.isFinite(userAccuracyMeters) && userAccuracyMeters > 0) {
      const radiusMeters = Math.max(5, userAccuracyMeters);
      if (!accuracyCircleRef.current) {
        accuracyCircleRef.current = L.circle(telemetry.currentPosition, {
          radius: radiusMeters,
          color: '#3b82f6',
          weight: 1.5,
          opacity: 0.45,
          fillColor: '#3b82f6',
          fillOpacity: 0.14,
          interactive: false
        }).addTo(map);
      } else {
        accuracyCircleRef.current.setLatLng(telemetry.currentPosition);
        accuracyCircleRef.current.setRadius(radiusMeters);
      }
    } else if (accuracyCircleRef.current) {
      map.removeLayer(accuracyCircleRef.current);
      accuracyCircleRef.current = null;
    }

    // Auto-pan cockpit tracking ONLY when follow-me is explicitly enabled by the user
    if (isFollowMe) {
      map.panTo(telemetry.currentPosition, { animate: false });
    }
  }, [telemetry.currentPosition, userAccuracyMeters, isFollowMe, originReady]);

  // Clean up blue dot and accuracy halo on unmount
  useEffect(() => {
    return () => {
      const map = mapInstanceRef.current;
      if (!map) return;
      if (commuterMarkerRef.current) {
        map.removeLayer(commuterMarkerRef.current);
        commuterMarkerRef.current = null;
      }
      if (accuracyCircleRef.current) {
        map.removeLayer(accuracyCircleRef.current);
        accuracyCircleRef.current = null;
      }
    };
  }, []);

  // Screen WakeLock: Prevents mobile device screen from dimming/sleeping during live navigation
  useEffect(() => {
    let wakeLockSentinel: any = null;
    const requestWakeLock = async () => {
      if ('wakeLock' in navigator && (isNavigating || isLiveNavigating)) {
        try {
          wakeLockSentinel = await (navigator as any).wakeLock.request('screen');
        } catch (err) {
          console.warn('[WakeLock] Screen wake lock unavailable:', err);
        }
      }
    };

    requestWakeLock();

    const handleVisibilityChange = () => {
      if (wakeLockSentinel !== null && document.visibilityState === 'visible') {
        requestWakeLock();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (wakeLockSentinel) {
        wakeLockSentinel.release().catch(() => {});
        wakeLockSentinel = null;
      }
    };
  }, [isNavigating, isLiveNavigating]);

  // Synchronize active turn maneuver with commuter's live movement
  useEffect(() => {
    if (!activeRoute.maneuvers || activeRoute.maneuvers.length === 0) return;
    const curPos = telemetry.currentPosition;
    let closestIdx = 0;
    let minD = Infinity;

    for (let i = 0; i < activeRoute.maneuvers.length; i++) {
      const m = activeRoute.maneuvers[i];
      const dLat = (m.coordinates[0] - curPos[0]) * 111000;
      const dLng = (m.coordinates[1] - curPos[1]) * 105000;
      const distSq = dLat * dLat + dLng * dLng;

      if (distSq < minD) {
        minD = distSq;
        closestIdx = i;
      }
    }

    setActiveManeuverIndex(closestIdx);
  }, [telemetry.currentPosition, activeRoute.maneuvers]);

  const handleRecenter = () => {
    const map = mapInstanceRef.current;
    if (!map) return;
    if (!originReady) {
      map.setView(INDIA_NEUTRAL_CENTER, INDIA_NEUTRAL_ZOOM);
      return;
    }
    if (destination && activeRoute.coordinates.length > 1) {
      const bounds = L.latLngBounds([origin.coordinates, destination.coordinates, ...activeRoute.coordinates]);
      const isMobile = typeof window !== 'undefined' && window.innerWidth <= 960;
      map.fitBounds(
        bounds,
        isMobile
          ? { paddingTopLeft: [40, 88], paddingBottomRight: [40, Math.round(window.innerHeight * 0.42) + 32], maxZoom: 15 }
          : { paddingTopLeft: [50, 50], paddingBottomRight: [50, 96], maxZoom: 15 }
      );
    } else {
      map.setView(origin.coordinates, 16);
    }
  };

  return (
    <div className="map-viewport" style={{ cursor: isPickingOnMap ? 'crosshair' : 'default' }}>
      {gpsBanner && !isPickingOnMap && (
        <div
          role="alert"
          data-testid="gps-fallback-banner"
          style={{
            position: 'absolute',
            top: '12px',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 1400,
            width: 'min(440px, calc(100% - 24px))',
            backgroundColor: 'rgba(15, 23, 42, 0.96)',
            backdropFilter: 'blur(10px)',
            border: '1px solid rgba(245, 158, 11, 0.45)',
            color: '#e2e8f0',
            padding: '10px 12px',
            borderRadius: '10px',
            fontSize: '11px',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
            boxShadow: '0 8px 24px rgba(0, 0, 0, 0.4)'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '8px' }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: '12px', fontWeight: 700, color: '#fde68a' }}>{gpsBanner.title}</div>
              <div style={{ fontSize: '11px', color: '#cbd5e1', lineHeight: 1.4, marginTop: '2px' }}>{gpsBanner.message}</div>
            </div>
            {onDismissGpsBanner && (
              <button
                type="button"
                aria-label="Dismiss location notice"
                onClick={onDismissGpsBanner}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: '#94a3b8',
                  cursor: 'pointer',
                  padding: '2px',
                  flexShrink: 0
                }}
              >
                <X size={14} aria-hidden="true" />
              </button>
            )}
          </div>
          {onRetryGps && (
            <div style={{ display: 'flex', gap: '6px' }}>
              <button
                type="button"
                data-testid="gps-retry-btn"
                onClick={onRetryGps}
                style={{
                  background: 'rgba(245, 158, 11, 0.2)',
                  border: '1px solid rgba(245, 158, 11, 0.5)',
                  color: '#fde68a',
                  borderRadius: '6px',
                  padding: '5px 10px',
                  fontSize: '11px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap'
                }}
              >
                Recenter / Retry GPS
              </button>
            </div>
          )}
        </div>
      )}
      {isPickingOnMap && (
        <div style={{
          position: 'absolute',
          top: '16px',
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 1500,
          backgroundColor: 'var(--accent-amber)',
          color: '#000',
          padding: '6px 14px',
          borderRadius: '9999px',
          fontSize: '12px',
          fontWeight: 700,
          boxShadow: '0 4px 12px rgba(0,0,0,0.4)',
          display: 'flex',
          alignItems: 'center',
          gap: '8px'
        }}>
          <span>Click anywhere on the map to set {isPickingOnMap.toUpperCase()} location</span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onCancelPickOnMap?.();
            }}
            style={{
              background: 'rgba(0,0,0,0.2)',
              border: 'none',
              borderRadius: '50%',
              width: '18px',
              height: '18px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              color: '#000'
            }}
            title="Cancel map selection (Esc)"
          >
            <X size={12} />
          </button>
        </div>
      )}

      {/* Floating Google Maps Style Cartography & Layer Controller */}
      <div className="map-floating-layer-controls" style={{
        position: 'absolute',
        bottom: '20px',
        left: '16px',
        zIndex: 1000,
        display: 'flex',
        alignItems: 'center',
        gap: '8px'
      }}>
        {/* Layer Switcher Button */}
        <div ref={layerMenuRef} style={{ position: 'relative' }}>
          <button
            onClick={() => setIsLayerMenuOpen(!isLayerMenuOpen)}
            className="btn-civic"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 14px',
              backgroundColor: 'var(--surface-elevated)',
              backdropFilter: 'blur(12px)',
              border: '1px solid var(--border-subtle)',
              borderRadius: '8px',
              fontSize: '11px',
              fontWeight: 700,
              color: 'var(--text-primary)',
              boxShadow: '0 4px 16px rgba(0,0,0,0.3)',
              cursor: 'pointer'
            }}
            title="Switch Map Layers and Boundaries"
          >
            <Layers size={14} color="var(--accent-amber)" />
            <span>
              {mapStyle === 'nasa_night' ? '🛰️ NASA Night (~500m)' : mapStyle === 'osm_dark' ? '🌙 Night Map' : '🗺️ Street Map'}
            </span>
            <ChevronDown size={13} style={{ transform: isLayerMenuOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s ease', color: 'var(--text-muted)' }} />
          </button>

          {isLayerMenuOpen && (
            <div
              className="map-layer-dropdown-menu"
              style={{
                position: 'absolute',
                bottom: 'calc(100% + 8px)',
                left: '0',
                width: '240px',
                backgroundColor: 'var(--surface-elevated)',
                border: '1px solid var(--border-subtle)',
                borderRadius: '10px',
                boxShadow: '0 10px 28px rgba(0,0,0,0.4)',
                padding: '6px',
                zIndex: 2000,
                animation: 'fadeIn 0.15s ease-out'
              }}
            >
              {/* Tile Provider Section */}
              <div style={{
                padding: '4px 8px',
                fontSize: '10px',
                fontWeight: 800,
                textTransform: 'uppercase',
                color: 'var(--text-muted)',
                borderBottom: '1px solid var(--border-subtle)',
                marginBottom: '4px'
              }}>
                Map Cartography Layers
              </div>
              {[
                { id: 'osm', label: '🗺️ Street Map', desc: 'OpenStreetMap streets, landmarks & boundaries' },
                { id: 'osm_dark', label: '🌙 Night Street Map', desc: 'Dark street map (CARTO) for night viewing' },
                { id: 'nasa_night', label: '🛰️ NASA Black Marble Night (~500m)', desc: 'Satellite night-time light (~500 m/px); not street-level lighting' }
              ].map(opt => (
                <button
                  type="button"
                  role="menuitemradio"
                  aria-checked={mapStyle === opt.id}
                  key={opt.id}
                  onClick={() => {
                    const nextStyle = resolveMapTileStyle(opt.id, 'osm');
                    setMapStyle(nextStyle);
                    try {
                      window.localStorage.setItem(MAP_STYLE_STORAGE_KEY, nextStyle);
                    } catch {
                      // ignore storage quota errors
                    }
                    setIsLayerMenuOpen(false);
                  }}
                  style={{
                    width: '100%',
                    textAlign: 'left',
                    border: 'none',
                    font: 'inherit',
                    padding: '7px 8px',
                    borderRadius: '6px',
                    cursor: 'pointer',
                    fontSize: '11px',
                    fontWeight: mapStyle === opt.id ? 800 : 500,
                    color: mapStyle === opt.id ? 'var(--accent-amber)' : 'var(--text-primary)',
                    backgroundColor: mapStyle === opt.id ? 'var(--surface-hover)' : 'transparent',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: '2px'
                  }}
                  onMouseEnter={e => {
                    if (mapStyle !== opt.id) (e.currentTarget as HTMLElement).style.backgroundColor = 'var(--surface-hover)';
                  }}
                  onMouseLeave={e => {
                    if (mapStyle !== opt.id) (e.currentTarget as HTMLElement).style.backgroundColor = 'transparent';
                  }}
                >
                  <div style={{ display: 'flex', flexDirection: 'column' }}>
                    <span>{opt.label}</span>
                    <span style={{ fontSize: '9px', color: 'var(--text-muted)' }}>{opt.desc}</span>
                  </div>
                  {mapStyle === opt.id && <Check size={14} color="var(--accent-amber)" />}
                </button>
              ))}

              {/* Administrative Overlay Toggles */}
              <div style={{
                padding: '6px 8px 4px',
                fontSize: '10px',
                fontWeight: 800,
                textTransform: 'uppercase',
                color: 'var(--text-muted)',
                borderTop: '1px solid var(--border-subtle)',
                marginTop: '4px',
                marginBottom: '4px'
              }}>
                Administrative Overlays
              </div>

              {/* Toggle State & District Boundaries */}
              <button
                type="button"
                aria-pressed={showBoundaries}
                onClick={() => setShowBoundaries(!showBoundaries)}
                style={{
                  width: '100%',
                  background: 'transparent',
                  border: 'none',
                  padding: '6px 8px',
                  borderRadius: '6px',
                  cursor: 'pointer',
                  fontSize: '11px',
                  fontWeight: 600,
                  color: 'var(--text-primary)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  textAlign: 'left'
                }}
              >
                <span>State & District Outlines</span>
                <span style={{
                  fontSize: '10px',
                  fontWeight: 700,
                  padding: '2px 6px',
                  borderRadius: '4px',
                  backgroundColor: showBoundaries ? 'rgba(16, 185, 129, 0.2)' : 'rgba(100, 116, 139, 0.2)',
                  color: showBoundaries ? 'var(--safe-emerald)' : 'var(--text-muted)'
                }}>
                  {showBoundaries ? 'ON' : 'OFF'}
                </span>
              </button>

              {/* Toggle City & District Badges */}
              <button
                type="button"
                aria-pressed={showCityLabels}
                onClick={() => setShowCityLabels(!showCityLabels)}
                style={{
                  width: '100%',
                  background: 'transparent',
                  border: 'none',
                  padding: '6px 8px',
                  borderRadius: '6px',
                  cursor: 'pointer',
                  fontSize: '11px',
                  fontWeight: 600,
                  color: 'var(--text-primary)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  textAlign: 'left'
                }}
              >
                <span>City & District Badges</span>
                <span style={{
                  fontSize: '10px',
                  fontWeight: 700,
                  padding: '2px 6px',
                  borderRadius: '4px',
                  backgroundColor: showCityLabels ? 'rgba(16, 185, 129, 0.2)' : 'rgba(100, 116, 139, 0.2)',
                  color: showCityLabels ? 'var(--safe-emerald)' : 'var(--text-muted)'
                }}>
                  {showCityLabels ? 'ON' : 'OFF'}
                </span>
              </button>
            </div>
          )}
        </div>

        {/* Live Follow Me Cockpit Toggle Button */}
        <button
          onClick={() => {
            const nextFollow = !isFollowMe;
            setIsFollowMe(nextFollow);
            if (nextFollow) {
              const map = mapInstanceRef.current;
              if (map) {
                map.setView(telemetry.currentPosition, Math.max(map.getZoom(), 16), { animate: true, duration: 0.5 });
              }
            }
          }}
          className="btn-civic"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            padding: '8px 12px',
            backgroundColor: isFollowMe ? 'rgba(16, 185, 129, 0.18)' : 'var(--surface-elevated)',
            backdropFilter: 'blur(12px)',
            border: isFollowMe ? '1.5px solid var(--safe-emerald)' : '1px solid var(--border-subtle)',
            borderRadius: '8px',
            fontSize: '11px',
            fontWeight: 700,
            color: isFollowMe ? 'var(--safe-emerald)' : 'var(--text-primary)',
            boxShadow: isFollowMe ? '0 0 16px rgba(16, 185, 129, 0.35)' : '0 4px 16px rgba(0,0,0,0.3)',
            cursor: 'pointer',
            transition: 'all 0.2s ease'
          }}
          title={isFollowMe ? 'GPS Locked: Auto-panning with your movement' : 'GPS Tracking: Click to lock map on live movement'}
        >
          <Compass size={14} color={isFollowMe ? 'var(--safe-emerald)' : 'var(--text-muted)'} />
          <span>{isFollowMe ? (currentLanguage === 'mr' ? 'फॉलो मी: चालू' : currentLanguage === 'hi' ? 'फॉलो मी: चालू' : 'Follow Me [ON]') : (currentLanguage === 'mr' ? 'फॉलो मी: बंद' : currentLanguage === 'hi' ? 'फॉलो मी: बंद' : 'Follow Me [OFF]')}</span>
        </button>

        {/* Quick Re-center Route Button */}
        <button
          onClick={handleRecenter}
          className="btn-civic"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            padding: '8px 12px',
            backgroundColor: 'var(--surface-elevated)',
            backdropFilter: 'blur(12px)',
            border: '1px solid var(--border-subtle)',
            borderRadius: '8px',
            fontSize: '11px',
            fontWeight: 700,
            color: 'var(--text-primary)',
            boxShadow: '0 4px 16px rgba(0,0,0,0.3)',
            cursor: 'pointer'
          }}
          title="Fit full corridor in view"
        >
          <Compass size={13} color="var(--haven-blue)" />
          <span>{currentLanguage === 'mr' ? 'मार्ग दृश्य' : currentLanguage === 'hi' ? 'मार्ग दृश्य' : 'Full Route'}</span>
        </button>
      </div>

      {/* Google Maps Floating "Start Navigation" Button (right-aligned on desktop clear of Full Route & attribution) */}
      {!isNavigating && activeRoute.coordinates.length > 1 && (
        <div
          className="map-floating-start-nav"
          style={{
            position: 'absolute',
            bottom: '34px',
            right: '16px',
            zIndex: 1000,
            display: 'flex',
            alignItems: 'center',
            gap: '8px'
          }}
        >
          <button
            onClick={handleStartNavigation}
            className="btn-civic"
            style={{
              backgroundColor: getRouteVisualStyle(activeRoute).navButtonBg,
              color: '#ffffff',
              padding: '12px 24px',
              borderRadius: '9999px',
              fontSize: '14px',
              fontWeight: 800,
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              boxShadow: getRouteVisualStyle(activeRoute).navButtonShadow,
              border: '2px solid rgba(255, 255, 255, 0.4)',
              cursor: 'pointer',
              transition: 'all 0.2s cubic-bezier(0.16, 1, 0.3, 1)'
            }}
          >
            <Navigation size={18} style={{ transform: 'rotate(45deg)' }} />
            <span>{t.startNavigation}</span>
            <span
              style={{
                backgroundColor: 'rgba(0, 0, 0, 0.25)',
                padding: '3px 8px',
                borderRadius: '6px',
                fontSize: '12px',
                fontWeight: 700
              }}
            >
              {activeRoute.durationMinutes} {t.minutes}
            </span>
          </button>
        </div>
      )}

      {/* When in Navigation mode, render NavigationCockpitHud */}
      {isNavigating && (
        <NavigationCockpitHud
          route={activeRoute}
          activeManeuverIndex={activeManeuverIndex}
          onSelectManeuver={(idx) => {
            setActiveManeuverIndex(idx);
            zoomToManeuver(idx);
          }}
          onExitNavigation={() => {
            setIsNavigating(false);
            onToggleLiveNavigation?.(false);
            handleRecenter();
          }}
          isSimulating={isSimulating || false}
          onToggleSimulation={onToggleSimulation || (() => {})}
          onRecenterCloseUp={() => zoomToManeuver(activeManeuverIndex)}
          travelProfile={travelProfile || 'pedestrian'}
          safeHavens={liveHavens}
          currentPosition={originReady ? origin.coordinates : undefined}
          onOpenShareLive={onOpenShareLive}
          onOpenSos={onOpenSos}
        />
      )}

      <div ref={mapContainerRef} style={{ width: '100%', height: '100%' }} />
    </div>
  );
};

export default MapCockpit;
