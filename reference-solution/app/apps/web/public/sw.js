/* QIYA offline shell: caches only the built HTML/CSS/JS so a reload can read the IndexedDB queue. API calls always go to the network. */
const SHELL_CACHE = 'qiya-shell-v2';

async function cacheShell() {
  const cache = await caches.open(SHELL_CACHE);
  const indexResponse = await fetch('/index.html', { cache: 'no-store' });
  if (!indexResponse.ok) throw new Error('shell prefetch failed');
  const indexText = await indexResponse.clone().text();
  await cache.put('/index.html', indexResponse);
  const assetUrls = Array.from(indexText.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)).map((match) => match[1]);
  await Promise.all(assetUrls.map(async (url) => {
    try { const response = await fetch(url, { cache: 'no-store' }); if (response.ok) await cache.put(url, response); } catch { /* next online load can retry */ }
  }));
}

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(cacheShell());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith('qiya-shell-') && name !== SHELL_CACHE).map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response.ok) { const cache = await caches.open(SHELL_CACHE); await cache.put('/index.html', response.clone()); }
        return response;
      } catch {
        const cache = await caches.open(SHELL_CACHE);
        const cachedIndex = await cache.match('/index.html');
        if (cachedIndex) return cachedIndex;
        throw new Error('offline shell unavailable');
      }
    })());
    return;
  }
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith((async () => {
      const cache = await caches.open(SHELL_CACHE);
      const cached = await cache.match(url.pathname);
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok) await cache.put(url.pathname, response.clone());
      return response;
    })());
  }
});
