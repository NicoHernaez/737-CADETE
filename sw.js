const CACHE = '737-cadete-v7';
const CORE = ['/', '/index.html', '/manifest.json', '/encargado.js'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).catch(() => {}));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
  );
  self.clients.claim();
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  // Nunca cachear Supabase/CDNs ni POSTs
  if (e.request.method !== 'GET') return;
  if (url.hostname.includes('supabase.co') || url.hostname.includes('cdn.')) return;
  e.respondWith(
    fetch(e.request).catch(() => caches.match(e.request).then(r => r || caches.match('/')))
  );
});
