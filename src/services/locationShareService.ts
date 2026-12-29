/**
 * Lantern - guardian live location sharing (commuter side).
 *
 * - Opt-in only: starts after the user confirms, stops instantly on "Stop sharing", and ends by
 *   itself at the chosen expiry. The server wipes the position when sharing ends.
 * - The share link is  <origin>/?mode=track#<shareId>.<viewKey>  . The view key sits in the URL
 *   fragment, so it is never sent to servers in Referer headers or request logs.
 * - Positions are sent at most every 10 s (sooner after moving 25 m). Browsers may pause location
 *   while the screen is locked or the tab is in the background; the guardian page then shows how
 *   old the last position is rather than pretending it is live.
 * - Safe-arrival timer (optional): "reach by" a time. When it passes, Lantern asks "Are you
 *   safe?" here, and the guardian page shows the trip as overdue until "I've arrived" or "+15 min".
 *   If the phone dies, guardians keep seeing the last known position (server side).
 * - Low battery (15% or less): positions are sent every 30 s instead of 10 s to make the battery
 *   last; guardians see the battery level.
 */
import { apiUrl } from '../config/apiBase';
import { getSafetyLanguage } from '../i18n/safetyText';
import { safeVibrate } from '../utils/haptics';

export interface LocationShareSession {
  sessionId: string;
  isActive: boolean;
  trustedContactName: string;
  trustedContactPhone: string;
  coordinates: [number, number] | null;
  accuracyMeters: number | null;
  startedAt: number;
  lastUpdatedAt: number;
  /** Link for the guardian (live tracking page). */
  shareUrl: string;
  expiresAt: number;
  /** Time the server last confirmed a position (0 = none yet). */
  lastSentAt: number;
  sendStatus: 'idle' | 'ok' | 'retrying';
  sos: boolean;
  error: string | null;
  /** Reach-by time (ms), or 0 when no safe-arrival timer is set. */
  expectedBy: number;
  /** The reach-by time has passed without "I've arrived". */
  checkInDue: boolean;
  batteryLevel: number | null;
  lowBattery: boolean;
  /** Set when the person confirmed arrival (ms). */
  arrivedAt: number;
  /** Number of subscribed guardian devices whose push service accepted the latest SOS push (null if not reported). */
  lastPushAccepted: number | null;
  /** Timestamp (ms) when a guardian last tapped "I'm responding" (0 if none). */
  guardianRespondingAt: number;
  /** Optional short label sent by the responding guardian. */
  guardianRespondingLabel: string;
}

interface StoredShare {
  shareId: string;
  ownerToken: string;
  viewKey: string;
  expiresAt: number;
  startedAt: number;
  contactName: string;
  contactPhone: string;
  expectedBy?: number | null; // seconds
}

type LocationListener = (session: LocationShareSession) => void;

const STORAGE_KEY = 'lantern_live_share_v1';
const SEND_INTERVAL_MS = 10_000;
const LOW_BATTERY_SEND_INTERVAL_MS = 30_000;
const LOW_BATTERY_PERCENT = 15;
const SEND_DISTANCE_M = 25;

const EMPTY: LocationShareSession = {
  sessionId: '',
  isActive: false,
  trustedContactName: '',
  trustedContactPhone: '',
  coordinates: null,
  accuracyMeters: null,
  startedAt: 0,
  lastUpdatedAt: 0,
  shareUrl: '',
  expiresAt: 0,
  lastSentAt: 0,
  sendStatus: 'idle',
  sos: false,
  error: null,
  expectedBy: 0,
  checkInDue: false,
  batteryLevel: null,
  lowBattery: false,
  arrivedAt: 0,
  lastPushAccepted: null,
  guardianRespondingAt: 0,
  guardianRespondingLabel: ''
};

export function buildTrackingUrl(shareId: string, viewKey: string, origin?: string, lang?: string): string {
  const base = origin ?? (typeof window !== 'undefined' ? window.location.origin : '');
  const l = lang && lang !== 'en' ? `&lang=${encodeURIComponent(lang)}` : '';
  return `${base}/?mode=track${l}#${encodeURIComponent(shareId)}.${encodeURIComponent(viewKey)}`;
}

/** Parses "#<shareId>.<viewKey>" from a tracking URL fragment. */
export function parseTrackingHash(hash: string): { shareId: string; viewKey: string } | null {
  const raw = decodeURIComponent((hash || '').replace(/^#/, ''));
  const dot = raw.lastIndexOf('.');
  if (dot <= 0 || dot === raw.length - 1) return null;
  const shareId = raw.slice(0, dot);
  const viewKey = raw.slice(dot + 1);
  return /^[A-Za-z0-9_-]{8,64}$/.test(shareId) && /^[A-Za-z0-9_-]{8,64}$/.test(viewKey) ? { shareId, viewKey } : null;
}

function metersBetween(a: [number, number], b: [number, number]): number {
  const dLat = (b[0] - a[0]) * 111320;
  const dLon = (b[1] - a[1]) * 111320 * Math.cos((a[0] * Math.PI) / 180);
  return Math.sqrt(dLat * dLat + dLon * dLon);
}

function readStored(): StoredShare | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as StoredShare;
    return s && s.shareId && s.ownerToken && s.expiresAt * 1000 > Date.now() ? s : null;
  } catch {
    return null;
  }
}

function writeStored(s: StoredShare | null) {
  try {
    if (s) localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // storage unavailable: sharing still works for this page session
  }
}

class LocationShareService {
  private watchId: number | null = null;
  private expiryTimer: ReturnType<typeof setTimeout> | null = null;
  private checkInTimer: ReturnType<typeof setTimeout> | null = null;
  private listeners: Set<LocationListener> = new Set();
  private share: StoredShare | null = null;
  private lastSentCoords: [number, number] | null = null;
  private sending = false;
  private session: LocationShareSession = { ...EMPTY };

  public getSession(): LocationShareSession {
    return { ...this.session };
  }

  public subscribe(listener: LocationListener): () => void {
    this.listeners.add(listener);
    listener(this.getSession());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify() {
    const current = this.getSession();
    this.listeners.forEach(fn => fn(current));
  }

  private set(patch: Partial<LocationShareSession>) {
    this.session = { ...this.session, ...patch };
    this.notify();
  }

  /** Resumes a share that was active before a page reload (if it has not expired). */
  public resumeIfActive(): boolean {
    if (this.session.isActive) return true;
    const stored = readStored();
    if (!stored || typeof navigator === 'undefined' || !navigator.geolocation) return false;
    this.activate(stored);
    return true;
  }

  /**
   * Starts live sharing: checks location permission with a fresh fix, creates the share on the
   * server, then streams positions until stopped or expired.
   */
  public async startSharing(
    contactName = 'Guardian',
    contactPhone = '',
    opts: { durationMinutes?: number; displayName?: string; expectedInMinutes?: number | null } = {}
  ): Promise<LocationShareSession> {
    if (this.session.isActive) return this.getSession();
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      return this.fail('Location is not supported by this browser.');
    }
    const startUrl = apiUrl('/api/live-share/start');
    if (!startUrl) return this.fail('Live sharing needs the Lantern server, which is not configured for this build.');

    const first = await new Promise<GeolocationPosition>((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 });
    }).catch((error: GeolocationPositionError) => {
      const msg =
        error?.code === 1 ? 'Location permission was denied. Allow location access to share your trip.'
        : error?.code === 2 ? 'GPS signal unavailable. Make sure location services are on.'
        : 'Getting your location took too long. Try again.';
      return this.fail(msg);
    });

    let created: { share_id: string; owner_token: string; view_key: string; expires_at: number; expected_by?: number | null };
    try {
      const res = await fetch(startUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          display_name: (opts.displayName || 'Lantern user').slice(0, 40),
          expires_in_minutes: Math.min(480, Math.max(15, Math.round(opts.durationMinutes ?? 120))),
          ...(opts.expectedInMinutes ? { expected_in_minutes: Math.min(480, Math.max(5, Math.round(opts.expectedInMinutes))) } : {})
        })
      });
      if (!res.ok) {
        return this.fail(res.status === 429 ? 'Too many shares started recently. Try again later.' : 'The server could not start sharing. Nothing was shared.');
      }
      created = await res.json();
    } catch {
      return this.fail('Could not reach the Lantern server. Nothing was shared; check your connection.');
    }

    const stored: StoredShare = {
      shareId: created.share_id,
      ownerToken: created.owner_token,
      viewKey: created.view_key,
      expiresAt: created.expires_at,
      startedAt: Date.now(),
      contactName,
      contactPhone,
      expectedBy: created.expected_by ?? null
    };
    writeStored(stored);
    this.activate(stored);
    await this.handlePosition(first as GeolocationPosition, true);
    return this.getSession();
  }

  private fail(message: string): never {
    this.set({ error: message });
    throw new Error(message);
  }

  private activate(stored: StoredShare) {
    this.share = stored;
    this.lastSentCoords = null;
    this.session = {
      ...EMPTY,
      sessionId: stored.shareId,
      isActive: true,
      trustedContactName: stored.contactName,
      trustedContactPhone: stored.contactPhone,
      startedAt: stored.startedAt,
      shareUrl: buildTrackingUrl(stored.shareId, stored.viewKey, undefined, getSafetyLanguage()),
      expiresAt: stored.expiresAt * 1000,
      expectedBy: stored.expectedBy ? stored.expectedBy * 1000 : 0
    };
    this.notify();
    this.armCheckIn();

    this.watchId = navigator.geolocation.watchPosition(
      pos => { void this.handlePosition(pos, false); },
      err => {
        if (err.code === 1) this.set({ error: 'Location permission was turned off, so your guardian is not getting updates.' });
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 }
    );

    if (this.expiryTimer) clearTimeout(this.expiryTimer);
    this.expiryTimer = setTimeout(() => this.endLocally('Sharing ended at the time you chose.'), Math.max(0, stored.expiresAt * 1000 - Date.now()));
  }

  private async handlePosition(pos: GeolocationPosition, force: boolean, sos?: boolean) {
    if (!this.share) return;
    const coords: [number, number] = [pos.coords.latitude, pos.coords.longitude];
    this.set({ coordinates: coords, accuracyMeters: Math.round(pos.coords.accuracy), lastUpdatedAt: Date.now() });

    const interval = this.session.lowBattery ? LOW_BATTERY_SEND_INTERVAL_MS : SEND_INTERVAL_MS;
    const due =
      force || sos !== undefined ||
      !this.lastSentCoords ||
      Date.now() - this.session.lastSentAt >= interval ||
      metersBetween(this.lastSentCoords, coords) >= SEND_DISTANCE_M;
    if (!due || (this.sending && sos === undefined)) return;
    await this.send(coords, pos.coords.accuracy, sos);
  }

  private async send(coords: [number, number], accuracy: number, sos?: boolean) {
    if (!this.share) return;
    const url = apiUrl(`/api/live-share/${encodeURIComponent(this.share.shareId)}/update`);
    if (!url) return;
    this.sending = true;
    let battery: number | undefined;
    try {
      const b = await (navigator as any).getBattery?.();
      if (b && typeof b.level === 'number') {
        battery = Math.round(b.level * 100);
        const charging = Boolean(b.charging);
        this.set({ batteryLevel: battery, lowBattery: !charging && battery <= LOW_BATTERY_PERCENT });
      }
    } catch {
      // battery API unavailable
    }
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.share.ownerToken}` },
        body: JSON.stringify({ lat: coords[0], lon: coords[1], accuracy_m: Math.round(accuracy), battery, ...(sos !== undefined ? { sos } : {}) })
      });
      if (res.status === 410 || res.status === 404) {
        this.endLocally('This share has ended.');
        return;
      }
      if (res.ok) {
        const data = await res.json().catch(() => ({})) as {
          push_accepted?: number | null;
          guardian_responding_at?: number | null;
          guardian_responding_label?: string | null;
        };
        this.lastSentCoords = coords;
        const patch: Partial<LocationShareSession> = {
          lastSentAt: Date.now(),
          sendStatus: 'ok',
          error: null,
          ...(sos !== undefined ? { sos } : {}),
        };
        if (sos === false) {
          patch.lastPushAccepted = null;
          patch.guardianRespondingAt = 0;
          patch.guardianRespondingLabel = '';
        } else {
          if (typeof data.push_accepted === 'number') {
            patch.lastPushAccepted = data.push_accepted;
          }
          if (typeof data.guardian_responding_at === 'number') {
            patch.guardianRespondingAt = data.guardian_responding_at * 1000;
            patch.guardianRespondingLabel = typeof data.guardian_responding_label === 'string' ? data.guardian_responding_label : '';
          }
        }
        this.set(patch);
      } else if (res.status !== 429) {
        this.set({ sendStatus: 'retrying' });
      }
    } catch {
      this.set({ sendStatus: 'retrying' });
    } finally {
      this.sending = false;
    }
  }

  /** Flags (or clears) SOS on an active share so the guardian page shows it immediately. */
  public async setSos(active: boolean): Promise<boolean> {
    if (!this.share || !this.session.coordinates) return false;
    await this.send(this.session.coordinates, this.session.accuracyMeters ?? 0, active);
    return this.session.sos === active && this.session.sendStatus === 'ok';
  }

  /** Polls the existing share view endpoint using viewKey so the wearer sees "I'm responding" replies even while stationary. */
  public async pollGuardianReply(): Promise<void> {
    if (!this.share) return;
    const url = apiUrl(`/api/live-share/${encodeURIComponent(this.share.shareId)}`);
    if (!url) return;
    try {
      const res = await fetch(url, {
        headers: { 'X-View-Key': this.share.viewKey, Accept: 'application/json' },
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = await res.json() as {
        guardian_responding_at?: number | null;
        guardian_responding_label?: string | null;
      };
      if (typeof data.guardian_responding_at === 'number') {
        this.set({
          guardianRespondingAt: data.guardian_responding_at * 1000,
          guardianRespondingLabel: typeof data.guardian_responding_label === 'string' ? data.guardian_responding_label : '',
        });
      }
    } catch {
      // transient network failure — next poll will retry
    }
  }

  private armCheckIn() {
    if (this.checkInTimer) clearTimeout(this.checkInTimer);
    this.checkInTimer = null;
    const at = this.session.expectedBy;
    if (!at || !this.session.isActive) return;
    const fire = () => {
      if (!this.session.isActive) return;
      this.set({ checkInDue: true });
      safeVibrate([400, 200, 400, 200, 800]);
    };
    const wait = at - Date.now();
    if (wait <= 0) fire();
    else this.checkInTimer = setTimeout(fire, Math.min(wait, 2_147_000_000));
  }

  /** Moves the reach-by time later ("I need more time"). */
  public async extendCheckIn(extraMinutes = 15): Promise<boolean> {
    if (!this.share) return false;
    const url = apiUrl(`/api/live-share/${encodeURIComponent(this.share.shareId)}/extend`);
    if (!url) return false;
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.share.ownerToken}` },
        body: JSON.stringify({ extra_minutes: extraMinutes })
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        this.set({ error: body?.detail || 'Could not add time. Your guardian may see you as late.' });
        return false;
      }
      const data = await res.json();
      this.share = { ...this.share, expectedBy: data.expected_by, expiresAt: data.expires_at };
      writeStored(this.share);
      this.set({ expectedBy: data.expected_by * 1000, expiresAt: data.expires_at * 1000, checkInDue: false, error: null });
      if (this.expiryTimer) clearTimeout(this.expiryTimer);
      this.expiryTimer = setTimeout(() => this.endLocally('Sharing ended at the time you chose.'), Math.max(0, data.expires_at * 1000 - Date.now()));
      this.armCheckIn();
      return true;
    } catch {
      this.set({ error: 'No connection: could not add time. Your guardian may see you as late.' });
      return false;
    }
  }

  /** "I've arrived safely": tells guardians, stops sharing and deletes the shared position. */
  public async confirmArrived(): Promise<boolean> {
    const share = this.share;
    if (!share) return false;
    const url = apiUrl(`/api/live-share/${encodeURIComponent(share.shareId)}/arrived`);
    let ok = false;
    if (url) {
      try {
        const res = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${share.ownerToken}` }, keepalive: true });
        ok = res.ok;
      } catch {
        ok = false;
      }
    }
    if (!ok) {
      this.set({ error: 'No connection: your guardian has not been told you arrived. Try again, or call them.' });
      return false;
    }
    this.endLocally(null);
    this.set({ arrivedAt: Date.now() });
    return true;
  }

  private endLocally(message: string | null) {
    if (this.checkInTimer) clearTimeout(this.checkInTimer);
    this.checkInTimer = null;
    if (this.watchId !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(this.watchId);
    }
    this.watchId = null;
    if (this.expiryTimer) clearTimeout(this.expiryTimer);
    this.expiryTimer = null;
    this.share = null;
    writeStored(null);
    this.session = {
      ...this.session,
      isActive: false,
      sendStatus: 'idle',
      sos: false,
      checkInDue: false,
      lastPushAccepted: null,
      guardianRespondingAt: 0,
      guardianRespondingLabel: '',
      error: message
    };
    this.notify();
  }

  /** Stops sharing now; the server deletes the shared position. */
  public stopSharing() {
    const share = this.share;
    this.endLocally(null);
    if (!share) return;
    const url = apiUrl(`/api/live-share/${encodeURIComponent(share.shareId)}/stop`);
    if (url) {
      fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${share.ownerToken}` }, keepalive: true }).catch(() => {
        // If this fails the share still expires on the server at its end time.
      });
    }
  }
}

export const locationShareService = new LocationShareService();
