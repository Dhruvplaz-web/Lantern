import { RouteOption, FactorBreakdown, DynamicEvent, TravelProfile, RouteManeuver } from '../../types/routing';
import { calculateModeDurationMinutes } from '../graphRouter';
import {
  getMinDistanceToHavens,
  evaluateCorridorFactors,
  createSemanticSegments,
  generateRouteManeuvers
} from './routeHelpers';

export function calculateTransitRoute(
  coords: [number, number][],
  distanceMeters: number,
  profile: TravelProfile = 'pedestrian',
  activeEvents: DynamicEvent[] = [],
  providedDurationMinutes?: number,
  providedManeuvers?: RouteManeuver[],
  engineSource: 'mappls' | 'osrm' | 'nasa_blended' | 'offline_fallback' = 'osrm',
  isOfflineSynthetic: boolean = false
): RouteOption {
  const minHavenDist = getMinDistanceToHavens(coords);
  const factors: FactorBreakdown = evaluateCorridorFactors(coords, activeEvents, providedManeuvers);

  const durationMinutes = (providedDurationMinutes && providedDurationMinutes > 0)
    ? providedDurationMinutes
    : calculateModeDurationMinutes(distanceMeters, profile);

  const maneuvers = (providedManeuvers && providedManeuvers.length > 0)
    ? providedManeuvers
    : generateRouteManeuvers(coords, 'Transit-Corridor Road Proxy');

  return {
    id: 'route_transit',
    name: isOfflineSynthetic
      ? 'Route 4 · Transit Proxy (Offline Estimate)'
      : 'Route 4 · 🚌 Transit-Corridor Road Proxy',
    tagline: isOfflineSynthetic
      ? 'Road-corridor proxy (offline straight-line estimate only — not real public transit).'
      : 'Road-corridor proxy along transit streets (not a real public-transit route or schedule)',
    routeType: 'transit',
    travelProfile: profile,
    distanceMeters,
    durationMinutes,
    safetyScore: isOfflineSynthetic ? 0 : factors.compositeScore,
    betaUsed: 0.4,
    factors,
    coordinates: coords,
    segments: createSemanticSegments(
      'transit',
      isOfflineSynthetic ? 'Offline Estimate' : 'Transit-Corridor Road Proxy',
      coords,
      distanceMeters,
      factors,
      'primary'
    ),
    maneuvers,
    isRecommendedNightRoute: !isOfflineSynthetic && factors.compositeScore >= 65,
    engineSource,
    isOfflineSynthetic,
    warningNotice: isOfflineSynthetic
      ? 'OFFLINE ESTIMATE: Straight-line road-corridor proxy only — not real public transit.'
      : 'Road-corridor proxy only: routed on road geometry near transit hubs, not live bus/metro schedules.',
    reasons: [
      'Road-corridor proxy routed near bus/metro corridors (not an official public transit itinerary).',
      `Evaluated dynamically from corridor geometry (${Math.round(minHavenDist)}m nearest refuge).`,
      'Actual bus/metro availability and schedules are not fetched.'
    ]
  };
}