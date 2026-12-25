import { RouteOption } from '../../types/routing';

export interface WeatherAdjustmentProfile {
  mode: string;
  lightingMultiplier: number;
  scorePenalty: number;
}

export interface RouteBundle {
  fastest: RouteOption;
  safe: RouteOption;
  balanced: RouteOption;
  swiftSafe?: RouteOption;
  transit?: RouteOption;
  alternatives?: RouteOption[];
}

const BASE_METRICS = new WeakMap<RouteOption, { safetyScore: number; lighting?: number }>();

function adjustSingleRoute(
  route: RouteOption,
  profile: WeatherAdjustmentProfile | null | undefined,
  floorScore: number,
  penaltyMultiplier: number
): RouteOption {
  if (route.isOfflineSynthetic || route.hasSafetyScore === false) {
    return {
      ...route,
      factors: route.factors ? { ...route.factors } : route.factors,
    };
  }

  const base = BASE_METRICS.get(route) ?? {
    safetyScore: route.safetyScore,
    lighting: route.factors?.lighting,
  };

  if (!profile || profile.mode === 'clear') {
    const restored: RouteOption = {
      ...route,
      safetyScore: base.safetyScore,
      factors: route.factors
        ? {
            ...route.factors,
            ...(base.lighting !== undefined ? { lighting: base.lighting } : {}),
          }
        : route.factors,
    };
    BASE_METRICS.set(restored, base);
    return restored;
  }

  const penalty = Math.round(profile.scorePenalty * penaltyMultiplier);
  const nextScore = Math.max(floorScore, base.safetyScore - penalty);
  const nextFactors = route.factors
    ? {
        ...route.factors,
        ...(base.lighting !== undefined
          ? { lighting: Number((base.lighting * profile.lightingMultiplier).toFixed(2)) }
          : {}),
      }
    : route.factors;

  const adjusted: RouteOption = {
    ...route,
    safetyScore: nextScore,
    factors: nextFactors,
  };
  BASE_METRICS.set(adjusted, base);
  return adjusted;
}

/**
 * Pure, idempotent weather adjustment that never mutates input routes or cached objects.
 * Synthetic offline routes remain unscored.
 */
export function applyWeatherAdjustment<T extends RouteBundle>(
  routes: T,
  weatherProfile: WeatherAdjustmentProfile | null | undefined
): T {
  // P6: Same weather rule and penalty for every route (never penalize Fastest 1.4x).
  const safe = adjustSingleRoute(routes.safe, weatherProfile, 10, 1);
  const fastest = adjustSingleRoute(routes.fastest, weatherProfile, 10, 1);
  const balanced = adjustSingleRoute(routes.balanced, weatherProfile, 10, 1);
  const swiftSafe = routes.swiftSafe
    ? adjustSingleRoute(routes.swiftSafe, weatherProfile, 10, 1)
    : undefined;
  const transit = routes.transit
    ? adjustSingleRoute(routes.transit, weatherProfile, 10, 1)
    : undefined;
  const alternatives = routes.alternatives
    ? routes.alternatives.map(a => adjustSingleRoute(a, weatherProfile, 10, 1))
    : undefined;

  return {
    ...routes,
    safe,
    fastest,
    balanced,
    ...(swiftSafe !== undefined ? { swiftSafe } : {}),
    ...(transit !== undefined ? { transit } : {}),
    ...(alternatives !== undefined ? { alternatives } : {}),
  };
}
