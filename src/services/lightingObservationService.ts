import { apiUrl } from '../config/apiBase';

export type LightingStatus = 'lit' | 'dim' | 'dark' | 'broken_lamp';

export interface LightingObservationPayload {
  lat: number;
  lon: number;
  status: LightingStatus;
  note?: string;
}

export interface LightingSubmitResult {
  ok: boolean;
  needsAuth?: boolean;
  message: string;
}

/**
 * Submits an opt-in street-lighting observation (`POST /api/lighting/observations`).
 * Always stored as `pending` review on the server — never alters route ratings until approved.
 */
export async function submitLightingObservation(
  payload: LightingObservationPayload,
  idToken: string | null
): Promise<LightingSubmitResult> {
  if (!idToken) {
    return {
      ok: false,
      needsAuth: true,
      message: 'Sign in first to submit a dated lighting observation.',
    };
  }
  const url = apiUrl('/api/lighting/observations');
  if (!url) {
    return { ok: false, message: 'Backend API is not configured.' };
  }
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        lat: payload.lat,
        lon: payload.lon,
        status: payload.status,
        note: (payload.note || '').trim().slice(0, 240),
      }),
    });
    if (res.status === 401 || res.status === 403) {
      return { ok: false, needsAuth: true, message: 'Please sign in again to submit an observation.' };
    }
    if (res.status === 429) {
      return { ok: false, message: 'Hourly observation limit reached. Please try again later.' };
    }
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      return { ok: false, message: err.detail || 'Could not save observation.' };
    }
    return {
      ok: true,
      message: 'Saved as pending review. It will not affect route ratings until approved.',
    };
  } catch {
    return { ok: false, message: 'Offline or server unreachable. Observation was not saved.' };
  }
}
