/// <reference lib="webworker" />
/**
 * Background thread for night-map routing, so planning a long trip never freezes the screen.
 * Messages (each carries an id that the reply repeats):
 *   { type: 'load', key, buffer }                                  -> { type: 'loaded' }
 *   { type: 'plan', keys, origin, dest, profile, departure, events } -> { type: 'result', routes }
 *   failures                                                       -> { type: 'error', message, code? }
 */
import { GraphStore } from './cityGraphService';
import { planCityRoutes, CityRouteError } from './planner';

const store = new GraphStore();

self.onmessage = (ev: MessageEvent) => {
  const msg = ev.data;
  const reply = (data: Record<string, unknown>) => (self as unknown as Worker).postMessage({ id: msg.id, ...data });
  try {
    if (msg.type === 'load') {
      store.add(msg.key, msg.buffer);
      reply({ type: 'loaded' });
      return;
    }
    if (msg.type === 'plan') {
      const g = store.graphFor(msg.keys);
      const routes = planCityRoutes(g, msg.origin, msg.dest, msg.profile, {
        departure: new Date(msg.departure),
        events: msg.events,
        language: msg.language,
      });
      reply({ type: 'result', routes });
    }
  } catch (err) {
    reply({
      type: 'error',
      message: err instanceof Error ? err.message : String(err),
      code: err instanceof CityRouteError ? err.code : undefined,
    });
  }
};
