const CACHE = '737-cadete-v152';
const TILE_CACHE = '737-cadete-tiles';
const CORE = [
  '/', '/index.html', '/entrar', '/manifest.json',
  '/encargado.js', '/geofence.js', '/geocoding.js', '/barrios.js', '/heatmap.js',
  '/lib/qrcode.js',
  '/assets/brand/logo-wordmark-80.png',
  '/assets/brand/casco-icon-192.png',
  '/assets/brand/mascot-moto-v2.webp',
  '/assets/brand/mascot-casco-v2.webp',
  '/assets/brand/wordmark-v2-trans.png'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).catch(() => {}));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(
      keys.filter(k => k !== CACHE && k !== TILE_CACHE).map(k => caches.delete(k))
    ))
  );
  self.clients.claim();
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;

  // Supabase: never cache (realtime data)
  if (url.hostname.includes('supabase.co')) return;

  // Map tiles (Google, OSM, Carto): cache-first, network fallback.
  // Auto-cachean a medida que el cadete mira zonas + pre-cache proactivo (botón
  // "Descargar mapa GP"). FIX v54: los tiles de Google llegan como respuestas
  // OPACAS (no-cors, ok=false). Antes el `if (response.ok)` NO las cacheaba → el
  // mapa offline no funcionaba. Ahora también cacheamos opacas (type==='opaque').
  if (url.hostname.includes('mt1.google.com') ||
      url.hostname.includes('mt0.google.com') ||
      url.hostname.includes('tile.openstreetmap.org') ||
      url.hostname.includes('basemaps.cartocdn.com')) {
    e.respondWith(
      caches.open(TILE_CACHE).then(cache =>
        cache.match(e.request).then(cached => {
          if (cached) return cached;
          return fetch(e.request).then(response => {
            if (response.ok || response.type === 'opaque') cache.put(e.request, response.clone());
            return response;
          }).catch(() => new Response('', { status: 404 }));
        })
      )
    );
    return;
  }

  // CDN scripts (Tailwind, Leaflet, Supabase JS): cache with network update
  if (url.hostname.includes('cdn.') || url.hostname.includes('unpkg.com') || url.hostname.includes('cdn.jsdelivr.net')) {
    e.respondWith(
      caches.open(CACHE).then(cache =>
        cache.match(e.request).then(cached => {
          const fetchPromise = fetch(e.request).then(response => {
            if (response.ok) cache.put(e.request, response.clone());
            return response;
          }).catch(() => cached);
          return cached || fetchPromise;
        })
      )
    );
    return;
  }

  // App files: network-first, cache fallback
  e.respondWith(
    fetch(e.request).then(response => {
      if (response.ok) {
        const clone = response.clone();
        caches.open(CACHE).then(c => c.put(e.request, clone));
      }
      return response;
    }).catch(() => caches.match(e.request).then(r => r || caches.match('/')))
  );
});
