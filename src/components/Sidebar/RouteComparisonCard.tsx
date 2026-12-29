import React, { useEffect, useMemo, useState } from 'react';
import { safetyText } from '../../i18n/safetyText';
import { RouteOption, AppLanguage, CandidatePoolSummary } from '../../types/routing';
import { getTranslation } from '../../services/localizationService';
import { ShieldCheck, AlertTriangle, Building, Compass, Shield, Store, Sparkles, Car, Clock, Scale } from 'lucide-react';
import { analyzeRouteShelters } from '../../services/corridorShelterEngine';
import { getKnownSafeHavensSync } from '../../services/liveShelterService';
import { MapplsStatusResponse } from '../../services/mapplsRoutingService';
import { isSameCorridor, disambiguateRouteLabel } from '../../engine/routing/routeHelpers';
import { checkRouteNoWalkWays, hasHardNoWalkBan, type WalkCheckResult } from '../../services/walkCheckService';
import {
  computeCorridorSupportScore,
  getComparableRouteScore,
  getRouteRankPalette,
} from '../../engine/routing/corridorSupportScore';
import { FEATURES } from '../../config/features';
import { ErrorBoundary } from '../Common/ErrorBoundary';
import { EvidenceCard } from './EvidenceCard';

interface Props {
  routes: {
    fastest: RouteOption;
    safe: RouteOption;
    balanced: RouteOption;
    alternatives?: RouteOption[];
    candidateSummary?: CandidatePoolSummary;
    safeUnavailableReason?: string;
    helpDataAvailable?: boolean;
    moreHelpNearbyRouteId?: string;
    helpDataSource?: string;
    helpDataDate?: string;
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
  const rawRouteList = [
    ...(routes.safe.noSafetySelection ? [] : [routes.safe]),
    routes.balanced,
    routes.fastest,
    ...(routes.alternatives || [])
  ].filter(Boolean);

  // Deduplicate routes that share the same physical road so identical choices show once with the true reason
  const displayCards: Array<{ primary: RouteOption; mergedRoutes: RouteOption[] }> = [];
  for (const r of rawRouteList) {
    const match = displayCards.find(c =>
      c.primary.coordinates.length > 1 &&
      r.coordinates.length > 1 &&
      isSameCorridor(c.primary.coordinates, r.coordinates)
    );
    if (match) {
      match.mergedRoutes.push(r);
    } else if (displayCards.length < 3) {
      displayCards.push({ primary: r, mergedRoutes: [r] });
    }
  }
  const routeList = displayCards.map(c => c.primary);

  // Pre-calculate real-time corridor shelter metrics keyed by route id so alternative cards also resolve
  const shelterMetricsMap: Record<string, ReturnType<typeof analyzeRouteShelters>> = useMemo(() => {
    const originCoords = routes.safe.coordinates[0];
    const candidateHavens = getKnownSafeHavensSync(originCoords);
    const out: Record<string, ReturnType<typeof analyzeRouteShelters>> = {};
    for (const r of rawRouteList) {
      out[r.id] = analyzeRouteShelters(r.coordinates, candidateHavens);
    }
    return out;
  }, [rawRouteList]);

  // Pan-India OSM `no_walk_ways` exact-geometry check for the active displayed walking card (C2 / Phase 1).
  const activeCardMatch = displayCards.find(c => c.mergedRoutes.some(m => m.id === activeRouteId));
  const activeDisplayedRoute = (activeCardMatch ?? displayCards[0])?.primary;
  const activeWalkRoute =
    activeDisplayedRoute &&
    activeDisplayedRoute.travelProfile === 'pedestrian' &&
    !activeDisplayedRoute.isOfflineSynthetic
      ? activeDisplayedRoute
      : undefined;
  const [walkCheckById, setWalkCheckById] = useState<Record<string, WalkCheckResult>>({});
  useEffect(() => {
    if (!activeWalkRoute || activeWalkRoute.coordinates.length < 2) return;
    if (walkCheckById[activeWalkRoute.id]) return;
    const ctrl = new AbortController();
    checkRouteNoWalkWays(activeWalkRoute.coordinates, ctrl.signal).then(res => {
      if (res && !ctrl.signal.aborted) {
        setWalkCheckById(prev => ({ ...prev, [activeWalkRoute.id]: res }));
      }
    });
    return () => ctrl.abort();
  }, [activeWalkRoute?.id, activeWalkRoute?.coordinates]);

  const getScoreColor = (score: number) => {
    if (score >= 75) return 'var(--safe-emerald)';
    if (score >= 50) return 'var(--accent-amber)';
    return 'var(--danger-crimson)';
  };

  const pick = (en: string, hi: string, mr: string) => (currentLanguage === 'mr' ? mr : currentLanguage === 'hi' ? hi : en);

  // Badges describe how each route was CHOSEN, never unmeasured road conditions.
  const getRouteBadge = (type: RouteOption['routeType']) => {
    switch (type) {
      case 'safe':
        return {
          icon: <ShieldCheck size={13} color="var(--safe-emerald)" />,
          label: `${t.safeRoute} · ${pick('Safety-weighted', 'सुरक्षा-आधारित', 'सुरक्षा-आधारित')}`,
          className: 'gmaps-badge-safe'
        };
      case 'fastest':
        return {
          icon: <Clock size={13} color="var(--text-secondary)" />,
          label: `${t.fastestRoute} · ${pick('Shortest time', 'सबसे कम समय', 'सर्वात कमी वेळ')}`,
          className: 'gmaps-badge-balanced'
        };
      case 'balanced':
        return {
          icon: <Scale size={13} color="var(--haven-blue)" />,
          label: `${t.balancedRoute} · ${pick('Time & safety balance', 'समय व सुरक्षा संतुलन', 'वेळ व सुरक्षा संतुलन')}`,
          className: 'gmaps-badge-balanced'
        };
      case 'alternative':
      default:
        return {
          icon: <Compass size={13} color="var(--text-secondary)" />,
          label: pick('Alternative Road · Compare options', 'वैकल्पिक मार्ग · विकल्प तुलना', 'पर्यायी मार्ग · तुलना करा'),
          className: 'gmaps-badge-balanced'
        };
    }
  };

  // Only flag the fastest route when both routes have real scores and fastest is materially lower.
  const safeScoreGap = (
    !routes.safe.isOfflineSynthetic &&
    !routes.fastest.isOfflineSynthetic &&
    routes.safe.hasSafetyScore !== false &&
    routes.fastest.hasSafetyScore !== false &&
    !routes.safe.noSafetySelection
  )
    ? routes.safe.safetyScore - routes.fastest.safetyScore
    : 0;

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

    return '';
  };

  const hasOfflineSynthetic = routeList.some(r => r.isOfflineSynthetic || r.engineSource === 'offline_fallback');
  const anyRouteUsedMappls = routeList.some(r => r.engineSource === 'mappls');
  const usedCityMap = routeList.length > 0 && routeList.every(r => r.engineSource === 'lantern_city_graph');
  const showProviderUnavailableNote = Boolean(!usedCityMap && !anyRouteUsedMappls && mapplsStatus && !mapplsStatus.available);
  // Count only havens with real coordinates: name-only results cannot be mapped or used in scoring.
  const originHavensCount = useMemo(() => {
    const originCoords = routes.safe.coordinates[0];
    if (!originCoords) return 0;
    return getKnownSafeHavensSync(originCoords).filter(h =>
      Array.isArray(h.coordinates) && h.coordinates.length === 2 &&
      Number.isFinite(h.coordinates[0]) && Number.isFinite(h.coordinates[1])
    ).length;
  }, [routes.safe.coordinates]);

  const outsidePuneCoverage = useMemo(() => {
    const pt = routes.safe.coordinates[0];
    if (!pt) return false;
    const [lat, lon] = pt;
    return lat < 18.43 || lat > 18.70 || lon < 73.70 || lon > 73.96;
  }, [routes.safe.coordinates]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      {/* Honest Per-City Data Coverage Indicator */}
      {(originHavensCount < 3 || outsidePuneCoverage) && (
        <div
          data-testid="limited-data-notice"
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
          <strong>Limited data here:</strong>{' '}
          {outsidePuneCoverage
            ? 'This area is outside Lantern’s preloaded Pune/PCMC OpenStreetMap extract. '
            : ''}
          Only {originHavensCount} safe haven(s) with a known location are indexed near this route. In an emergency, dial 112.
        </div>
      )}
      {/* Inline advisory: what the scores are and are not */}
      <div
        data-testid="route-score-advisory"
        style={{ fontSize: '10px', lineHeight: 1.35, color: 'var(--text-muted)', padding: '0 2px' }}
      >
        {pick(
          'Safety scores are estimates from open map data (road type, limited city lighting data, indexed havens and reports). They are not verified on-the-ground conditions. Stay alert; in an emergency dial 112.',
          'सुरक्षा स्कोर खुले मानचित्र डेटा (सड़क प्रकार, सीमित रोशनी डेटा, दर्ज आश्रय व रिपोर्ट) पर आधारित अनुमान हैं, ज़मीनी सत्यापन नहीं। सतर्क रहें; आपात स्थिति में 112 डायल करें।',
          'सुरक्षा गुण हे खुल्या नकाशा माहितीवर (रस्ता प्रकार, मर्यादित प्रकाश माहिती, नोंदलेले निवारे व अहवाल) आधारित अंदाज आहेत, प्रत्यक्ष पडताळणी नाही. सतर्क रहा; आपत्कालीन स्थितीत 112 डायल करा.'
        )}
      </div>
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
      {usedCityMap ? (
        <div
          data-testid="city-map-note"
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
          <span>{safetyText().cityMapNote}</span>
          <span style={{ fontSize: '9px', color: 'var(--safe-emerald)', fontWeight: 800, whiteSpace: 'nowrap' }}>© OpenStreetMap</span>
        </div>
      ) : showProviderUnavailableNote ? (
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

      {routes.safe.noSafetySelection && (routes.safeUnavailableReason || routes.safe.scoreUnavailableReason) && (
        <div
          data-testid="no-safest-reason"
          style={{
            padding: '8px 10px',
            borderRadius: '8px',
            backgroundColor: 'rgba(245, 158, 11, 0.12)',
            border: '1px solid rgba(245, 158, 11, 0.4)',
            color: '#fde68a',
            fontSize: '11px',
            lineHeight: 1.4
          }}
        >
          <strong>No Safest route selected:</strong> {routes.safeUnavailableReason || routes.safe.scoreUnavailableReason}
          {routes.helpDataAvailable === false && (
            <div data-testid="help-data-missing-note" style={{ marginTop: '3px', color: 'var(--text-secondary)', fontSize: '10px' }}>
              Open-place and emergency-help data is also unavailable for these routes — compare raw time and distance only.
            </div>
          )}
        </div>
      )}

      {routes.candidateSummary && (
        <div
          data-testid="candidate-audit-summary"
          style={{
            padding: '7px 10px',
            borderRadius: '8px',
            backgroundColor: 'rgba(15, 23, 42, 0.55)',
            border: '1px solid rgba(255, 255, 255, 0.08)',
            color: 'var(--text-secondary)',
            fontSize: '10.5px',
            lineHeight: 1.4
          }}
        >
          <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
            {routes.candidateSummary.totalFound} candidate{routes.candidateSummary.totalFound === 1 ? '' : 's'} found · {routes.candidateSummary.distinctCorridors} permitted road{routes.candidateSummary.distinctCorridors === 1 ? '' : 's'}
          </div>
          {routes.candidateSummary.distinctCorridors <= 1 && (
            <div style={{ color: '#fde68a', marginTop: '2px' }}>
              {routes.fastest.sameRouteReason || 'Only 1 permitted road corridor exists between these points from available routing providers.'}
            </div>
          )}
          {routes.candidateSummary.rejected.length > 0 && (
            <ul style={{ margin: '4px 0 0', padding: '0 0 0 15px', fontSize: '10px', color: 'var(--text-muted)' }}>
              {routes.candidateSummary.rejected.map((rej, idx) => (
                <li key={idx}>
                  {rej.source.toUpperCase()} ({rej.durationMinutes} min, {(rej.distanceMeters / 1000).toFixed(1)} km): {rej.reason}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {(() => {
        // Sort displayed route cards in descending score order (highest support first, fastest tie-break)
        const rankedEntries = displayCards
          .map(entry => {
            const route = entry.primary;
            const hasScore = !route.isOfflineSynthetic && route.hasSafetyScore !== false;
            const support = !hasScore ? computeCorridorSupportScore(route, walkCheckById[route.id]) : null;
            const comparableScore = getComparableRouteScore(route, walkCheckById[route.id]);
            return { ...entry, hasScore, support, comparableScore };
          })
          .sort((a, b) => {
            const sa = a.comparableScore ?? -1;
            const sb = b.comparableScore ?? -1;
            if (sb !== sa) return sb - sa;
            return a.primary.durationMinutes - b.primary.durationMinutes;
          });
        const allComparableScores = rankedEntries.map(e => e.comparableScore);
        const takenViaNames = new Set<string>();
        const firstManeuvers = rankedEntries[0]?.primary.maneuvers;
        return rankedEntries.map(({ primary: route, mergedRoutes, hasScore, support, comparableScore }, cardIndex) => {
        const anyMatchedActive = rankedEntries.some(c => c.mergedRoutes.some(m => m.id === activeRouteId));
        const isActive = anyMatchedActive ? mergedRoutes.some(m => m.id === activeRouteId) : cardIndex === 0;
        const rankPalette = getRouteRankPalette(comparableScore, allComparableScores);
        const ringValue = hasScore ? route.safetyScore : support ? support.score : null;
        const ringColor = rankPalette.tier !== 'neutral'
          ? rankPalette.color
          : hasScore
            ? getScoreColor(route.safetyScore)
            : support
              ? '#38bdf8'
              : 'var(--text-muted)';
        const badge = getRouteBadge(route.routeType);
        const mergedRoleBadges = mergedRoutes.length > 1
          ? mergedRoutes.map(m => getRouteBadge(m.routeType))
          : [badge];
        const rawViaName = getViaName(route);
        const viaName = rawViaName
          ? disambiguateRouteLabel(rawViaName, route.maneuvers, takenViaNames, firstManeuvers)
          : '';
        if (viaName) takenViaNames.add(viaName.trim().toLowerCase());
        const shelterMetrics = shelterMetricsMap[route.id] || shelterMetricsMap[route.routeType];

        // Circular gauge parameters
        const radius = 18;
        const circumference = 2 * Math.PI * radius;
        const strokeDashoffset = ringValue !== null ? circumference - (ringValue / 100) * circumference : circumference;

        // Dynamic safety dimensions for Danger Graph
        const lightingPct = Math.round(route.factors.lighting * 100);
        const activityPct = Math.round(route.factors.activity * 100);
        const emergencyPct = Math.round(route.factors.emergency * 100);
        const riskEstimate = 100 - route.safetyScore;

        return (
          <article
            key={route.id}
            data-testid={`route-card-${route.id}`}
            data-engine-source={route.engineSource || 'osrm'}
            data-rank-tier={rankPalette.tier}
            onClick={() => onSelectRoute(route.id)}
            className={`gmaps-route-card ${isActive ? 'active' : ''}`}
            style={
              rankPalette.tier !== 'neutral'
                ? {
                    borderColor: isActive ? rankPalette.color : rankPalette.borderColor,
                    boxShadow: isActive ? `0 0 0 1px ${rankPalette.color}, 0 8px 24px ${rankPalette.glowColor}` : undefined,
                  }
                : undefined
            }
            aria-label={`${mergedRoleBadges.map(b => b.label).join(' / ') || route.name}: ${route.durationMinutes} ${t.minutes}, ${(route.distanceMeters / 1000).toFixed(1)} km, ${hasScore ? `safety score ${route.safetyScore} out of 100` : 'safety unknown'}`}
          >
            {/* Top Row: Real accessible select button (keeps aria-pressed without nesting buttons inside role=button) */}
            <button
              type="button"
              aria-pressed={isActive}
              onClick={(e) => {
                e.stopPropagation();
                onSelectRoute(route.id);
              }}
              className="gmaps-route-main-row"
              style={{ width: '100%', background: 'transparent', border: 'none', padding: 0, textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', color: 'inherit' }}
            >
              <div>
                <div style={{ display: 'flex', alignItems: 'baseline', flexWrap: 'wrap', gap: '4px' }}>
                  <span
                    className={`gmaps-route-time ${route.routeType === 'safe' ? 'time-safe' : route.routeType === 'fastest' ? 'time-fastest' : 'time-balanced'}`}
                    style={rankPalette.tier !== 'neutral' ? { color: rankPalette.color } : undefined}
                  >
                    {route.durationMinutes} {t.minutes}
                  </span>
                  <span className="gmaps-route-dist mono-num">
                    {(route.distanceMeters / 1000).toFixed(1)} km
                  </span>
                  {rankPalette.badgeText && (
                    <span
                      data-testid={`rank-tier-pill-${route.id}`}
                      style={{
                        fontSize: '9px',
                        fontWeight: 800,
                        padding: '1px 6px',
                        borderRadius: '999px',
                        color: rankPalette.color,
                        backgroundColor: rankPalette.bgTint,
                        border: `1px solid ${rankPalette.borderColor}`,
                        whiteSpace: 'nowrap',
                        alignSelf: 'center',
                      }}
                    >
                      {rankPalette.badgeText}
                    </span>
                  )}
                </div>

                {viaName && (
                  <div className="gmaps-route-via">
                    {viaName}
                  </div>
                )}
              </div>

              {/* Radial Circular Safety / Mapped Support Ring */}
              <div
                className="score-radial-wrapper"
                data-testid={`score-ring-${route.id}`}
                title={
                  hasScore
                    ? `Estimated safety score: ${route.safetyScore}/100`
                    : support
                      ? `Mapped support score: ${support.score}/100 (NOT a safety guarantee — emergency ${support.emergencyPct}%, main road ${support.mainRoadPct}%, open places ${support.openPct}%, lit ${support.litPct ?? 0}% mapped${support.penaltyPts > 0 ? `, -${support.penaltyPts} penalty` : ''})`
                      : (route.scoreUnavailableReason || 'No score: offline straight-line estimate')
                }
                style={{ width: '48px', height: '48px', minWidth: '48px', position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
              >
                <svg
                  className="score-radial-svg"
                  viewBox="0 0 44 44"
                  width="48"
                  height="48"
                  style={{ width: '48px', height: '48px', transform: 'rotate(-90deg)', display: 'block' }}
                >
                  <circle
                    className="score-radial-bg"
                    cx="22"
                    cy="22"
                    r={radius}
                    style={{
                      fill: 'none',
                      stroke: rankPalette.tier !== 'neutral' ? rankPalette.bgTint : !hasScore && support ? 'rgba(56, 189, 248, 0.25)' : 'rgba(255, 255, 255, 0.12)',
                      strokeWidth: 3.5,
                      strokeDasharray: !hasScore && support ? '3 2' : undefined,
                    }}
                  />
                  <circle
                    className="score-radial-progress"
                    cx="22"
                    cy="22"
                    r={radius}
                    stroke={ringColor}
                    strokeDasharray={circumference}
                    strokeDashoffset={strokeDashoffset}
                    style={{ fill: 'none', strokeWidth: 3.5, strokeLinecap: 'round', transition: 'stroke-dashoffset 0.6s ease' }}
                  />
                </svg>
                <div
                  className="score-radial-text"
                  style={{
                    position: 'absolute',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    lineHeight: 1,
                    color: ringColor,
                    fontFamily: 'monospace',
                  }}
                >
                  <span style={{ fontSize: '12px', fontWeight: 800 }}>
                    {ringValue !== null ? ringValue : '—'}
                  </span>
                  {!hasScore && support && (
                    <span
                      style={{
                        fontSize: '7px',
                        fontWeight: 700,
                        letterSpacing: '0.04em',
                        color: 'rgba(186, 230, 253, 0.9)',
                        marginTop: '1px',
                      }}
                    >
                      SUP
                    </span>
                  )}
                </div>
              </div>
            </button>

            {/* Condition Badge Pill(s) */}
            <div style={{ marginBottom: '8px', display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
              {mergedRoleBadges.map((b, idx) => (
                <span key={idx} className={`gmaps-badge-pill ${b.className}`}>
                  {b.icon}
                  <span>{b.label}</span>
                </span>
              ))}

              {!hasScore && (
                <span
                  data-testid={`safety-unknown-badge-${route.id}`}
                  style={{
                    fontSize: '9px',
                    fontWeight: 800,
                    padding: '2px 6px',
                    borderRadius: '4px',
                    backgroundColor: 'rgba(245, 158, 11, 0.14)',
                    color: '#fde68a',
                    border: '1px solid rgba(245, 158, 11, 0.38)',
                    whiteSpace: 'nowrap'
                  }}
                >
                  {route.isOfflineSynthetic ? 'Offline (no safety rating)' : 'Safety unknown'}
                </span>
              )}

              {!hasScore && route.isMoreHelpNearby && route.helpNearbySummary && (
                <span
                  data-testid="more-help-nearby-badge"
                  style={{
                    fontSize: '9px',
                    fontWeight: 700,
                    padding: '2px 6px',
                    borderRadius: '4px',
                    backgroundColor: 'rgba(148, 163, 184, 0.16)',
                    color: '#e2e8f0',
                    border: '1px solid rgba(245, 158, 11, 0.45)',
                    whiteSpace: 'normal',
                    lineHeight: 1.3
                  }}
                  title="Ranked only by nearby open places, police stations, and hospitals — NOT a safety or lighting rating."
                >
                  {pick(
                    `More help nearby · Not a safety rating (open ${route.helpNearbySummary.openPlacePct}%, police/hosp ${route.helpNearbySummary.emergencyPct}%, ${route.helpNearbySummary.source}${route.helpNearbySummary.dataDate ? ` · ${route.helpNearbySummary.dataDate}` : ''})`,
                    `पास में अधिक सहायता · सुरक्षा रेटिंग नहीं (खुली जगहें ${route.helpNearbySummary.openPlacePct}%, पुलिस/अस्पताल ${route.helpNearbySummary.emergencyPct}%, ${route.helpNearbySummary.source}${route.helpNearbySummary.dataDate ? ` · ${route.helpNearbySummary.dataDate}` : ''})`,
                    `जवळ अधिक मदत · सुरक्षा गुणांकन नाही (खुली ठिकाणे ${route.helpNearbySummary.openPlacePct}%, पोलीस/रुग्णालय ${route.helpNearbySummary.emergencyPct}%, ${route.helpNearbySummary.source}${route.helpNearbySummary.dataDate ? ` · ${route.helpNearbySummary.dataDate}` : ''})`
                  )}
                </span>
              )}

              {route.routeType === 'fastest' &&
                hasScore &&
                !routes.safe.isOfflineSynthetic &&
                routes.safe.hasSafetyScore !== false &&
                !routes.safe.noSafetySelection &&
                !route.isIdenticalToOtherRoutes &&
                Math.abs(routes.safe.safetyScore - route.safetyScore) < 3 && (
                  <span
                    data-testid="similar-safety-pill"
                    style={{
                      fontSize: '9px',
                      fontWeight: 700,
                      padding: '2px 6px',
                      borderRadius: '4px',
                      backgroundColor: 'rgba(59, 130, 246, 0.14)',
                      color: '#93c5fd',
                      border: '1px solid rgba(59, 130, 246, 0.35)',
                      whiteSpace: 'nowrap'
                    }}
                    title="Within 3 safety points of the safety-weighted route — treat as similar estimated safety."
                  >
                    {pick(
                      routes.safe.safetyScore === route.safetyScore
                        ? `Equal safety (${route.safetyScore}/100)`
                        : `Similar safety (${route.safetyScore} vs ${routes.safe.safetyScore})`,
                      routes.safe.safetyScore === route.safetyScore
                        ? `समान सुरक्षा (${route.safetyScore}/100)`
                        : `लगभग समान सुरक्षा (${route.safetyScore} बनाम ${routes.safe.safetyScore})`,
                      routes.safe.safetyScore === route.safetyScore
                        ? `समान सुरक्षा (${route.safetyScore}/100)`
                        : `सारखीच सुरक्षा (${route.safetyScore} विरुद्ध ${routes.safe.safetyScore})`
                    )}
                  </span>
                )}

              {route.routeType === 'fastest' && safeScoreGap >= 10 && (
                <span
                  data-testid="fastest-score-gap-pill"
                  style={{
                    fontSize: '9px',
                    fontWeight: 800,
                    padding: '2px 6px',
                    borderRadius: '4px',
                    backgroundColor: 'rgba(239, 68, 68, 0.12)',
                    color: '#ef4444',
                    border: '1px solid rgba(239, 68, 68, 0.25)',
                    whiteSpace: 'nowrap'
                  }}
                  title="Difference between this route's estimated safety score and the safety-weighted route's"
                >
                  {pick(`Safety estimate ${safeScoreGap} pts below Safe route`, `सुरक्षा अनुमान सुरक्षित मार्ग से ${safeScoreGap} अंक कम`, `सुरक्षा अंदाज सुरक्षित मार्गापेक्षा ${safeScoreGap} गुण कमी`)}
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
                        : route.engineSource === 'lantern_city_graph'
                          ? '🌙 Lantern night map (OpenStreetMap)'
                          : route.engineSource === 'valhalla'
                            ? '🚶 Valhalla Walk (use_lit preference; lighting unverified)'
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

            {/* Compact 1-line coverage & mapped support summary (full source metadata lives in EvidenceCard) */}
            <div
              data-testid={`route-coverage-${route.id}`}
              title={`${route.scoreUnavailableReason ? `${route.scoreUnavailableReason} · ` : ''}Source: ${route.dataSourceLabel || (route.engineSource === 'lantern_city_graph' ? 'Lantern night map (OpenStreetMap)' : 'OpenStreetMap Overpass')}`}
              style={{
                fontSize: '10px',
                color: hasScore ? 'var(--text-muted)' : '#bae6fd',
                marginBottom: '6px',
                display: 'flex',
                flexWrap: 'wrap',
                gap: '6px',
                alignItems: 'center',
                lineHeight: 1.35,
              }}
            >
              {!hasScore && (
                <span style={{ fontWeight: 700, color: '#fde68a' }}>
                  {route.scoreUnavailableReason?.includes('Not enough data to rate')
                    ? 'Not enough data to rate'
                    : (route.scoreUnavailableReason || 'Not enough data to rate')}
                </span>
              )}
              <span style={{ color: 'var(--text-muted)' }}>
                {typeof route.litCoveragePct === 'number'
                  ? `Lit ${route.litCoveragePct}% mapped`
                  : 'Lit unknown'}
              </span>
              {!hasScore && support && (
                <span
                  data-testid={`support-score-label-${route.id}`}
                  style={{ fontWeight: 700, color: rankPalette.tier !== 'neutral' ? rankPalette.color : '#7dd3fc' }}
                >
                  {support.label} · Not a safety guarantee
                </span>
              )}
              {hasScore && (
                <span style={{ color: 'var(--text-muted)' }}>
                  · {route.dataSourceLabel || (route.engineSource === 'lantern_city_graph' ? 'Lantern night map (OSM)' : 'OpenStreetMap')}
                </span>
              )}
            </div>

            {route.travelProfile === 'pedestrian' &&
              route.pedestrianAudit?.status !== 'verified' &&
              /flyover|expressway|highway\s*ramp/i.test(
                [
                  route.name,
                  route.tagline,
                  ...(route.maneuvers || []).map(m => `${m.roadName || ''} ${m.instruction || ''}`),
                ].join(' ')
              ) && (
                <div
                  data-testid={`flyover-caution-pill-${route.id}`}
                  role="note"
                  style={{
                    marginBottom: '6px',
                    padding: '6px 8px',
                    borderRadius: '6px',
                    backgroundColor: 'rgba(245, 158, 11, 0.14)',
                    border: '1px solid rgba(245, 158, 11, 0.45)',
                    color: '#fde68a',
                    fontSize: '10px',
                    fontWeight: 700,
                    lineHeight: 1.35,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <AlertTriangle size={12} aria-hidden="true" />
                  <span>Includes flyover/bridge — verify footpath before walking</span>
                </div>
              )}

            {route.travelProfile === 'pedestrian' && isActive && walkCheckById[route.id] && (() => {
              const wc = walkCheckById[route.id];
              const flagged = wc.flaggedLengthM > 0;
              const hardBan = flagged && hasHardNoWalkBan(wc.reasonsM);
              const reasonText = Object.entries(wc.reasonsM)
                .map(([k, m]) => `${k} (${m} m)`)
                .join(', ');
              return (
                <div
                  data-testid={`no-walk-check-${route.id}`}
                  role="note"
                  title={flagged ? `${reasonText} (${wc.flaggedPct}% of checked length)` : `Checked ${wc.checkedLengthM} m; unmapped gates are not detected.`}
                  style={{
                    marginBottom: '6px',
                    padding: '4px 8px',
                    borderRadius: '6px',
                    backgroundColor: hardBan
                      ? 'rgba(239, 68, 68, 0.14)'
                      : flagged
                        ? 'rgba(245, 158, 11, 0.10)'
                        : 'rgba(16, 185, 129, 0.08)',
                    border: hardBan
                      ? '1px solid rgba(239, 68, 68, 0.45)'
                      : flagged
                        ? '1px solid rgba(245, 158, 11, 0.35)'
                        : '1px solid rgba(16, 185, 129, 0.25)',
                    color: hardBan ? '#fecaca' : flagged ? '#fde68a' : '#a7f3d0',
                    fontSize: '10px',
                    lineHeight: 1.3,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {flagged ? (
                    <>
                      <strong>{hardBan ? 'No-walk:' : 'Gate/private:'}</strong>{' '}
                      {wc.flaggedLengthM} m — verify on ground
                    </>
                  ) : (
                    <>No-walk check: 0 m flagged (unmapped gates not detected)</>
                  )}
                </div>
              );
            })()}

            {FEATURES.evidenceCard && isActive && !route.isOfflineSynthetic && (
              <ErrorBoundary fallback={null}>
                <EvidenceCard route={route} walkCheck={walkCheckById[route.id]} />
              </ErrorBoundary>
            )}

            {route.travelProfile === 'pedestrian' && route.pedestrianAudit && route.pedestrianAudit.warnings.length > 0 && (
              <div
                data-testid={`pedestrian-warning-${route.id}`}
                style={{
                  marginBottom: '6px',
                  padding: '6px 8px',
                  borderRadius: '6px',
                  backgroundColor: route.pedestrianAudit.unverifiedBridgeSamples > 0
                    ? 'rgba(239, 68, 68, 0.14)'
                    : 'rgba(245, 158, 11, 0.12)',
                  border: route.pedestrianAudit.unverifiedBridgeSamples > 0
                    ? '1px solid rgba(239, 68, 68, 0.4)'
                    : '1px solid rgba(245, 158, 11, 0.35)',
                  color: route.pedestrianAudit.unverifiedBridgeSamples > 0 ? '#fecaca' : '#fde68a',
                  fontSize: '10px',
                  lineHeight: 1.35,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '3px',
                }}
              >
                {route.pedestrianAudit.warnings.map((w, wi) => (
                  <div key={wi}>⚠️ {w}</div>
                ))}
              </div>
            )}

            {/* Real-time Dynamic Safety Attributes & Shelter Corridor Meters (Expanded when Active) */}
            {isActive && (
              <>
                {!hasScore && !route.isOfflineSynthetic && (
                  <div
                    data-testid={`known-factors-${route.id}`}
                    style={{
                      marginTop: '6px',
                      padding: '8px 10px',
                      backgroundColor: 'rgba(15, 23, 42, 0.45)',
                      border: '1px solid rgba(255, 255, 255, 0.08)',
                      borderRadius: '6px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '5px',
                      fontSize: '10px',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
                      {route.osmContextAvailable !== false
                        ? 'Known route factors (overall safety unknown):'
                        : 'Known route factors (OpenStreetMap context unavailable):'}
                    </div>
                    <div>
                      Street lighting: <strong style={{ color: '#fde68a' }}>Unknown ({typeof route.litCoveragePct === 'number' ? `${route.litCoveragePct}%` : '0%'} lit-tagged)</strong>
                    </div>
                    {route.osmContextAvailable !== false && (
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px' }}>
                        <div>Main roads: <strong style={{ color: 'var(--text-primary)' }}>{Math.round(route.factors.transit * 100)}%</strong></div>
                        <div>Police / hospital &lt;=500 m: <strong style={{ color: 'var(--text-primary)' }}>{emergencyPct}%</strong></div>
                        <div>Open places nearby: <strong style={{ color: 'var(--text-primary)' }}>{activityPct}%</strong></div>
                        <div>Indexed shelters: <strong style={{ color: 'var(--text-primary)' }}>{shelterMetrics.directCount} on / {shelterMetrics.extendedCount} near</strong></div>
                      </div>
                    )}
                    {route.osmContextAvailable === false && (
                      <div>
                        Indexed shelters: <strong style={{ color: 'var(--text-primary)' }}>{shelterMetrics.directCount} on-corridor ({shelterMetrics.extendedCount} nearby)</strong>
                      </div>
                    )}
                  </div>
                )}

                {hasScore && (
                <div className="factor-progress-container" style={{ marginTop: '6px', paddingTop: '6px' }}>
                  {/* Illumination Meter */}
                  <div className="factor-row">
                    <span style={{ color: 'var(--text-secondary)' }}>{t.illumination} {pick('(est.)', '(अनुमान)', '(अंदाज)')}</span>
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
                  <button
                    type="button"
                    className="factor-row"
                    style={{ width: '100%', background: 'transparent', border: 'none', padding: 0, cursor: 'pointer', transition: 'all 0.15s ease', textAlign: 'left' }}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (onOpenShelters) onOpenShelters();
                    }}
                    title="Click to view mapped shelters along this corridor"
                  >
                    <span style={{ color: 'var(--text-secondary)' }}>{t.shelters}</span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '5px', color: 'var(--haven-blue)', fontWeight: 700, fontSize: '11px' }}>
                      <Building size={12} />
                      <span>
                        {shelterMetrics.directCount > 0
                          ? `${shelterMetrics.directCount} On-Corridor (${shelterMetrics.extendedCount} nearby)`
                          : shelterMetrics.extendedCount > 0
                            ? `${shelterMetrics.extendedCount} within 1.2km`
                            : pick('None indexed on route', 'मार्ग पर कोई दर्ज नहीं', 'मार्गावर नोंद नाही')}
                      </span>
                      <span style={{ fontSize: '9px', opacity: 0.8 }}>↗</span>
                    </div>
                  </button>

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
                        {pick('Safety factor estimate', 'सुरक्षा कारक अनुमान', 'सुरक्षा घटक अंदाज')}
                      </span>
                      <span className="mono-num" style={{ color: riskEstimate > 40 ? 'var(--danger-crimson)' : 'var(--safe-emerald)', fontWeight: 800 }}>
                        {hasScore ? `${riskEstimate}%` : '—'} {pick('risk estimate', 'जोखिम अनुमान', 'धोका अंदाज')}
                      </span>
                    </div>

                    {/* Segmented Horizon Density Strip */}
                    <div style={{ height: '5px', borderRadius: '3px', display: 'flex', overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.1)' }}>
                      <div style={{ width: `${lightingPct}%`, backgroundColor: 'var(--safe-emerald)' }} title={`Illumination: ${lightingPct}%`} />
                      <div style={{ width: `${activityPct}%`, backgroundColor: 'var(--haven-blue)' }} title={`Frontage Activity: ${activityPct}%`} />
                      <div style={{ width: `${riskEstimate}%`, backgroundColor: 'var(--danger-crimson)' }} title={`Risk estimate: ${riskEstimate}%`} />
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
                )}

                {/* Identical Road Corridor Notice */}
                {route.isIdenticalToOtherRoutes && !(routes.alternatives && routes.alternatives.length > 0) && (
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
                        {pick('SAME ROAD PATH AS FASTEST', 'सबसे तेज़ मार्ग जैसा ही रास्ता', 'सर्वात जलद मार्गासारखाच रस्ता')}
                      </div>
                      <div style={{ color: 'var(--text-secondary)', fontSize: '10px', marginTop: '2px', wordBreak: 'break-word' }}>
                        {route.sameRouteReason || 'The routing provider returned only one practical road path, so Safe and Fastest follow the same roads.'}
                      </div>
                    </div>
                  </div>
                )}

                {/* Road Divergence & Bifurcation Notice */}
                {!route.isIdenticalToOtherRoutes && route.divergentDistanceMeters && route.divergentDistanceMeters > 0 && (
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
                        🔀 {pick('DIFFERENT ROAD FOR', 'अलग रास्ता:', 'वेगळा रस्ता:')} {route.divergentDistanceMeters >= 1000 ? (route.divergentDistanceMeters / 1000).toFixed(1) + ' KM' : route.divergentDistanceMeters + ' M'}
                      </div>
                      <div style={{ color: 'var(--text-secondary)', fontSize: '10px', marginTop: '2px', wordBreak: 'break-word' }}>
                        {route.divergenceSummary || 'Takes a different road for part of the trip.'}
                      </div>
                    </div>
                  </div>
                )}

                {/* Compact gap pill (data-derived; may reflect missing data, not danger) */}
                {shelterMetrics.shelterDesert.hasDesert && (
                  <div
                    role="note"
                    title="No indexed police station, hospital or shelter within 650 m along this stretch. Haven data may be incomplete here."
                    style={{
                      marginTop: '6px',
                      padding: '4px 8px',
                      borderRadius: '6px',
                      backgroundColor: 'rgba(245, 158, 11, 0.10)',
                      border: '1px solid rgba(245, 158, 11, 0.35)',
                      color: '#fde68a',
                      fontSize: '10px',
                      lineHeight: 1.3,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      maxWidth: '100%',
                    }}
                  >
                    <AlertTriangle size={12} style={{ flexShrink: 0, color: 'var(--accent-amber)' }} aria-hidden="true" />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {pick(
                        `No haven gap: ${shelterMetrics.shelterDesert.desertSpanKm} km · data may be incomplete`,
                        `आश्रय अंतर: ${shelterMetrics.shelterDesert.desertSpanKm} किमी · डेटा अधूरा हो सकता है`,
                        `निवारा अंतर: ${shelterMetrics.shelterDesert.desertSpanKm} किमी · डेटा अपूर्ण असू शकतो`
                      )}
                    </span>
                  </div>
                )}

                {/* Route-specific notice from the engine (e.g. offline straight-line warning) */}
                {route.warningNotice && (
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
                    <div style={{ minWidth: 0, flex: 1, fontSize: '10px', color: '#fecaca', wordBreak: 'break-word' }}>
                      {route.warningNotice}
                    </div>
                  </div>
                )}
                {route.reasons.length > 0 && (
                  <details
                    data-testid={`route-reasons-${route.id}`}
                    style={{ marginTop: '6px', fontSize: '10px', color: 'var(--text-muted)' }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <summary style={{ cursor: 'pointer', fontWeight: 600, color: 'var(--text-secondary)', listStylePosition: 'inside' }}>
                      {pick('Route notes', 'मार्ग विवरण', 'मार्ग तपशील')}
                    </summary>
                    <ul
                      aria-label="Why this route"
                      style={{ margin: '4px 0 0', padding: '0 0 0 16px', fontSize: '10px', lineHeight: 1.4, color: 'var(--text-secondary)' }}
                    >
                      {route.reasons.slice(0, 4).map((r, i) => <li key={i}>{r}</li>)}
                    </ul>
                  </details>
                )}
      </>
            )}

            {/* Active Route Action Footer (Google Maps Style) */}
            {isActive && (
              <>
                <div
                  data-testid="pre-nav-web-limit-note"
                  style={{
                    marginTop: '6px',
                    fontSize: '9.5px',
                    lineHeight: 1.3,
                    color: 'var(--text-muted)',
                    opacity: 0.85,
                  }}
                >
                  {pick(
                    'Web tracking stops if you lock your phone or switch apps; WhatsApp alerts need a manual Send.',
                    'फोन लॉक करने या ऐप बदलने पर वेब ट्रैकिंग रुक जाती है; WhatsApp अलर्ट के लिए खुद Send दबाना होगा।',
                    'फोन लॉक केल्यास किंवा अ‍ॅप बदलल्यास वेब ट्रॅकिंग थांबते; WhatsApp अलर्टसाठी स्वतः Send दाबावे लागते.'
                  )}
                </div>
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
              </>
            )}
          </article>
        );
      });
      })()}
    </div>
  );
};

export default RouteComparisonCard;
