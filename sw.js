// Works without internet: newest copy first, saved copy when offline
const C = 'dobry-1', FILES = ['./', 'index.html', 'data.js', 'core.js', 'app.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(C).then(c => c.addAll(FILES))); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('dobry-') && x !== C).map(x => caches.delete(x)))).then(() => clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url), mine = u.origin === location.origin && u.href.startsWith(registration.scope), font = /fonts\.(googleapis|gstatic)\.com$/.test(u.hostname);
  if (e.request.method !== 'GET' || !(mine || font)) return;
  const net = () => fetch(e.request, mine ? { cache: 'no-cache' } : undefined).then(r => { if (r.ok || r.type === 'opaque') { const k = r.clone(); caches.open(C).then(c => c.put(e.request, k)); } return r; });
  const saved = () => caches.match(e.request, { ignoreSearch: true }); // weak internet: wait 1.5 s, then use the saved copy
  e.respondWith(font ? caches.match(e.request).then(r => r || net()) : saved().then(old => old ? Promise.race([net().catch(() => old), new Promise(f => setTimeout(() => f(old), 1500))]) : net()));
});
