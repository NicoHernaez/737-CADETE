// Harness Cadete OK · despacho v199 — (2b) excepciones de ruta en el banner EXISTENTE del Mapa + (2c) trazado sin tope 1000.
// supabase-js real, **/rest/v1/** stubeado con fixtures (incluye el tope max-rows=1000 de PostgREST), snap-to-road
// stubeado en eco, Realtime colgado, sesión fake en localStorage. Cero conexiones a Supabase, cero escrituras reales.
// Uso: node test-harness-despacho-rutas.mjs <carpeta-capturas>   (Playwright: C:/Users/Nico/6to-sentido/node_modules/playwright)
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require((['C:/Users/Nico/6to-sentido/node_modules/playwright', 'C:/Users/HIVE Contenidos/pw-tools/node_modules/playwright'].find(p => require('node:fs').existsSync(p)) || 'playwright'));

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE);
const OUT = path.resolve(process.argv[2] || path.join(HERE, 'capturas-rutas'));
fs.mkdirSync(OUT, { recursive: true });
const BIZ = 'd162fbc2-7dfc-4afb-88d0-75c491876ca5';
const PORT = 8772;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  let u = req.url.split('?')[0];
  if (u === '/') u = '/despacho.html';
  const p = path.join(ROOT, decodeURIComponent(u));
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
});
await new Promise(r => server.listen(PORT, r));

const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
const hhmm = (d) => d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Argentina/Buenos_Aires' });
const uid = (p, n) => `${p}${String(n).padStart(7, '0')}-0000-4000-8000-000000000000`;
const cad = (n, name, lastMin) => ({ id: uid('c', n), name, phone: '230211111' + n, role: 'cadete', is_active: true, business_id: BIZ, trip_fee: 4000, driver_status: 'online', last_location_lat: -35.66, last_location_lng: -63.75 + n / 1000, last_location_at: ago(lastMin) });
const MANUEL = cad(1, 'Manuel', 9);       // (1) ruta abierta, sin GPS hace 9 min (> 5)
const FERNANDO = cad(2, 'Fernando', 0.5); // (3) ruta abierta hace 10 min sin NINGÚN punto con route_id (GPS fresco)
const ANA = cad(3, 'Ana', 0.5);           // ruta abierta hace 2 min sin puntos → todavía NO (umbral 3)
const LUCAS = cad(4, 'Lucas', 1);         // ruta abierta hace 20 min, GPS fresco y con puntos → nada
const ENC = { id: 'f013fdbd-0000-4000-8000-000000000000', name: 'Nico', phone: '2302515656', role: 'encargado', business_id: BIZ, business_name: '7Tres7' };
const ord = (n, drv, extra = {}) => ({ id: uid('b', n), order_number: 8000 + n, status: 'delivering', delivery_type: 'delivery', business_id: BIZ, delivery_address: 'Calle ' + n, total: 10000, payment_method: 'cash', driver_id: drv.id, created_at: ago(60), delivered_at: null, delivering_at: ago(10), scheduled_for: null, accepted_at: null, accepted_eta_minutes: null, customers: { name: 'Cliente ' + n }, delivery_order: 1, delivery_lat: -35.661, delivery_lng: -63.751 + n / 1000, items: [], ...extra });
const future = new Date(Date.now() + 70 * 60000);
const ORDERS = [
  ord(1, MANUEL, { delivering_at: ago(50) }),                                        // (2) sin ETA: 50 > 35 → DEMORADO (default)
  ord(2, LUCAS, { delivering_at: ago(10) }),                                         // 10 < 35 → nada
  ord(3, LUCAS, { delivering_at: ago(12), accepted_at: ago(40), accepted_eta_minutes: 30 }), // promesa 30 min vencida hace 10 → DEMORADO
  ord(4, FERNANDO, { delivering_at: ago(50), scheduled_for: hhmm(future) }),         // pactado dentro de 70 min → la pactada manda → nada
  ord(5, ANA, { status: 'ready', delivering_at: null, created_at: ago(5) }),         // en ruta (order_ids) pero recién sale → nada
];
const route = (n, drv, startMin, orderIds) => ({ id: uid('r', n), business_id: BIZ, driver_id: drv.id, started_at: ago(startMin), ended_at: null, status: 'open', order_ids: orderIds, opened_by: 'odc_trigger' });
const ROUTES = [route(1, MANUEL, 20, [ORDERS[0].id]), route(2, FERNANDO, 10, [ORDERS[3].id]), route(3, ANA, 2, [ORDERS[4].id]), route(4, LUCAS, 20, [ORDERS[1].id, ORDERS[2].id]),
  { ...route(9, LUCAS, 300, []), status: 'closed' }];
// puntos con route_id: Manuel y Lucas sí, Fernando/Ana no
const LOCS = [];
const pt = (drv, routeId, isoTs, i) => ({ id: uid('l', LOCS.length + 1), driver_id: drv.id, business_id: BIZ, latitude: -35.66 + i * 1e-5, longitude: -63.75 - i * 1e-5, created_at: isoTs, route_id: routeId });
LOCS.push(pt(MANUEL, ROUTES[0].id, ago(15), 0), pt(LUCAS, ROUTES[3].id, ago(1), 0));
// (2c) 2.500 fixes de "Pedro" repartidos DENTRO del día operativo (6 AM ART) terminando hace 1 min
const PEDRO = { ...cad(5, 'Pedro', 1), driver_status: 'online' };
const N_TRAIL = 2500;
const ART = Date.now() - 3 * 3600000, dayStart = Date.parse(new Date(ART - 6 * 3600000).toISOString().slice(0, 10) + 'T06:00:00-03:00');
const STEP = Math.max(1000, Math.min(20000, Math.floor((Date.now() - dayStart - 180000) / N_TRAIL)));
for (let i = 0; i < N_TRAIL; i++) LOCS.push(pt(PEDRO, null, new Date(Date.now() - 60000 - (N_TRAIL - 1 - i) * STEP).toISOString(), i));
const LAST_PEDRO = LOCS[LOCS.length - 1];
const FIX = { staff: [MANUEL, FERNANDO, ANA, LUCAS, PEDRO, ENC], orders: ORDERS, delivery_routes: ROUTES, delivery_locations: LOCS, driver_alerts: [], delivery_zones: [],
  business_config: [{ id: BIZ, slug: '7tres7', business_name: '7Tres7', intake_acceptance_mode: 'direct', delivery_base_fee: 4000, operator_type: 'restaurant_with_fleet' }],
  daily_roster: [], roster_template: [], delivery_settlements: [], merchant_integrations: [], device_checks: [], gps_debug: [] };
const asDate = (v) => { if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\dT/.test(v)) return null; const d = new Date(v); return isNaN(d) ? null : d.getTime(); };
function applyFilters(rows, sp) {
  let out = rows;
  for (const [k, v] of sp.entries()) {
    if (['select', 'order', 'limit', 'offset', 'on_conflict', 'columns', 'or'].includes(k)) continue;
    let m;
    if ((m = v.match(/^eq\.(.*)$/))) out = out.filter(r => String(r[k]) === decodeURIComponent(m[1]));
    else if ((m = v.match(/^neq\.(.*)$/))) out = out.filter(r => String(r[k]) !== m[1]);
    else if ((m = v.match(/^in\.\((.*)\)$/))) { const set = m[1].split(',').map(s => s.replace(/^"|"$/g, '')); out = out.filter(r => set.includes(String(r[k]))); }
    else if (v === 'is.null') out = out.filter(r => r[k] == null);
    else if ((m = v.match(/^(gte|gt|lte|lt)\.(.*)$/))) out = out.filter(r => {
      if (r[k] == null) return false;
      const a = asDate(r[k]) ?? r[k], b = asDate(decodeURIComponent(m[2])) ?? m[2];
      return m[1] === 'gte' ? a >= b : m[1] === 'gt' ? a > b : m[1] === 'lte' ? a <= b : a < b;
    });
  }
  const ord = sp.get('order');
  if (ord) { const [col, dir] = ord.split(',')[0].split('.'); out = [...out].sort((a, b) => (dir === 'desc' ? -1 : 1) * String(a[col] ?? '').localeCompare(String(b[col] ?? ''))); }
  const lim = sp.get('limit'); if (lim) out = out.slice(0, Number(lim));
  return out.slice(0, 1000);   // tope max-rows de PostgREST (Supabase)
}
const st = { gets: [], writes: [], snaps: [], routesMode: 'ok' };
const json = (r, body, status = 200) => r.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
async function routeAll(page) {
  await page.routeWebSocket(/\/realtime\/v1\/websocket/, () => {});
  await page.route(/supabase\.co|maps\.googleapis|tile\.openstreetmap|cartocdn|mt[01]\.google|unpkg\.com\/leaflet@.*\.png/, async (rt) => {
    const req = rt.request(), u = new URL(req.url()), m = req.method();
    if (!/supabase\.co/.test(u.hostname)) return rt.abort();
    if (m === 'OPTIONS') return rt.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (u.pathname === '/functions/v1/snap-to-road') { const b = req.postDataJSON() || {}; st.snaps.push(b.points || []); return json(rt, { snapped: b.points || [], source: 'roads' }); }
    if (u.pathname.startsWith('/functions/') || u.pathname.startsWith('/auth/')) return rt.abort();
    if (/\/rest\/v1\/rpc\//.test(u.pathname)) return json(rt, null);
    const table = (u.pathname.match(/\/rest\/v1\/([a-z_0-9]+)/) || [])[1];
    if (!table) return json(rt, []);
    if (m === 'GET') {
      st.gets.push({ table, q: u.search, tok: req.headers()['x-sesion-token'] || null, at: Date.now() });
      if (table === 'delivery_routes' && st.routesMode === 'rls') return json(rt, { code: '42501', message: 'permission denied for table delivery_routes' }, 401);
      return json(rt, applyFilters(FIX[table] || [], u.searchParams));
    }
    st.writes.push({ m, table });
    return json(rt, [], 201);
  });
}
const results = [];
const ok = (k, pass, det) => { results.push({ k, pass: !!pass, det }); console.log(`${pass ? 'OK  ' : 'FALLA'} ${k} — ${det}`); };
const pageErrors = [], warns = [];
const browser = await chromium.launch();
const banner = (p) => p.evaluate(() => Array.from(document.querySelectorAll('#fleetWarnD .flWarn')).map(e => ({ exc: e.getAttribute('data-exc'), drv: e.getAttribute('data-driver'), ord: e.getAttribute('data-order'), t: e.innerText.replace(/\s+/g, ' ') })));
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'es-AR', timezoneId: 'America/Argentina/Buenos_Aires', serviceWorkers: 'block' });
  const pg = await ctx.newPage();
  pg.on('pageerror', e => { pageErrors.push(e.message); console.log('  [pageerror]', e.message.slice(0, 200)); });
  pg.on('console', m => { if (m.type() === 'warning') warns.push(m.text()); });
  await routeAll(pg);
  await pg.addInitScript(({ ENC }) => { try { localStorage.setItem('despacho_session_v0', JSON.stringify({ id: ENC.id, name: ENC.name, phone: ENC.phone, business_id: ENC.business_id, business_name: ENC.business_name, sesion_token: 'fake-sesion' })); } catch (_) {} }, { ENC });
  await pg.goto(`http://localhost:${PORT}/despacho.html?cb=${Date.now()}`, { waitUntil: 'domcontentloaded' });
  await pg.waitForFunction(() => window.SESSION && document.querySelectorAll('#fleetWarnD .flWarn').length >= 1 && document.querySelectorAll('#fleetSideCads .flRow').length >= 4, null, { timeout: 30000 });
  await pg.waitForTimeout(600);
  const build = await pg.evaluate(() => document.querySelector('meta[name="build-id"]').content);
  ok('R0_carga', /v(199|2\d\d)$/.test(build), `despacho build ${build}, arranca en el tab Mapa`);
  const b1 = await banner(pg);
  const has = (exc, drv) => b1.find(x => x.exc === exc && (!drv || x.drv === drv || x.ord === drv));
  const rg = st.gets.filter(g => g.table === 'delivery_routes');
  ok('R1_query_scope', rg.length >= 1 && rg.every(g => /business_id=eq\.d162fbc2/.test(g.q) && /status=eq\.open/.test(g.q) && g.tok === 'fake-sesion') && rg.some(g => /started_at=gte\./.test(g.q)),
    `delivery_routes con business_id + status=open + started_at>=día operativo + header x-sesion-token (${rg.length} GET)`);
  ok('E1_sin_gps_aparece', has('sin_gps', MANUEL.id) && /Manuel en ruta \(1 pedido\) SIN GPS hace 9 min/.test(has('sin_gps', MANUEL.id).t), `línea: "${has('sin_gps', MANUEL.id)?.t}"`);
  ok('E1b_sin_gps_no_aparece', !has('sin_gps', LUCAS.id) && !has('sin_gps', FERNANDO.id) && !has('sin_gps', ANA.id), 'Lucas/Fernando/Ana con GPS fresco → sin línea de GPS');
  ok('E1c_no_duplica_aviso_viejo', b1.filter(x => /Manuel/.test(x.t) && x.exc !== 'pedido_demorado').length === 1, `Manuel tiene UNA línea de GPS (la de ruta reemplaza el "sin señal hace N min" viejo): ${b1.filter(x => /Manuel/.test(x.t) && x.exc !== 'pedido_demorado').length}`);
  ok('E3_ruta_sin_punto_aparece', has('ruta_sin_punto', FERNANDO.id) && /Fernando: ruta abierta desde \d\d:\d\d sin ningún punto GPS/.test(has('ruta_sin_punto', FERNANDO.id).t), `línea: "${has('ruta_sin_punto', FERNANDO.id)?.t}"`);
  ok('E3b_ruta_sin_punto_no_aparece', !has('ruta_sin_punto', ANA.id) && !has('ruta_sin_punto', LUCAS.id) && !has('ruta_sin_punto', MANUEL.id), 'Ana (2 min < 3) y Lucas/Manuel (con puntos) → sin línea');
  const d1 = has('pedido_demorado', ORDERS[0].id), d3 = has('pedido_demorado', ORDERS[2].id);
  ok('E2_pedido_demorado_aparece', d1 && /#8001 \(Manuel\) en ruta, pasado 15 min/.test(d1.t) && /esperado 35 min/.test(d1.t) && d3 && /#8003 \(Lucas\).*pasado 10 min/.test(d3.t) && /prometido en 30 min/.test(d3.t),
    `sin ETA → default 35: "${d1?.t}" · con promesa: "${d3?.t}"`);
  ok('E2b_pedido_no_aparece', !has('pedido_demorado', ORDERS[1].id) && !has('pedido_demorado', ORDERS[3].id) && !has('pedido_demorado', ORDERS[4].id), '#8002 (10 min) · #8004 (pactado más tarde, la pactada manda) · #8005 (recién sale) → sin línea');
  await pg.screenshot({ path: path.join(OUT, 'rutas-1-banner-excepciones.png') });
  // throttle: el tick de 8 s NO consulta delivery_routes en cada vuelta (30 s propios)
  const n0 = st.gets.filter(g => g.table === 'delivery_routes').length;
  await pg.waitForTimeout(17500);
  const n1 = st.gets.filter(g => g.table === 'delivery_routes').length;
  const ticks = st.gets.filter(g => g.table === 'staff').length;
  const locRoute = st.gets.filter(g => g.table === 'delivery_locations' && /route_id=eq/.test(g.q));
  ok('R2_poll_respetado', n1 - n0 === 0 && ticks >= 3, `17,5 s con el Mapa abierto: ${ticks} lecturas de staff (tick 8 s) y ${n1 - n0} de delivery_routes extra (throttle 30 s) · consultas de puntos por ruta: ${locRoute.length} (solo Fernando/Manuel/Lucas una vez; con punto queda cacheado)`);
  // falla RUIDOSA: delivery_routes niega (RLS) → console.warn + línea gris; el resto del Mapa y la excepción (2) siguen
  st.routesMode = 'rls';
  await pg.evaluate(() => loadRutasExc(true).then(() => fleetTick()));
  await pg.waitForTimeout(800);
  const b2 = await banner(pg);
  const cadsOk = await pg.evaluate(() => document.querySelectorAll('#fleetSideCads .flRow').length);
  ok('F1_falla_ruidosa', b2.some(x => x.exc === 'rutas_err' && /no disponibles: permission denied/.test(x.t)) && warns.some(w => /\[rutas\].*permission denied/.test(w)) && cadsOk >= 5 && b2.some(x => x.exc === 'pedido_demorado') && !b2.some(x => x.exc === 'sin_gps' || x.exc === 'ruta_sin_punto'),
    `RLS 401 → línea gris "${(b2.find(x => x.exc === 'rutas_err') || {}).t}" + console.warn; Mapa sigue (${cadsOk} cadetes) y el pedido demorado sigue avisando`);
  await pg.screenshot({ path: path.join(OUT, 'rutas-2-falla-ruidosa.png') });
  st.routesMode = 'ok';
  await pg.evaluate(() => { SESSION.sesion_token = null; return loadRutasExc(true).then(() => fleetTick()); });
  await pg.waitForTimeout(600);
  const b3 = await banner(pg);
  ok('F2_sin_token_ruidoso', b3.some(x => x.exc === 'rutas_err' && /token firmado/.test(x.t)), 'sesión sin token → la tabla cortada devolvería [] callado → lo decimos en el banner');
  await pg.evaluate(() => { SESSION.sesion_token = 'fake-sesion'; return loadRutasExc(true).then(() => fleetTick()); });
  await pg.waitForTimeout(600);
  ok('F3_se_recupera', (await banner(pg)).some(x => x.exc === 'sin_gps') && !(await banner(pg)).some(x => x.exc === 'rutas_err'), 'vuelve el permiso → vuelven las excepciones y se va la línea gris');

  // ═══ 2c) TRAZADO: 2.500 fixes (el stub topa en 1000 por request, como PostgREST) ═══
  const g0 = st.gets.length;
  await pg.evaluate((id) => { FLEET.sel = id; FLEET.trailOn = true; return flDrawTrail(id); }, PEDRO.id);
  await pg.waitForTimeout(500);
  const pages = st.gets.slice(g0).filter(g => g.table === 'delivery_locations');
  const tr = await pg.evaluate((id) => { const c = FL_TRAIL_RAW[id]; const lyr = FLEET.trailLayer ? FLEET.trailLayer.getLayers() : []; const lastSeg = lyr.length ? lyr[lyr.length - 1].getLatLngs() : []; return { n: c.rows.length, last: c.lastTs, segs: lyr.length, lastLL: lastSeg.length ? [lastSeg[1].lat, lastSeg[1].lng] : null, keys: Object.keys(FLEET.snapCache) }; }, PEDRO.id);
  const snap = st.snaps[st.snaps.length - 1] || [];
  const lastSent = snap[snap.length - 1] || [];
  ok('T1_trazado_completo', tr.n === N_TRAIL && tr.last === LAST_PEDRO.created_at && pages.length === 3,
    `${tr.n}/${N_TRAIL} fixes leídos en ${pages.length} páginas de ≤1000 (antes: 1000 y cortaba a las ${hhmm(new Date(LOCS[LOCS.length - N_TRAIL + 999].created_at))}); último = ${hhmm(new Date(tr.last))}`);
  ok('T2_ultimo_punto_dibujado', snap.length === 100 && Math.abs(lastSent[0] - LAST_PEDRO.latitude) < 1e-9 && Math.abs(lastSent[1] - LAST_PEDRO.longitude) < 1e-9 && tr.lastLL && Math.abs(tr.lastLL[0] - LAST_PEDRO.latitude) < 1e-9,
    `snap-to-road recibió ${snap.length} puntos (cap 100) y el último es el fix más nuevo; el trazado termina ahí`);
  // llega un punto nuevo → la 2ª lectura es INCREMENTAL (gt último) y la clave del cache cambia
  const nuevo = pt(PEDRO, null, new Date().toISOString(), N_TRAIL + 5); LOCS.push(nuevo);
  const g1 = st.gets.length;
  await pg.evaluate((id) => flDrawTrail(id), PEDRO.id);
  await pg.waitForTimeout(400);
  const inc = st.gets.slice(g1).filter(g => g.table === 'delivery_locations');
  const tr2 = await pg.evaluate((id) => ({ n: FL_TRAIL_RAW[id].rows.length, keys: Object.keys(FLEET.snapCache) }), PEDRO.id);
  ok('T3_incremental_y_cache', inc.length === 1 && /created_at=gt\./.test(inc[0].q) && tr2.n === N_TRAIL + 1 && tr2.keys.length === tr.keys.length + 1 && tr2.keys.some(k => k.includes(nuevo.created_at)),
    `2ª vuelta: ${inc.length} request con created_at=gt.<último> → ${tr2.n} fixes; clave nueva del snap con el último fix (${tr2.keys.length} claves)`);
  await pg.screenshot({ path: path.join(OUT, 'rutas-3-trazado-2500.png') });

  // ═══ v215: pedidos SIN ZONA de la rendición en vivo → se tocan y abren «Corregir dirección» ═══
  const sz = await pg.evaluate(async (mid) => {
    POZO_CADETE = mid;
    const done = [
      { id: 'aaaaaaaa-0000-4000-8000-000000000001', order_number: 9001, delivery_address: 'Calle 306 1205', delivery_lat: null, delivery_lng: null, delivery_zone_id: null, total: 10000 },
      { id: 'aaaaaaaa-0000-4000-8000-000000000002', order_number: 9002, delivery_address: 'Calle 20 500', delivery_lat: -35.66, delivery_lng: -63.75, delivery_zone_id: null, total: 8000 } ];
    const html = await pozoLiveResumenHtml(done, 18000);
    const box = document.createElement('div'); box.id = 'sz-test'; box.innerHTML = html; document.body.appendChild(box);
    const btns = Array.from(box.querySelectorAll('button')).map(b => b.textContent);
    if (!btns.length) return { btns, html: html.slice(0, 600) };
    box.querySelectorAll('button')[0].click();
    await new Promise(r => setTimeout(r, 700));
    return { btns, modal: !!document.getElementById('rsv-map'), title: (document.body.innerText.match(/Corregir dirección — #\d+/) || [''])[0],
      input: (document.getElementById('rsv-input') || {}).value, fromPozo: !!(typeof RSV !== 'undefined' && RSV && RSV.fromPozo) };
  }, MANUEL.id);
  ok('Z1_sin_zona_tocable', sz.btns.length === 2 && /📍 #9001 \(Calle 306 1205\)/.test(sz.btns[0]) && sz.modal && /#9001/.test(sz.title) && sz.input === 'Calle 306 1205' && sz.fromPozo,
    `botones ${JSON.stringify(sz.btns)} → abre "${sz.title}" con la dirección "${sz.input}" (recarga la rendición al guardar: ${sz.fromPozo}) ${sz.html || ''}`);
  await pg.screenshot({ path: path.join(OUT, 'rutas-4-sin-zona-mapa.png') });
  await pg.evaluate(() => resolverCloseD());
  await ctx.close();
} catch (e) {
  ok('X_excepcion', false, String(e.message || e).slice(0, 1500));
} finally {
  await browser.close(); server.close();
}
console.log(`escrituras interceptadas: ${st.writes.map(w => w.m + ' ' + w.table).join(', ') || '(ninguna)'}`);
console.log(`errores de página: ${pageErrors.length}${pageErrors.length ? ' → ' + pageErrors.join(' | ').slice(0, 400) : ''}`);
const pass = results.filter(r => r.pass).length;
console.log(`RESUMEN ${pass}/${results.length} OK · capturas en ${OUT}`);
fs.writeFileSync(path.join(OUT, 'resultado-rutas.json'), JSON.stringify({ resultados: results, errores_pagina: pageErrors }, null, 2));
process.exit(pass === results.length && pageErrors.length === 0 ? 0 : 1);
