import type { RouteOption } from '../../types/routing';
import type { WalkCheckResult } from '../../services/walkCheckService';

export interface CorridorSupportScore {
  /** 0..100 score computed strictly from real measured factors (never random, never faked lighting). */
  score: number;
  label: string;
  litPct: number | null;
  emergencyPct: number;
  openPct: number;
  mainRoadPct: number;
  penaltyPts: number;
}

/**
 * Deterministic `Corridor Support Score` for routes where street-lighting tags
 * cover under 50% of the route (so the strict `Safety Score` stays unrated).
 *
 * Weights (strictly measured data, never road names or satellite night light):
 *   - 40% emergency access (police / hospital / shelter within 500 m)
 *   - 25% road hierarchy (`mainRoadShare`: arterial/primary vs unlit lane)
 *   - 20% mapped open-hours places along the route
 *   - 15% known street-light share scaled by actual coverage (unknown = 0 bonus)
 *   - minus confirmed incident penalty (up to 25 pts) and walkability no-walk penalty (up to 20 pts)
 *
 * Returns `null` for offline synthetic routes or routes with zero measured factors.
 */
export function computeCorridorSupportScore(
  route: RouteOption,
  walkCheck?: WalkCheckResult | null
): CorridorSupportScore | null {
  if (route.isOfflineSynthetic) return null;

  const emergency = Number.isFinite(route.factors?.emergency)
    ? Math.max(0, Math.min(1, route.factors.emergency))
    : 0;
  const open = Number.isFinite(route.factors?.activity)
    ? Math.max(0, Math.min(1, route.factors.activity))
    : 0;
  const mainRoad = Number.isFinite(route.factors?.transit)
    ? Math.max(0, Math.min(1, route.factors.transit))
    : 0;
  const litCov =
    typeof route.litCoveragePct === 'number' && Number.isFinite(route.litCoveragePct)
      ? Math.max(0, Math.min(1, route.litCoveragePct / 100))
      : null;
  const litKnownShare = Number.isFinite(route.factors?.lighting)
    ? Math.max(0, Math.min(1, route.factors.lighting))
    : 0;

  // Never invent a score when literally zero mapped factors exist along the route.
  if (emergency === 0 && open === 0 && mainRoad === 0 && (litCov === null || litCov === 0)) {
    return null;
  }

  const litComponent = litCov !== null ? litKnownShare * litCov : 0;
  const rawBase =
    0.40 * emergency +
    0.25 * mainRoad +
    0.20 * open +
    0.15 * litComponent;

  const incidentPenaltyPts = Number.isFinite(route.factors?.incidentPenalty)
    ? Math.max(0, Math.min(1, route.factors.incidentPenalty)) * 25
    : 0;
  const walkPenaltyPts =
    route.travelProfile === 'pedestrian' && walkCheck?.available && walkCheck.flaggedPct > 0
      ? Math.min(20, walkCheck.flaggedPct * 0.5)
      : 0;

  const penaltyPts = Math.round(incidentPenaltyPts + walkPenaltyPts);
  const score = Math.max(0, Math.min(100, Math.round(rawBase * 100 - penaltyPts)));

  return {
    score,
    label: `Mapped support ${score}/100`,
    litPct: litCov !== null ? Math.round(litCov * 100) : null,
    emergencyPct: Math.round(emergency * 100),
    openPct: Math.round(open * 100),
    mainRoadPct: Math.round(mainRoad * 100),
    penaltyPts,
  };
}

/**
 * Comparable numeric score for sorting and relative green/yellow/red ranking across
 * the displayed routes: uses strict `safetyScore` when rated, else deterministic
 * `computeCorridorSupportScore`. Returns `null` when no measurable data exists.
 */
export function getComparableRouteScore(
  route: RouteOption,
  walkCheck?: WalkCheckResult | null
): number | null {
  if (route.isOfflineSynthetic) return null;
  if (route.hasSafetyScore !== false) return route.safetyScore;
  return computeCorridorSupportScore(route, walkCheck)?.score ?? null;
}

export interface RouteRankPalette {
  tier: 'highest' | 'medium' | 'lowest' | 'neutral';
  color: string;
  glowColor: string;
  borderColor: string;
  bgTint: string;
  badgeText: string;
}

/**
 * Maps a route's score relative to the displayed route set:
 *   - Highest score -> Green  (#10b981)
 *   - Middle score  -> Yellow (#f59e0b)
 *   - Lowest score  -> Red    (#ef4444)
 * Falls back to neutral sky blue (#38bdf8) when only 1 route exists or all scores tie.
 */
export function getRouteRankPalette(
  score: number | null,
  allScores: Array<number | null>
): RouteRankPalette {
  const valid = allScores.filter((s): s is number => typeof s === 'number' && Number.isFinite(s));
  if (score === null || valid.length < 2) {
    return {
      tier: 'neutral',
      color: '#38bdf8',
      glowColor: 'rgba(56, 189, 248, 0.25)',
      borderColor: 'rgba(56, 189, 248, 0.45)',
      bgTint: 'rgba(56, 189, 248, 0.12)',
      badgeText: '',
    };
  }
  const max = Math.max(...valid);
  const min = Math.min(...valid);
  if (max === min) {
    return {
      tier: 'neutral',
      color: '#38bdf8',
      glowColor: 'rgba(56, 189, 248, 0.25)',
      borderColor: 'rgba(56, 189, 248, 0.45)',
      bgTint: 'rgba(56, 189, 248, 0.12)',
      badgeText: '',
    };
  }
  if (score === max) {
    return {
      tier: 'highest',
      color: '#10b981',
      glowColor: 'rgba(16, 185, 129, 0.30)',
      borderColor: 'rgba(16, 185, 129, 0.55)',
      bgTint: 'rgba(16, 185, 129, 0.14)',
      badgeText: 'Safest mapped',
    };
  }
  if (score === min) {
    return {
      tier: 'lowest',
      color: '#ef4444',
      glowColor: 'rgba(239, 68, 68, 0.28)',
      borderColor: 'rgba(239, 68, 68, 0.55)',
      bgTint: 'rgba(239, 68, 68, 0.14)',
      badgeText: 'Lowest support',
    };
  }
  return {
    tier: 'medium',
    color: '#f59e0b',
    glowColor: 'rgba(245, 158, 11, 0.28)',
    borderColor: 'rgba(245, 158, 11, 0.55)',
    bgTint: 'rgba(245, 158, 11, 0.14)',
    badgeText: 'Medium',
  };
}
