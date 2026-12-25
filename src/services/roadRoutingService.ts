import { DynamicEvent, TravelProfile } from '../types/routing';
import { getOrchestratedRoutes, RouteCollection } from '../engine/routing/routeOrchestrator';

export { getOrchestratedRoutes };
export type { RouteCollection };

/**
 * Master road routing bridge: Delegates to the modular 4-engine Route Orchestrator
 * (safestRouteEngine, swiftSafeRouteEngine, fastestRouteEngine, transitRouteEngine).
 * Fully backward-compatible with legacy callers expecting { fastest, safe, balanced }.
 */
export async function getRoadAlignedRoutes(
  origin: [number, number],
  dest: [number, number],
  beta: number = 0.8,
  activeEvents: DynamicEvent[] = [],
  profile: TravelProfile = 'pedestrian',
  departure: Date = new Date(),
  language: 'en' | 'hi' | 'mr' = 'en',
  signal?: AbortSignal
): Promise<RouteCollection> {
  const routes = await getOrchestratedRoutes(origin, dest, profile, activeEvents, departure, language, beta, signal);

  return {
    ...routes,
    balanced: routes.swiftSafe, // Backward-compatible alias
  };
}