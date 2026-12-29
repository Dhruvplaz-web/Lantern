import { describe, it, expect, beforeEach } from 'vitest';
import { isFirebaseConfigured } from '../src/config/firebase';
import {
  signInWithGoogle,
  verifyPhoneWithMockOtp,
  signInAsGuest,
  purgeUnsafeStoredSession,
  formatFirebaseAuthError
} from '../src/services/firebaseAuthService';

describe('Batch 1D — Honest Firebase & Auth configuration', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    (globalThis as any).localStorage = {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => {
        store.set(k, String(v));
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
      clear: () => store.clear()
    };
  });

  it('does not use dummy Firebase config when env vars are unset (F-S21)', () => {
    expect(isFirebaseConfigured).toBe(false);
  });

  it('signInWithGoogle rejects instead of returning fake Priya Sharma user (F-S07)', async () => {
    await expect(signInWithGoogle()).rejects.toThrow(/unavailable|not configured/i);
  });

  it('verifyPhoneWithMockOtp rejects instead of accepting arbitrary 6-digit OTP (F-S08)', async () => {
    await expect(verifyPhoneWithMockOtp('9876543210', '123456')).rejects.toThrow(/not available/i);
  });

  it('signInAsGuest succeeds cleanly without Firebase configured', async () => {
    const guest = await signInAsGuest();
    expect(guest.isAnonymous).toBe(true);
    expect(guest.role).toBe('commuter');
    expect(guest.uid).toMatch(/^guest_/);
  });

  it('purgeUnsafeStoredSession clears previously cached fake Google and phone sessions', () => {
    localStorage.setItem(
      'surakshit_commuter_session',
      JSON.stringify({ uid: 'google_commuter_123', email: 'priya.sharma@gmail.com', role: 'commuter' })
    );
    expect(purgeUnsafeStoredSession()).toBeNull();
    expect(localStorage.getItem('surakshit_commuter_session')).toBeNull();

    localStorage.setItem(
      'surakshit_commuter_session',
      JSON.stringify({ uid: 'phone_9876543210', role: 'commuter' })
    );
    expect(purgeUnsafeStoredSession()).toBeNull();
    expect(localStorage.getItem('surakshit_commuter_session')).toBeNull();
  });

  it('formatFirebaseAuthError explains unauthorized-domain and popup-blocked clearly', () => {
    expect(formatFirebaseAuthError({ code: 'auth/unauthorized-domain' })).toMatch(/Authorized Domains/i);
    expect(formatFirebaseAuthError({ code: 'auth/popup-blocked' })).toMatch(/blocked/i);
    expect(formatFirebaseAuthError({ code: 'auth/operation-not-allowed' })).toMatch(/not enabled/i);
    expect(formatFirebaseAuthError({ code: 'auth/network-request-failed' })).toMatch(/Network error/i);
  });
});
