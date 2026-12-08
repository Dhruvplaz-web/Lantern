/*
 * Lantern service worker (generated from sw-template.js at build time).
 *
 * Offline rules:
 *  - App shell (pages, scripts, styles, icons): stored at install, so Lantern opens with no signal.
 *  - Page loads: try the network for 4 s, else use the stored app.
 *  - Map background tiles and fonts: kept as you view them (latest 1,500 tiles), shown offline.
 *  - /api/... (live sharing, reports, accounts) and /graphs/... (night maps, stored separately by
 *    the app): never cached here, so nothing personal or stale is served from this cache.
 *  - Push notifications for guardians (trip late, SOS, arrived).
 */
const VERSION = '__VERSION__';
const SHELL = `lantern-shell-${VERSION}`;
const TILES = 'lantern-tiles-v1';
const FONTS = 'lantern-fonts-v1';
const PRECACHE = __PRECACHE__;
const MAX_TILES = 1500;
const TILE_HOSTS = /(^|\.)(basemaps\.cartocdn\.com|tile\.openstreetmap\.org|gibs\.earthdata\.nasa\.gov|tiles\.stadiamaps\.com|tile\.opentopomap\.org)$/;
const FONT_HOSTS = /^(fonts\.googleapis\.com|fonts\.gstatic\.com)$/;

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL);
    // Add one by one so a single missing file does not break offline support.
    await Promise.all(PRECACHE.map(url => cache.add(new Request(url, { cache: 'reload' })).catch(() => undefined)));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith('lantern-shell-') && k !== SHELL).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

async function trimTiles() {
  const cache = await caches.open(TILES);
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - MAX_TILES; i++) await cache.delete(keys[i]);
}

async function networkFirstPage(request) {
  const cache = await caches.open(SHELL);
  try {
    const res = await Promise.race([
      fetch(request),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 4000)),
    ]);
    if (res && res.ok) cache.put('/index.html', res.clone());
    return res;
  } catch {
    return (await cache.match('/index.html', { ignoreVary: true })) || (await cache.match('/', { ignoreVary: true })) || Response.error();
  }
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request, { ignoreVary: true });
  if (hit) return hit;
  const res = await fetch(request);
  if (res && (res.ok || res.type === 'opaque')) cache.put(request, res.clone());
  return res;
}

async function staleWhileRevalidate(request, cacheName, after) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request, { ignoreVary: true });
  const update = fetch(request)
    .then(res => {
      if (res && (res.ok || res.type === 'opaque')) {
        cache.put(request, res.clone()).then(() => after && after());
      }
      return res;
    })
    .catch(() => undefined);
  return hit || (await update) || Response.error();
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === self.location.origin) {
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/graphs/')) return; // never cached here
    if (req.mode === 'navigate') {
      event.respondWith(networkFirstPage(req));
      return;
    }
    if (url.pathname.startsWith('/assets/')) {
      event.respondWith(cacheFirst(req, SHELL));
      return;
    }
    event.respondWith(caches.open(SHELL).then(c => c.match(req, { ignoreVary: true })).then(hit => hit || fetch(req)));
    return;
  }
  if (TILE_HOSTS.test(url.hostname)) {
    event.respondWith(staleWhileRevalidate(req, TILES, trimTiles));
    return;
  }
  if (FONT_HOSTS.test(url.hostname)) {
    event.respondWith(staleWhileRevalidate(req, FONTS));
  }
});

// ---------------------------------------------------------------- guardian push alerts

self.addEventListener('push', event => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: 'Lantern', body: event.data ? event.data.text() : '' };
  }
  const title = data.title || 'Lantern';
  event.waitUntil(self.registration.showNotification(title, {
    body: data.body || '',
    tag: data.tag || 'lantern',
    renotify: true,
    requireInteraction: Boolean(data.urgent),
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    vibrate: data.urgent ? [300, 150, 300, 150, 600] : [200],
    data: { url: data.url || null, shareId: data.shareId || null },
  }));
});

async function trackingLinkFor(shareId) {
  // Saved on this phone by the guardian page when alerts were turned on (never sent to the server).
  try {
    const cache = await caches.open('lantern-track-links');
    const hit = await cache.match(`/__track/${encodeURIComponent(shareId)}`);
    return hit ? await hit.text() : null;
  } catch {
    return null;
  }
}

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const d = event.notification.data || {};
  event.waitUntil((async () => {
    const target = d.url || (d.shareId && (await trackingLinkFor(d.shareId))) || '/';
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      if (c.url.split('#')[0] === new URL(target, self.location.origin).href.split('#')[0] && 'focus' in c) {
        if (target.includes('#') && 'navigate' in c) await c.navigate(target);
        return c.focus();
      }
    }
    return self.clients.openWindow(target);
  })());
});
