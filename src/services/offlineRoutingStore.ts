import { RouteOption, SafeHaven } from '../types/routing';

const DB_NAME = 'SurakshitPath_OfflineStore';
const DB_VERSION = 1;
const STORE_NAME = 'active_corridors';

export interface StoredOfflineCorridor {
  id: string;
  timestamp: number;
  route: RouteOption;
  havens: SafeHaven[];
  emergencyContacts?: Array<{ name: string; phone: string }>;
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB not supported in current environment'));
      return;
    }

    const request = window.indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Persists an active navigation corridor with its turn instructions and nearby refuges
 * into IndexedDB for 100% offline navigation in zero-signal areas.
 */
export async function saveOfflineCorridor(
  route: RouteOption,
  havens: SafeHaven[],
  emergencyContacts?: Array<{ name: string; phone: string }>
): Promise<void> {
  try {
    const db = await openDatabase();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);

    const record: StoredOfflineCorridor = {
      id: 'active_corridor',
      timestamp: Date.now(),
      route,
      havens,
      emergencyContacts
    };

    store.put(record);

    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });

    // Also maintain a backup in localStorage for instant synchronous hydration
    try {
      localStorage.setItem('surakshit_offline_corridor_active', JSON.stringify({
        id: route.id,
        name: route.name,
        timestamp: Date.now(),
        coordinatesCount: route.coordinates.length,
        havensCount: havens.length
      }));
    } catch {
      // ignore quota
    }
  } catch (err) {
    console.warn('[OfflineStore] Failed to persist corridor to IndexedDB:', err);
  }
}

/**
 * Retrieves the cached offline corridor when mobile connectivity drops.
 */
export async function getOfflineCorridor(): Promise<StoredOfflineCorridor | null> {
  try {
    const db = await openDatabase();
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const request = store.get('active_corridor');

    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error);
    });
  } catch (err) {
    console.warn('[OfflineStore] Failed to read corridor from IndexedDB:', err);
    return null;
  }
}

/**
 * Clears the offline corridor upon trip completion.
 */
export async function clearOfflineCorridor(): Promise<void> {
  try {
    const db = await openDatabase();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.delete('active_corridor');

    try {
      localStorage.removeItem('surakshit_offline_corridor_active');
    } catch {
      // ignore
    }
  } catch (err) {
    console.warn('[OfflineStore] Failed to clear offline corridor:', err);
  }
}

/**
 * High-level offline store manager for App bootstrap preloading
 */
export const offlineStore = {
  saveOfflineCorridor,
  getOfflineCorridor,
  clearOfflineCorridor,

  /**
   * Preloads emergency infrastructure and offline vector pack metadata into local storage
   */
  async syncOfflinePack(): Promise<void> {
    try {
      const db = await openDatabase();
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);

      store.put({
        id: 'pan_india_offline_pack',
        timestamp: Date.now(),
        version: '2.0.0',
        cachedCities: ['Pune', 'Mumbai', 'Delhi NCR', 'Bengaluru', 'Hyderabad'],
        emergencyProtocols: {
          nationalPolice: '112',
          womenHelpline: '1091',
          childline: '1098',
          ambulance: '108'
        }
      });

      console.log('[OfflineStore] Pan-India offline safety pack synchronized successfully.');
    } catch (err) {
      console.warn('[OfflineStore] Offline pack sync non-blocking fallback:', err);
    }
  }
};
