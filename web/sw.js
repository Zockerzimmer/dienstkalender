// Geteilte Pläne auch ohne Internet: Netz zuerst, sonst die zuletzt geladene Fassung der Seite.
// Der Plan selbst liegt verschlüsselt am Server und wird hier nie gespeichert (/api/ bleibt unberührt).
const CACHE = 'dienstplan-1';
const FILES = ['./', 'style.css', 'manifest.json', 'icons/192.png', ...['core', 'find', 'icons', 'import', 'platform', 'print', 'scan', 'scanui', 'starter', 'sync', 'ui', 'viewer', 'whatsapp'].map((f) => `js/${f}.js`)];
self.addEventListener('install', (ev) => { self.skipWaiting(); ev.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES))); });
self.addEventListener('activate', (ev) => ev.waitUntil(caches.keys().then((all) => Promise.all(all.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (ev) => {
  const url = new URL(ev.request.url);
  if (ev.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  ev.respondWith(fetch(ev.request).then((res) => {
    if (res.ok) { const copy = res.clone(); ev.waitUntil(caches.open(CACHE).then((c) => c.put(url.pathname, copy))); }
    return res;
  }).catch(async () => (await caches.match(url.pathname, { ignoreSearch: true })) || Response.error()));
});
