/// <reference lib="webworker" />
/**
 * Background thread for city routing, so planning a long walk never freezes the screen.
 * Messages:
 *   { type: 'load', city, buffer }                      -> { type: 'loaded', city } | { type: 'error', ... }
 *   { id, type: 'plan', city, origin, dest, profile, departure, events }
 *                                                       -> { id, type: 'result', routes } | { id, type: 'error', ... }
 */
import { decodeCityGraph, CityGraph } from './format';
import { planCityRoutes, CityRouteError } from './planner';

const graphs = new Map<string, CityGraph>();

self.onmessage = (ev: MessageEvent) => {
  const msg = ev.data;
  try {
    if (msg.type === 'load') {
      graphs.set(msg.city, decodeCityGraph(msg.buffer));
      (self as unknown as Worker).postMessage({ type: 'loaded', city: msg.city });
      return;
    }
    if (msg.type === 'plan') {
      const g = graphs.get(msg.city);
      if (!g) throw new Error(`City ${msg.city} is not loaded.`);
      const routes = planCityRoutes(g, msg.origin, msg.dest, msg.profile, {
        departure: new Date(msg.departure),
        events: msg.events,
      });
      (self as unknown as Worker).postMessage({ id: msg.id, type: 'result', routes });
    }
  } catch (err) {
    (self as unknown as Worker).postMessage({
      id: msg.id,
      type: 'error',
      city: msg.city,
      message: err instanceof Error ? err.message : String(err),
      code: err instanceof CityRouteError ? err.code : undefined,
    });
  }
};
