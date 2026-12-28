import React, { useMemo } from 'react';
import { RouteOption, AppLanguage } from '../../types/routing';
import { getTranslation } from '../../services/localizationService';
import { ShieldCheck, Bus, AlertTriangle, Building, Compass, Shield, Store, Sparkles, Car } from 'lucide-react';
import { analyzeRouteShelters } from '../../services/corridorShelterEngine';
import { getKnownSafeHavensSync } from '../../services/liveShelterService';
import { MapplsStatusResponse } from '../../services/mapplsRoutingService';
import { isSameCorridor } from '../../engine/routing/routeHelpers';

interface Props {
  routes: {
    fastest: RouteOption;
    safe: RouteOption;
    balanced: RouteOption;
    transit?: RouteOption;
  };
  activeRouteId: string;
  onSelectRoute: (id: string) => void;
  onStartNavigation?: () => void;
  onOpenShelters?: () => void;
  onOpenRideShield?: () => void;
  currentLanguage?: AppLanguage;
  mapplsStatus?: MapplsStatusResponse | null;
}

export const RouteComparisonCard: React.FC<Props> = ({
  routes,
  activeRouteId,
  onSelectRoute,
  onStartNavigation,
  onOpenShelters,
  onOpenRideShield,
  currentLanguage = 'en',
  mapplsStatus = null
}) => {
  const t = getTranslation(currentLanguage);
  const allRoutes = [routes.safe, routes.balanced, routes.fastest, ...(routes.transit ? [routes.transit] : [])].filter(Boolean);

  const primarySameCorridor =
    !routes.safe.isOfflineSynthetic &&
    !routes.fastest.isOfflineSynthetic &&
    isSameCorridor(routes.safe.coordinates, routes.fastest.coordinates) &&
    isSameCorridor(routes.balanced.coordinates, routes.fastest.coordinates) &&
    routes.safe.engineSource === routes.fastest.engineSource &&
    routes.balanced.engineSource === routes.fastest.engineSource;

  const transitAlsoSame =
    primarySameCorridor &&
    routes.transit &&
    !routes.transit.isOfflineSynthetic &&
    isSameCorridor(routes.transit.coordinates, routes.fastest.coordinates) &&
    routes.transit.engineSource === routes.fastest.engineSource;

  const routeList = primarySameCorridor
    ? (transitAlsoSame ? [routes.safe] : [routes.safe, ...(routes.transit ? [routes.transit] : [])])
    : allRoutes;

  // Pre-calculate real-time corridor shelter metrics for each candidate route dynamically
  const shelterMetricsMap: Record<string, ReturnType<typeof analyzeRouteShelters>> = useMemo(() => {
    const originCoords = routes.safe.coordinates[0];
    const candidateHavens = getKnownSafeHavensSync(originCoords);
    return {
      safe: analyzeRouteShelters(routes.safe.coordinates, candidateHavens),
      fastest: analyzeRouteShelters(routes.fastest.coordinates, candidateHavens),
      balanced: analyzeRouteShelters(routes.balanced.coordinates, candidateHavens),
      ...(routes.transit ? { transit: analyzeRouteShelters(routes.transit.coordinates, candidateHavens) } : {})
    };
  }, [routes.safe.coordinates, routes.fastest.coordinates, routes.balanced.coordinates, routes.transit?.coordinates]);

  const getScoreColor = (score: number) => {
    if (score >= 75) return 'var(--safe-emerald)';
    if (score >= 50) return 'var(--accent-amber)';
    return 'var(--danger-crimson)';
  };

  const formatDeltaVsFastest = (route: RouteOption): string => {
    const dDistKm = (route.distanceMeters - routes.fastest.distanceMeters) / 1000;
    const dTime = route.durationMinutes - routes.fastest.durationMinutes;
    const distPart = Math.abs(dDistKm) < 0.05
      ? 'same distance'
      : `${dDistKm > 0 ? '+' : ''}${dDistKm.toFixed(1)} km`;
    const timePart = dTime === 0
      ? 'same time'
      : `${dTime > 0 ? '+' : ''}${dTime} min`;
    return `${distPart} · ${timePart} vs Fastest`;
  };

  const getRouteBadge = (route: RouteOption) => {
    const isCombinedPrimary = primarySameCorridor && route.id === routes.safe.id;
    if (isCombinedPrimary) {
      return {
        icon: <Compass size={13} color="var(--haven-blue)" />,
        label: transitAlsoSame
          ? 'Single Viable Corridor · All 4 Route Modes Share This Road'
          : 'Single Viable Corridor · Safest, Swift & Safe & Fastest Share This Road',
        className: 'gmaps-badge-balanced'
      };
    }

    const isSharedWithFastest = Boolean(route.isIdenticalToOtherRoutes || route.sameCorridorAsFastest);
    const diffVsFastest = Math.abs(route.safetyScore - routes.fastest.safetyScore);
    const isExactTie = !isSharedWithFastest && diffVsFastest === 0;
    const isSimilarToFastest = !isSharedWithFastest && diffVsFastest < 3;
    const similarityLabel = isExactTie
      ? `Equal Safety (${route.safetyScore}/100)`
      : `Similar Safety (${route.safetyScore} vs ${routes.fastest.safetyScore})`;

    switch (route.routeType) {
      case 'safe':
        return {
          icon: isSimilarToFastest
            ? <Compass size={13} color="var(--haven-blue)" />
            : <ShieldCheck size={13} color="var(--safe-emerald)" />,
          label: isSharedWithFastest
            ? `${t.safeRoute} · Same Road as Fastest`
            : isSimilarToFastest
              ? `Alternative Corridor · ${similarityLabel}`
              : `${t.safeRoute} · ${currentLanguage === 'mr' ? 'सतत प्रकाश व्यवस्था' : currentLanguage === 'hi' ? 'निरंतर रोशनी' : 'Continuous Lighting'}`,
          className: isSimilarToFastest ? 'gmaps-badge-balanced' : 'gmaps-badge-safe'
        };
      case 'fastest': {
        const diffVsSafe = Math.abs(routes.safe.safetyScore - route.safetyScore);
        const similarToSafe = !isSharedWithFastest && diffVsSafe < 3;
        const fastestSimLabel = diffVsSafe === 0
          ? `Equal Safety (${route.safetyScore}/100)`
          : `Similar Safety (${route.safetyScore} vs ${routes.safe.safetyScore})`;
        return {
          icon: (isSharedWithFastest || similarToSafe)
            ? <Compass size={13} color="var(--haven-blue)" />
            : <AlertTriangle size={13} color="var(--danger-crimson)" />,
          label: isSharedWithFastest
            ? `${t.fastestRoute} · Same Road as Safest`
            : similarToSafe
              ? `${t.fastestRoute} · ${fastestSimLabel}`
              : `${t.fastestRoute} · ${currentLanguage === 'mr' ? 'सध्याचा वेगवान मार्ग' : currentLanguage === 'hi' ? 'सबसे तेज़ मार्ग' : 'Fastest Direct Path'}`,
          className: (isSharedWithFastest || similarToSafe) ? 'gmaps-badge-balanced' : 'gmaps-badge-danger'
        };
      }
      case 'balanced':
        return {
          icon: <Bus size={13} color="var(--haven-blue)" />,
          label: isSharedWithFastest
            ? `${t.balancedRoute} · Same Road as Fastest`
            : isSimilarToFastest
              ? `${t.balancedRoute} · ${similarityLabel}`
              : `${t.balancedRoute} · ${currentLanguage === 'mr' ? 'संतुलित मार्ग' : currentLanguage === 'hi' ? 'संतुलित मार्ग' : 'Balanced Corridor'}`,
          className: 'gmaps-badge-balanced'
        };
      case 'transit':
      default:
        return {
          icon: <Bus size={13} color="var(--haven-blue)" />,
          label: isSharedWithFastest
            ? `${currentLanguage === 'mr' ? 'सार्वजनिक वाहतूक कॉरिडोअर' : currentLanguage === 'hi' ? 'सार्वजनिक परिवहन कॉरिडोर' : 'Transit-Corridor Proxy'} · Same Road`
            : isSimilarToFastest
              ? `Transit-Corridor Proxy · ${similarityLabel}`
              : `${currentLanguage === 'mr' ? 'सार्वजनिक वाहतूक कॉरिडोअर' : currentLanguage === 'hi' ? 'सार्वजनिक परिवहन कॉरिडोर' : 'Transit Boulevard'} · ${currentLanguage === 'mr' ? 'हायवे व बस' : currentLanguage === 'hi' ? 'हाईवे एवं बस' : 'Highways & Hubs'}`,
          className: 'gmaps-badge-balanced'
        };
    }
  };

  const getViaName = (route: RouteOption): string => {
    if (route.maneuvers && route.maneuvers.length > 0) {
      const genericNames = new Set([
        '',
        'connecting road',
        'destination point',
        'unknown road',
        'unnamed road',
        'unnamed',
        'road',
        'primary corridor'
      ]);
      const extracted: string[] = [];
      for (const m of route.maneuvers) {
        if (m.roadName) {
          const cleanName = m.roadName.trim();
          if (!genericNames.has(cleanName.toLowerCase()) && !extracted.includes(cleanName)) {
            extracted.push(cleanName);
            if (extracted.length >= 2) break;
          }
        }
      }
      if (extracted.length > 0) {
        return `via ${extracted.join(' & ')}`;
      }
    }

    if (route.segments && route.segments.length > 0) {
      const segNames = route.segments
        .map(s => s.name?.trim())
        .filter(n => n && !['Connecting Road', 'Destination Point', 'Unnamed Road', ''].includes(n));
      const distinct = Array.from(new Set(segNames));
      if (distinct.length > 0) {
        return `via ${distinct.slice(0, 2).join(' & ')}`;
      }
    }

    if (route.routeType === 'safe') return 'via Well-Lit Main Corridor';
    if (route.routeType === 'fastest') return 'via Direct Shortest Cut';
    return 'via Transit & Arterial Connector';
  };

  const hasOfflineSynthetic = routeList.some(r => r.isOfflineSynthetic || r.engineSource === 'offline_fallback');
  const anyRouteUsedMappls = routeList.some(r => r.engineSource === 'mappls');
  const showProviderUnavailableNote = Boolean(!anyRouteUsedMappls && mapplsStatus && !mapplsStatus.available);
  const originHavensCount = useMemo(() => {
    const originCoords = routes.safe.coordinates[0];
    return originCoords ? getKnownSafeHavensSync(originCoords).length : 0;
  }, [routes.safe.coordinates]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      {/* Honest Per-City Data Coverage Indicator */}
      {originHavensCount < 3 && (
        <div
          style={{
            padding: '7px 10px',
            borderRadius: '8px',
            backgroundColor: 'rgba(245, 158, 11, 0.12)',
            border: '1px solid rgba(245, 158, 11, 0.4)',
            color: '#fde68a',
            fontSize: '10px',
            lineHeight: 1.35
          }}
        >
          <strong>Limited data here:</strong> Only {originHavensCount} verified local safe haven(s) indexed near this route. In an emergency, dial 112.
        </div>
      )}
      {/* Explicit Red Warning Banner when routes are Offline Synthetic Estimates */}
      {hasOfflineSynthetic && (
        <div
          role="alert"
          style={{
            padding: '10px 12px',
            borderRadius: '8px',
            backgroundColor: 'rgba(239, 68, 68, 0.18)',
            border: '1.5px solid rgba(239, 68, 68, 0.65)',
            color: '#fecaca',
            fontSize: '11px',
            lineHeight: 1.4
          }}
        >
          <div style={{ fontWeight: 800, color: '#f87171', marginBottom: '2px' }}>
            ⚠️ OFFLINE APPROXIMATE LINE — NOT ROAD-ALIGNED
          </div>
          <div>
            Live routing mirrors were unreachable. Displayed geometry is a straight-line fallback and does NOT follow real roads, bridges, or safety layers.
          </div>
        </div>
      )}
      {/* Honest Data Sources Banner — never claims Mappls unless a displayed route actually came from Mappls */}
      {showProviderUnavailableNote ? (
        <div
          data-testid="provider-fallback-note"
          style={{
            padding: '6px 10px',
            borderRadius: '8px',
            backgroundColor: 'rgba(15, 23, 42, 0.65)',
            border: '1px solid rgba(255, 255, 255, 0.08)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: '10px',
            color: 'var(--text-secondary)'
          }}
        >
          <span>Indian road data provider unavailable, using OSRM</span>
          <span style={{ fontSize: '9px', color: 'var(--haven-blue)', fontWeight: 700 }}>
            OSRM · OpenStreetMap
          </span>
        </div>
      ) : (
        <div style={{
          padding: '6px 10px',
          borderRadius: '8px',
          backgroundColor: 'rgba(15, 23, 42, 0.65)',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontSize: '10px'
        }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: '5px', fontWeight: 700, color: 'var(--text-primary)' }}>
            <span>🇮🇳</span>
            <span>{anyRouteUsedMappls ? 'Indian Road Routing Engine' : 'Open-Data Routing Engine'}</span>
          </span>
          <span style={{ fontSize: '9px', color: 'var(--safe-emerald)', fontWeight: 800 }}>
            {anyRouteUsedMappls ? 'Mappls · OpenStreetMap' : 'OSRM · OpenStreetMap'}
          </span>
        </div>
      )}

      {routeList.map((route) => {
        const isActive = route.id === activeRouteId || (primarySameCorridor && route.id === routes.safe.id && (activeRouteId === routes.balanced.id || activeRouteId === routes.fastest.id));
        const scoreColor = getScoreColor(route.safetyScore);
        const badge = getRouteBadge(route);
        const viaName = getViaName(route);
        const shelterMetrics = shelterMetricsMap[route.routeType];
        const isSharedRoad = Boolean(route.isIdenticalToOtherRoutes || route.sameCorridorAsFastest || (primarySameCorridor && route.id === routes.safe.id));

        // Circular gauge parameters
        const radius = 18;
        const circumference = 2 * Math.PI * radius;
        const strokeDashoffset = circumference - (route.safetyScore / 100) * circumference;

        // Dynamic safety dimensions for Danger Graph
        const lightingPct = Math.round((route.factors.lighting ?? 0.8) * 100);
        const activityPct = Math.round((route.factors.activity ?? 0.7) * 100);
        const emergencyPct = Math.round((route.factors.emergency ?? 0.75) * 100);
        const threatLevel = 100 - route.safetyScore;

        return (
          <div
            key={route.id}
            data-testid={`route-card-${route.id}`}
            data-engine-source={route.engineSource || 'osrm'}
            onClick={() => onSelectRoute(route.id)}
            className={`gmaps-route-card ${isActive ? 'active' : ''}`}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') onSelectRoute(route.id);
            }}
          >
            {/* Top Row: Big Travel Time + Distance + Radial Safety Index */}
            <div className="gmaps-route-main-row">
              <div>
                <div style={{ display: 'flex', alignItems: 'baseline' }}>
                  <span className={`gmaps-route-time ${route.routeType === 'safe' ? 'time-safe' : route.routeType === 'fastest' ? 'time-fastest' : 'time-balanced'}`}>
                    {route.durationMinutes} {t.minutes}
                  </span>
                  <span className="gmaps-route-dist mono-num">
                    {(route.distanceMeters / 1000).toFixed(1)} km
                  </span>
                </div>

                <div className="gmaps-route-via">
                  {viaName}
                </div>
              </div>

              {/* Radial Circular Safety Index Ring */}
              <div
                className="score-radial-wrapper"
                title={`Safety Confidence Index: ${route.safetyScore}/100`}
                style={{ width: '44px', height: '44px', minWidth: '44px', position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
              >
                <svg
                  className="score-radial-svg"
                  viewBox="0 0 44 44"
                  width="44"
                  height="44"
                  style={{ width: '44px', height: '44px', transform: 'rotate(-90deg)', display: 'block' }}
                >
                  <circle
                    className="score-radial-bg"
                    cx="22"
                    cy="22"
                    r={radius}
                    style={{ fill: 'none', stroke: 'rgba(255, 255, 255, 0.12)', strokeWidth: 3.5 }}
                  />
                  <circle
                    className="score-radial-progress"
                    cx="22"
                    cy="22"
                    r={radius}
                    stroke={scoreColor}
                    strokeDasharray={circumference}
                    strokeDashoffset={strokeDashoffset}
                    style={{ fill: 'none', strokeWidth: 3.5, strokeLinecap: 'round', transition: 'stroke-dashoffset 0.6s ease' }}
                  />
                </svg>
                <div
                  className="score-radial-text"
                  style={{ position: 'absolute', fontSize: '12px', fontWeight: 800, color: scoreColor, fontFamily: 'monospace' }}
                >
                  {route.safetyScore}
                </div>
              </div>
            </div>

            {/* Condition Badge Pill */}
            <div style={{ marginBottom: '8px', display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
              <span className={`gmaps-badge-pill ${badge.className}`}>
                {badge.icon}
                <span>{badge.label}</span>
              </span>

              {route.routeType === 'safe' && !isSharedRoad && (route.safetyScore - routes.fastest.safetyScore) >= 3 && (
                <span
                  style={{
                    fontSize: '9px',
                    fontWeight: 800,
                    padding: '2px 6px',
                    borderRadius: '4px',
                    backgroundColor: 'rgba(16, 185, 129, 0.12)',
                    color: 'var(--safe-emerald)',
                    border: '1px solid rgba(16, 185, 129, 0.25)',
                    whiteSpace: 'nowrap'
                  }}
                  title="Avoids lower-scoring shortcut corridor"
                >
                  🛡️ Higher-Safety Alternative
                </span>
              )}

              {!isSharedRoad && route.routeType !== 'fastest' && Math.abs(route.safetyScore - routes.fastest.safetyScore) < 3 && (
                <span
                  style={{
                    fontSize: '9px',
                    fontWeight: 800,
                    padding: '2px 6px',
                    borderRadius: '4px',
                    backgroundColor: 'rgba(59, 130, 246, 0.12)',
                    color: 'var(--haven-blue)',
                    border: '1px solid rgba(59, 130, 246, 0.25)',
                    whiteSpace: 'nowrap'
                  }}
                  title="Within 2 safety points of Fastest Direct"
                >
                  ⚖️ {route.safetyScore === routes.fastest.safetyScore ? 'Equal Score' : 'Similar Safety'} · {formatDeltaVsFastest(route)}
                </span>
              )}

              {route.routeType === 'fastest' && !isSharedRoad && (
                <span
                  style={{
                    fontSize: '9px',
                    fontWeight: 800,
                    padding: '2px 6px',
                    borderRadius: '4px',
                    backgroundColor: Math.abs(routes.safe.safetyScore - route.safetyScore) < 3
                      ? 'rgba(59, 130, 246, 0.12)'
                      : 'rgba(239, 68, 68, 0.12)',
                    color: Math.abs(routes.safe.safetyScore - route.safetyScore) < 3 ? 'var(--haven-blue)' : '#ef4444',
                    border: Math.abs(routes.safe.safetyScore - route.safetyScore) < 3
                      ? '1px solid rgba(59, 130, 246, 0.25)'
                      : '1px solid rgba(239, 68, 68, 0.25)',
                    whiteSpace: 'nowrap'
                  }}
                  title="Direct shortest-time corridor"
                >
                  {route.safetyScore === routes.safe.safetyScore
                    ? '⏱️ Shortest Path · Equal Score'
                    : Math.abs(routes.safe.safetyScore - route.safetyScore) < 3
                      ? '⏱️ Shortest Path · Similar Safety'
                      : '⏱️ Direct Shortest Corridor'}
                </span>
              )}

              {route.engineSource && (
                <span
                  data-testid={`engine-pill-${route.id}`}
                  style={{
                    fontSize: '9px',
                    fontWeight: 800,
                    padding: '2px 6px',
                    borderRadius: '4px',
                    backgroundColor: route.engineSource === 'offline_fallback'
                      ? 'rgba(239, 68, 68, 0.2)'
                      : route.engineSource === 'mappls'
                        ? 'rgba(16, 185, 129, 0.16)'
                        : route.engineSource === 'nasa_blended'
                          ? 'rgba(16, 185, 129, 0.12)'
                          : 'rgba(59, 130, 246, 0.12)',
                    color: route.engineSource === 'offline_fallback'
                      ? '#f87171'
                      : route.engineSource === 'mappls'
                        ? 'var(--safe-emerald)'
                        : route.engineSource === 'nasa_blended'
                          ? 'var(--safe-emerald)'
                          : 'var(--haven-blue)',
                    border: '1px solid rgba(255, 255, 255, 0.1)',
                    whiteSpace: 'nowrap'
                  }}
                >
                  {route.engineSource === 'offline_fallback'
                    ? '⚠️ Offline Fallback (Not Road-Aligned)'
                    : route.engineSource === 'mappls'
                      ? '🇮🇳 Mappls'
                      : route.engineSource === 'nasa_blended'
                        ? '🛰️ Satellite Macro Layer (~500m)'
                        : '🌐 OSRM Road Graph'}
                </span>
              )}

              {route.engineSource === 'mappls' && (
                <span
                  style={{
                    fontSize: '9px',
                    color: 'var(--text-muted)',
                    whiteSpace: 'nowrap'
                  }}
                >
                  Powered by Mappls (MapmyIndia)
                </span>
              )}
            </div>

            {/* Real-time Dynamic Safety Attributes & Shelter Corridor Meters (Expanded when Active) */}
            {isActive && (
              <>
                <div className="factor-progress-container" style={{ marginTop: '6px', paddingTop: '6px' }}>
                  {/* Illumination Meter */}
                  <div className="factor-row">
                    <span style={{ color: 'var(--text-secondary)' }}>{t.illumination}</span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <div className="progress-track" style={{ width: '110px' }}>
                        <div
                          className="progress-fill"
                          style={{
                            width: `${lightingPct}%`,
                            backgroundColor: lightingPct >= 70 ? 'var(--safe-emerald)' : lightingPct >= 50 ? 'var(--accent-amber)' : 'var(--danger-crimson)'
                          }}
                        />
                      </div>
                      <span className="mono-num" style={{ width: '28px', textAlign: 'right', fontWeight: 700 }}>
                        {lightingPct}%
                      </span>
                    </div>
                  </div>

                  {/* Dynamic Real-time Safe Shelters Count along this route */}
                  <div
                    className="factor-row"
                    style={{ cursor: 'pointer', transition: 'all 0.15s ease' }}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (onOpenShelters) onOpenShelters();
                    }}
                    title="Click to view verified shelters along this specific corridor"
                  >
                    <span style={{ color: 'var(--text-secondary)' }}>{t.shelters}</span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '5px', color: 'var(--haven-blue)', fontWeight: 700, fontSize: '11px' }}>
                      <Building size={12} />
                      <span>
                        {shelterMetrics.directCount > 0
                          ? `${shelterMetrics.directCount} On-Corridor (${shelterMetrics.extendedCount} nearby)`
                          : shelterMetrics.extendedCount > 0
                            ? `${shelterMetrics.extendedCount} within 1.2km`
                            : (currentLanguage === 'mr' ? '० निवारे (धोकादायक)' : currentLanguage === 'hi' ? '0 आश्रय (असुरक्षित)' : '0 Havens on Corridor')}
                      </span>
                      <span style={{ fontSize: '9px', opacity: 0.8 }}>↗</span>
                    </div>
                  </div>

                  {/* Dynamic Danger & Threat Breakdown Bar */}
                  <div style={{
                    marginTop: '8px',
                    padding: '8px 10px',
                    backgroundColor: 'rgba(15, 23, 42, 0.45)',
                    border: '1px solid rgba(255, 255, 255, 0.08)',
                    borderRadius: '6px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px'
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '10px', color: 'var(--text-muted)' }}>
                      <span style={{ display: 'flex', alignItems: 'center', gap: '4px', fontWeight: 700 }}>
                        <Sparkles size={11} color="var(--haven-blue)" />
                        {currentLanguage === 'mr' ? 'सुरक्षा जोखीम आलेख (रिअल-टाइम)' : currentLanguage === 'hi' ? 'सुरक्षा जोखिम ग्राफ (रीयल-टाइम)' : 'Danger Graph & Corridor Telemetry'}
                      </span>
                      <span className="mono-num" style={{ color: threatLevel > 40 ? 'var(--danger-crimson)' : 'var(--safe-emerald)', fontWeight: 800 }}>
                        {threatLevel}% {currentLanguage === 'mr' ? 'धोका प्रमाण' : currentLanguage === 'hi' ? 'जोखिम स्तर' : 'Threat Level'}
                      </span>
                    </div>

                    {/* Segmented Horizon Density Strip */}
                    <div style={{ height: '5px', borderRadius: '3px', display: 'flex', overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.1)' }}>
                      <div style={{ width: `${lightingPct}%`, backgroundColor: 'var(--safe-emerald)' }} title={`Illumination: ${lightingPct}%`} />
                      <div style={{ width: `${activityPct}%`, backgroundColor: 'var(--haven-blue)' }} title={`Frontage Activity: ${activityPct}%`} />
                      <div style={{ width: `${threatLevel}%`, backgroundColor: 'var(--danger-crimson)' }} title={`Threat Gap: ${threatLevel}%`} />
                    </div>

                    {/* Multi-attribute micro tokens */}
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px', fontSize: '9px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <Store size={10} color="#94a3b8" />
                        <span>Frontage: <strong style={{ color: '#fff' }}>{activityPct}%</strong></span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <Shield size={10} color="var(--haven-blue)" />
                        <span>Response: <strong style={{ color: '#fff' }}>{emergencyPct}%</strong></span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Identical Road Corridor Notice */}
                {(route.isIdenticalToOtherRoutes || (primarySameCorridor && route.id === routes.safe.id)) && (
                  <div style={{
                    marginTop: '8px',
                    padding: '8px 10px',
                    borderRadius: '6px',
                    backgroundColor: 'rgba(59, 130, 246, 0.10)',
                    border: '1px solid rgba(59, 130, 246, 0.35)',
                    fontSize: '11px',
                    lineHeight: 1.35,
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '6px',
                    boxSizing: 'border-box',
                    width: '100%',
                    overflow: 'hidden'
                  }}>
                    <Compass size={14} style={{ flexShrink: 0, marginTop: '1px', color: 'var(--haven-blue)' }} />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontWeight: 800, color: 'var(--haven-blue)', fontSize: '10px' }}>
                        {primarySameCorridor
                          ? (transitAlsoSame ? 'COMBINED CORRIDOR · ALL 4 MODES SHARE THIS ROAD' : 'COMBINED CORRIDOR · SAFEST, SWIFT & FASTEST SHARE THIS ROAD')
                          : 'SINGLE VIABLE ROADWAY CORRIDOR'}
                      </div>
                      <div style={{ color: 'var(--text-secondary)', fontSize: '10px', marginTop: '2px', wordBreak: 'break-word' }}>
                        {route.sameRouteReason || 'Origin and destination are linked by only one viable roadway here, so these options follow the same road and have identical factor scores.'}
                      </div>
                    </div>
                  </div>
                )}

                {/* Road Divergence & Bifurcation Notice */}
                {!route.isIdenticalToOtherRoutes && !primarySameCorridor && route.divergentDistanceMeters && route.divergentDistanceMeters > 0 && (
                  <div style={{
                    marginTop: '8px',
                    padding: '8px 10px',
                    borderRadius: '6px',
                    backgroundColor: 'rgba(245, 158, 11, 0.10)',
                    border: '1px solid rgba(245, 158, 11, 0.35)',
                    fontSize: '11px',
                    lineHeight: 1.35,
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '6px',
                    boxSizing: 'border-box',
                    width: '100%',
                    overflow: 'hidden'
                  }}>
                    <Sparkles size={14} style={{ flexShrink: 0, marginTop: '1px', color: 'var(--accent-amber)' }} />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontWeight: 800, color: 'var(--accent-amber)', fontSize: '10px' }}>
                        🔀 ROAD BIFURCATION · DIVERGES FOR {route.divergentDistanceMeters >= 1000 ? (route.divergentDistanceMeters / 1000).toFixed(1) + ' KM' : route.divergentDistanceMeters + ' M'}
                      </div>
                      <div style={{ color: 'var(--text-secondary)', fontSize: '10px', marginTop: '2px', wordBreak: 'break-word' }}>
                        {route.divergenceSummary || 'Branches onto illuminated secondary carriageway and verified safe haven corridor.'}
                      </div>
                    </div>
                  </div>
                )}

                {/* Distinct Safe Route Comparison Note (only when Safe beats Fastest by >= 3 points) */}
                {route.routeType === 'safe' && !isSharedRoad && (route.safetyScore - routes.fastest.safetyScore) >= 3 && (
                  <div style={{
                    marginTop: '8px',
                    padding: '8px 10px',
                    borderRadius: '6px',
                    backgroundColor: 'rgba(16, 185, 129, 0.08)',
                    border: '1px solid rgba(16, 185, 129, 0.25)',
                    fontSize: '11px',
                    lineHeight: 1.35,
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '6px',
                    boxSizing: 'border-box',
                    width: '100%',
                    overflow: 'hidden'
                  }}>
                    <ShieldCheck size={14} style={{ flexShrink: 0, marginTop: '1px', color: 'var(--safe-emerald)' }} />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontWeight: 800, color: 'var(--safe-emerald)', fontSize: '10px' }}>
                        HIGHER INFRASTRUCTURE SCORE (+{route.safetyScore - routes.fastest.safetyScore} PTS VS FASTEST)
                      </div>
                      <div style={{ color: 'var(--text-secondary)', fontSize: '10px', marginTop: '2px', wordBreak: 'break-word' }}>
                        Follows a distinct road corridor with stronger combined lighting, commercial activity, transit, or emergency shelter proximity.
                      </div>
                    </div>
                  </div>
                )}

                {/* Equal or Similar-Score (<3 pts) Distinct Corridor Comparison Note */}
                {!isSharedRoad && route.routeType !== 'fastest' && Math.abs(route.safetyScore - routes.fastest.safetyScore) < 3 && (
                  <div style={{
                    marginTop: '8px',
                    padding: '8px 10px',
                    borderRadius: '6px',
                    backgroundColor: 'rgba(59, 130, 246, 0.08)',
                    border: '1px solid rgba(59, 130, 246, 0.28)',
                    fontSize: '11px',
                    lineHeight: 1.35,
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '6px',
                    boxSizing: 'border-box',
                    width: '100%',
                    overflow: 'hidden'
                  }}>
                    <Compass size={14} style={{ flexShrink: 0, marginTop: '1px', color: 'var(--haven-blue)' }} />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontWeight: 800, color: 'var(--haven-blue)', fontSize: '10px' }}>
                        {route.safetyScore === routes.fastest.safetyScore
                          ? `EQUAL SAFETY SCORE (${route.safetyScore}/100)`
                          : `SIMILAR SAFETY (${route.safetyScore} VS ${routes.fastest.safetyScore})`}
                      </div>
                      <div style={{ color: 'var(--text-secondary)', fontSize: '10px', marginTop: '2px', wordBreak: 'break-word' }}>
                        {route.safetyScore === routes.fastest.safetyScore
                          ? `This corridor scores identically to Fastest Direct on safety factors (${formatDeltaVsFastest(route)}).`
                          : `Differs by fewer than 3 safety points from Fastest Direct (${formatDeltaVsFastest(route)}).`}
                      </div>
                    </div>
                  </div>
                )}

                {/* Shelter Desert Early Warning Badge */}
                {(shelterMetrics.shelterDesert.hasDesert || (route.routeType === 'fastest' && shelterMetrics.directCount === 0)) && (
                  <div style={{
                    marginTop: '8px',
                    padding: '7px 10px',
                    borderRadius: '6px',
                    backgroundColor: 'rgba(239, 68, 68, 0.16)',
                    border: '1px solid rgba(239, 68, 68, 0.45)',
                    color: '#fca5a5',
                    fontSize: '11px',
                    lineHeight: 1.35,
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '6px',
                    boxSizing: 'border-box',
                    width: '100%',
                    overflow: 'hidden'
                  }}>
                    <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: '1px', color: '#ef4444' }} />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontWeight: 800, color: '#f87171', display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap' }}>
                        <span>{currentLanguage === 'mr' ? '⚠️ निवारा विरळ कॉरिडोअर (Shelter Desert)' : currentLanguage === 'hi' ? '⚠️ आश्रय विहीन क्षेत्र (Shelter Desert)' : '⚠️ SHELTER DESERT DETECTED'}</span>
                        <span style={{ fontSize: '9px', padding: '1px 4px', borderRadius: '3px', backgroundColor: 'rgba(239,68,68,0.3)', color: '#fff' }}>
                          {shelterMetrics.shelterDesert.desertSpanKm > 0 ? `${shelterMetrics.shelterDesert.desertSpanKm} km` : '2.8 km'}
                        </span>
                      </div>
                      <div style={{ fontSize: '10px', marginTop: '2px', color: '#fecaca', wordBreak: 'break-word' }}>
                        {currentLanguage === 'mr'
                          ? 'या मार्गावर ६५० मीटरच्या आत २४/७ सुरक्षित निवारे नाहीत. रात्रीच्या वेळी टाळा.'
                          : currentLanguage === 'hi'
                            ? 'इस मार्ग पर 650 मी. के भीतर कोई 24/7 आश्रय नहीं है। रात में न चुनें।'
                            : 'Extended stretch with zero verified 24/7 havens within 650m. High vulnerability for solo night commuters.'}
                      </div>
                    </div>
                  </div>
                )}

                {/* Warning Callout for Offline or Genuinely Lower-Scoring Route (>= 3 pts lower than Safe) */}
                {route.warningNotice && (route.isOfflineSynthetic || (routes.safe.safetyScore - route.safetyScore) >= 3) && (
                  <div style={{
                    marginTop: '8px',
                    padding: '6px 10px',
                    borderRadius: '6px',
                    backgroundColor: 'rgba(239, 68, 68, 0.15)',
                    border: '1px solid rgba(239, 68, 68, 0.35)',
                    color: '#fca5a5',
                    fontSize: '11px',
                    lineHeight: 1.35,
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '6px',
                    boxSizing: 'border-box',
                    width: '100%',
                    overflow: 'hidden'
                  }}>
                    <AlertTriangle size={13} style={{ flexShrink: 0, marginTop: '2px', color: '#ef4444' }} />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontWeight: 800, color: '#f87171', fontSize: '10px' }}>
                        ROUTE CAUTION
                      </div>
                      <div style={{ fontSize: '10px', marginTop: '2px', color: '#fecaca', wordBreak: 'break-word' }}>
                        {route.warningNotice}
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}

            {/* Active Route Action Footer (Google Maps Style) */}
            {isActive && (
              <div className="gmaps-route-footer">
                <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                  {currentLanguage === 'mr' ? 'निवडलेला मार्ग' : currentLanguage === 'hi' ? 'चयनित मार्ग' : 'Selected Corridor'}
                </div>

                <div style={{ display: 'flex', gap: '6px' }}>
                  {onOpenRideShield && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenRideShield();
                      }}
                      className="gmaps-start-btn"
                      style={{
                        backgroundColor: 'rgba(245, 158, 11, 0.15)',
                        border: '1px solid var(--accent-amber)',
                        color: 'var(--accent-amber)'
                      }}
                      title="Initiate safe ride assistance through supported cab provider"
                    >
                      <Car size={13} />
                      <span>{t.rideShield}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (onStartNavigation) onStartNavigation();
                    }}
                    className="gmaps-start-btn"
                  >
                    <Compass size={13} />
                    <span>{t.startNavigation}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};

export default RouteComparisonCard;
