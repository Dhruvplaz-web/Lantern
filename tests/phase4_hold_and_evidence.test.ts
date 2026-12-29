import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  HOLD_COUNTDOWN_SECONDS,
  INITIAL_HOLD_TO_SAFE_STATE,
  holdToSafeReducer,
} from '../src/components/Emergency/holdToSafeMachine';
import {
  MAX_EVIDENCE_CLIP_SECONDS,
  selectAudioMimeType,
} from '../src/services/evidenceClipService';
import { FEATURES } from '../src/config/features';

describe('Phase 4: Flag-OFF Hold-to-Safe state machine & local Evidence Clip safeguards', () => {
  it('keeps both pilot flags OFF by default until real-phone night QA passes', () => {
    expect(FEATURES.holdToSafe).toBe(false);
    expect(FEATURES.evidenceLocker).toBe(false);
  });

  it('cancels accidental holds on release, pointercancel, blur, or tab hidden', () => {
    for (const cancelEvent of ['RELEASE', 'POINTER_CANCEL', 'BLUR', 'VISIBILITY_HIDDEN'] as const) {
      const holding = holdToSafeReducer(INITIAL_HOLD_TO_SAFE_STATE, { type: 'HOLD_START' });
      expect(holding.phase).toBe('holding');
      const cancelled = holdToSafeReducer(holding, { type: cancelEvent });
      expect(cancelled.phase).toBe('idle');
      expect(cancelled.secondsRemaining).toBe(HOLD_COUNTDOWN_SECONDS);
    }
  });

  it('transitions holding -> countdown -> alert_ready and is idempotent on duplicate events', () => {
    let s = holdToSafeReducer(INITIAL_HOLD_TO_SAFE_STATE, { type: 'HOLD_START' });
    s = holdToSafeReducer(s, { type: 'HOLD_COMPLETE' });
    expect(s.phase).toBe('countdown');
    expect(s.secondsRemaining).toBe(HOLD_COUNTDOWN_SECONDS);

    // Duplicate HOLD_COMPLETE or HOLD_START during countdown must be ignored
    expect(holdToSafeReducer(s, { type: 'HOLD_COMPLETE' })).toEqual(s);
    expect(holdToSafeReducer(s, { type: 'HOLD_START' })).toEqual(s);

    // Cancel during countdown resets cleanly
    const aborted = holdToSafeReducer(s, { type: 'CANCEL_COUNTDOWN' });
    expect(aborted.phase).toBe('idle');

    // Run full countdown to alert_ready
    for (let i = 0; i < HOLD_COUNTDOWN_SECONDS; i++) {
      s = holdToSafeReducer(s, { type: 'TICK' });
    }
    expect(s.phase).toBe('alert_ready');
    expect(s.triggeredCount).toBe(1);

    // Extra ticks never double-increment triggeredCount
    const afterExtraTick = holdToSafeReducer(s, { type: 'TICK' });
    expect(afterExtraTick.triggeredCount).toBe(1);

    const reset = holdToSafeReducer(s, { type: 'RESET' });
    expect(reset.phase).toBe('idle');
  });

  it('selects supported audio MIME types with iOS mp4 fallback and empty fallback', () => {
    expect(selectAudioMimeType((m) => m === 'audio/webm;codecs=opus')).toBe('audio/webm;codecs=opus');
    expect(selectAudioMimeType((m) => m === 'audio/mp4')).toBe('audio/mp4');
    expect(selectAudioMimeType(() => false)).toBe('');
    expect(selectAudioMimeType(undefined)).toBe('');
    expect(MAX_EVIDENCE_CLIP_SECONDS).toBe(60);
  });

  it('contains zero cloud upload calls and keeps instant tel:112 untouched in EmergencySosModal', () => {
    const clipSvc = readFileSync(resolve('src/services/evidenceClipService.ts'), 'utf8');
    expect(clipSvc).not.toMatch(/\bfetch\s*\(|XMLHttpRequest|sendBeacon/i);
    expect(clipSvc).toContain('QuotaExceededError');

    const sosSrc = readFileSync(resolve('src/components/Emergency/EmergencySosModal.tsx'), 'utf8');
    expect(sosSrc).toContain('FEATURES.holdToSafe');
    expect(sosSrc).toContain('FEATURES.evidenceLocker');
    expect(sosSrc).toContain('tel:112');
  });
});
