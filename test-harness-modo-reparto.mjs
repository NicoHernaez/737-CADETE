// Harness Cadete OK · MODO REPARTO (v202, rama feat/modo-reparto). Cero escrituras reales: REST de Supabase stubeado,
// motor Transistorsoft SIMULADO (Capacitor.Plugins.BackgroundGeolocation falso que registra ready/setConfig y deja
// disparar los eventos nativos http / connectivitychange / location).
//  U* = controlador (modo-reparto.js) en Node con reloj falso: entra/sale, sin señal, tope 90 min, sin red ≠ sin GPS.
//  B* = app real (index.html) en Chromium: piloto / no piloto, respuesta de ingest-location, red de seguridad, reapertura,
//       salud del teléfono, logout, geofence sin duplicar, iPhone/web, R-1 intacto (solo GET a delivery_routes).
//  D* = chip de salud del despacho (RED ≠ GPS).
//  A* = CLEAN/MATCHED sobre 3 rutas reales si existe el fixture local (NO versionado: coords de clientes).
// Uso: node test-harness-modo-reparto.mjs [fixtures_dir osm_json out_dir]
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
const require = createRequire(import.meta.url);
const { chromium, devices } = require(process.env.PW_PATH || (process.platform === 'win32' ? (['C:/Users/Nico/6to-sentido/node_modules/playwright', 'C:/Users/HIVE Contenidos/pw-tools/node_modules/playwright'].find(p => require('node:fs').existsSync(p)) || 'playwright') : 'playwright'));
const HERE = path.dirname(fileURLToPath(import.meta.url));
const MR = require(path.join(HERE, 'modo-reparto.js'));
const results = [];
const ok = (k, pass, det) => { results.push({ k, pass: !!pass, det }); console.log(`${pass ? 'OK  ' : 'FALLA'} ${k} — ${det}`); };

// ───────────────────────── U: controlador con reloj falso ─────────────────────────
function mkCtl({ pilot = true, native = true, fetchState = null, store = {} } = {}) {
  let t = 1_800_000_000_000;
  const logs = [], cfgs = [];
  const storage = { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; }, removeItem: k => { delete store[k]; } };
  const bg = native ? { setConfig: (o) => { cfgs.push(o.options); return Promise.resolve(o.options); } } : null;
  const c = MR.create({ now: () => t, storage, log: (ev, x) => logs.push({ ev, ...x }), bgGeo: bg, pilot, fetchState });
  return { c, logs, cfgs, store, adv: ms => { t += ms; }, now: () => t };
}
const HOY = { reset: true, desiredAccuracy: -1, disableStopDetection: true, distanceFilter: 0, locationUpdateInterval: 30000, fastestLocationUpdateInterval: 10000, stopTimeout: 5, heartbeatInterval: 60, stopOnTerminate: false, startOnBoot: true, autoSync: true, autoSyncThreshold: 0, batchSync: false, maxRecordsToPersist: 200 };
const httpRes = (open, rid = 'r1') => ({ success: true, status: 201, responseText: JSON.stringify({ inserted: 1, reparto: { route_open: open, route_id: open ? rid : null } }) });
{
  // U1 no piloto: readyConfig devuelve EXACTAMENTE la cfg de hoy y ninguna señal toca el motor
  const x = mkCtl({ pilot: false });
  const rc = x.c.readyConfig({ ...HOY });
  await x.c.onHttp(httpRes(true));
  ok('U1_no_piloto_config_de_hoy', JSON.stringify(rc) === JSON.stringify(HOY) && x.cfgs.length === 0 && x.c.state().mode === 'normal', `cfg idéntica=${JSON.stringify(rc) === JSON.stringify(HOY)} · setConfig=${x.cfgs.length}`);
}
{
  // U2/U3 piloto: entra por la RESPUESTA de ingest-location y sale cuando la ruta se cierra
  const x = mkCtl();
  await x.c.onHttp(httpRes(true));
  const on = x.cfgs[0];
  ok('U2_entra_por_respuesta_ingest', x.c.state().mode === 'reparto' && on && on.locationUpdateInterval === 5000 && on.fastestLocationUpdateInterval === 5000 && on.maxRecordsToPersist === 5000 && on.distanceFilter === 0 && on.batchSync === true,
    `modo=${x.c.state().mode} · cfg ${JSON.stringify(on && { i: on.locationUpdateInterval, f: on.fastestLocationUpdateInterval, persist: on.maxRecordsToPersist, batch: on.batchSync })} · log=${JSON.stringify(x.logs[0])}`);
  await x.c.onHttp(httpRes(true)); // idempotente
  await x.c.onHttp(httpRes(false));
  const off = x.cfgs[1];
  ok('U3_sale_al_cerrar_ruta', x.cfgs.length === 2 && x.c.state().mode === 'normal' && off.locationUpdateInterval === 30000 && off.fastestLocationUpdateInterval === 10000 && off.maxRecordsToPersist === 5000 && x.logs.some(l => l.ev === 'reparto_mode' && l.on === false && /ruta_cerrada/.test(l.motivo)),
    `setConfig=${x.cfgs.length} (1 entrada + 1 salida, la 2ª señal "abierta" no repite) · salida interval=${off.locationUpdateInterval} persist=${off.maxRecordsToPersist}`);
}
{
  // U4 sin señal: respuestas sin campo reparto (edge viejo), errores http, fetchState null → queda NORMAL
  const x = mkCtl({ fetchState: () => null });
  await x.c.onHttp({ success: true, status: 201, responseText: '{"inserted":1}' });
  await x.c.onHttp({ success: false, status: 0, responseText: '' });
  await x.c.onHttp({ success: true, status: 201, responseText: 'no-json' });
  await x.c.check('test', true);
  ok('U4_sin_senal_queda_normal', x.c.state().mode === 'normal' && x.cfgs.length === 0, `modo=${x.c.state().mode} · setConfig=${x.cfgs.length}`);
}
{
  // U5 tope 90 min con red y sin confirmación → NORMAL
  const x = mkCtl({ fetchState: () => null });
  await x.c.onHttp(httpRes(true));
  for (let m = 0; m < 89; m++) { x.adv(60000); x.c.tick(); }
  const at89 = x.c.state().mode;
  x.adv(60000); x.c.tick(); x.adv(60000); x.c.tick();
  ok('U5_tope_90min_con_red', at89 === 'reparto' && x.c.state().mode === 'normal' && x.logs.some(l => l.motivo === 'tope_90min_sin_confirmacion') && x.cfgs[x.cfgs.length - 1].locationUpdateInterval === 30000,
    `a los 89 min=${at89} · a los 91 min=${x.c.state().mode}`);
}
{
  // U6 confirmaciones reinician el tope
  const x = mkCtl();
  await x.c.onHttp(httpRes(true));
  for (let m = 0; m < 200; m++) { x.adv(60000); x.c.tick(); if (m % 30 === 0) await x.c.onHttp(httpRes(true)); }
  ok('U6_confirmacion_reinicia_tope', x.c.state().mode === 'reparto' && x.cfgs.length === 1, `200 min con confirmación cada 30 min → modo=${x.c.state().mode}`);
}
{
  // U7 SIN INTERNET 20 min (y 3 h) con ruta abierta → sigue REPARTO; vuelve la red y la ruta está cerrada → NORMAL
  let route = { open: true, route_id: 'r1' };
  const x = mkCtl({ fetchState: () => ({ pilot: true, route }) });
  await x.c.onHttp(httpRes(true));
  await x.c.onHttp({ success: false, status: 0, responseText: '' });   // POST nativo falla por red
  x.c.setOnline(false, 'connectivity');
  for (let m = 0; m < 20; m++) { x.adv(60000); x.c.tick(); await x.c.check('intervalo'); }
  const a20 = x.c.state().mode;
  for (let m = 0; m < 160; m++) { x.adv(60000); x.c.tick(); }
  const a180 = x.c.state().mode, onlineMs = x.c.state().onlineMs;
  route = { open: false, route_id: null };
  x.c.setOnline(true, 'connectivity');
  await x.c.check('frente', true);
  ok('U7_sin_red_no_baja_modo', a20 === 'reparto' && a180 === 'reparto' && onlineMs < 5 * 60000 && x.c.state().mode === 'normal' && x.logs.some(l => l.ev === 'reparto_red' && l.online === false) && !x.logs.some(l => l.ev === 'reparto_health'),
    `sin red 20 min=${a20} · 180 min=${a180} (reloj del tope con red=${Math.round(onlineMs / 1000)} s) · vuelve red + ruta cerrada → ${x.c.state().mode} · sin alertas de calidad por la red`);
}
{
  // U8 reapertura: estado persistido + ruta vigente → ready() arranca en REPARTO; vencido → NORMAL sin setConfig previo
  const store = {};
  const a = mkCtl({ store });
  await a.c.onHttp(httpRes(true));
  const b = mkCtl({ store, pilot: true });
  const rc = b.c.readyConfig({ ...HOY });
  ok('U8_reapertura_arranca_en_reparto', rc.locationUpdateInterval === 5000 && rc.reset === true && rc.stopOnTerminate === false && b.cfgs.length === 0, `ready cfg interval=${rc.locationUpdateInterval} (sin setConfig previo a ready)`);
  const st = JSON.parse(store[MR.STORE_KEY]); st.onlineMs = MR.TOPE_MS + 1; store[MR.STORE_KEY] = JSON.stringify(st);
  const c2 = mkCtl({ store, pilot: true });
  const rc2 = c2.c.readyConfig({ ...HOY });
  ok('U9_reapertura_vencida_vuelve_normal', rc2.locationUpdateInterval === 30000 && rc2.maxRecordsToPersist === 5000 && c2.c.state().mode === 'normal', `ready cfg interval=${rc2.locationUpdateInterval}`);
}
{
  // U10 logout / piloto off
  const x = mkCtl();
  await x.c.onHttp(httpRes(true));
  x.c.reset('logout');
  ok('U10_logout_vuelve_normal', x.c.state().mode === 'normal' && !x.store[MR.STORE_KEY] && x.cfgs[x.cfgs.length - 1].locationUpdateInterval === 30000, `modo=${x.c.state().mode} · storage limpio=${!x.store[MR.STORE_KEY]}`);
  const y = mkCtl({ fetchState: () => ({ pilot: false, route: { open: true, route_id: 'r1' } }) });
  await y.c.onHttp(httpRes(true));
  await y.c.check('intervalo', true);
  ok('U11_flag_off_vuelve_normal', y.c.state().mode === 'normal' && y.logs.some(l => l.motivo === 'piloto_off'), `modo=${y.c.state().mode}`);
}
{
  // U12 salud del teléfono: cada problema se detecta y queda registrado
  const x = mkCtl();
  await x.c.onHttp(httpRes(true));
  const cases = [
    ['gps_apagado', { provider: { enabled: false, status: 3 } }],
    ['permiso_no_siempre', { provider: { enabled: true, status: 4 } }],
    ['ubicacion_imprecisa', { provider: { enabled: true, status: 3, accuracyAuthorization: 1 } }],
    ['optimizacion_bateria', { provider: { enabled: true, status: 3 }, battery: false }],
    ['ahorro_energia', { provider: { enabled: true, status: 3 }, battery: true, powerSave: true }],
  ];
  const det = cases.map(([k, info]) => { const is = x.c.health(info); return `${k}:${is.includes(k)}`; });
  x.adv(150000); for (let i = 0; i < 4; i++) x.c.onLocation();      // 4 fixes en 2 min = 2/min
  const fr = x.c.health({ provider: { enabled: true, status: 3 }, battery: true });
  const sano = x.c.health({ provider: { enabled: true, status: 3 }, battery: true, powerSave: false });
  const w = mkCtl({ native: false, pilot: false });
  await w.c.signal({ open: true, route_id: 'r9' }, 'check');
  const web = w.logs.find(l => l.ev === 'reparto_health');
  ok('U12_salud_por_problema', det.every(s => s.endsWith('true')) && fr.some(s => /^frecuencia_baja/.test(s)) && web && web.issues.includes('sin_motor_nativo') && x.logs.filter(l => l.ev === 'reparto_health').length >= 7,
    det.join(' · ') + ` · ${fr.join(',')} · web: ${web && web.issues} · sano tras frec.: ${JSON.stringify(sano)}`);
}

// ───────────────────────── B: app real en Chromium ─────────────────────────
const ROOT = path.resolve(HERE), PORT = 8781, BIZ = 'd162fbc2-7dfc-4afb-88d0-75c491876ca5';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  let u = req.url.split('?')[0]; if (u === '/') u = '/index.html';
  const p = path.join(ROOT, decodeURIComponent(u));
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res);
});
await new Promise(r => server.listen(PORT, r));
const CAD = { id: 'eaed1385-0000-4000-8000-00000000f3a0', name: 'Fernando', phone: '2302888888', role: 'cadete', is_active: true, business_id: BIZ, trip_fee: 4000, session_epoch: 1, driver_status: 'online' };
const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
const ORD = { id: 'ccccccc1-0000-4000-8000-000000000001', order_number: 9001, status: 'delivering', delivery_type: 'delivery', business_id: BIZ, delivery_address: 'calle 15 1234', customer_notes: 'Nombre: Test', items: [], total: 1000, payment_method: 'cash', payment_status: 'pending', driver_id: CAD.id, assigned_to: CAD.name, created_at: ago(20), delivered_at: null, delivering_at: ago(5), accepted_at: ago(18), customers: { name: 'Test', phone: '+542302333333' }, delivery_lat: '-35.65', delivery_lng: '-63.75' };
let FIX;
const resetFix = (pilot) => { FIX = { staff: [CAD], orders: [ORD], delivery_routes: [], business_config: [{ id: BIZ, slug: '7tres7', business_name: '7Tres7', panel_enabled: true, delivery_base_fee: 4000, intake_acceptance_mode: 'direct', operator_type: 'restaurant_with_fleet', route_shadow: pilot ? { enabled: true, modo_reparto: { staff_ids: [CAD.id] } } : { enabled: true } }], driver_alerts: [], delivery_zones: [], daily_roster: [], roster_template: [], delivery_settlements: [], delivery_locations: [], gps_debug: [], device_checks: [], onboarding_events: [], merchant_integrations: [], delivery_handoffs: [] }; };
const reqLog = [];
function applyFilters(rows, sp) {
  let out = rows;
  for (const [k, v] of sp.entries()) {
    if (['select', 'order', 'limit', 'offset', 'on_conflict', 'columns', 'or'].includes(k)) continue;
    let m;
    if ((m = v.match(/^eq\.(.*)$/))) out = out.filter(r => String(r[k]) === decodeURIComponent(m[1]));
    else if ((m = v.match(/^in\.\((.*)\)$/))) { const set = m[1].split(',').map(s => s.replace(/^"|"$/g, '')); out = out.filter(r => set.includes(String(r[k]))); }
    else if (v === 'is.null') out = out.filter(r => r[k] == null);
  }
  const lim = sp.get('limit'); if (lim) out = out.slice(0, Number(lim));
  return out;
}
const jr = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify(body) });
let SIN_RED_DBG = false;
async function routeAll(page) {
  await page.route(/supabase\.co|googleapis|openstreetmap|cartocdn|google\.com|nominatim|gstatic/, async (route) => {
    const req = route.request(), u = new URL(req.url()), m = req.method();
    if (!/supabase\.co/.test(u.hostname)) return route.abort();
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (u.pathname.startsWith('/functions/') || u.pathname.startsWith('/auth/') || u.pathname.startsWith('/realtime/')) return route.abort();
    const rpc = (u.pathname.match(/\/rest\/v1\/rpc\/([a-z_0-9]+)/) || [])[1];
    if (rpc) return jr(route, null);
    const table = (u.pathname.match(/\/rest\/v1\/([a-z_0-9]+)/) || [])[1];
    if (SIN_RED_DBG && table === 'gps_debug' && m === 'POST') return route.abort('internetdisconnected');   // B13: la WebView también sin red
    reqLog.push({ table, m });
    if (m === 'GET' || m === 'HEAD') {
      const rows = applyFilters(FIX[table] || [], u.searchParams);
      if (/vnd\.pgrst\.object/.test(req.headers()['accept'] || '')) return rows.length === 1 ? jr(route, rows[0]) : jr(route, null, rows.length ? 406 : 200);
      return jr(route, rows);
    }
    const body = req.postDataJSON?.() ?? null;
    if (FIX[table] && m === 'POST') FIX[table].push(...(Array.isArray(body) ? body : [body]));
    return jr(route, Array.isArray(body) ? body : [body || {}], 201);
  });
}
const SEED = ({ CAD, native }) => {
  try {
    localStorage.setItem('737cadete_session_v1', JSON.stringify({ id: CAD.id, name: CAD.name, phone: CAD.phone, role: 'cadete', business_id: CAD.business_id, epoch: CAD.session_epoch }));
    ['cadete-push-dismissed', 'pwa-banner-dismissed', 'cadete-pwa-dismissed-ios', 'cadete-pwa-dismissed', 'cadete-apk-dismissed'].forEach(k => localStorage.setItem(k, String(Date.now())));
  } catch (_) {}
  if (!native) return;
  const L = {}; let prev = []; try { prev = JSON.parse(sessionStorage.getItem('__bgcalls') || '[]'); } catch (_) {}
  const calls = prev; const _push = calls.push.bind(calls); calls.push = (...a) => { const r = _push(...a); try { sessionStorage.setItem('__bgcalls', JSON.stringify(calls)); } catch (_) {} return r; };
  window.__bg = { calls, L, prov: { enabled: true, status: 3, gps: true, accuracyAuthorization: 0 }, bat: true, ps: false, count: 0 };
  const fake = {
    ready: (o) => { window.__bg.calls.push(['ready', o && o.options]); return Promise.resolve({ enabled: true }); },
    start: () => Promise.resolve({ enabled: true }), stop: () => { window.__bg.calls.push(['stop']); return Promise.resolve(); },
    setConfig: (o) => { window.__bg.calls.push(['setConfig', o && o.options]); return Promise.resolve(o && o.options); },
    addListener: (ev, fn) => { L[ev] = fn; return Promise.resolve({ remove() {} }); },
    getProviderState: () => Promise.resolve(window.__bg.prov),
    isIgnoringBatteryOptimizations: () => Promise.resolve({ isIgnoringBatteryOptimizations: window.__bg.bat }),
    isPowerSaveMode: () => Promise.resolve({ isPowerSaveMode: window.__bg.ps }),
    getCount: () => Promise.resolve({ count: window.__bg.count }),
    getCurrentPosition: () => Promise.resolve({}), requestPermission: () => Promise.resolve(3), showSettings: () => Promise.resolve(),
  };
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { BackgroundGeolocation: fake } };
};
const pageErrors = [];
const browser = await chromium.launch();
async function abrir(pilot, native = true, keepCtx = null) {
  const ctx = keepCtx || await browser.newContext({ ...devices['Galaxy S9+'], locale: 'es-AR', timezoneId: 'America/Argentina/Buenos_Aires', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  page.on('pageerror', e => pageErrors.push(e.message)); page.on('console', m => { if (process.env.DBG && m.type() !== 'log') console.log('CONSOLE', m.type(), m.text().slice(0, 200)); });
  await routeAll(page);
  await page.addInitScript(SEED, { CAD, native });
  await page.goto(`http://localhost:${PORT}/index.html?cb=${Date.now()}`, { waitUntil: 'domcontentloaded' });
  try { await page.waitForFunction(() => typeof state !== "undefined" && state.session && state.session.id && state.reparto, null, { timeout: 25000 }); } catch (e) { console.log("DEBUG", page.url(), await page.evaluate(() => ({ title: document.title, scripts: [...document.scripts].map(s=>s.src).filter(Boolean).slice(0,12), sess: typeof state !== "undefined" && !!state.session, MR: !!window.ModoReparto, calls: window.__bg && window.__bg.calls.map(c => c[0]), dbg: [] }))); console.log("ERR", pageErrors, "GPSDBG", FIX.gps_debug.map(g => g && g.info && g.info.ev), "REQ", reqLog.slice(-15), await page.evaluate(() => ({ home: !document.getElementById("screen-home")?.classList.contains("hidden"), enc: !!window.EncargadoModule, bridge: Object.keys((window.Capacitor||{}).Plugins||{}) }))); throw e; }
  await page.waitForTimeout(1200);
  return { ctx, page };
}
const calls = (page, kind) => page.evaluate((k) => JSON.parse(sessionStorage.getItem('__bgcalls') || '[]').filter(c => c[0] === k).map(c => c[1]), kind);
const fire = (page, ev, payload) => page.evaluate(([e, p]) => window.__bg.L[e] && window.__bg.L[e](p), [ev, payload]);
const dbg = (ev) => FIX.gps_debug.filter(g => g && g.info && g.info.ev === ev).map(g => g.info);

// B1 no piloto: ready con la config de hoy, ninguna señal toca el motor
resetFix(false);
{
  const { ctx, page } = await abrir(false);
  const rc = (await calls(page, 'ready'))[0] || {};
  await fire(page, 'http', httpRes(true, 'rX'));
  await page.waitForTimeout(300);
  const sc = await calls(page, 'setConfig');
  ok('B1_no_piloto_intacto', rc.locationUpdateInterval === 30000 && rc.fastestLocationUpdateInterval === 10000 && rc.maxRecordsToPersist === 200 && rc.batchSync === false && sc.length === 0,
    `ready interval=${rc.locationUpdateInterval}/${rc.fastestLocationUpdateInterval} persist=${rc.maxRecordsToPersist} batch=${rc.batchSync} · setConfig tras respuesta "ruta abierta"=${sc.length}`);
  // geofence de un NO piloto sigue posteando como hoy
  const n0 = FIX.delivery_locations.length;
  await page.evaluate(() => { state.geofence.lastSavedAt = 0; return state.geofence._throttledSaveLocation(-35.65, -63.75, 10, 5, 90, Date.now()); });
  await page.waitForTimeout(300);
  ok('B9a_geofence_no_piloto_igual_que_hoy', FIX.delivery_locations.length === n0 + 1, `POSTs geofence=${FIX.delivery_locations.length - n0}`);
  await ctx.close();
}
// B2..B8 piloto
resetFix(true);
let keep;
{
  const { ctx, page } = await abrir(true);
  keep = ctx;
  const rc = (await calls(page, 'ready'))[0] || {};
  const sc0 = await calls(page, 'setConfig');
  ok('B2_piloto_arranca_normal_sin_ruta', rc.locationUpdateInterval === 30000 && sc0.length === 1 && sc0[0].maxRecordsToPersist === 5000 && sc0[0].locationUpdateInterval == null,
    `1ª apertura: ready interval=${rc.locationUpdateInterval} persist=${rc.maxRecordsToPersist} → al enterarse de que es piloto, setConfig SOLO de la cola ${JSON.stringify(sc0[0])}`);
  await page.evaluate(() => { window.__bg.calls.length = 0; sessionStorage.setItem('__bgcalls', '[]'); });
  // respuesta de ingest-location con ruta abierta → REPARTO
  await fire(page, 'http', httpRes(true, 'route-A'));
  await page.waitForTimeout(400);
  let sc = await calls(page, 'setConfig');
  const m1 = dbg('reparto_mode').slice(-1)[0];
  ok('B3_entra_por_respuesta_ingest', sc.length === 1 && sc[0].locationUpdateInterval === 5000 && m1 && m1.on === true && m1.motivo === 'ruta_abierta:http' && m1.route_id === 'route-A',
    `setConfig interval=${sc[0] && sc[0].locationUpdateInterval} · gps_debug ${JSON.stringify(m1)}`);
  // sin red: connectivitychange false + POST fallido → sigue REPARTO, registro de red
  await fire(page, 'connectivitychange', { connected: false });
  await fire(page, 'http', { success: false, status: 0, responseText: '' });
  await page.waitForTimeout(300);
  sc = await calls(page, 'setConfig');
  const red = dbg('reparto_red').slice(-1)[0];
  ok('B5_sin_red_sigue_reparto', sc.length === 1 && (await page.evaluate(() => state.reparto.state().mode)) === 'reparto' && red && red.online === false,
    `setConfig=${sc.length} · modo=${await page.evaluate(() => state.reparto.state().mode)} · gps_debug reparto_red=${JSON.stringify(red)}`);
  await fire(page, 'connectivitychange', { connected: true });
  // geofence del piloto NO re-postea el fix nativo
  const n0 = FIX.delivery_locations.length;
  await page.evaluate(() => { state.geofence.lastSavedAt = 0; return state.geofence._throttledSaveLocation(-35.65, -63.75, 10, 5, 90, Date.now()); });
  await page.waitForTimeout(300);
  ok('B9b_geofence_piloto_no_duplica', FIX.delivery_locations.length === n0, `POSTs geofence=${FIX.delivery_locations.length - n0}`);
  // salud: GPS apagado + permiso no siempre + batería optimizada → alerta registrada + toast
  await page.evaluate(() => { window.__bg.prov = { enabled: false, status: 4, accuracyAuthorization: 1 }; window.__bg.bat = false; window.__bg.count = 37; });
  await fire(page, 'providerchange', {});
  await page.waitForTimeout(500);
  const h = dbg('reparto_health').slice(-1)[0];
  const toast = await page.evaluate(() => document.body.innerText.includes('GPS del reparto'));
  ok('B7_salud_alerta_visible_y_registrada', h && ['gps_apagado', 'permiso_no_siempre', 'ubicacion_imprecisa', 'optimizacion_bateria'].every(i => h.issues.includes(i)) && h.queue === 37 && toast,
    `issues=${h && h.issues.join(',')} · cola=${h && h.queue} · toast=${toast}`);
  await page.evaluate(() => { window.__bg.prov = { enabled: true, status: 3, gps: true, accuracyAuthorization: 0 }; window.__bg.bat = true; });
  // B13 RED ≠ GPS en la telemetría: sin Internet de verdad (el insert a gps_debug falla) el cadete apaga el GPS →
  // los eventos reparto_* NO se pierden: quedan en cola local con su hora real y suben EN ORDEN al volver la red.
  {
    SIN_RED_DBG = true;
    const nAntes = FIX.gps_debug.length;
    await fire(page, 'connectivitychange', { connected: false });
    await page.evaluate(() => { window.__bg.prov = { enabled: false, status: 3, gps: false, accuracyAuthorization: 0 }; });
    await fire(page, 'providerchange', {});
    await page.waitForTimeout(500);
    const enCola = await page.evaluate(() => JSON.parse(localStorage.getItem('cadete_reparto_logq_v1') || '[]').map(r => r.info.ev));
    const nSinRed = FIX.gps_debug.length;
    const modoSinRed = await page.evaluate(() => state.reparto.state().mode);
    SIN_RED_DBG = false;
    await page.evaluate(() => { window.__bg.prov = { enabled: true, status: 3, gps: true, accuracyAuthorization: 0 }; });
    await fire(page, 'connectivitychange', { connected: true });
    await page.waitForTimeout(600);
    const nuevos = FIX.gps_debug.slice(nAntes).map(g => g.info);
    const evs = nuevos.map(i => i.ev + (i.ev === 'reparto_red' ? ':' + i.online : ''));
    const iOff = evs.indexOf('reparto_red:false'), iH = nuevos.findIndex(i => i.ev === 'reparto_health' && (i.issues || []).includes('gps_apagado')), iOn = evs.indexOf('reparto_red:true');
    const colaVacia = await page.evaluate(() => JSON.parse(localStorage.getItem('cadete_reparto_logq_v1') || '[]').length === 0);
    const horas = nuevos.every(i => typeof i.at === 'string') && iOff >= 0 && iOn >= 0 && nuevos[iOff].at <= nuevos[iOn].at;
    ok('B13_eventos_sin_red_se_encolan_y_suben_en_orden', nSinRed === nAntes && enCola.length >= 2 && modoSinRed === 'reparto' && iOff >= 0 && iH > iOff && iOn > iH && colaVacia && horas,
      `sin red: subidos=${nSinRed - nAntes}, en cola=${enCola.join(',')} · modo=${modoSinRed} · al volver: ${evs.join(' → ')} · cola vacía=${colaVacia} · info.at ok=${horas}`);
  }
  // reapertura con la ruta abierta → ready arranca DIRECTO en REPARTO
  FIX.delivery_routes = [{ id: 'route-A', driver_id: CAD.id, status: 'open', started_at: ago(10), business_id: BIZ }];
  await page.close();
  const p2 = await abrir(true, true, keep);
  const rc2 = (await calls(p2.page, 'ready'))[0] || {};
  ok('B6_reapertura_arranca_en_reparto', rc2.locationUpdateInterval === 5000 && rc2.reset === true, `ready interval=${rc2.locationUpdateInterval} reset=${rc2.reset}`);
  // ruta cerrada detectada por la red de seguridad (volver al frente) → NORMAL
  FIX.delivery_routes = [];
  await p2.page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { get: () => window.__vis || 'visible', configurable: true });
    window.__vis = 'hidden'; document.dispatchEvent(new Event('visibilitychange')); window.__vis = 'visible'; document.dispatchEvent(new Event('visibilitychange'));
  });
  await p2.page.waitForTimeout(800);
  let sc2 = await calls(p2.page, 'setConfig');
  const m2 = dbg('reparto_mode').slice(-1)[0];
  ok('B4_sale_por_red_de_seguridad', sc2.length >= 1 && sc2[sc2.length - 1].locationUpdateInterval === 30000 && m2 && m2.on === false && /ruta_cerrada:frente/.test(m2.motivo), `último setConfig interval=${sc2.length && sc2[sc2.length - 1].locationUpdateInterval} · ${JSON.stringify(m2)}`);
  // vuelve a abrirse (red de seguridad) y logout → NORMAL + stop
  FIX.delivery_routes = [{ id: 'route-B', driver_id: CAD.id, status: 'open', started_at: ago(1), business_id: BIZ }];
  await p2.page.evaluate(() => state.reparto.check('frente', true));
  await p2.page.waitForTimeout(400);
  await p2.page.evaluate(() => { const b = document.getElementById('btn-logout'); b && b.click(); });
  await p2.page.waitForTimeout(1200);
  sc2 = await calls(p2.page, 'setConfig');
  const stopped = (await calls(p2.page, 'stop')).length;
  const store = await p2.page.evaluate(() => localStorage.getItem('cadete_modo_reparto_v1'));
  ok('B8_logout_vuelve_normal', sc2[sc2.length - 1].locationUpdateInterval === 30000 && stopped >= 1 && store == null && dbg('reparto_mode').slice(-1)[0].motivo === 'logout', `último setConfig interval=${sc2[sc2.length - 1].locationUpdateInterval} · stop=${stopped} · storage=${store}`);
  await keep.close();
}
// B10 iPhone/web con ruta abierta → alerta sin_motor_nativo (y nada de motor)
resetFix(false);
FIX.delivery_routes = [{ id: 'route-W', driver_id: CAD.id, status: 'open', started_at: ago(3), business_id: BIZ }];
{
  const ctx = await browser.newContext({ ...devices['iPhone 13'], locale: 'es-AR', serviceWorkers: 'block', permissions: ['geolocation'], geolocation: { latitude: -35.66, longitude: -63.75, accuracy: 10 } });
  const { page } = await abrir(false, false, ctx);
  await page.waitForTimeout(800);
  const h = dbg('reparto_health').find(x => x.route_id === 'route-W');
  ok('B10_iphone_web_alerta', h && h.issues.includes('sin_motor_nativo'), `gps_debug ${JSON.stringify(h)}`);
  await ctx.close();
}
// B11 R-1 intacto: la app NUNCA escribe delivery_routes (solo GET); prender/apagar el modo no toca la Route Session
const rutasW = reqLog.filter(r => r.table === 'delivery_routes' && r.m !== 'GET');
ok('B11_R1_intacto_solo_lecturas', rutasW.length === 0 && reqLog.some(r => r.table === 'delivery_routes' && r.m === 'GET'), `requests a delivery_routes: ${reqLog.filter(r => r.table === 'delivery_routes').length} GET, ${rutasW.length} escrituras`);
ok('B12_sin_errores_js', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | ') || '0 errores');

// ───────────────────────── D: chip de salud del despacho ─────────────────────────
// (el despacho sin sesión redirige a /entrar → se evalúa la función REAL extraída de despacho.html en un vm)
{
  const vm = await import('node:vm');
  const src = fs.readFileSync(path.join(HERE, 'despacho.html'), 'utf8');
  const fnChip = src.slice(src.indexOf('function repartoChipHtml(c) {'), src.indexOf('var APK_DORMIDO_MS'));
  const fnEsc = src.slice(src.indexOf('function pozoEsc(s) {'), src.indexOf('}', src.indexOf('function pozoEsc(s) {')) + 1);
  const ctxD = { REPARTO_H: {} }; vm.createContext(ctxD); vm.runInContext(fnEsc + ';' + fnChip, ctxD);
  const R = (h) => { ctxD.REPARTO_H = { x: Object.assign({ pilot: true, perMin: 0, issues: [], offline: false, queue: null, modeOn: true }, h) }; return ctxD.repartoChipHtml({ id: 'x' }).replace(/<[^>]+>/g, ''); };
  const out = { red: R({ perMin: 0, offline: true, queue: 42 }), gps: R({ perMin: 0 }), perm: R({ perMin: 3, issues: ['permiso_no_siempre'] }), ok: R({ perMin: 11 }), lento: R({ perMin: 2 }), web: R({ issues: ['sin_motor_nativo'] }) };
  ok('D1_despacho_red_distinta_de_gps', /sin red/.test(out.red) && /42/.test(out.red) && /0 puntos/.test(out.gps) && /permiso_no_siempre/.test(out.perm) && /reparto/.test(out.ok) && /2\.0\/min/.test(out.lento) && /sin APK/.test(out.web), JSON.stringify(out));
}
await browser.close(); server.close();

// ───────────────────────── A: CLEAN / MATCHED sobre rutas reales ─────────────────────────
const [,, FIXD, OSMJ, OUTD] = process.argv;
if (FIXD && fs.existsSync(path.join(FIXD || '', 'rutas-reales.json'))) {
  const out = execFileSync(process.execPath, [path.join(HERE, 'tools', 'reparto-analisis.mjs'), FIXD, OSMJ, OUTD], { encoding: 'utf8' });
  const R = JSON.parse(fs.readFileSync(path.join(OUTD, 'reparto-resultados.json'), 'utf8'));
  // MATCHED = snap-to-road si alcanza; OSM solo si la herramienta lo corrió por evidencia (ver tools/reparto-analisis.mjs).
  R.forEach((r, i) => { const m = r.osm || r.google; ok(`A${i + 1}_ruta_${r.id.slice(0, 8)}`, r.clean.dist <= r.raw.dist && m && m.off.pct < r.clean.off.pct, `RAW ${r.raw.dist} m (${r.raw.pts} pts, fuera de calle ${r.raw.off.pct}%) → CLEAN ${r.clean.dist} m (${r.clean.pts} pts, ${r.clean.off.pct}%) · Google ${r.google ? r.google.dist + ' m, ' + r.google.off.pct + '%' : '—'} · OSM ${r.osm ? r.osm.dist + ' m, ' + r.osm.off.pct + '%' : 'no corrido'} · ${r.veredicto}`); });
} else console.log('(A* omitido: sin fixture local de rutas reales)');

const fails = results.filter(r => !r.pass);
console.log(`\n${results.length - fails.length}/${results.length} OK`);
process.exit(fails.length ? 1 : 0);
