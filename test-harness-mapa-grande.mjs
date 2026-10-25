// Harness Cadete OK · MAPA GRANDE del reparto (v213, dale Nico 25-oct sobre la maqueta).
// iPhone (web) y APK simulado: abre el mapa desde la card, verifica paradas en el orden de la lista,
// ruta por calles (routes-eta stubeado con polyline real codificada, optimize:false, origen = tu GPS),
// tu punto en vivo, chip GPS, "Llegando" a ≤50 m, Entregado → avanza a la parada 2, re-ruteo acotado
// (>150 m y 60 s), Ver todo / Seguirme, botón Atrás (popstate) y el texto de Maps según plataforma.
// REST de Supabase stubeado (fixtures), cero pedidos reales, cero escrituras reales. Mosaicos de Google reales
// (solo para que las capturas se entiendan). Capturas en %TEMP%/capturas-mapa-grande.
// Uso: node test-harness-mapa-grande.mjs   (Playwright: C:/Users/Nico/6to-sentido/node_modules/playwright)
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium, devices } = require(process.env.PW_PATH || (process.platform === 'win32' ? (['C:/Users/Nico/6to-sentido/node_modules/playwright', 'C:/Users/HIVE Contenidos/pw-tools/node_modules/playwright'].find(p => require('node:fs').existsSync(p)) || 'playwright') : 'playwright'));

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MAN = JSON.parse(fs.readFileSync(path.join(HERE, 'version.json'), 'utf8'));
const ROOT = path.resolve(HERE);
const SHOTS = path.join(os.tmpdir(), 'capturas-mapa-grande');
fs.mkdirSync(SHOTS, { recursive: true });
const BIZ = 'd162fbc2-7dfc-4afb-88d0-75c491876ca5';
const PORT = 8773;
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
const mkOrder = (n, dir, extra = {}) => ({ id: `ccccccc${n}-0000-4000-8000-00000000000${n}`, order_number: 9000 + n, status: 'delivering', delivery_type: 'delivery', business_id: BIZ, delivery_address: dir, delivery_notes: null, customer_notes: `Nombre: Cliente ${n}`, items: [{ name: 'Docena empanadas', quantity: 1, price: 18400 }], total: 18400, payment_method: 'cash', payment_status: 'pending', driver_id: CAD.id, assigned_to: CAD.name, created_at: ago(30 - n), delivered_at: null, delivering_at: ago(10), scheduled_for: null, accepted_at: ago(28), accepted_eta_minutes: 15, customers: { name: `Cliente ${n}`, phone: '+54923023333' + n, address_notes: null }, delivery_order: null, delivery_lat: null, delivery_lng: null, delivery_geocode_source: null, ...extra });
// Orden de la lista: delivery_order 1,2,3 (el 4º sin coords → no va al mapa, se avisa).
const S1 = mkOrder(1, 'Calle 106 N° 135', { delivery_order: 1, delivery_lat: '-35.6572', delivery_lng: '-63.7520' });
const S2 = mkOrder(2, 'Calle 22 796', { delivery_order: 2, delivery_lat: '-35.6530', delivery_lng: '-63.7600' });
const S3 = mkOrder(3, 'Calle 5 465', { delivery_order: 3, delivery_lat: '-35.6480', delivery_lng: '-63.7480' });
const S4 = mkOrder(4, 'Calle 35 N°2226', { delivery_order: 4 });
const ORDERS = [S3, S1, S4, S2];   // desordenados a propósito: el mapa tiene que seguir el orden de la lista
const FIX = { staff: [CAD], orders: ORDERS, driver_alerts: [], delivery_zones: [], business_config: [{ id: BIZ, slug: '7tres7', business_name: '7Tres7', intake_acceptance_mode: 'direct', panel_enabled: true, delivery_base_fee: 4000, operator_type: 'restaurant_with_fleet' }], daily_roster: [], roster_template: [], delivery_settlements: [], delivery_locations: [], merchant_integrations: [], onboarding_events: [], device_checks: [], gps_debug: [], delivery_handoffs: [] };

// Encoder estándar de polyline de Google (para que el stub devuelva una ruta "por calles" de verdad).
function encPoly(pts) {
  let out = '', pl = 0, pg = 0;
  const enc = (v) => { v = v < 0 ? ~(v << 1) : (v << 1); let s = ''; while (v >= 0x20) { s += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5; } return s + String.fromCharCode(v + 63); };
  for (const [la, lo] of pts) { const a = Math.round(la * 1e5), b = Math.round(lo * 1e5); out += enc(a - pl) + enc(b - pg); pl = a; pg = b; }
  return out;
}
// Ruta en "L" por cada tramo (como las calles en cuadrícula de Pico).
function rutaL(origin, dests) {
  const pts = [origin];
  let cur = origin;
  for (const d of dests) { pts.push([cur[0], d[1]]); pts.push(d); cur = d; }
  return pts;
}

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
const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify(body) });
const gpsDebug = [];
const rutas = [];             // cuerpos de los POST a routes-eta
let rutaFalla = false;        // true → routes-eta responde 500 (la app dibuja rectas + "(estimado)")
async function routeAll(page) {
  await page.route(/supabase\.co|maps\.googleapis|tile\.openstreetmap|nominatim|google\.com\/maps/, async (route) => {
    const req = route.request(), u = new URL(req.url()), m = req.method();
    if (/google\.com/.test(u.hostname)) return route.fulfill({ status: 200, contentType: 'text/html', body: '<title>maps</title>' });
    if (!/supabase\.co/.test(u.hostname)) return route.abort();
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (u.pathname.startsWith('/functions/v1/routes-eta')) {
      const b = req.postDataJSON?.() || {};
      rutas.push(b);
      if (rutaFalla) return json(route, { error: 'harness: falla forzada' }, 500);
      const n = (b.destinations || []).length;
      return json(route, { totalDurationSec: n * 300, totalDistanceMeters: n * 1500, legs: Array.from({ length: n }, (_, i) => ({ durationSec: 240 + i * 60, distanceMeters: 1200 + i * 300 })), optimizedOrder: [], polyline: encPoly(rutaL(b.origin, b.destinations)), source: 'google' });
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
const SPY = ({ CAD }) => {
  try {
    localStorage.setItem('737cadete_session_v1', JSON.stringify({ id: CAD.id, name: CAD.name, phone: CAD.phone, role: 'cadete', business_id: CAD.business_id, epoch: CAD.session_epoch }));
    localStorage.setItem('cadete-push-dismissed', String(Date.now()));
    ['pwa-banner-dismissed', 'cadete-pwa-dismissed-ios', 'cadete-pwa-dismissed', 'cadete-apk-dismissed'].forEach(k => localStorage.setItem(k, String(Date.now())));
  } catch (_) {}
  window.__opened = [];
  window.open = function (url) { window.__opened.push(String(url)); return {}; };
  const origClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () { if (this.target === '_blank') { window.__opened.push(this.href); return; } return origClick.call(this); };
};

const results = [];
const ok = (k, pass, det) => { results.push({ k, pass: !!pass, det }); console.log(`${pass ? 'OK  ' : 'FALLA'} ${k} — ${det}`); };
const pageErrors = [];
const browser = await chromium.launch();
// Arranque a ~600 m de la parada 1 (al sur-oeste).
const POS0 = { latitude: -35.6620, longitude: -63.7565, accuracy: 8 };

async function abrir(k, ctxOpts, extraInit) {
  const ctx = await browser.newContext({ ...ctxOpts, permissions: ['geolocation'], geolocation: POS0, locale: 'es-AR', timezoneId: 'America/Argentina/Buenos_Aires', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  page.on('pageerror', e => { pageErrors.push(`${k}: ${e.message}`); });
  await routeAll(page);
  await page.addInitScript(SPY, { CAD });
  if (extraInit) await page.addInitScript(extraInit);
  await page.goto(`http://localhost:${PORT}/index.html?cb=${Date.now()}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof state !== 'undefined' && state.session && state.session.id && document.querySelectorAll('[data-order-id]').length >= 4, null, { timeout: 25000 });
  await page.waitForTimeout(600);
  await page.evaluate(() => { const m = document.getElementById('gps-wizard-modal'); if (m) m.remove(); });
  return { ctx, page };
}
// El keepalive/watch de la app también lee el GPS emulado → se mueven los dos juntos.
const setPos = async (page, lat, lng) => {
  await page.context().setGeolocation({ latitude: lat, longitude: lng, accuracy: 8 });
  await page.evaluate(([a, b]) => { state.lastKnownPosition = { lat: a, lng: b, at: Date.now() }; }, [lat, lng]);
};
// Marca entregado en el fixture (por si la app re-lee pedidos) y en la app, y re-pinta la lista.
const entregar = async (page, o) => {
  o.delivered_at = new Date().toISOString();
  await page.evaluate(([id, t]) => { const x = state.orders.find(q => q.id === id); x.delivered_at = t; renderOrders(); }, [o.id, o.delivered_at]);
};
const info = (page) => page.evaluate(() => {
  const ov = document.getElementById('mg-overlay');
  if (!ov) return { abierto: false };
  const sheet = document.getElementById('mg-sheet');
  return {
    abierto: true,
    sub: document.getElementById('mg-sub')?.textContent,
    gps: document.getElementById('mg-gps')?.textContent.trim(),
    pines: [...ov.querySelectorAll('.mg-pin span')].map(s => s.textContent),
    proxima: sheet?.querySelector('.mg-addr b')?.textContent,
    eta: [...(sheet?.querySelector('.mg-eta')?.children || [])].map(e => e.textContent.trim()).join(' '),
    chips: [...(sheet?.querySelectorAll('.mg-chips span') || [])].map(s => s.textContent),
    aviso: sheet?.textContent.includes('sin ubicación'),
    banner: getComputedStyle(document.getElementById('mg-banner')).display !== 'none',
    wa: !!sheet?.querySelector('a[href^="https://wa.me/"]'),
    tel: !!sheet?.querySelector('a[href^="tel:"]'),
    maps: sheet?.querySelector('[data-mg="maps"]')?.textContent,
    lineas: ov.querySelectorAll('path.leaflet-interactive').length,
    yo: !!ov.querySelector('.mg-you'),
    seguir: ov.querySelector('[data-mg="follow"]')?.classList.contains('on'),
    sigue: _mg ? _mg.follow : null,
    pantalla: getComputedStyle(ov).position + ' ' + Math.round(ov.getBoundingClientRect().height) + '/' + window.innerHeight + 'px',
  };
});

try {
  // ───────────── iPhone (web) ─────────────
  {
    // iPhone SE 2ª/3ª gen = 375×667 (mismo descriptor que el iPhone 8), el de Nico.
    const { ctx, page } = await abrir('iphone', { ...devices['iPhone 8'] });
    const build = await page.evaluate(() => document.querySelector('meta[name="build-id"]').content);
    const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8').match(/CACHE = '([^']+)'/)[1];
    ok('V0_build_y_sw_juntos', build.endsWith('-' + MAN.web) && sw === MAN.sw_cache, `build ${build} · sw ${sw}`);

    const btns = await page.locator('[data-act="bigmap"]').count();
    ok('M1_boton_en_cada_card', btns === 4, `${btns} botones "Ver la ruta en el mapa grande"`);
    await setPos(page, POS0.latitude, POS0.longitude);
    rutas.length = 0;
    await page.locator(`[data-order-id="${S2.id}"] [data-act="bigmap"]`).click();
    await page.waitForSelector('#mg-overlay .mg-pin', { timeout: 8000 });
    await page.waitForTimeout(2500);
    let i = await info(page);
    ok('M2_pantalla_completa', i.abierto && /^fixed (\d+)\/\1px$/.test(i.pantalla), i.pantalla);
    ok('M3_paradas_en_orden_de_la_lista', JSON.stringify(i.pines) === '["1","2","3"]' && i.proxima === 'Calle 106 N° 135' && i.chips.length === 2 && /^Después: 2 · Calle 22 796/.test(i.chips[0]) && /^3 · Calle 5 465/.test(i.chips[1]), `pines ${i.pines} · próxima "${i.proxima}" · chips ${JSON.stringify(i.chips)}`);
    ok('M4_sin_coords_avisa', i.aviso === true, 'el 4º (sin coords) no se dibuja y se avisa en la hoja');
    const r0 = rutas[0] || {};
    ok('M5_ruta_desde_tu_gps_sin_reoptimizar', rutas.length === 1 && r0.optimize === false && r0.origin?.[0] === POS0.latitude && r0.destinations?.length === 3 && r0.destinations[0][0] === -35.6572, `${rutas.length} llamada(s) · ${JSON.stringify(r0)}`);
    ok('M6_linea_llena_y_punteada', i.lineas >= 3 && i.sub === '3 paradas · 4,5 km', `${i.lineas} paths (2 de ruta + círculo de 50 m) · "${i.sub}"`);
    ok('M7_eta_proxima', i.eta === '4 min 1,2 km', `"${i.eta}"`);
    ok('M8_tu_punto_y_gps', i.yo && i.gps === 'GPS' && i.seguir === true, `yo=${i.yo} chip="${i.gps}" seguirme=${i.seguir}`);
    ok('M9_texto_maps_iphone', i.maps === 'Abrir en Google Maps (la app deja de ver tu GPS)', `"${i.maps}"`);
    await page.screenshot({ path: path.join(SHOTS, '1-en-camino.png') });

    // Re-ruteo acotado: moverse 80 m no re-pide; 200 m pero antes de 60 s tampoco; pasado 60 s sí.
    await setPos(page, -35.6613, -63.7562); await page.waitForTimeout(2300);
    const n1 = rutas.length;
    await setPos(page, -35.6602, -63.7550); await page.waitForTimeout(2300);
    const n2 = rutas.length;
    await page.evaluate(() => { _mg.route.at -= 61000; });
    await page.waitForTimeout(2300);
    ok('M10_reruteo_acotado', n1 === 1 && n2 === 1 && rutas.length === 2 && rutas[1].origin[0] === -35.6602, `80 m → ${n1} · 200 m antes de 60 s → ${n2} · pasado 60 s → ${rutas.length}`);

    // Mover el mapa con el dedo apaga Seguirme; "Ver todo" encuadra; "Seguirme" vuelve.
    const box = await page.locator('#mg-map').boundingBox();
    // Arrastre con el DEDO (eventos táctiles reales por CDP; el mouse no cuenta en modo iPhone).
    const cdp = await page.context().newCDPSession(page);
    const tp = (x, y) => [{ x: box.x + x, y: box.y + y }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: tp(150, 200) });
    for (let k = 1; k <= 6; k++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: tp(150 - k * 15, 200 - k * 15) });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(300);
    i = await info(page);
    const tras = i.sigue;
    await page.locator('[data-mg="follow"]').click(); await page.waitForTimeout(300);
    i = await info(page);
    ok('M11_arrastrar_apaga_seguirme', tras === false && i.sigue === true && i.seguir === true, `tras arrastrar ${tras} · tras tocar Seguirme ${i.sigue}`);
    await page.locator('[data-mg="all"]').click(); await page.waitForTimeout(500);
    const vis = await page.evaluate(() => _mg.stops.every(s => _mg.map.getBounds().contains(s.c)));
    ok('M12_ver_todo', vis, 'las 3 paradas quedan dentro de la vista');

    // Llegando: a ~25 m de la parada 1.
    await page.locator('[data-mg="follow"]').click();
    await setPos(page, -35.65735, -63.75215); await page.waitForTimeout(2400);
    i = await info(page);
    ok('M13_llegando', i.banner && i.sub === 'parada 1 de 3' && /^a \d\d m$/.test(i.eta) && i.wa && i.tel, `banner=${i.banner} · "${i.sub}" · "${i.eta}" · WhatsApp=${i.wa} · Llamar=${i.tel}`);
    const zoom = await page.evaluate(() => _mg.map.getZoom());
    ok('M14_llegando_acerca', zoom === 18, `zoom ${zoom}`);
    await page.screenshot({ path: path.join(SHOTS, '2-llegando.png') });

    // Abrir en Google Maps desde el mapa = mismo camino que Navegar (enlace universal en iPhone) + telemetría.
    await page.evaluate(() => { window.__opened = []; });
    await page.locator('[data-mg="maps"]').click(); await page.waitForTimeout(300);
    const ab = await page.evaluate(() => window.__opened.slice());
    ok('M15_abrir_maps', ab.length === 1 && /google\.com\/maps\/dir\/\?api=1&destination=-35\.6572%2C-63\.752|destination=-35\.6572,-63\.752/.test(decodeURIComponent(ab[0])), ab.join(' | '));

    // Entregado: llama al camino de siempre (triggerDelivery); al llegar el cambio la vista avanza.
    await page.evaluate(() => { window.__td = []; const real = window.triggerDelivery; window.triggerDelivery = (id) => window.__td.push(id); triggerDelivery = window.triggerDelivery; window.__realTD = real; });
    await page.locator('[data-mg="ok"]').click();
    const td = await page.evaluate(() => window.__td.slice());
    await entregar(page, S1);
    await page.waitForTimeout(2500);
    i = await info(page);
    ok('M16_entregado_avanza', td[0] === S1.id && JSON.stringify(i.pines) === '["1","2"]' && i.proxima === 'Calle 22 796' && !i.banner && rutas.length === 3, `triggerDelivery(${td.join(',')}) · pines ${i.pines} · próxima "${i.proxima}" · banner ${i.banner} · rutas ${rutas.length}`);

    // routes-eta caído: rectas + "(estimado)", nunca mudo.
    rutaFalla = true;
    await entregar(page, S2);
    await page.waitForTimeout(2500);
    rutaFalla = false;
    i = await info(page);
    ok('M17_ruta_caida_estimado', /\(estimado\)$/.test(i.sub) && i.lineas >= 2 && JSON.stringify(i.pines) === '["1"]', `"${i.sub}" · ${i.lineas} paths · pines ${i.pines}`);

    // GPS viejo → chip ámbar; sin pedidos → "Tus pedidos no tienen ubicación" (queda el 4º sin coords).
    await page.evaluate(() => { state.lastKnownPosition.at = Date.now() - 90000; navigator.geolocation.getCurrentPosition = () => {}; navigator.geolocation.watchPosition = () => 0; });
    await page.waitForTimeout(2200);
    i = await info(page);
    ok('M18_gps_viejo_ambar', i.gps === 'GPS 2 min' || i.gps === 'GPS 1 min', `"${i.gps}"`);
    await entregar(page, S3);
    await page.waitForTimeout(500);
    const vacio = await page.evaluate(() => document.getElementById('mg-sheet').textContent);
    ok('M19_sin_paradas', /no tienen ubicación/.test(vacio), vacio.replace(/\s+/g, ' ').trim());

    // Tecla Atrás (popstate) cierra el mapa sin salir de la app.
    await page.goBack(); await page.waitForTimeout(500);
    i = await info(page);
    const sigue = await page.evaluate(() => !!state.session && document.querySelectorAll('[data-order-id]').length >= 1);
    ok('M20_atras_cierra', !i.abierto && sigue, `mapa abierto=${i.abierto} · app viva=${sigue}`);
    // Reabrir y cerrar con la flecha: el historial queda limpio.
    await page.locator('[data-act="bigmap"]').first().click(); await page.waitForTimeout(400);
    await page.locator('[data-mg="close"]').click(); await page.waitForTimeout(400);
    i = await info(page);
    const hist = await page.evaluate(() => history.state && history.state.mapaGrande);
    ok('M21_flecha_cierra', !i.abierto && !hist, `abierto=${i.abierto} · history.state.mapaGrande=${hist}`);
    const tel = gpsDebug.filter(b => b && b.info && b.info.ev === 'mapa_grande').map(b => b.info.accion);
    ok('M22_telemetria', ['abrir', 'llegando', 'abrir_maps', 'entregado'].every(a => tel.includes(a)), tel.join(','));
    await ctx.close();
  }
  // ───────────── APK simulado (Capacitor) ─────────────
  [S1, S2, S3].forEach(o => { o.delivered_at = null; });
  {
    const { ctx, page } = await abrir('apk', { ...devices['Pixel 7'] }, () => { window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: {} }; });
    await setPos(page, POS0.latitude, POS0.longitude);
    await page.locator('[data-act="bigmap"]').first().click();
    await page.waitForSelector('#mg-overlay .mg-pin', { timeout: 8000 });
    await page.waitForTimeout(1500);
    const i = await info(page);
    ok('A1_apk_texto_maps', i.maps === 'Abrir en Google Maps' && JSON.stringify(i.pines) === '["1","2","3"]', `"${i.maps}" · pines ${i.pines}`);
    await page.screenshot({ path: path.join(SHOTS, '3-apk.png') });
    await ctx.close();
  }
  ok('Z_sin_errores', pageErrors.length === 0, pageErrors.length ? pageErrors.slice(0, 5).join(' || ') : 'sin pageerror');
} finally {
  await browser.close();
  server.close();
}
const fails = results.filter(r => !r.pass);
console.log(`\n${results.length - fails.length}/${results.length} OK · capturas en ${SHOTS}`);
process.exit(fails.length ? 1 : 0);
