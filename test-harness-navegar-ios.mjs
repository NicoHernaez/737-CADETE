// Harness Cadete OK · botón "Navegar" en iOS (v200, 6-oct: iPhone de Ana/Nico → "dirección no válida").
// Emula iPhone Safari, iPadOS (se reporta como Mac con touch), Android Chrome, escritorio Windows y Mac,
// toca "Navegar" en la card de cada pedido y "Abrir ruta" del modal multi-parada, e INTERCEPTA lo que la
// app intenta abrir (window.open / <a target=_blank>.click / location) sin salir de la página.
// REST de Supabase stubeado (fixtures), edge routes-eta stubeado, cero pedidos reales, cero escrituras reales.
// Uso: node test-harness-navegar-ios.mjs   (Playwright: C:/Users/Nico/6to-sentido/node_modules/playwright)
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium, devices } = require('C:/Users/Nico/6to-sentido/node_modules/playwright');

const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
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
const PERFILES = [
  { k: 'iphone', ctx: { ...devices['iPhone 13'] }, ios: true },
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
const dec = (u) => { try { return decodeURIComponent(u); } catch (_) { return u; } };

try {
  for (const pf of PERFILES) {
    const { ctx, page } = await abrir(pf);
    const build = await page.evaluate(() => document.querySelector('meta[name="build-id"]').content);
    const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8').match(/CACHE = '([^']+)'/)[1];
    if (pf.k === 'iphone') ok('V0_build_y_sw_juntos', /v200$/.test(build) && sw === '737-cadete-v200', `build ${build} · sw ${sw}`);
    const isIOS = await page.evaluate(() => _isIOS());
    ok(`${pf.k}_0_deteccion`, isIOS === pf.ios, `_isIOS() = ${isIOS}`);

    const pin = await tocarNavegar(page, O_PIN);
    const geo = await tocarNavegar(page, O_GEO);
    const txt = await tocarNavegar(page, O_TXT);
    const show = (arr) => arr.map(x => `${x.via} ${dec(x.url)}`).join(' | ') || '(nada)';

    if (pf.ios) {
      const unico = (arr, re) => arr.length === 1 && arr[0].via === 'a.click' && re.test(dec(arr[0].url)) && !arr.some(x => /^geo:|comgooglemaps:/.test(x.url));
      ok(`${pf.k}_1_pin_latlng`, unico(pin, /^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=-35\.6396819,-63\.7379622&travelmode=driving$/), show(pin));
      ok(`${pf.k}_2_coords_sin_pin_va_por_texto`, unico(geo, /destination=calle 306 1974, entre 331 y 333, General Pico, La Pampa, Argentina&travelmode=driving$/), show(geo));
      ok(`${pf.k}_3_sin_coords_texto_con_ciudad`, unico(txt, /destination=Calle 35 N°2226, General Pico, La Pampa, Argentina&travelmode=driving$/), show(txt));
    } else if (pf.mobile) {
      // Android: comportamiento PREVIO intacto (geo: + respaldo maps/search a los 600 ms)
      ok(`${pf.k}_1_pin_geo`, pin.length === 2 && pin[0].url.startsWith('geo:-35.6396819,-63.7379622?q=-35.6396819,-63.7379622(') && pin[1].url === 'https://www.google.com/maps/search/?api=1&query=-35.6396819%2C-63.7379622', show(pin));
      ok(`${pf.k}_2_texto_geo`, geo.length === 2 && dec(geo[0].url) === 'geo:0,0?q=calle 306 1974, entre 331 y 333, General Pico, La Pampa, Argentina' && /maps\/search\/\?api=1&query=/.test(geo[1].url), show(geo));
      ok(`${pf.k}_3_sin_coords_geo`, txt.length === 2 && dec(txt[0].url).startsWith('geo:0,0?q=Calle 35 N°2226, General Pico'), show(txt));
    } else {
      ok(`${pf.k}_1_pin_search`, pin.length === 1 && pin[0].via === 'window.open' && pin[0].url === 'https://www.google.com/maps/search/?api=1&query=-35.6396819%2C-63.7379622', show(pin));
      ok(`${pf.k}_2_texto_search`, geo.length === 1 && dec(geo[0].url) === 'https://www.google.com/maps/search/?api=1&query=calle 306 1974, entre 331 y 333, General Pico, La Pampa, Argentina', show(geo));
      ok(`${pf.k}_3_sin_coords_search`, txt.length === 1 && /query=Calle%2035/.test(txt[0].url), show(txt));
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
    }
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
