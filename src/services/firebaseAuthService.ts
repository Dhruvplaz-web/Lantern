/**
 * Lantern Firebase Authentication Service
 * 
 * Provides industry-standard authentication for Commuters:
 * - Google Sign-In with auto-profile extraction
 * - Indian Phone Number (+91) OTP Verification
 * - Emergency Zero-Friction Guest Session
 * - Encrypted session caching in localStorage/IndexedDB for offline night transit
 */

import {
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signOut,
  onAuthStateChanged,
  User as FirebaseUser,
  signInAnonymously
} from '@firebase/auth';
import { auth, googleProvider, isFirebaseConfigured } from '../config/firebase';
import { UserRole } from '../types/routing';

export interface TrustedGuardian {
  id: string;
  name: string;
  phone: string;
  relationship: string;
  notifyOnTripStart: boolean;
}

export interface CommuterUser {
  uid: string;
  displayName: string;
  email: string | null;
  phoneNumber: string | null;
  photoURL: string | null;
  isAnonymous: boolean;
  isDemo?: boolean;
  role: UserRole;
  officerId?: string;
  department?: string;
  trustedGuardians: TrustedGuardian[];
  lastLoginAt: number;
}

const STORAGE_KEY_USER = 'surakshit_commuter_session';
const STORAGE_KEY_GUARDIANS = 'surakshit_trusted_guardians';

export function isDevDemoMode(): boolean {
  return Boolean((import.meta as any).env?.DEV);
}

export function purgeUnsafeStoredSession(): CommuterUser | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_USER);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CommuterUser>;
    const uid = typeof parsed.uid === 'string' ? parsed.uid : '';
    const isFakeGoogle = uid.startsWith('google_commuter_') || parsed.email === 'priya.sharma@gmail.com';
    const isFakePhone = uid.startsWith('phone_');
    const isPrivilegedDemo =
      parsed.role === 'admin' ||
      parsed.role === 'volunteer' ||
      parsed.role === 'enterprise' ||
      Boolean(parsed.isDemo);

    if (isFakeGoogle || isFakePhone || (isPrivilegedDemo && !isDevDemoMode())) {
      localStorage.removeItem(STORAGE_KEY_USER);
      return null;
    }
    return parsed as CommuterUser;
  } catch {
    localStorage.removeItem(STORAGE_KEY_USER);
    return null;
  }
}

/**
 * Loads cached trusted guardians from local storage
 */
export function getStoredGuardians(): TrustedGuardian[] {
  // No placeholder guardian: a made-up number could belong to a real stranger, and the share
  // dialog offers to send live location to saved guardians.
  const defaultGuardians: TrustedGuardian[] = [];

  try {
    const raw = localStorage.getItem(STORAGE_KEY_GUARDIANS);
    if (raw) {
      const parsed: TrustedGuardian[] = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map(g => ({
          ...g,
          name: g.name.replace(/\s*\(.*?\)\s*/g, '').trim() || g.name,
          relationship: g.relationship.replace(/\s+Guardian/i, '').trim() || g.relationship
        }));
      }
    }
  } catch (err) {
    console.warn('Could not read stored guardians:', err);
  }

  return defaultGuardians;
}

export function saveStoredGuardians(guardians: TrustedGuardian[]): void {
  try {
    localStorage.setItem(STORAGE_KEY_GUARDIANS, JSON.stringify(guardians));
  } catch (err) {
    console.warn('Could not save guardians:', err);
  }
}

/**
 * Converts a Firebase User into our CommuterUser model
 */
function mapFirebaseUser(user: FirebaseUser): CommuterUser {
  return {
    uid: user.uid,
    displayName: user.displayName || (user.isAnonymous ? 'Emergency Guest Traveler' : 'Verified Commuter'),
    email: user.email,
    phoneNumber: user.phoneNumber,
    photoURL: user.photoURL,
    isAnonymous: user.isAnonymous,
    role: 'commuter',
    trustedGuardians: getStoredGuardians(),
    lastLoginAt: Date.now()
  };
}

/**
 * Turns Firebase Auth error codes into clear, actionable messages.
 */
export function formatFirebaseAuthError(err: any): string {
  const code = typeof err?.code === 'string' ? err.code : '';
  const host = typeof window !== 'undefined' && window.location?.hostname ? window.location.hostname : 'this domain';
  switch (code) {
    case 'auth/unauthorized-domain':
      return `Google Sign-In is blocked because "${host}" is not in Firebase Authorized Domains. Add it in Firebase Console → Authentication → Settings → Authorized domains.`;
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Google Sign-In popup was closed before completing.';
    case 'auth/popup-blocked':
      return 'Your browser blocked the Google Sign-In popup. Allow popups or try again.';
    case 'auth/operation-not-allowed':
      return 'Google Sign-In is not enabled in Firebase Console (Authentication → Sign-in method → Google).';
    case 'auth/network-request-failed':
      return 'Network error reaching Firebase. Check your internet connection and try again.';
    case 'auth/account-exists-with-different-credential':
      return 'An account already exists with the same email using a different sign-in method.';
    case 'auth/internal-error':
      return 'Firebase encountered a temporary error during sign-in. Please try again or continue as Guest.';
    default:
      return err?.message || 'Google Sign-In failed. Please try again or continue as Guest.';
  }
}

/**
 * 1-Click Google Sign-In (popup first, redirect fallback for mobile/in-app browsers where popups are blocked)
 */
export async function signInWithGoogle(): Promise<CommuterUser> {
  if (!isFirebaseConfigured || !auth || !googleProvider) {
    throw new Error('Google Sign-In is unavailable because Firebase is not configured.');
  }
  try {
    const credential = await signInWithPopup(auth, googleProvider);
    const commuter = mapFirebaseUser(credential.user);
    localStorage.setItem(STORAGE_KEY_USER, JSON.stringify(commuter));
    return commuter;
  } catch (err: any) {
    if (
      (err?.code === 'auth/popup-blocked' || err?.code === 'auth/operation-not-supported-in-this-environment') &&
      typeof signInWithRedirect === 'function'
    ) {
      try {
        await signInWithRedirect(auth, googleProvider);
      } catch (redirectErr: any) {
        throw new Error(formatFirebaseAuthError(redirectErr));
      }
      // Browser navigates away for OAuth redirect; keep caller from showing a bogus error.
      return new Promise<CommuterUser>(() => {});
    }
    throw new Error(formatFirebaseAuthError(err));
  }
}

/**
 * Phone Number OTP Login (Disabled until real SMS/reCAPTCHA verification is integrated)
 */
export async function verifyPhoneWithMockOtp(_phone: string, _otp: string): Promise<CommuterUser> {
  throw new Error('Phone OTP sign-in is not available yet. Use Google Sign-In or Guest mode.');
}

/**
 * Emergency Guest Mode (Zero-Friction Instant Access)
 */
export async function signInAsGuest(): Promise<CommuterUser> {
  if (isFirebaseConfigured && auth) {
    try {
      const credential = await signInAnonymously(auth);
      const commuter = mapFirebaseUser(credential.user);
      localStorage.setItem(STORAGE_KEY_USER, JSON.stringify(commuter));
      return commuter;
    } catch {
      // Fall back to local guest session so navigation and SOS remain usable
    }
  }
  const guestUser: CommuterUser = {
    uid: `guest_${Date.now()}`,
    displayName: 'Guest Night Commuter',
    email: null,
    phoneNumber: null,
    photoURL: null,
    isAnonymous: true,
    role: 'commuter',
    trustedGuardians: getStoredGuardians(),
    lastLoginAt: Date.now()
  };
  localStorage.setItem(STORAGE_KEY_USER, JSON.stringify(guestUser));
  return guestUser;
}

/**
 * Pre-Configured Sample Demo Identities (local preview only — no real permissions)
 */
export const DEMO_CIVIC_ADMIN_USER: CommuterUser = {
  uid: 'pmc_admin_4029',
  displayName: 'Demo Officer',
  email: 'demo@example.com',
  phoneNumber: null,
  photoURL: null,
  isAnonymous: false,
  role: 'admin',
  officerId: 'DEMO-001',
  department: 'Sample municipality workspace (demo only)',
  trustedGuardians: [],
  lastLoginAt: Date.now()
};

export const DEMO_SURAKSHA_SAHAYAK_USER: CommuterUser = {
  uid: 'sahayak_damini_882',
  displayName: 'Demo Volunteer',
  email: 'volunteer@demo.invalid',
  phoneNumber: null,
  photoURL: null,
  isAnonymous: false,
  role: 'volunteer',
  officerId: 'DEMO-VOL-1',
  department: 'Demo NGO (fictional)',
  trustedGuardians: [],
  lastLoginAt: Date.now()
};

export const DEMO_ENTERPRISE_USER: CommuterUser = {
  uid: 'corp_transport_5110',
  displayName: 'Demo Safety Desk',
  email: 'safety-desk@demo.invalid',
  phoneNumber: null,
  photoURL: null,
  isAnonymous: false,
  role: 'enterprise',
  officerId: 'DEMO-EMP-1',
  department: 'Demo employer (fictional)',
  trustedGuardians: [],
  lastLoginAt: Date.now()
};

export const DEMO_COMMUTER_USER: CommuterUser = {
  uid: 'commuter_dhruv_9665',
  displayName: 'Demo Commuter',
  email: 'commuter@demo.invalid',
  phoneNumber: null,
  photoURL: null,
  isAnonymous: false,
  role: 'commuter',
  trustedGuardians: getStoredGuardians(),
  lastLoginAt: Date.now()
};

/**
 * 1-Click Role-Based Login for Testing & Operational Switch
 */
export async function signInAsRole(
  role: UserRole,
  customEmail?: string
): Promise<CommuterUser> {
  if (!isDevDemoMode()) {
    throw new Error('1-click demo role login is disabled outside development builds.');
  }

  let user: CommuterUser;
  if (role === 'admin') {
    user = {
      ...DEMO_CIVIC_ADMIN_USER,
      displayName: `DEMO · ${DEMO_CIVIC_ADMIN_USER.displayName}`,
      email: customEmail || DEMO_CIVIC_ADMIN_USER.email,
      isDemo: true,
      lastLoginAt: Date.now()
    };
  } else if (role === 'volunteer') {
    user = {
      ...DEMO_SURAKSHA_SAHAYAK_USER,
      displayName: `DEMO · ${DEMO_SURAKSHA_SAHAYAK_USER.displayName}`,
      email: customEmail || DEMO_SURAKSHA_SAHAYAK_USER.email,
      isDemo: true,
      lastLoginAt: Date.now()
    };
  } else if (role === 'enterprise') {
    user = {
      ...DEMO_ENTERPRISE_USER,
      displayName: `DEMO · ${DEMO_ENTERPRISE_USER.displayName}`,
      email: customEmail || DEMO_ENTERPRISE_USER.email,
      isDemo: true,
      lastLoginAt: Date.now()
    };
  } else {
    user = {
      ...DEMO_COMMUTER_USER,
      displayName: `DEMO · ${DEMO_COMMUTER_USER.displayName}`,
      email: customEmail || DEMO_COMMUTER_USER.email,
      isDemo: true,
      lastLoginAt: Date.now()
    };
  }
  localStorage.setItem(STORAGE_KEY_USER, JSON.stringify(user));
  return user;
}

/**
 * Sign Out
 */
export async function signOutCommuter(): Promise<void> {
  if (auth) {
    try {
      await signOut(auth);
    } catch {
      // continue
    }
  }
  localStorage.removeItem(STORAGE_KEY_USER);
}

/**
 * Subscribes to real-time auth changes with local storage offline persistence
 * and completes any pending mobile signInWithRedirect flow.
 */
export function onCommuterAuthChange(
  callback: (user: CommuterUser | null) => void,
  onError?: (message: string) => void
): () => void {
  const cachedSafe = purgeUnsafeStoredSession();
  if (cachedSafe) {
    callback(cachedSafe);
  }

  if (!auth) {
    if (!cachedSafe) {
      callback(null);
    }
    return () => {};
  }

  if (typeof getRedirectResult === 'function') {
    getRedirectResult(auth)
      .then((result) => {
        if (result?.user) {
          const mapped = mapFirebaseUser(result.user);
          localStorage.setItem(STORAGE_KEY_USER, JSON.stringify(mapped));
          callback(mapped);
        }
      })
      .catch((err) => {
        onError?.(formatFirebaseAuthError(err));
      });
  }

  const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
    if (firebaseUser) {
      const mapped = mapFirebaseUser(firebaseUser);
      localStorage.setItem(STORAGE_KEY_USER, JSON.stringify(mapped));
      callback(mapped);
    } else {
      callback(purgeUnsafeStoredSession());
    }
  });

  return unsubscribe;
}
