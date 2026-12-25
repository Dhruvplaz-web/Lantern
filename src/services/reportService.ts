import { apiUrl } from '../config/apiBase';
import { auth, isFirebaseConfigured } from '../config/firebase';
import { CitizenReport } from '../types/routing';

/**
 * Crowdsourced hazard reports go through the backend (/api/reports), which verifies the user's
 * login token, rate-limits per account and IP, and only lets a report affect routing once several
 * DIFFERENT verified accounts report the same spot (quorum).
 */

export type ReportSubmitOutcome =
  | { ok: true; report: CitizenReport; affectsRouting: boolean; quorumCount: number; quorumRequired: number; message: string }
  | { ok: false; reason: 'offline' | 'rate_limited' | 'duplicate' | 'invalid' | 'auth_required' | 'server_error'; message: string };

async function getVerifiedIdToken(): Promise<string | null> {
  if (!isFirebaseConfigured || !auth?.currentUser) return null;
  try {
    return await auth.currentUser.getIdToken();
  } catch {
    return null;
  }
}

const HTML_ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#x27;': "'", '&#39;': "'" };

/** The backend stores text HTML-escaped; decode once so the UI can escape exactly once when rendering. */
export function decodeServerText(s: unknown): string {
  if (typeof s !== 'string') return '';
  return s.replace(/&(amp|lt|gt|quot|#x27|#39);/g, m => HTML_ENTITIES[m] ?? m);
}

export function escapeHtml(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const SAFE_PHOTO_RE = /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

export function isSafePhotoDataUrl(url: unknown): url is string {
  return typeof url === 'string' && SAFE_PHOTO_RE.test(url);
}

function toCitizenReport(raw: any): CitizenReport | null {
  const c = raw?.coordinates;
  if (!Array.isArray(c) || c.length !== 2 || !Number.isFinite(Number(c[0])) || !Number.isFinite(Number(c[1]))) return null;
  const lat = Number(c[0]);
  const lng = Number(c[1]);
  const reportedAt = typeof raw.reportedAt === 'number' ? raw.reportedAt : Date.parse(String(raw.reportedAt || '')) || Date.now();
  const category = ['broken_lamp', 'deserted_stretch', 'harassment_crowd', 'cctv_blindspot', 'pothole_hazard', 'other'].includes(raw.category)
    ? raw.category
    : 'other';
  return {
    id: String(raw.id),
    category,
    title: decodeServerText(raw.title),
    description: decodeServerText(raw.description),
    coordinates: [lat, lng],
    reportedAt,
    status: 'pending',
    upvotes: Number(raw.quorum_count ?? raw.upvotes ?? 1) || 1,
    urgency: raw.urgency === 'high' || raw.urgency === 'low' ? raw.urgency : 'medium',
    landmarkName: `Near (${lat.toFixed(4)}, ${lng.toFixed(4)})`,
    photoUrl: isSafePhotoDataUrl(raw.photoUrl) ? raw.photoUrl : undefined,
    affectsRouting: Boolean(raw.affects_routing),
    quorumCount: Number(raw.quorum_count ?? 1),
    quorumRequired: Number(raw.quorum_required ?? 3)
  };
}

export async function submitCitizenReport(report: CitizenReport): Promise<ReportSubmitOutcome> {
  const url = apiUrl('/api/reports');
  if (!url) {
    return { ok: false, reason: 'offline', message: 'Reporting needs the Lantern server, which is not configured for this build. Nothing was saved.' };
  }
  const title = report.title.trim().length >= 3 ? report.title.trim() : 'Community safety report';
  const description = report.description.trim().length >= 5 ? report.description.trim() : `${title} (no details given)`;
  const body = {
    title: title.slice(0, 150),
    category: report.category,
    urgency: report.urgency,
    description: (report.otherCategoryDetail ? `[${report.otherCategoryDetail}] ` : '') + description.slice(0, 900),
    photoUrl: isSafePhotoDataUrl(report.photoUrl) ? report.photoUrl : null,
    coordinates: report.coordinates
  };
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const token = await getVerifiedIdToken();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: controller.signal
    });
    clearTimeout(timer);
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 || res.status === 403 || res.status === 503) {
      return {
        ok: false,
        reason: 'auth_required',
        message: typeof data?.detail === 'string' && /sign in|verify|account|expired/i.test(data.detail)
          ? data.detail
          : 'Sign in with a verified account (e.g. Google) to submit hazard reports.'
      };
    }
    if (res.status === 429) return { ok: false, reason: 'rate_limited', message: 'Too many reports from your account or connection. Please wait and try again.' };
    if (res.status === 409) return { ok: false, reason: 'duplicate', message: typeof data?.detail === 'string' ? data.detail : 'You already reported this spot recently.' };
    if (res.status === 422) return { ok: false, reason: 'invalid', message: 'The report could not be accepted (check the location is in India and the photo is a normal image).' };
    if (!res.ok) return { ok: false, reason: 'server_error', message: 'The server could not save your report. Nothing was saved; please try again.' };
    const parsed = toCitizenReport(data?.report);
    if (!parsed) return { ok: false, reason: 'server_error', message: 'Unexpected server response. Please try again.' };
    return {
      ok: true,
      report: parsed,
      affectsRouting: Boolean(parsed.affectsRouting),
      quorumCount: parsed.quorumCount ?? 1,
      quorumRequired: parsed.quorumRequired ?? 3,
      message: typeof data?.message === 'string' ? data.message : 'Report saved.'
    };
  } catch {
    return { ok: false, reason: 'offline', message: 'Could not reach the Lantern server. Nothing was saved; check your connection and try again.' };
  }
}

export async function fetchNearbyReports(center: [number, number], radiusMeters = 10000): Promise<CitizenReport[] | null> {
  const url = apiUrl(`/api/reports?lat=${center[0].toFixed(5)}&lon=${center[1].toFixed(5)}&radius_meters=${Math.round(radiusMeters)}`);
  if (!url) return null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const res = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = await res.json();
    if (!Array.isArray(data?.reports)) return null;
    return data.reports.map(toCitizenReport).filter((r: CitizenReport | null): r is CitizenReport => r !== null);
  } catch {
    return null;
  }
}
