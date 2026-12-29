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
  // Phase 1 (low-risk, additive read-only proof): enabled unless explicitly disabled.
  evidenceCard: env.VITE_DISABLE_EVIDENCE_CARD !== 'true',
  noWalkOverlay: env.VITE_DISABLE_NO_WALK_OVERLAY !== 'true',
  // Phase 2 & 3 (added behind kill-switches as each phase ships):
  guardianQr: env.VITE_DISABLE_GUARDIAN_QR !== 'true',
  nightHud: env.VITE_DISABLE_NIGHT_HUD !== 'true',
  // Phase 4 (high-sensitivity safety triggers): stay OFF until real-phone night QA passes.
  holdToSafe: env.VITE_ENABLE_HOLD_TO_SAFE === 'true',
  evidenceLocker: env.VITE_ENABLE_EVIDENCE_LOCKER === 'true',
};
