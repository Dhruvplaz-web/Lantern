/**
 * Features that are not ready for real users are hidden unless VITE_SHOW_DEMO_FEATURES=true
 * (useful for demos and development):
 *  - Volunteer and Enterprise dashboards (still sample data until rebuilt with real accounts);
 *  - the Kavach hardware charm (prototype).
 */
const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};

export const FEATURES = {
  demoDashboards: env.VITE_SHOW_DEMO_FEATURES === 'true',
  hardwareCharm: env.VITE_SHOW_DEMO_FEATURES === 'true',
};
