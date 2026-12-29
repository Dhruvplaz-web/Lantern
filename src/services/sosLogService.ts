/**
 * Offline-first emergency event log (device localStorage + backend sync).
 *
 * - Always saves immediately to localStorage (works offline and when logged out).
 * - Mirrors to POST /api/sos/events using an anonymous random per-device token.
 * - Never claims police or emergency services were automatically dispatched.
 */
import { apiUrl } from '../config/apiBase';
import { encodeDigipin } from '../utils/digipin';

export type SosLogChannel =
  | 'call_112'
  | 'call_station'
  | 'sms'
  | 'whatsapp'
  | 'police_draft'
  | 'live_share'
  | 'manual_post';

export interface SosLogEntry {
  id: string;
  channel: SosLogChannel;
  lat: number | null;
  lon: number | null;
  accuracyM: number | null;
  digipin: string | null;
  stationName: string | null;
  routeName: string | null;
  note: string | null;
  createdAt: number;
  synced: boolean;
  serverEventId: string | null;
}

const LOG_KEY = 'surakshit_sos_log_v1';
const TOKEN_KEY = 'surakshit_device_token_v1';
const MAX_LOCAL_ENTRIES = 50;

function getOrCreateDeviceToken(): string {
  try {
    const existing = localStorage.getItem(TOKEN_KEY);
    if (existing && existing.length >= 16) return existing;
    const rand =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `dev_${crypto.randomUUID().replace(/-/g, '')}`
        : `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 16)}`;
    localStorage.setItem(TOKEN_KEY, rand);
    return rand;
  } catch {
    return `dev_${Date.now().toString(36)}_ephemeral`;
  }
}

export function readSosLog(): SosLogEntry[] {
  try {
    const raw = localStorage.getItem(LOG_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, MAX_LOCAL_ENTRIES) : [];
  } catch {
    return [];
  }
}

function writeSosLog(entries: SosLogEntry[]): void {
  try {
    localStorage.setItem(LOG_KEY, JSON.stringify(entries.slice(0, MAX_LOCAL_ENTRIES)));
  } catch {
    // ignore storage quota errors so SOS calling/messaging is never blocked
  }
}

async function postOneToServer(entry: SosLogEntry, signal?: AbortSignal): Promise<{ ok: boolean; eventId?: string }> {
  const url = apiUrl('/api/sos/events');
  if (!url) return { ok: false };
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Device-Token': getOrCreateDeviceToken(),
      },
      body: JSON.stringify({
        channel: entry.channel,
        lat: entry.lat,
        lon: entry.lon,
        accuracy_m: entry.accuracyM,
        digipin: entry.digipin,
        station_name: entry.stationName,
        route_name: entry.routeName,
        note: entry.note,
      }),
      signal,
    });
    if (!res.ok) return { ok: false };
    const data = await res.json().catch(() => ({}));
    return { ok: true, eventId: typeof data?.event_id === 'string' ? data.event_id : undefined };
  } catch {
    return { ok: false };
  }
}

export async function recordSosEvent(input: {
  channel: SosLogChannel;
  coords?: [number, number] | null;
  accuracyM?: number | null;
  stationName?: string | null;
  routeName?: string | null;
  note?: string | null;
}): Promise<SosLogEntry> {
  const coords = input.coords && (input.coords[0] !== 0 || input.coords[1] !== 0) ? input.coords : null;
  const entry: SosLogEntry = {
    id: `loc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    channel: input.channel,
    lat: coords ? Number(coords[0].toFixed(6)) : null,
    lon: coords ? Number(coords[1].toFixed(6)) : null,
    accuracyM: typeof input.accuracyM === 'number' && Number.isFinite(input.accuracyM) ? Math.round(input.accuracyM) : null,
    digipin: coords ? encodeDigipin(coords[0], coords[1]) : null,
    stationName: input.stationName?.trim() || null,
    routeName: input.routeName?.trim() || null,
    note: input.note?.trim().slice(0, 300) || null,
    createdAt: Date.now(),
    synced: false,
    serverEventId: null,
  };

  const current = readSosLog();
  writeSosLog([entry, ...current]);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const result = await postOneToServer(entry, controller.signal);
    if (result.ok) {
      entry.synced = true;
      entry.serverEventId = result.eventId ?? null;
      const updated = readSosLog().map((e) => (e.id === entry.id ? entry : e));
      writeSosLog(updated);
    }
  } finally {
    clearTimeout(timer);
  }
  return entry;
}

export async function syncPendingSosEvents(): Promise<number> {
  const entries = readSosLog();
  let syncedNow = 0;
  const next = [...entries];
  for (let i = 0; i < next.length; i++) {
    if (next[i].synced) continue;
    const result = await postOneToServer(next[i]);
    if (result.ok) {
      next[i] = { ...next[i], synced: true, serverEventId: result.eventId ?? null };
      syncedNow++;
    }
  }
  if (syncedNow > 0) writeSosLog(next);
  return syncedNow;
}
