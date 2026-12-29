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
