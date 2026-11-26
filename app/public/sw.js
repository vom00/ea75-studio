// EA75 Studio's offline copy, for the installed app window. Registered only when the bridge serves the app.
// Pages and app files come from the server first, so a new build shows up at once; the saved copy is used only when
// the server is not running, so the app (and the keyboard, over WebHID) still works then. Bridge requests (/api/)
// are never saved or answered from the copy.
const CACHE = 'ea75-studio';
const ROOT_FILES = ['/', '/manifest.webmanifest', '/icon.svg', '/icon-192.png', '/icon-512.png'];

/** Every built file the app can load: the ones index.html names, and the chunks those name (the 3D view, …). */
async function appFiles() {
  const html = await (await fetch('/', { cache: 'no-store' })).text();
  const files = new Set([...html.matchAll(/\/assets\/[\w.-]+\.(?:js|css)/g)].map((m) => m[0]));
  for (const f of [...files].filter((x) => x.endsWith('.js'))) {
    const js = await (await fetch(f, { cache: 'no-store' })).text();
    for (const m of js.matchAll(/["'`](?:\.\/|\/?assets\/)([\w.-]+\.(?:js|css))["'`]/g)) files.add(`/assets/${m[1]}`);
  }
  return [...files];
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const assets = await appFiles();
    await cache.addAll([...ROOT_FILES, ...assets]);
    const keep = new Set(assets);
    for (const req of await cache.keys()) {
      const p = new URL(req.url).pathname;
      if (p.startsWith('/assets/') && !keep.has(p)) await cache.delete(req);
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => { event.waitUntil(self.clients.claim()); });

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  const key = req.mode === 'navigate' ? '/' : url.pathname;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (url.pathname.startsWith('/assets/')) {
      const hit = await cache.match(key);
      if (hit) return hit;
    }
    try {
      const res = await fetch(req);
      if (res.ok && res.type === 'basic') await cache.put(key, res.clone());
      return res;
    } catch (e) {
      const hit = await cache.match(key);
      if (hit) return hit;
      throw e;
    }
  })());
});
