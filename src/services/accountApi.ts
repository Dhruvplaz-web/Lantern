/**
 * Calls to Lantern's account, organisation and civic endpoints with the signed-in user's Firebase
 * ID token. The server verifies the token and decides what the user may see; nothing here grants
 * access by itself.
 */
import { apiUrl } from '../config/apiBase';
import { auth, isFirebaseConfigured } from '../config/firebase';

export type OrgType = 'municipality' | 'employer' | 'ngo';
export type OrgRole = 'owner' | 'admin' | 'member';
export type ReportStatus = 'pending' | 'acknowledged' | 'in_progress' | 'fixed' | 'not_reproducible' | 'duplicate';

export interface OrgArea { lat: number; lon: number; radius_km: number }
export interface Membership { id: string; name: string; type: OrgType; area: OrgArea | null; role: OrgRole }
export interface Me { uid: string; email: string | null; email_verified: boolean; name: string | null; platform_admin: boolean; memberships: Membership[] }

export interface Member { uid: string; role: OrgRole; email: string | null; display_name: string | null; last_seen_at: number | null }
export interface PendingInvite { id: string; email: string; role: OrgRole; created_at: number; expires_at: number }

export interface CivicReport {
  id: string;
  title: string;
  category: string;
  urgency: string;
  description: string;
  has_photo: boolean;
  coordinates: [number, number];
  status: ReportStatus;
  status_updated_at: number | null;
  public_note: string | null;
  reported_at: number | null;
  reporters_nearby: number;
}
export interface ReportEvent { created_at: number; from_status: string | null; to_status: string; note: string | null; public_note: string | null; email: string | null; display_name: string | null }
export interface CivicSummary { days: number; total: number; by_status: Record<string, number>; open: number; median_hours_to_first_response: number | null; responded: number }

export class AccountApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function idToken(): Promise<string | null> {
  if (!isFirebaseConfigured || !auth?.currentUser) return null;
  try {
    return await auth.currentUser.getIdToken();
  } catch {
    return null;
  }
}

export async function accountRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const url = apiUrl(path);
  if (!url) throw new AccountApiError(0, 'The Lantern server is not configured for this build.');
  const token = await idToken();
  const headers: Record<string, string> = { Accept: 'application/json', ...(init.headers as Record<string, string> | undefined) };
  if (init.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  let res: Response;
  try {
    res = await fetch(url, { ...init, headers });
  } catch {
    throw new AccountApiError(0, 'Could not reach the Lantern server. Check your connection.');
  }
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    const detail = typeof data?.detail === 'string' ? data.detail
      : res.status === 401 ? 'Please sign in.'
      : res.status === 403 ? 'You do not have permission for this.'
      : res.status === 404 ? 'Not found.'
      : 'Something went wrong on the server.';
    throw new AccountApiError(res.status, detail);
  }
  const type = res.headers.get('content-type') || '';
  return (type.includes('application/json') ? res.json() : (res.text() as unknown)) as Promise<T>;
}

export const accountApi = {
  status: () => accountRequest<{ configured: boolean }>('/api/accounts/status'),
  me: () => accountRequest<Me>('/api/me'),
  createOrg: (body: { name: string; type: OrgType; area?: OrgArea }) =>
    accountRequest<Membership>('/api/orgs', { method: 'POST', body: JSON.stringify(body) }),
  updateOrg: (orgId: string, body: { name?: string; area?: OrgArea }) =>
    accountRequest<Membership>(`/api/orgs/${encodeURIComponent(orgId)}`, { method: 'PATCH', body: JSON.stringify(body) }),
  members: (orgId: string) =>
    accountRequest<{ members: Member[]; pending_invites: PendingInvite[] }>(`/api/orgs/${encodeURIComponent(orgId)}/members`),
  invite: (orgId: string, email: string, role: OrgRole) =>
    accountRequest<{ id: string; token: string; email: string; role: OrgRole; expires_at: number }>(
      `/api/orgs/${encodeURIComponent(orgId)}/invites`, { method: 'POST', body: JSON.stringify({ email, role }) }),
  revokeInvite: (orgId: string, inviteId: string) =>
    accountRequest<{ ok: boolean }>(`/api/orgs/${encodeURIComponent(orgId)}/invites/${encodeURIComponent(inviteId)}`, { method: 'DELETE' }),
  acceptInvite: (token: string) =>
    accountRequest<Membership>('/api/invites/accept', { method: 'POST', body: JSON.stringify({ token }) }),
  changeRole: (orgId: string, uid: string, role: OrgRole) =>
    accountRequest<{ ok: boolean }>(`/api/orgs/${encodeURIComponent(orgId)}/members/${encodeURIComponent(uid)}`, { method: 'PUT', body: JSON.stringify({ role }) }),
  removeMember: (orgId: string, uid: string) =>
    accountRequest<{ ok: boolean }>(`/api/orgs/${encodeURIComponent(orgId)}/members/${encodeURIComponent(uid)}`, { method: 'DELETE' }),

  civicReports: (orgId: string, status = 'open', days = 30) =>
    accountRequest<{ count: number; reports: CivicReport[] }>(`/api/civic/${encodeURIComponent(orgId)}/reports?status=${status}&days=${days}`),
  civicReport: (orgId: string, reportId: string) =>
    accountRequest<{ report: CivicReport & { photo_url: string | null }; history: ReportEvent[] }>(
      `/api/civic/${encodeURIComponent(orgId)}/reports/${encodeURIComponent(reportId)}`),
  civicSetStatus: (orgId: string, reportId: string, body: { status: ReportStatus; note?: string; public_note?: string }) =>
    accountRequest<{ ok: boolean }>(`/api/civic/${encodeURIComponent(orgId)}/reports/${encodeURIComponent(reportId)}/status`, { method: 'POST', body: JSON.stringify(body) }),
  civicSummary: (orgId: string, days = 30) =>
    accountRequest<CivicSummary>(`/api/civic/${encodeURIComponent(orgId)}/summary?days=${days}`),
  civicCsv: (orgId: string, days = 90) =>
    accountRequest<string>(`/api/civic/${encodeURIComponent(orgId)}/reports.csv?days=${days}`)
};

export function inviteLink(token: string, origin?: string): string {
  const base = origin ?? (typeof window !== 'undefined' ? window.location.origin : '');
  return `${base}/?invite=${encodeURIComponent(token)}`;
}

export const STATUS_LABELS: Record<ReportStatus, string> = {
  pending: 'New',
  acknowledged: 'Acknowledged',
  in_progress: 'In progress',
  fixed: 'Fixed',
  not_reproducible: 'Could not find problem',
  duplicate: 'Duplicate'
};
