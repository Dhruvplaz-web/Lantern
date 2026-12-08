/**
 * Guardian alerts on this phone: subscribes the browser to push alerts for one trip
 * (late / SOS / arrived), so the guardian is alerted even with the tracking page closed.
 *
 * The tracking link (with its secret key) is kept only on this phone, in a small cache the
 * service worker reads when an alert is tapped; the server never stores it.
 */
import { apiUrl } from '../config/apiBase';

export type AlertMode = 'push' | 'page_open' | 'unavailable';

const LINKS_CACHE = 'lantern-track-links';

function urlBase64ToUint8Array(base64: string): Uint8Array {
  const pad = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, c => c.charCodeAt(0));
}

export function pushSupported(): boolean {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && typeof Notification !== 'undefined';
}

async function readyRegistration(timeoutMs = 5000): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null;
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<null>(resolve => setTimeout(() => resolve(null), timeoutMs)),
  ]);
}

/**
 * Turns on alerts for this trip. Returns:
 *  'push'        alerts arrive even with the page closed;
 *  'page_open'   only while this page is open (server or browser cannot do push);
 *  'unavailable' notifications were refused or are not supported.
 */
export async function enableGuardianAlerts(shareId: string, viewKey: string, trackingUrl: string): Promise<AlertMode> {
  if (typeof Notification === 'undefined') return 'unavailable';
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return 'unavailable';
  if (!pushSupported()) return 'page_open';

  const keyUrl = apiUrl('/api/live-share/push-key');
  const subUrl = apiUrl(`/api/live-share/${encodeURIComponent(shareId)}/subscribe`);
  if (!keyUrl || !subUrl) return 'page_open';
  try {
    const cfg = await (await fetch(keyUrl)).json();
    if (!cfg?.enabled || !cfg.public_key) return 'page_open';
    const reg = await readyRegistration();
    if (!reg) return 'page_open';
    const sub = (await reg.pushManager.getSubscription()) ??
      (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(cfg.public_key) as BufferSource }));
    const json = sub.toJSON();
    const res = await fetch(subUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-View-Key': viewKey },
      body: JSON.stringify({ endpoint: json.endpoint, keys: json.keys }),
    });
    if (!res.ok) return 'page_open';
    try {
      const cache = await caches.open(LINKS_CACHE);
      await cache.put(`/__track/${encodeURIComponent(shareId)}`, new Response(trackingUrl));
    } catch {
      // Tapping an alert will open Lantern's home page instead of this trip.
    }
    return 'push';
  } catch {
    return 'page_open';
  }
}
