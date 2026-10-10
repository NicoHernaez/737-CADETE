// Harness Cadete OK · botón "Navegar" en iOS (v200, 6-oct: iPhone de Ana/Nico → "dirección no válida").
// 7-oct (decisión Nico): Navegar usa lat/lng SIEMPRE que el pedido esté geocodificado (iOS, Android y
// escritorio); sin coords → texto con ciudad. + fix GPS al volver al frente (web/PWA) → 1 POST a
// delivery_locations, debounce 20 s, fail-soft, y NADA en el APK (Capacitor simulado).
// Emula iPhone Safari, iPadOS (se reporta como Mac con touch), Android Chrome, escritorio Windows y Mac,
// toca "Navegar" en la card de cada pedido y "Abrir ruta" del modal multi-parada, e INTERCEPTA lo que la
// app intenta abrir (window.open / <a target=_blank>.click / location) sin salir de la página.
// REST de Supabase stubeado (fixtures), edge routes-eta stubeado, cero pedidos reales, cero escrituras reales.
// Uso: node test-harness-navegar-ios.mjs   (Playwright: C:/Users/Nico/6to-sentido/node_modules/playwright)
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium, devices } = require(process.env.PW_PATH || (process.platform === 'win32' ? (['C:/Users/Nico/6to-sentido/node_modules/playwright', 'C:/Users/HIVE Contenidos/pw-tools/node_modules/playwright'].find(p => require('node:fs').existsSync(p)) || 'playwright') : 'playwright'));

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MAN = JSON.parse(fs.readFileSync(path.join(HERE, 'version.json'), 'utf8'));   // v206: versiones desde el manifiesto único
const ROOT = path.resolve(HERE);
const BIZ = 'd162fbc2-7dfc-4afb-88d0-75c491876ca5';
const PORT = 8772;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  let u = req.url.split('?')[0];
  if (u === '/') u = '/index.html';
  const p = path.join(ROOT, decodeURIComponent(u));
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
});
await new Promise(r => server.listen(PORT, r));

const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
const CAD = { id: '86c56c1a-0000-4000-8000-000000000000', name: 'Ana', phone: '2302999999', role: 'cadete', is_active: true, business_id: BIZ, trip_fee: 4000, session_epoch: 3, driver_status: 'online' };
const mkOrder = (n, dir, extra = {}) => ({ id: `ccccccc${n}-0000-4000-8000-00000000000${n}`, order_number: 8160 + n, status: 'delivering', delivery_type: 'delivery', business_id: BIZ, delivery_address: dir, delivery_notes: null, customer_notes: `Nombre: Cliente ${n}`, items: [{ name: 'Docena empanadas', quantity: 1, price: 18000 }], total: 18000, payment_method: 'cash', payment_status: 'pending', driver_id: CAD.id, assigned_to: CAD.name, created_at: ago(30 - n), delivered_at: null, delivering_at: ago(10), scheduled_for: null, accepted_at: ago(28), accepted_eta_minutes: 15, customers: { name: `Cliente ${n}`, phone: '+54923023333' + n, address_notes: null }, delivery_order: null, delivery_lat: null, delivery_lng: null, delivery_geocode_source: null, ...extra });
// Calcados de los pedidos reales de esa noche (6-oct): pin manual (#8165), coords geocodificadas sin pin (#8175), sin coords.
const O_PIN = mkOrder(1, 'calle 407 3283, 464 y 466', { delivery_lat: '-35.6396819', delivery_lng: '-63.7379622', delivery_geocode_source: 'manual_pin' });
const O_GEO = mkOrder(2, 'calle 306 1974, entre 331 y 333', { delivery_lat: '-35.6549867', delivery_lng: '-63.7825969' });
const O_TXT = mkOrder(3, 'Calle 35 N°2226');
const O_LL3 = mkOrder(4, 'Calle 302 Número 895', { delivery_lat: '-35.6679490', delivery_lng: '-63.7797931' });
const ORDERS = [O_PIN, O_GEO, O_TXT, O_LL3];
const FIX = { staff: [CAD], orders: ORDERS, driver_alerts: [], delivery_zones: [], business_config: [{ id: BIZ, slug: '7tres7', business_name: '7Tres7', intake_acceptance_mode: 'direct', panel_enabled: true, delivery_base_fee: 4000, operator_type: 'restaurant_with_fleet', lat: -35.6566, lng: -63.7569 }], daily_roster: [], roster_template: [], delivery_settlements: [], delivery_locations: [], merchant_integrations: [], onboarding_events: [], device_checks: [], gps_debug: [], delivery_handoffs: [] };
function applyFilters(rows, sp) {
  let out = rows;
  for (const [k, v] of sp.entries()) {
    if (['select', 'order', 'limit', 'offset', 'on_conflict', 'columns', 'or'].includes(k)) continue;
    let m;
    if ((m = v.match(/^eq\.(.*)$/))) out = out.filter(r => String(r[k]) === decodeURIComponent(m[1]));
    else if ((m = v.match(/^in\.\((.*)\)$/))) { const set = m[1].split(',').map(s => s.replace(/^"|"$/g, '')); out = out.filter(r => set.includes(String(r[k]))); }
    else if ((m = v.match(/^not\.in\.\((.*)\)$/))) { const set = m[1].split(',').map(s => s.replace(/^"|"$/g, '')); out = out.filter(r => !set.includes(String(r[k]))); }
    else if (v === 'is.null') out = out.filter(r => r[k] == null);
  }
  const lim = sp.get('limit'); if (lim) out = out.slice(0, Number(lim));
  return out;
}
const json = (route, body, status = 200, headers = {}) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', ...headers }, body: JSON.stringify(body) });
const gpsDebug = [];
const locPosts = [];          // POST a delivery_locations (cuerpo + headers) — capturados, nunca llegan a Supabase
let locFail = false;          // true → el stub responde 500 a delivery_locations (prueba fail-soft)
async function routeAll(page) {
  await page.route(/supabase\.co|maps\.googleapis|tile\.openstreetmap|cartocdn|mt[01]\.google|nominatim|google\.com\/maps|maps\.apple\.com/, async (route) => {
    const req = route.request(), u = new URL(req.url()), m = req.method();
    if (/google\.com|maps\.apple\.com/.test(u.hostname)) return route.fulfill({ status: 200, contentType: 'text/html', body: '<title>maps</title>' });
    if (!/supabase\.co/.test(u.hostname)) return route.abort();
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (u.pathname.startsWith('/functions/v1/routes-eta')) {
      const b = req.postDataJSON?.() || {};
      const n = (b.destinations || []).length;
      return json(route, { totalDurationSec: n * 300, totalDistanceMeters: n * 1500, legs: Array.from({ length: n }, () => ({ durationSec: 300, distanceMeters: 1500 })), optimizedOrder: [], source: 'harness' });
    }
    if (u.pathname.startsWith('/functions/v1/geocode')) return json(route, { found: false });
    if (u.pathname.startsWith('/functions/') || u.pathname.startsWith('/auth/') || u.pathname.startsWith('/realtime/')) return route.abort();
    const rpc = (u.pathname.match(/\/rest\/v1\/rpc\/([a-z_0-9]+)/) || [])[1];
    if (rpc) return json(route, rpc.startsWith('wizard_') || rpc.startsWith('match_') ? [] : null);
    const table = (u.pathname.match(/\/rest\/v1\/([a-z_0-9]+)/) || [])[1];
    if (!table) return json(route, []);
    if (m === 'GET' || m === 'HEAD') {
      const rows = applyFilters(FIX[table] || [], u.searchParams);
      const single = /vnd\.pgrst\.object/.test(req.headers()['accept'] || '');
      if (single) return rows.length === 1 ? json(route, rows[0]) : json(route, null);
      return json(route, rows);
    }
    const body = req.postDataJSON?.() ?? null;
    if (table === 'gps_debug') gpsDebug.push(body);
    if (table === 'delivery_locations' && m === 'POST') {
      locPosts.push({ body, headers: req.headers() });
      if (locFail) return json(route, { code: 'XX000', message: 'harness: fallo forzado' }, 500);
    }
    return json(route, Array.isArray(body) ? body : [body || {}], 201);
  });
}

// Espía: registra todo intento de abrir un enlace externo SIN navegar (window.open, <a target=_blank>.click, location.assign).
const SPY = ({ CAD, fakePlatform, fakeTouch }) => {
  try {
    localStorage.setItem('737cadete_session_v1', JSON.stringify({ id: CAD.id, name: CAD.name, phone: CAD.phone, role: 'cadete', business_id: CAD.business_id, epoch: CAD.session_epoch }));
    localStorage.setItem('cadete-push-dismissed', String(Date.now()));
    ['pwa-banner-dismissed', 'cadete-pwa-dismissed-ios', 'cadete-pwa-dismissed', 'cadete-apk-dismissed'].forEach(k => localStorage.setItem(k, String(Date.now())));
  } catch (_) {}
  if (fakePlatform) Object.defineProperty(Navigator.prototype, 'platform', { get: () => fakePlatform, configurable: true });
  if (fakeTouch != null) Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { get: () => fakeTouch, configurable: true });
  window.__opened = [];
  window.__realClick = false;
  window.open = function (url, target) { window.__opened.push({ via: 'window.open', url: String(url), target: target || null }); return {}; };
  const origClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (this.target === '_blank') { window.__opened.push({ via: 'a.click', url: this.href, target: '_blank' }); if (!window.__realClick) return; }
    return origClick.call(this);
  };
  document.addEventListener('click', (e) => {
    const a = e.target && e.target.closest && e.target.closest('a[target="_blank"]');
    if (a && e.isTrusted) { window.__opened.push({ via: 'a.tap', url: a.href, target: '_blank' }); if (!window.__realClick) e.preventDefault(); }
  }, true);
};

const results = [];
const ok = (k, pass, det) => { results.push({ k, pass: !!pass, det }); console.log(`${pass ? 'OK  ' : 'FALLA'} ${k} — ${det}`); };
const pageErrors = [];
const browser = await chromium.launch();

const MAC_SAFARI_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15';
const FIX_POS = { latitude: -35.6612345, longitude: -63.7591234, accuracy: 12 };
const GEO_CTX = { permissions: ['geolocation'], geolocation: FIX_POS };
// GPS del "teléfono": getCurrentPosition entrega FIX_POS al toque con timestamp = ahora y registra las
// opciones pedidas. (Con un watchPosition activo, la emulación de Chromium/CDP deja colgado un
// getCurrentPosition maximumAge 0 hasta que el override cambie — un iPhone real no hace eso.)
const FAKE_GPS = (FIX) => {
  window.__gcpCalls = [];
  const real = navigator.geolocation;
  const fake = {
    getCurrentPosition(ok, _err, opts) { window.__gcpCalls.push(opts || null); setTimeout(() => ok({ coords: { latitude: FIX.latitude, longitude: FIX.longitude, accuracy: FIX.accuracy, speed: null, heading: null, altitude: null, altitudeAccuracy: null }, timestamp: Date.now() }), 30); },
    watchPosition: real.watchPosition.bind(real),
    clearWatch: real.clearWatch.bind(real),
  };
  Object.defineProperty(Navigator.prototype, 'geolocation', { get: () => fake, configurable: true });
};
const PERFILES = [
  { k: 'iphone', ctx: { ...devices['iPhone 13'], ...GEO_CTX }, ios: true, fakeGps: true },
  { k: 'ipados', ctx: { userAgent: MAC_SAFARI_UA, viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: false }, spy: { fakePlatform: 'MacIntel', fakeTouch: 5 }, ios: true },
  { k: 'android', ctx: { ...devices['Pixel 7'] }, ios: false, mobile: true },
  { k: 'desktop', ctx: { ...devices['Desktop Chrome'] }, ios: false, mobile: false },
  { k: 'mac_sin_touch', ctx: { userAgent: MAC_SAFARI_UA, viewport: { width: 1280, height: 800 } }, spy: { fakePlatform: 'MacIntel', fakeTouch: 0 }, ios: false, mobile: false },
];

async function abrir(perfil) {
  const ctx = await browser.newContext({ ...perfil.ctx, locale: 'es-AR', timezoneId: 'America/Argentina/Buenos_Aires', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  page.on('pageerror', e => { pageErrors.push(`${perfil.k}: ${e.message}`); });
  await routeAll(page);
  await page.addInitScript(SPY, { CAD, ...(perfil.spy || {}) });
  if (perfil.fakeGps) await page.addInitScript(FAKE_GPS, FIX_POS);
  await page.goto(`http://localhost:${PORT}/index.html?cb=${Date.now()}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof state !== 'undefined' && state.session && state.session.id && document.querySelectorAll('[data-order-id]').length >= 4, null, { timeout: 25000 });
  await page.waitForTimeout(600);
  await page.evaluate(() => { const m = document.getElementById('gps-wizard-modal'); if (m) m.remove(); });
  return { ctx, page };
}
async function tocarNavegar(page, order) {
  await page.evaluate(() => { window.__opened = []; });
  const sel = `[data-order-id="${order.id}"] [data-act="navigate"]`;
  await page.evaluate((s) => { const b = document.querySelector(s); const c = b && b.closest('[data-order-id]'); if (c) { c.classList.add('saas-open'); b.scrollIntoView({ block: 'center' }); } }, sel);
  await page.locator(sel).click({ force: true, timeout: 5000 });
  await page.waitForTimeout(900);   // > 600 ms del respaldo de Android
  return page.evaluate(() => window.__opened.slice());
}
// Emula "la app vuelve al frente": visibilityState hidden → visible (+ evento), como al volver de Google Maps.
async function volverAlFrente(page, conPageshow = false) {
  await page.evaluate((ps) => {
    if (!window.__visPatched) { Object.defineProperty(document, 'visibilityState', { get: () => window.__vis || 'visible', configurable: true }); window.__visPatched = true; }
    window.__vis = 'hidden'; document.dispatchEvent(new Event('visibilitychange'));
    window.__vis = 'visible'; document.dispatchEvent(new Event('visibilitychange'));
    if (ps) window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
  }, conPageshow);
  await page.waitForTimeout(1500);
}
async function fgCasos(page, k) {
  // Base limpia: sin fixes previos en la ventana de debounce, sin POSTs contados.
  await page.waitForTimeout(800);
  await page.evaluate(() => { _fgFixLastAt = 0; state.session.sesion_token = 'tok-harness-firmado'; });
  locPosts.length = 0;
  const t0 = Date.now();
  await volverAlFrente(page, true);   // visibilitychange + pageshow juntos → debe salir UN solo POST
  const p1 = locPosts.slice();
  const b = p1[0]?.body || {}, h = p1[0]?.headers || {};
  const rec = Date.parse(b.recorded_at || '');
  const opts = await page.evaluate(() => (window.__gcpCalls || []).slice(-1)[0]);
  ok(`${k}_F1_un_post_al_volver`, p1.length === 1 && opts && opts.enableHighAccuracy === true && opts.maximumAge === 0 && opts.timeout === 10000, `${p1.length} POST(s) a delivery_locations · opciones del fix ${JSON.stringify(opts)}`);
  ok(`${k}_F2_fila_completa`, b.driver_id === CAD.id && b.business_id === BIZ && b.latitude === FIX_POS.latitude && b.longitude === FIX_POS.longitude && b.accuracy === FIX_POS.accuracy && Number.isFinite(rec) && Math.abs(rec - t0) < 60000,
    JSON.stringify({ driver_id: b.driver_id, business_id: b.business_id, lat: b.latitude, lng: b.longitude, acc: b.accuracy, recorded_at: b.recorded_at }));
  ok(`${k}_F3_mismo_camino_headers`, h['x-app'] === 'cadete' && h['x-business-id'] === BIZ && h['x-sesion-token'] === 'tok-harness-firmado' && /^Bearer /.test(h['authorization'] || '') && !!h['apikey'],
    `x-app=${h['x-app']} x-business-id=${h['x-business-id']} x-sesion-token=${h['x-sesion-token']} apikey=${h['apikey'] ? 'sí' : 'no'}`);
  await volverAlFrente(page);         // < 20 s después → debounce
  ok(`${k}_F4_debounce_20s`, locPosts.length === 1, `${locPosts.length} POST(s) tras volver de nuevo a los ~2 s`);
  await page.evaluate(() => { _fgFixLastAt = Date.now() - 21000; });
  await volverAlFrente(page);         // pasaron "21 s" → sale otro
  ok(`${k}_F5_pasado_el_debounce_sale_otro`, locPosts.length === 2, `${locPosts.length} POST(s)`);
  // Fail-soft: PostgREST devuelve 500 → ni pageerror ni bloqueo; deja rastro en gps_debug.
  locFail = true;
  const errsAntes = pageErrors.length;
  await page.evaluate(() => { _fgFixLastAt = 0; });
  await volverAlFrente(page);
  locFail = false;
  const rastro = gpsDebug.filter(x => x && x.info && x.info.ev === 'fg_fix_save_error');
  const uiViva = await page.evaluate(() => document.querySelectorAll('[data-order-id]').length);
  ok(`${k}_F6_fail_soft`, locPosts.length === 3 && pageErrors.length === errsAntes && rastro.length >= 1 && uiViva >= 4, `POSTs=${locPosts.length} pageerror nuevos=${pageErrors.length - errsAntes} gps_debug fg_fix_save_error=${rastro.length} cards=${uiViva}`);
}
const dec = (u) => { try { return decodeURIComponent(u); } catch (_) { return u; } };

try {
  for (const pf of PERFILES) {
    const { ctx, page } = await abrir(pf);
    const build = await page.evaluate(() => document.querySelector('meta[name="build-id"]').content);
    const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8').match(/CACHE = '([^']+)'/)[1];
    if (pf.k === 'iphone') ok('V0_build_y_sw_juntos', build.endsWith('-' + MAN.web) && sw === MAN.sw_cache, `build ${build} · sw ${sw}`);
    const isIOS = await page.evaluate(() => _isIOS());
    ok(`${pf.k}_0_deteccion`, isIOS === pf.ios, `_isIOS() = ${isIOS}`);
    // Fix GPS al volver al frente (iPhone web/PWA) — antes de abrir pestañas (una pestaña nueva deja a la
    // página original en segundo plano y Chromium deja colgado el getCurrentPosition).
    if (pf.k === 'iphone') await fgCasos(page, 'iphone');

    const pin = await tocarNavegar(page, O_PIN);
    const geo = await tocarNavegar(page, O_GEO);
    const txt = await tocarNavegar(page, O_TXT);
    const show = (arr) => arr.map(x => `${x.via} ${dec(x.url)}`).join(' | ') || '(nada)';

    if (pf.ios) {
      const unico = (arr, re) => arr.length === 1 && arr[0].via === 'a.click' && re.test(dec(arr[0].url)) && !arr.some(x => /^geo:|comgooglemaps:/.test(x.url));
      ok(`${pf.k}_1_pin_latlng`, unico(pin, /^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=-35\.6396819,-63\.7379622&travelmode=driving$/), show(pin));
      ok(`${pf.k}_2_coords_sin_pin_va_por_latlng`, unico(geo, /^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=-35\.6549867,-63\.7825969&travelmode=driving$/), show(geo));
      ok(`${pf.k}_3_sin_coords_texto_con_ciudad`, unico(txt, /destination=Calle 35 N°2226, General Pico, La Pampa, Argentina&travelmode=driving$/), show(txt));
    } else if (pf.mobile) {
      // Android: geo: + respaldo maps/search a los 600 ms; destino = coords si existen (7-oct)
      ok(`${pf.k}_1_pin_geo`, pin.length === 2 && pin[0].url.startsWith('geo:-35.6396819,-63.7379622?q=-35.6396819,-63.7379622(') && pin[1].url === 'https://www.google.com/maps/search/?api=1&query=-35.6396819%2C-63.7379622', show(pin));
      ok(`${pf.k}_2_coords_sin_pin_geo_latlng`, geo.length === 2 && geo[0].url.startsWith('geo:-35.6549867,-63.7825969?q=-35.6549867,-63.7825969(') && geo[1].url === 'https://www.google.com/maps/search/?api=1&query=-35.6549867%2C-63.7825969', show(geo));
      ok(`${pf.k}_3_sin_coords_geo`, txt.length === 2 && dec(txt[0].url).startsWith('geo:0,0?q=Calle 35 N°2226, General Pico'), show(txt));
    } else {
      ok(`${pf.k}_1_pin_search`, pin.length === 1 && pin[0].via === 'window.open' && pin[0].url === 'https://www.google.com/maps/search/?api=1&query=-35.6396819%2C-63.7379622', show(pin));
      ok(`${pf.k}_2_coords_sin_pin_search_latlng`, geo.length === 1 && geo[0].via === 'window.open' && geo[0].url === 'https://www.google.com/maps/search/?api=1&query=-35.6549867%2C-63.7825969', show(geo));
      ok(`${pf.k}_3_sin_coords_search`, txt.length === 1 && dec(txt[0].url) === 'https://www.google.com/maps/search/?api=1&query=Calle 35 N°2226, General Pico, La Pampa, Argentina', show(txt));
    }

    // Multi-parada: "Ordenar viajes" → modal → "Abrir ruta en Google Maps" (mismo enlace en todas las plataformas)
    await page.evaluate(() => { window.__opened = []; });
    await page.evaluate(() => openRouteOrderModal());
    await page.waitForSelector('#route-modal-body a[target="_blank"]', { timeout: 8000 });
    await page.locator('#route-modal-body a[target="_blank"]').click();
    await page.waitForTimeout(300);
    const ms = await page.evaluate(() => window.__opened.slice());
    const msUrl = ms[0] ? dec(ms[0].url) : '';
    ok(`${pf.k}_4_multistop`, ms.length === 1 && /^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&origin=-?[\d.]+,-?[\d.]+&destination=-35\.667949,-63\.7797931&travelmode=driving&waypoints=-35\.6396819,-63\.7379622\|-35\.6549867,-63\.7825969$/.test(msUrl),
      `${ms.length} enlace(s): ${msUrl} (3 pedidos con coords; el sin coords queda afuera con geocode stubeado "no encontrado")`);

    if (pf.k === 'iphone') {
      // Real: el <a>.click() dentro del gesto abre una pestaña nueva (no lo bloquea el anti-popups)
      await page.evaluate(() => { window.__realClick = true; document.getElementById('route-order-modal')?.remove(); });
      const popupP = ctx.waitForEvent('page', { timeout: 5000 }).catch(() => null);
      await page.locator(`[data-order-id="${O_PIN.id}"] [data-act="navigate"]`).click({ force: true });
      const popup = await popupP;
      if (popup) await popup.waitForLoadState('domcontentloaded').catch(() => {});
      ok('iphone_5_popup_real', popup && /google\.com\/maps\/dir\/\?api=1&destination=-35\.6396819,-63\.7379622/.test(dec(popup.url())),`pestaña abierta: ${popup ? popup.url() : '(ninguna — bloqueada)'}`);
      const tel = gpsDebug.filter(b => b && b.info && b.info.ev === 'navegar_ios');
      ok('iphone_6_telemetria', tel.length >= 1, `${tel.length} evento(s) gps_debug navegar_ios (pin=${tel.map(t => t.info.pin).join(',')})`);
      // Fix GPS al volver al frente (iPhone web/PWA)
    }
    await ctx.close();
  }
  // APK simulado (Capacitor nativo): al volver al frente NO se inserta nada (Transistorsoft ya postea).
  {
    const pf = { k: 'apk', ctx: { ...devices['Pixel 7'], ...GEO_CTX } };
    const ctx = await browser.newContext({ ...pf.ctx, locale: 'es-AR', timezoneId: 'America/Argentina/Buenos_Aires', serviceWorkers: 'block' });
    const page = await ctx.newPage();
    page.on('pageerror', e => { pageErrors.push(`apk: ${e.message}`); });
    await routeAll(page);
    await page.addInitScript(SPY, { CAD });
    await page.addInitScript(FAKE_GPS, FIX_POS);
    await page.addInitScript(() => { window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: {} }; });
    await page.goto(`http://localhost:${PORT}/index.html?cb=${Date.now()}`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof state !== 'undefined' && state.session && state.session.id, null, { timeout: 25000 });
    await page.waitForTimeout(1500);
    const nativo = await page.evaluate(() => _isNativeApp());
    await page.evaluate(() => { _fgFixLastAt = 0; });
    const antes = locPosts.filter(p => p.body && p.body.business_id).length;
    await volverAlFrente(page, true);
    const fg = locPosts.filter(p => p.body && p.body.business_id).length - antes;
    const pedidos = await page.evaluate(() => (window.__gcpCalls || []).filter(o => o && o.maximumAge === 0 && o.timeout === 10000).length);
    ok('apk_F7_nativo_no_duplica', nativo === true && fg === 0 && pedidos === 0, `_isNativeApp()=${nativo} · fixes pedidos al frente=${pedidos} · POSTs=${fg}`);
    await ctx.close();
  }
  ok('Z_sin_errores', pageErrors.length === 0, pageErrors.length ? pageErrors.slice(0, 5).join(' || ') : 'sin pageerror');
} finally {
  await browser.close();
  server.close();
}
const fails = results.filter(r => !r.pass);
console.log(`\n${results.length - fails.length}/${results.length} OK`);
process.exit(fails.length ? 1 : 0);
