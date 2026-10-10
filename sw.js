const CACHE = '737-cadete-v209';
const TILE_CACHE = '737-cadete-tiles';
const CORE = [
  '/', '/index.html', '/entrar', '/manifest.json',
  '/encargado.js', '/geofence.js', '/modo-reparto.js', '/version-check.js', '/geocoding.js', '/guias-gps.js', '/barrios.js', '/heatmap.js',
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

// ─── Web Push (mig 129, 30-jul-2026) ─────────────────────────
// El edge push-notify manda { title, body, count, tag, order_id } cuando a este
// cadete le asignan un pedido. Si la app está VISIBLE no mostramos notificación
// (la app ya toast+vibra por Realtime) — le pasamos el evento a la página.
// Con la app cerrada/de fondo: notificación → Android pone solo el globito en
// el ícono mientras esté sin leer (el "número tipo WhatsApp"); setAppBadge se
// usa además donde el browser lo expone (desktop/iOS PWA — Android Chrome no).
self.addEventListener('push', e => {
  let data = {};
  try { data = e.data ? e.data.json() : {}; } catch (_) {}
  e.waitUntil((async () => {
    if (typeof data.count === 'number' && self.navigator && 'setAppBadge' in self.navigator) {
      try {
        if (data.count > 0) await self.navigator.setAppBadge(data.count);
        else await self.navigator.clearAppBadge();
      } catch (_) {}
    }
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const visible = wins.some(w => w.visibilityState === 'visible');
    if (visible) {
      wins.forEach(w => { try { w.postMessage({ type: 'push', data }); } catch (_) {} });
      return;
    }
    // v192/v193: alerta URGENTE del encargado — no se descarta sola (requireInteraction) y vibra más largo; al tocarla la app abre la hoja de mensajes
    const urgente = data.type === 'urgent_alert';
    await self.registration.showNotification(data.title || (urgente ? '🚨 ALERTA URGENTE del local' : '🛵 Pedido nuevo'), {
      body: data.body || (urgente ? 'Abrí la app: el mensaje está en la tecla 🚨' : 'Tenés un pedido asignado'),
      icon: '/assets/brand/casco-icon-192.png',
      badge: '/assets/brand/casco-icon-192.png',
      tag: data.tag || ((urgente ? 'alerta-' : 'pedido-') + (data.alert_id || data.order_id || Date.now())),
      renotify: true,
      requireInteraction: urgente,
      vibrate: urgente ? [400, 150, 400, 150, 600, 200, 600] : [220, 100, 220, 100, 220],
      data: { url: '/', type: data.type || null }
    });
  })());
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(wins => {
      const urgente = e.notification.data && e.notification.data.type === 'urgent_alert';
      const w = wins.find(w => 'focus' in w);
      // v193: tocar el aviso urgente abre la hoja de mensajes (sin tapar el pedido; se cierra y vuelve donde estaba)
      if (w) { if (urgente) { try { w.postMessage({ type: 'urgent_alert_tap' }); } catch (_) {} } return w.focus(); }
      return self.clients.openWindow(urgente ? '/?alerta=1' : ((e.notification.data && e.notification.data.url) || '/'));
    })
  );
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
