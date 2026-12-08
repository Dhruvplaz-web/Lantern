import { Capacitor } from '@capacitor/core';

let warnedMissingNativeBase = false;

/**
 * Resolves the API base URL for all frontend service calls:
 * 1. Explicit VITE_API_BASE_URL (trimmed, trailing slashes removed).
 * 2. DEV mode: '' because vite.config.ts proxies /api to http://127.0.0.1:8000.
 * 3. Native Capacitor build without VITE_API_BASE_URL: null (cannot use relative /api).
 * 4. Production web (e.g. Vercel): '' (same-origin /api).
 */
export function getApiBase(): string | null {
  const metaEnv = (import.meta as any).env || {};
  const procEnv: Record<string, any> = (globalThis as any).process?.env || {};

  const rawConfigured = procEnv.VITE_API_BASE_URL !== undefined ? procEnv.VITE_API_BASE_URL : metaEnv.VITE_API_BASE_URL;
  const configured = typeof rawConfigured === 'string' ? rawConfigured.trim() : '';
  if (configured.length > 0) {
    return configured.replace(/\/+$/, '');
  }

  const isDev = procEnv.DEV !== undefined
    ? procEnv.DEV === true || procEnv.DEV === 'true'
    : Boolean(metaEnv.DEV);
  if (isDev) {
    return '';
  }

  try {
    if (Capacitor.isNativePlatform()) {
      return null;
    }
  } catch {
    // Capacitor unavailable in non-browser/test environments
  }

  return '';
}

/**
 * Builds a full API URL for a given path (e.g. '/api/mappls/route'),
 * or returns null when running natively without VITE_API_BASE_URL configured.
 */
export function apiUrl(path: string): string | null {
  const base = getApiBase();
  if (base === null) {
    if (!warnedMissingNativeBase) {
      warnedMissingNativeBase = true;
      console.warn('[apiBase] VITE_API_BASE_URL is not configured for this native build; skipping backend API fetch.');
    }
    return null;
  }

  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${base}${normalizedPath}`;
}
