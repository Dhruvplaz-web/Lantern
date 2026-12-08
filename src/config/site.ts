/**
 * Site identity and contact details, configured per deployment (no domain is assumed).
 *   VITE_SITE_URL       e.g. https://your-lantern-domain   (used for share links / previews)
 *   VITE_CONTACT_EMAIL  general + accessibility contact
 *   VITE_PRIVACY_EMAIL  grievance / data-protection contact (falls back to VITE_CONTACT_EMAIL)
 * When an email is not configured, the UI points to the project's public GitHub issues instead
 * of showing an address nobody reads.
 */

function readEnv(name: string): string {
  const metaEnv = (import.meta as any).env || {};
  const procEnv: Record<string, any> = (globalThis as any).process?.env || {};
  const raw = procEnv[name] !== undefined ? procEnv[name] : metaEnv[name];
  return typeof raw === 'string' ? raw.trim() : '';
}

const EMAIL_RE = /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/;

function readEmail(name: string): string | null {
  const v = readEnv(name);
  return EMAIL_RE.test(v) ? v : null;
}

export const PROJECT_ISSUES_URL = 'https://github.com/Dhruvplaz-web/Lantern/issues';

export function getSiteConfig() {
  const siteUrlRaw = readEnv('VITE_SITE_URL').replace(/\/+$/, '');
  const contactEmail = readEmail('VITE_CONTACT_EMAIL');
  return {
    siteUrl: /^https:\/\//i.test(siteUrlRaw) ? siteUrlRaw : null,
    contactEmail,
    privacyEmail: readEmail('VITE_PRIVACY_EMAIL') || contactEmail,
    issuesUrl: PROJECT_ISSUES_URL
  };
}
