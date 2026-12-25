// Works without internet: newest copy first, saved copy when offline
const C = 'dobry-3', FILES = ['./', 'index.html', 'data.js', 'core.js', 'app.js', 'sync.js', 'config.js', 'firebase-app.js', 'firebase-auth.js', 'firebase-firestore.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'Tajawal-Medium.ttf', 'Tajawal-Bold.ttf'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(C).then(c => c.addAll(FILES))); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('dobry-') && x !== C).map(x => caches.delete(x)))).then(() => clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url), mine = u.origin === location.origin && u.href.startsWith(registration.scope);
  if (e.request.method !== 'GET' || !mine) return;
  const net = () => fetch(e.request, { cache: 'no-cache' }).then(r => { if (r.ok) { const k = r.clone(); caches.open(C).then(c => c.put(e.request, k)); } return r; });
  const saved = () => caches.match(e.request, { ignoreSearch: true }); // weak internet: wait 1.5 s, then use the saved copy
  e.respondWith(saved().then(old => old ? Promise.race([net().catch(() => old), new Promise(f => setTimeout(() => f(old), 1500))]) : net()));
});
