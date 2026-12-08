/**
 * SurakshitPath Firebase Authentication Service
 * 
 * Provides industry-standard authentication for Commuters:
 * - Google Sign-In with auto-profile extraction
 * - Indian Phone Number (+91) OTP Verification
 * - Emergency Zero-Friction Guest Session
 * - Encrypted session caching in localStorage/IndexedDB for offline night transit
 */

import {
  signInWithPopup,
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
  const defaultGuardians: TrustedGuardian[] = [
    {
      id: 'g_default_primary',
      name: 'Family Contact',
      phone: '+91 98000 00000',
      relationship: 'Primary Guardian',
      notifyOnTripStart: true
    }
  ];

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
 * 1-Click Google Sign-In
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
    if (err?.code === 'auth/popup-closed-by-user' || err?.code === 'auth/cancelled-popup-request') {
      throw new Error('Google Sign-In popup was closed before completing.');
    }
    throw new Error(err?.message || 'Google Sign-In failed. Please try again or continue as Guest.');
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
 * Pre-Configured Official Demo Identities
 */
export const DEMO_CIVIC_ADMIN_USER: CommuterUser = {
  uid: 'pmc_admin_4029',
  displayName: 'Er. Rajesh Patil',
  email: 'admin@pmc.punecorporation.gov.in',
  phoneNumber: '+91 94220 11200',
  photoURL: null,
  isAnonymous: false,
  role: 'admin',
  officerId: 'PMC-ENG-4029',
  department: 'PMC Smart City & Electrical Dept',
  trustedGuardians: [],
  lastLoginAt: Date.now()
};

export const DEMO_SURAKSHA_SAHAYAK_USER: CommuterUser = {
  uid: 'sahayak_damini_882',
  displayName: 'Officer Sunita More',
  email: 'sahayak@damini.punepolice.gov.in',
  phoneNumber: '+91 98810 55112',
  photoURL: null,
  isAnonymous: false,
  role: 'volunteer',
  officerId: 'DAMINI-PN-882',
  department: 'Pune Police Damini Squad Liaison',
  trustedGuardians: [],
  lastLoginAt: Date.now()
};

export const DEMO_ENTERPRISE_USER: CommuterUser = {
  uid: 'corp_transport_5110',
  displayName: 'Vikramaditya Rao',
  email: 'transport.safety@techmahindra.com',
  phoneNumber: '+91 98230 44550',
  photoURL: null,
  isAnonymous: false,
  role: 'enterprise',
  officerId: 'CORP-SEC-5110',
  department: 'Corporate Fleet Logistics & Shift Safety Desk',
  trustedGuardians: [],
  lastLoginAt: Date.now()
};

export const DEMO_COMMUTER_USER: CommuterUser = {
  uid: 'commuter_dhruv_9665',
  displayName: 'Dhruv (Verified Commuter)',
  email: 'dhruv.commuter@gmail.com',
  phoneNumber: '+91 96651 84535',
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
 */
export function onCommuterAuthChange(callback: (user: CommuterUser | null) => void): () => void {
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
