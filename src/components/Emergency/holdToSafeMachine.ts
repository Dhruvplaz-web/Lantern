/**
 * Pure deterministic state machine for the opt-in Hold-to-Safe discreet trigger.
 *
 * Safety rules:
 * - Never replaces or delays the instant top-level `tel:112` button.
 * - Never places an automatic police call or silent SMS.
 * - Pocket slips (`POINTER_CANCEL`, `BLUR`, `VISIBILITY_HIDDEN`) always cancel
 *   a hold back to `idle` so accidental triggers cannot happen.
 * - Double-taps and duplicate `HOLD_COMPLETE` events are idempotent.
 */

export const HOLD_ARM_MS = 1200;
export const HOLD_COUNTDOWN_SECONDS = 10;

export type HoldToSafePhase = 'idle' | 'holding' | 'countdown' | 'alert_ready';

export interface HoldToSafeState {
  phase: HoldToSafePhase;
  secondsRemaining: number;
  triggeredCount: number;
}

export type HoldToSafeEvent =
  | { type: 'HOLD_START' }
  | { type: 'RELEASE' }
  | { type: 'POINTER_CANCEL' }
  | { type: 'BLUR' }
  | { type: 'VISIBILITY_HIDDEN' }
  | { type: 'HOLD_COMPLETE' }
  | { type: 'TICK' }
  | { type: 'CANCEL_COUNTDOWN' }
  | { type: 'RESET' };

export const INITIAL_HOLD_TO_SAFE_STATE: HoldToSafeState = {
  phase: 'idle',
  secondsRemaining: HOLD_COUNTDOWN_SECONDS,
  triggeredCount: 0,
};

export function holdToSafeReducer(
  state: HoldToSafeState,
  event: HoldToSafeEvent
): HoldToSafeState {
  switch (event.type) {
    case 'HOLD_START':
      if (state.phase !== 'idle') return state;
      return { ...state, phase: 'holding', secondsRemaining: HOLD_COUNTDOWN_SECONDS };

    case 'RELEASE':
    case 'POINTER_CANCEL':
    case 'BLUR':
    case 'VISIBILITY_HIDDEN':
      if (state.phase === 'holding') {
        return { ...state, phase: 'idle', secondsRemaining: HOLD_COUNTDOWN_SECONDS };
      }
      return state;

    case 'HOLD_COMPLETE':
      // Idempotent: ignore duplicate completion unless strictly in `holding`.
      if (state.phase !== 'holding') return state;
      return { ...state, phase: 'countdown', secondsRemaining: HOLD_COUNTDOWN_SECONDS };

    case 'TICK': {
      if (state.phase !== 'countdown') return state;
      const next = Math.max(0, state.secondsRemaining - 1);
      if (next === 0) {
        return {
          phase: 'alert_ready',
          secondsRemaining: 0,
          triggeredCount: state.triggeredCount + 1,
        };
      }
      return { ...state, secondsRemaining: next };
    }

    case 'CANCEL_COUNTDOWN':
      if (state.phase === 'countdown' || state.phase === 'holding') {
        return { ...state, phase: 'idle', secondsRemaining: HOLD_COUNTDOWN_SECONDS };
      }
      return state;

    case 'RESET':
      return { ...state, phase: 'idle', secondsRemaining: HOLD_COUNTDOWN_SECONDS };

    default:
      return state;
  }
}
