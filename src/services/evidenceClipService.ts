/**
 * Local-first evidence audio clip storage (pilot-flagged, strictly user-triggered).
 *
 * Privacy & honesty rules:
 * - ZERO automatic recording.
 * - ZERO cloud upload (stored strictly on this device in IndexedDB).
 * - Handles permission denied, missing MediaRecorder, iOS MIME fallbacks,
 *   60-second max cap, and IndexedDB quota-exceeded errors honestly.
 */

export const MAX_EVIDENCE_CLIP_SECONDS = 60;
const DB_NAME = 'lantern_evidence_clips_v1';
const STORE_NAME = 'clips';

const PREFERRED_AUDIO_MIMES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/ogg;codecs=opus',
];

export interface EvidenceClipRecord {
  id: string;
  createdAt: number;
  durationSeconds: number;
  mimeType: string;
  sizeBytes: number;
  coords: [number, number] | null;
  blob: Blob;
}

export type SaveClipResult =
  | { ok: true; record: EvidenceClipRecord }
  | { ok: false; reason: 'quota_exceeded' | 'storage_unavailable' };

export function selectAudioMimeType(
  isTypeSupported?: (mime: string) => boolean
): string {
  if (typeof isTypeSupported !== 'function') return '';
  for (const mime of PREFERRED_AUDIO_MIMES) {
    try {
      if (isTypeSupported(mime)) return mime;
    } catch {
      // keep probing fallback formats
    }
  }
  return '';
}

export function isEvidenceRecordingSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices?.getUserMedia === 'function' &&
    typeof (globalThis as { MediaRecorder?: unknown }).MediaRecorder === 'function'
  );
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('indexeddb_unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('indexeddb_open_failed'));
  });
}

export async function saveEvidenceClip(
  record: EvidenceClipRecord
): Promise<SaveClipResult> {
  let db: IDBDatabase | null = null;
  try {
    db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db!.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('write_failed'));
      tx.onabort = () => reject(tx.error ?? new Error('write_aborted'));
    });
    return { ok: true, record };
  } catch (err: unknown) {
    const name = err && typeof err === 'object' && 'name' in err ? String((err as { name: unknown }).name) : '';
    if (name === 'QuotaExceededError') {
      return { ok: false, reason: 'quota_exceeded' };
    }
    return { ok: false, reason: 'storage_unavailable' };
  } finally {
    db?.close();
  }
}

export async function listEvidenceClips(): Promise<EvidenceClipRecord[]> {
  let db: IDBDatabase | null = null;
  try {
    db = await openDb();
    return await new Promise<EvidenceClipRecord[]>((resolve, reject) => {
      const tx = db!.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const rows = (req.result as EvidenceClipRecord[]) ?? [];
        rows.sort((a, b) => b.createdAt - a.createdAt);
        resolve(rows);
      };
      req.onerror = () => reject(req.error ?? new Error('read_failed'));
    });
  } catch {
    return [];
  } finally {
    db?.close();
  }
}

export async function deleteEvidenceClip(id: string): Promise<boolean> {
  let db: IDBDatabase | null = null;
  try {
    db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db!.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('delete_failed'));
    });
    return true;
  } catch {
    return false;
  } finally {
    db?.close();
  }
}
