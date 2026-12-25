import type { RouteCollection, RouteOption } from '../types/routing';

export interface RouteVisualStyle {
  isUnrated: boolean;
  isLowSafety: boolean;
  mainColor: string;
  glowColor: string;
  altColor: string;
  dashArray?: string;
  navButtonBg: string;
  navButtonShadow: string;
}

/**
 * Maps rated vs unrated routes to honest visual colors:
 * - Unrated / "Safety unknown": neutral slate (#94a3b8 / #334155), never danger red.
 * - Rated < 50: crimson danger accent (#ef4444 / #dc2626).
 * - Rated 50..69: blue / amber caution.
 * - Rated >= 70: emerald (#10b981 / #059669).
 */
export function getRouteVisualStyle(route: RouteOption): RouteVisualStyle {
  const isUnrated = Boolean(
    route.isOfflineSynthetic || route.hasSafetyScore === false || route.noSafetySelection
  );
  if (isUnrated) {
    return {
      isUnrated: true,
      isLowSafety: false,
      mainColor: '#94a3b8',
      glowColor: '#64748b',
      altColor: '#94a3b8',
      navButtonBg: '#334155',
      navButtonShadow: '0 8px 30px rgba(51, 65, 85, 0.50), 0 4px 12px rgba(0,0,0,0.4)',
    };
  }

  if (route.safetyScore < 50) {
    return {
      isUnrated: false,
      isLowSafety: true,
      mainColor: '#ef4444',
      glowColor: '#ef4444',
      altColor: '#f87171',
      dashArray: '8, 8',
      navButtonBg: '#dc2626',
      navButtonShadow: '0 8px 30px rgba(220, 38, 38, 0.55), 0 4px 12px rgba(0,0,0,0.4)',
    };
  }

  if (route.safetyScore < 70) {
    return {
      isUnrated: false,
      isLowSafety: false,
      mainColor: '#3b82f6',
      glowColor: '#f59e0b',
      altColor: '#94a3b8',
      navButtonBg: '#059669',
      navButtonShadow: '0 8px 30px rgba(5, 150, 105, 0.55), 0 4px 12px rgba(0,0,0,0.4)',
    };
  }

  return {
    isUnrated: false,
    isLowSafety: false,
    mainColor: '#10b981',
    glowColor: '#10b981',
    altColor: '#94a3b8',
    navButtonBg: '#059669',
    navButtonShadow: '0 8px 30px rgba(5, 150, 105, 0.55), 0 4px 12px rgba(0,0,0,0.4)',
  };
}

export interface ClosureDetourAction {
  label: string;
  targetRouteId: string;
  title: string;
  speechCue: string;
}

/**
 * Determines the honest action button (if any) on a roadwork/closure banner.
 * Never claims "Safe Detour" or "illuminated arterial bypass" when safety is unknown.
 */
export function getClosureDetourAction(
  routes: RouteCollection | null | undefined,
  activeRouteId: string
): ClosureDetourAction | null {
  if (!routes) return null;

  const hasRatedSafest =
    !routes.safe.noSafetySelection &&
    routes.safe.hasSafetyScore !== false &&
    !routes.safe.sameCorridorAsFastest &&
    activeRouteId !== 'route_safe';

  if (hasRatedSafest) {
    return {
      label: 'Safety-Weighted Route',
      targetRouteId: 'route_safe',
      title: 'Switch to safety-weighted route',
      speechCue: 'Roadwork detected. Switching to the safety-weighted route option.',
    };
  }

  const alt = routes.alternatives?.find((a) => a.id !== activeRouteId);
  if (alt) {
    return {
      label: 'Alternative Route',
      targetRouteId: alt.id,
      title: 'Compare another available road',
      speechCue: 'Roadwork detected. Switching to an alternative road corridor.',
    };
  }

  return null;
}
