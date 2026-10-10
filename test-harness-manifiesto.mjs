// Harness Cadete OK · MANIFIESTO ÚNICO DE VERSIÓN (v206, rama feat/manifiesto-version). Cero escrituras reales (REST stubeado).
//  M* = manifiesto consistente: version.json ↔ build-id (app/despacho) ↔ sw.js ↔ build.gradle ↔ /apk ↔ migración ↔ capacitor.config;
//       + MUTACIÓN: una copia con sw.js desalineado TIENE que fallar (el arnés muerde).
//  U* = version-check.js puro (Node): bajo mínimo / OK / valor hostil / dato viejo / detección del APK.
//  A* = app (index.html, Chromium): cada fila de gps_debug lleva info.apk con un Capacitor falso.
//  D* = despacho (Chromium): cadete bajo mínimo → chip en Equipo + aviso en el Mapa; cadete OK → nada; valor hostil escapado;
//       sin /version.json → aviso gris, nada se rompe. NUNCA se bloquea al cadete (solo lectura en el despacho).
// Uso: node test-harness-manifiesto.mjs [out_dir]
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(process.argv[2] || path.join(os.tmpdir(), 'capturas-manifiesto'));
fs.mkdirSync(OUT, { recursive: true });
const results = [];
const ok = (k, pass, det) => { results.push({ k, pass: !!pass, det }); console.log(`${pass ? 'OK  ' : 'FALLA'} ${k} — ${det}`); };

// ───────────────────────── M: consistencia del manifiesto ─────────────────────────
function chequearManifiesto(root) {
  const rd = (f) => fs.readFileSync(path.join(root, f), 'utf8');
  const man = JSON.parse(rd('version.json'));
  const f = [];
  const meta = (file) => (rd(file).match(/<meta name="build-id" content="([^"]+)">/) || [])[1] || '';
  const verOf = (s) => (String(s).match(/-(v\d+)$/) || [])[1] || null;
  const vApp = verOf(meta('index.html')), vDesp = verOf(meta('despacho.html'));
  const swCache = (rd('sw.js').match(/^const CACHE = '([^']+)';/m) || [])[1];
  if (vApp !== man.web) f.push(`M1 index.html build-id ${vApp} ≠ web ${man.web}`);
  if (swCache !== man.sw_cache) f.push(`M2 sw.js CACHE ${swCache} ≠ sw_cache ${man.sw_cache}`);
  if (man.sw_cache !== '737-cadete-' + man.web) f.push(`M2 sw_cache ${man.sw_cache} no es 737-cadete-${man.web} (build-id y sw se mueven juntos)`);
  if (vDesp !== man.despacho) f.push(`M3 despacho.html build-id ${vDesp} ≠ despacho ${man.despacho}`);
  const gradle = rd('android/app/build.gradle');
  const vn = (gradle.match(/versionName "([^"]+)"/) || [])[1], vc = Number((gradle.match(/versionCode (\d+)/) || [])[1]);
  if (vn !== man.apk.actual || vc !== man.apk.version_code) f.push(`M4 build.gradle ${vn}/${vc} ≠ apk ${man.apk.actual}/${man.apk.version_code}`);
  const vj = JSON.parse(rd('vercel.json'));
  const red = (vj.redirects || []).find(r => r.source === '/apk');
  if (!red || red.destination !== man.apk.archivo) f.push(`M5 vercel.json /apk → ${red && red.destination} ≠ ${man.apk.archivo}`);
  if (!fs.existsSync(path.join(root, man.apk.archivo.replace(/^\//, '')))) f.push(`M5 no existe ${man.apk.archivo}`);
  if (!new RegExp('cadete-shell-v' + man.apk.actual.replace(/\./g, '\\.') + '\\.apk$').test(man.apk.archivo)) f.push(`M5 el archivo ${man.apk.archivo} no es del shell ${man.apk.actual}`);
  const VC = require(path.join(root, 'version-check.js'));
  if (!(VC.webNum(man.web_minimo) <= VC.webNum(man.web))) f.push(`M6 web_minimo ${man.web_minimo} > web ${man.web}`);
  if (VC.apkCmp(man.apk.minimo, man.apk.actual) !== -1 && VC.apkCmp(man.apk.minimo, man.apk.actual) !== 0) f.push(`M6 apk.minimo ${man.apk.minimo} > actual ${man.apk.actual}`);
  const migs = fs.readdirSync(path.join(root, 'database')).filter(n => /^\d{1,3}_.*\.sql$/.test(n) && !/PROPUESTA|ROLLBACK|smoke/i.test(n));
  const maxMig = Math.max(...migs.map(n => parseInt(n, 10)));
  if (!fs.existsSync(path.join(root, man.esquema.archivo))) f.push(`M7 no existe ${man.esquema.archivo}`);
  if (!path.basename(man.esquema.archivo).startsWith(man.esquema.ultima_migracion + '_')) f.push(`M7 archivo ${man.esquema.archivo} ≠ migración ${man.esquema.ultima_migracion}`);
  if (parseInt(man.esquema.ultima_migracion, 10) !== maxMig) f.push(`M7 hay una migración más nueva en database/ (${maxMig}) que la del manifiesto (${man.esquema.ultima_migracion})`);
  if (!/appendUserAgent:\s*'CadeteOKAPK\/'\s*\+\s*MANIFIESTO\.apk\.actual/.test(rd('capacitor.config.ts'))) f.push('M8 capacitor.config.ts no toma la versión del APK del manifiesto');
  if (!/'\/version-check\.js'/.test(rd('sw.js'))) f.push('M9 sw.js no precachea /version-check.js');
  for (const h of ['index.html', 'despacho.html']) if (!/<script src="\/version-check\.js"><\/script>/.test(rd(h))) f.push(`M9 ${h} no carga /version-check.js`);
  return { man, f };
}
const real = chequearManifiesto(HERE);
const MAN = real.man;
ok('M1_M9_manifiesto_consistente', real.f.length === 0, real.f.length ? real.f.join(' | ') : `web ${MAN.web} = build-id app · despacho ${MAN.despacho} · sw ${MAN.sw_cache} · APK ${MAN.apk.actual} (code ${MAN.apk.version_code}) = build.gradle = /apk · mínimos web ${MAN.web_minimo} / APK ${MAN.apk.minimo} · esquema mig ${MAN.esquema.ultima_migracion}`);
{
  // mutación: copia mínima con sw.js desalineado → el chequeo TIENE que fallar (y otra con build.gradle 1.4)
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'manif-'));
  for (const fl of ['version.json', 'index.html', 'despacho.html', 'sw.js', 'vercel.json', 'version-check.js', 'capacitor.config.ts']) fs.copyFileSync(path.join(HERE, fl), path.join(tmp, fl));
  fs.mkdirSync(path.join(tmp, 'android/app'), { recursive: true }); fs.copyFileSync(path.join(HERE, 'android/app/build.gradle'), path.join(tmp, 'android/app/build.gradle'));
  fs.mkdirSync(path.join(tmp, 'apk')); fs.writeFileSync(path.join(tmp, MAN.apk.archivo.replace(/^\//, '')), 'x');
  fs.mkdirSync(path.join(tmp, 'database')); fs.writeFileSync(path.join(tmp, MAN.esquema.archivo), '--');
  const base = chequearManifiesto(tmp).f.length;
  fs.writeFileSync(path.join(tmp, 'sw.js'), fs.readFileSync(path.join(tmp, 'sw.js'), 'utf8').replace(/^const CACHE = '[^']+';/m, "const CACHE = '737-cadete-v1';"));
  const r1 = chequearManifiesto(tmp).f;
  fs.writeFileSync(path.join(tmp, 'android/app/build.gradle'), fs.readFileSync(path.join(tmp, 'android/app/build.gradle'), 'utf8').replace(/versionName "[^"]+"/, 'versionName "9.9"'));
  fs.writeFileSync(path.join(tmp, 'database/999_nueva.sql'), '--');
  const r2 = chequearManifiesto(tmp).f;
  ok('M10_mutacion_muerde', base === 0 && r1.some(x => /^M2/.test(x)) && r2.some(x => /^M4/.test(x)) && r2.some(x => /^M7.*999/.test(x)), `copia limpia ${base} fallas · sw desalineado → "${r1.find(x => /^M2/.test(x))}" · gradle 9.9 + mig 999 → ${r2.filter(x => /^M[47]/.test(x)).length} fallas`);
  fs.rmSync(tmp, { recursive: true, force: true });
}

// ───────────────────────── U: version-check.js puro ─────────────────────────
const VC = require(path.join(HERE, 'version-check.js'));
const NOWU = Date.parse('2026-10-08T15:00:00Z'), hace = (h) => new Date(NOWU - h * 3600000).toISOString();
{
  const viejo = VC.classify({ build: 'v198', native: 'true', apk: '1.2', apk_det: 'plugins', at: hace(2) }, MAN, NOWU);
  const soloWeb = VC.classify({ build: 'v199', native: 'false', apk: null, at: hace(2) }, MAN, NOWU);
  const soloApk = VC.classify({ build: MAN.web, native: true, apk: '1.2', apk_det: 'plugins', at: hace(2) }, MAN, NOWU);
  ok('U1_bajo_minimo', viejo.k === 'bajo_minimo' && viejo.webViejo && viejo.apkViejo && soloWeb.k === 'bajo_minimo' && soloWeb.webViejo && !soloWeb.apkViejo && soloApk.apkViejo && !soloApk.webViejo,
    `v198+APK 1.2 → web y APK · v199 navegador → solo web · ${MAN.web}+APK 1.2 → solo APK (mínimos ${MAN.web_minimo} / ${MAN.apk.minimo})`);
  const okA = VC.classify({ build: MAN.web, native: 'true', apk: '1.3', apk_det: 'plugins', at: hace(1) }, MAN, NOWU);
  const okB = VC.classify({ build: MAN.web_minimo, native: 'false', at: hace(1) }, MAN, NOWU);
  const okC = VC.classify({ build: MAN.web, native: 'true', apk: '1.4', apk_det: 'ua', at: hace(1) }, MAN, NOWU);
  const okD = VC.classify({ build: MAN.web, native: 'true', apk: null, at: hace(1) }, MAN, NOWU);   // app < v206 en APK: sin dato de APK → no grita
  ok('U2_ok_sin_alerta', [okA, okB, okC, okD].every(v => v.k === 'ok' && !v.webViejo && !v.apkViejo), `APK 1.3 / justo el mínimo web / APK 1.4 por UA / APK sin dato → ok`);
  const XSS = '<img src=x onerror=window.__xss=1>';
  let threw = null, h1, h2, h3;
  try {
    h1 = VC.classify({ build: XSS, native: 'true', apk: XSS, at: hace(1) }, MAN, NOWU);
    h2 = VC.classify({ build: 'v1"><b>', native: '"><script>', apk: '1.0<script>', at: 'nunca' }, MAN, NOWU);
    h3 = VC.classify({ build: { toString: () => 'v1' }, native: true, apk: ['1', '0'], at: hace(1) }, MAN, NOWU);
  } catch (e) { threw = e; }
  ok('U3_hostil_no_alerta_ni_rompe', !threw && h1.k === 'ok' && h1.webDesconocido && !h1.apkViejo && h2.k === 'sin_dato' && VC.webNum(XSS) === null && VC.apkParts('1.2<x>') === null,
    threw ? String(threw) : `build/apk hostiles → no parsean (desconocido, sin alerta) · fecha basura → sin dato · nada tira excepción`);
  const vieja = VC.classify({ build: 'v150', native: 'true', apk: '1.1', at: hace(24 * 15) }, MAN, NOWU);
  ok('U4_dato_viejo_no_grita', vieja.k === 'sin_dato' && VC.classify(null, MAN, NOWU).k === 'sin_dato', 'reporte de hace 15 días (teléfono que no se usa) o sin reporte → sin dato, sin alerta');
  const capF = (plugins, ua = 'Mozilla/5.0 (Linux; Android 13; wv)') => ({ navigator: { userAgent: ua }, Capacitor: { isNativePlatform: () => true, isPluginAvailable: (n) => plugins.includes(n) } });
  const d1 = VC.detectApk(capF(['PushNotifications', 'BackgroundGeolocation']));
  const d2 = VC.detectApk(capF(['BackgroundGeolocation']));
  const d3 = VC.detectApk(capF([], 'Mozilla/5.0 (Linux; Android 13; wv) CadeteOKAPK/1.4'));
  const d4 = VC.detectApk({ navigator: { userAgent: 'Chrome' }, Capacitor: { isNativePlatform: () => false } });
  const d5 = VC.detectApk({ navigator: { userAgent: 'Chrome' } });
  ok('U5_deteccion_apk', d1.v === '1.3' && d1.det === 'plugins' && d2.v === '1.2' && d3.v === '1.4' && d3.det === 'ua' && d4 === null && d5 === null,
    `push+bg → ${d1.v} (${d1.det}) · solo bg → ${d2.v} · UA CadeteOKAPK/1.4 → ${d3.v} (${d3.det}) · navegador → null`);
}

// ───────────────────────── A/D: navegador ─────────────────────────
const { chromium } = require(process.env.PW_PATH || (process.platform === 'win32' ? (['C:/Users/Nico/6to-sentido/node_modules/playwright', 'C:/Users/HIVE Contenidos/pw-tools/node_modules/playwright'].find(p => require('node:fs').existsSync(p)) || 'playwright') : 'playwright'));
const PORT = 8774;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml' };
const ROOTW = path.resolve(HERE);
const srv = { manifest404: false };
const server = http.createServer((req, res) => {
  let u = req.url.split('?')[0];
  if (u === '/') u = '/index.html';
  if (u === '/despacho') u = '/despacho.html';
  if (u === '/version.json' && srv.manifest404) { res.writeHead(404); return res.end(); }
  const p = path.join(ROOTW, decodeURIComponent(u));
  if (!p.startsWith(ROOTW) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
});
await new Promise(r => server.listen(PORT, r));

const BIZ = 'd162fbc2-7dfc-4afb-88d0-75c491876ca5';
const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
const XSS = '<img src=x onerror=window.__xss=1>';
const CAD_OK = { id: '33333333-3333-4333-8333-333333333333', name: 'Manuel', phone: '2302111111', role: 'cadete', is_active: true, business_id: BIZ, trip_fee: 4000, session_epoch: 1, driver_status: 'online' };
const CAD_VIEJO = { id: '44444444-4444-4444-8444-444444444444', name: 'Fernando', phone: '2302222222', role: 'cadete', is_active: true, business_id: BIZ, trip_fee: 4000, session_epoch: 1, driver_status: 'online' };
const CAD_HOSTIL = { id: '55555555-5555-4555-8555-555555555555', name: XSS, phone: '2302333333', role: 'cadete', is_active: true, business_id: BIZ, trip_fee: 4000, session_epoch: 1, driver_status: 'online' };
const CAD_HOSTIL2 = { id: '66666666-6666-4666-8666-666666666666', name: 'Ana', phone: '2302444444', role: 'cadete', is_active: true, business_id: BIZ, trip_fee: 4000, session_epoch: 1, driver_status: 'online' };
const ENC = { id: 'f013fdbd-0000-4000-8000-000000000000', name: 'Nico', phone: '2302515656', role: 'encargado', business_id: BIZ, business_name: '7Tres7' };
const gd = (drv, min, info) => ({ id: Math.random(), driver_id: drv.id, created_at: ago(min), info: { ev: 'fg_fix', ua: 'Mozilla/5.0 (Linux; Android 13; wv)', ...info } });
const GPS = [
  gd(CAD_OK, 3, { build: MAN.web, isNativeApp: true, apk: '1.3', apk_det: 'plugins' }),
  gd(CAD_OK, 60, { build: 'v150', isNativeApp: true }),                       // viejo, tapado por el de arriba
  gd(CAD_VIEJO, 5, { build: 'v198', isNativeApp: true, apk: '1.2', apk_det: 'plugins' }),
  gd(CAD_HOSTIL, 4, { build: 'v100', isNativeApp: false }),                    // nombre hostil (staff) + bajo mínimo → alerta escapada
  gd(CAD_HOSTIL2, 2, { build: XSS, isNativeApp: true, apk: '"><svg onload=window.__xss=2>', apk_det: XSS }),   // fila anon hostil
];
const FIX = { staff: [CAD_OK, CAD_VIEJO, CAD_HOSTIL, CAD_HOSTIL2, ENC], orders: [], driver_alerts: [], delivery_zones: [], business_config: [{ id: BIZ, slug: '7tres7', business_name: '7Tres7', intake_acceptance_mode: 'direct', panel_enabled: true, delivery_base_fee: 4000, operator_type: 'restaurant_with_fleet' }], daily_roster: [], roster_template: [], delivery_settlements: [], delivery_locations: [], merchant_integrations: [], onboarding_events: [], device_checks: [], gps_debug: GPS, delivery_handoffs: [], delivery_routes: [] };
const getPath = (r, k) => { const m = k.match(/^(\w+)->>(\w+)$/); if (!m) return r[k]; const o = r[m[1]]; return o == null || o[m[2]] == null ? null : String(o[m[2]]); };
function applyFilters(rows, sp) {
  let out = rows;
  for (const [k, v] of sp.entries()) {
    if (['select', 'order', 'limit', 'offset', 'on_conflict', 'columns', 'or'].includes(k)) continue;
    let m;
    if ((m = v.match(/^eq\.(.*)$/))) out = out.filter(r => String(getPath(r, k)) === m[1]);
    else if ((m = v.match(/^in\.\((.*)\)$/))) { const set = m[1].split(',').map(s => s.replace(/^"|"$/g, '')); out = out.filter(r => set.includes(String(getPath(r, k)))); }
    else if ((m = v.match(/^like\.(.*)$/))) { const re = new RegExp('^' + m[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*') + '$'); out = out.filter(r => re.test(String(getPath(r, k) ?? ''))); }
    else if (v === 'not.is.null') out = out.filter(r => getPath(r, k) != null);
    else if (v === 'is.null') out = out.filter(r => getPath(r, k) == null);
  }
  const ord = sp.get('order');
  if (ord && /created_at\.desc/.test(ord)) out = [...out].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  const lim = sp.get('limit'); if (lim) out = out.slice(0, Number(lim));
  const sel = sp.get('select');
  if (sel && /->>/.test(sel)) out = out.map(r => { const o = {}; sel.split(',').map(s => s.trim()).forEach(s => { const m = s.match(/^(\w+):(\w+->>\w+)$/); if (m) o[m[1]] = getPath(r, m[2]); else o[s] = r[s]; }); return o; });
  return out;
}
const st = { writes: [] };
const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
async function routeAll(page) {
  await page.routeWebSocket(/supabase\.co/, ws => ws.close());
  await page.route(/supabase\.co|maps\.googleapis|tile\.openstreetmap|cartocdn|mt[01]\.google|basemaps/, async (route) => {
    const req = route.request(), u = new URL(req.url()), m = req.method();
    if (!/supabase\.co/.test(u.hostname)) return route.abort();
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (u.pathname.startsWith('/functions/') || u.pathname.startsWith('/auth/')) return route.abort();
    if (/\/rest\/v1\/rpc\//.test(u.pathname)) { st.writes.push({ kind: 'RPC', table: u.pathname.split('/').pop() }); return json(route, /wizard_|match_/.test(u.pathname) ? [] : null); }
    const table = (u.pathname.match(/\/rest\/v1\/([a-z_0-9]+)/) || [])[1];
    if (!table) return json(route, []);
    if (m === 'GET' || m === 'HEAD') {
      const rows = applyFilters(FIX[table] || [], u.searchParams);
      if (/vnd\.pgrst\.object/.test(req.headers()['accept'] || '')) return json(route, rows[0] || null);
      return json(route, rows);
    }
    const body = req.postDataJSON?.() ?? null;
    st.writes.push({ kind: m, table, body });
    return json(route, Array.isArray(body) ? body : [body || {}], 201);
  });
}

const browser = await chromium.launch();
const pageErrors = [];
try {
  // A: la app manda info.apk en gps_debug (Capacitor falso: APK con plugin de push = shell 1.3)
  {
    const ctx = await browser.newContext({ viewport: { width: 400, height: 800 }, serviceWorkers: 'block' });
    const pa = await ctx.newPage();
    pa.on('pageerror', e => pageErrors.push('app: ' + e.message));
    if (process.env.DBG) { pa.on('request', r => console.log('  [req]', r.url().slice(0, 100))); pa.on('response', r => console.log('  [res]', r.status(), r.url().slice(0, 100))); pa.on('console', m => console.log('  [app]', m.text().slice(0, 140))); pa.on('requestfailed', r => console.log('  [fail]', r.url().slice(0, 100), r.failure()?.errorText)); }
    await routeAll(pa);
    await pa.addInitScript(({ CAD }) => { try { localStorage.setItem('737cadete_session_v1', JSON.stringify({ id: CAD.id, name: CAD.name, phone: CAD.phone, role: 'cadete', business_id: CAD.business_id, epoch: 1 })); ['cadete-push-dismissed', 'pwa-banner-dismissed', 'cadete-pwa-dismissed-ios', 'cadete-pwa-dismissed', 'cadete-apk-dismissed'].forEach(k => localStorage.setItem(k, String(Date.now()))); } catch (_) {} }, { CAD: CAD_OK });
    await pa.goto(`http://localhost:${PORT}/index.html?cb=${Date.now()}`, { waitUntil: 'domcontentloaded' });
    await pa.waitForFunction(() => typeof _gpsDebug === 'function' && typeof state !== 'undefined', null, { timeout: 20000 }).catch(async () => console.log('  probe:', await pa.evaluate(() => ({ g: typeof _gpsDebug, st: typeof state, ses: typeof state !== 'undefined' && JSON.stringify(state.session), body: document.body.innerText.slice(0, 200) }))));
    await pa.waitForTimeout(500);
    // navegador → sin apk; después un Capacitor falso (APK con plugin de push = shell 1.3) → info.apk 1.3
    const n0 = st.writes.length;
    await pa.evaluate(() => _gpsDebug('test_manifiesto_web', {}));
    await pa.waitForTimeout(300);
    const wWeb = st.writes.slice(n0).find(x => x.table === 'gps_debug' && JSON.stringify(x.body).includes('test_manifiesto_web'));
    const infoWeb = wWeb && (Array.isArray(wWeb.body) ? wWeb.body[0] : wWeb.body).info;
    ok('A0_app_navegador_sin_apk', infoWeb && infoWeb.build === MAN.web && !('apk' in infoWeb), infoWeb ? `navegador: build ${infoWeb.build}, sin campo apk` : 'no salió la fila');
    await pa.evaluate(() => { window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', isPluginAvailable: (n) => n === 'PushNotifications' || n === 'BackgroundGeolocation', Plugins: {} }; _gpsDebug('test_manifiesto', {}); });
    await pa.waitForTimeout(400);
    const w = st.writes.slice(n0).find(x => x.table === 'gps_debug' && JSON.stringify(x.body).includes('"test_manifiesto"'));
    const info = w && (Array.isArray(w.body) ? w.body[0] : w.body).info;
    ok('A1_app_reporta_apk', info && info.apk === '1.3' && info.apk_det === 'plugins' && info.build === MAN.web, info ? `gps_debug.info: build ${info.build} · apk ${info.apk} (${info.apk_det})` : 'no salió la fila');
    await ctx.close();
  }
  // D: despacho
  const abrirDespacho = async (tag) => {
    st.desde = st.writes.length;
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'es-AR', timezoneId: 'America/Argentina/Buenos_Aires', serviceWorkers: 'block' });
    const pb = await ctx.newPage();
    pb.on('pageerror', e => { pageErrors.push('despacho: ' + e.message); console.log('  [pageerror despacho]', e.message.slice(0, 200)); });
    pb.on('dialog', d => d.dismiss().catch(() => {}));
    await routeAll(pb);
    await pb.addInitScript(({ ENC }) => { try { localStorage.setItem('despacho_session_v0', JSON.stringify({ id: ENC.id, name: ENC.name, phone: ENC.phone, business_id: ENC.business_id, business_name: ENC.business_name, sesion_token: 'fake-sesion' })); } catch (_) {} }, { ENC });
    await pb.goto(`http://localhost:${PORT}/despacho.html?cb=${Date.now()}`, { waitUntil: 'domcontentloaded' });
    await pb.waitForFunction(() => window.SESSION && SESSION.id && typeof CADETES !== 'undefined' && CADETES.length >= 4, null, { timeout: 25000 });
    // todos trabajan hoy (el aviso del Mapa, como el semáforo de APK, solo grita por el roster de hoy)
    await pb.evaluate(async (ids) => { ids.forEach(id => { ROSTER[id] = { mediodia: true, noche: true }; }); DESP_DEV = null; await loadDevData(); renderTeam(); }, CADETES_IDS);
    await pb.waitForFunction(() => DESP_DEV && DESP_DEV.verMap && Object.keys(DESP_DEV.verMap).length >= 4, null, { timeout: 15000 }).catch(() => {});
    const snap = await pb.evaluate((ids) => {
      const team = document.getElementById('teamList');
      ids.forEach(id => { ROSTER[id] = { mediodia: true, noche: true }; });
      const warns = document.createElement('div'); warns.innerHTML = flWarnsHtml(CADETES);
      const row = (id) => { const el = team.querySelector('[data-rname="' + id + '"]'); const box = el && el.closest('.border-b'); return box ? box : null; };
      return {
        chips: ids.map(id => { const b = row(id); const ch = b && b.querySelector('[data-ver-alerta]'); return ch ? { txt: ch.textContent, title: ch.getAttribute('title') } : null; }),
        warns: ids.map(id => { const w = warns.querySelector('[data-ver-alerta="' + id + '"]'); return w ? w.textContent : null; }),
        warnsTxt: warns.textContent,
        imgs: document.querySelectorAll('#teamList img, #teamList svg').length + warns.querySelectorAll('img, svg').length,
        xss: window.__xss || null, verErr: DESP_DEV && DESP_DEV.verErr,
        devTitles: Array.from(team.querySelectorAll('[title]')).map(e => e.getAttribute('title')).filter(t => /onerror|onload/.test(t)),
      };
    }, CADETES_IDS);
    if (tag) { await pb.evaluate(() => switchTab('equipo')).catch(() => {}); await pb.waitForTimeout(300); await pb.screenshot({ path: path.join(OUT, `despacho-${tag}.png`) }); }
    return { ctx, pb, snap };
  };
  const CADETES_IDS = [CAD_OK.id, CAD_VIEJO.id, CAD_HOSTIL.id, CAD_HOSTIL2.id];
  const { ctx: c1, pb, snap: s } = await abrirDespacho('equipo-version');
  const [okC, viejoC, hostC, host2C] = s.chips, [okW, viejoW, hostW, host2W] = s.warns;
  ok('D1_bajo_minimo_alerta', viejoC && /APK viejo/.test(viejoC.txt) && /app v198 \(mínimo v203\)/.test(viejoC.title) && /APK 1\.2 o anterior \(mínimo 1\.3\)/.test(viejoC.title) && /Sigue pudiendo trabajar/.test(viejoC.title)
    && viejoW && /Fernando usa una versión vieja/.test(viejoW) && /mandale el link del APK/.test(viejoW),
    `Equipo: chip "${viejoC && viejoC.txt}" (title: ${viejoC && viejoC.title.slice(0, 90)}…) · Mapa: "${viejoW}"`);
  ok('D2_ok_sin_alerta', okC === null && okW === null && !/Manuel usa/.test(s.warnsTxt), 'Manuel (app ' + MAN.web + ', APK 1.3) → ni chip ni aviso (la fila v150 de hace 1 h quedó tapada por la última)');
  ok('D3_hostil_escapado', s.imgs === 0 && !s.xss && hostC && hostW && hostW.includes(XSS) && /app v100/.test(hostW) && host2C === null && host2W === null,
    `nombre hostil + v100 → aviso con el nombre como TEXTO ("${(hostW || '').slice(0, 60)}…") · fila anon con build/apk hostiles → no parsea, sin alerta · 0 <img>/<svg> inyectados · __xss=${s.xss}`);
  // el despacho NUNCA escribe nada por esto (solo lee): ni gps_debug, ni staff, ni RPC
  const escrDesp = st.writes.slice(st.desde).filter(w => w.kind !== 'RPC' || !/^(wizard_|match_)/.test(w.table));
  ok('D4_solo_lectura_no_bloquea', !/version|bloque/i.test(JSON.stringify(escrDesp)), `escrituras del despacho durante la carga: ${escrDesp.map(w => w.kind + ' ' + w.table).join(', ') || '(ninguna)'} — el aviso no toca nada del cadete`);
  await c1.close();
  srv.manifest404 = true;
  const { ctx: c2, snap: s2 } = await abrirDespacho('sin-manifiesto');
  ok('D5_sin_manifiesto_ruidoso', s2.verErr && /HTTP 404/.test(s2.verErr) && /No pude leer \/version\.json/.test(s2.warnsTxt) && s2.chips.every(x => x === null),
    `version.json 404 → aviso gris "${(s2.warnsTxt.match(/No pude leer[^—]*— [^.]*/) || [''])[0].slice(0, 90)}" y ningún chip (no adivina)`);
  await c2.close();
  srv.manifest404 = false;
} catch (e) {
  try { const pg = browser.contexts().flatMap(c => c.pages()); console.log('  páginas abiertas:', pg.map(p => p.url()).join(' · ')); } catch (_) {}
  ok('X_excepcion', false, String(e.message || e).replace(/\x1b\[[0-9;]*m/g, '').slice(0, 1500));
} finally {
  await browser.close(); server.close();
}
console.log(`errores de página: ${pageErrors.length}${pageErrors.length ? ' → ' + pageErrors.join(' | ').slice(0, 400) : ''}`);
const pass = results.filter(r => r.pass).length;
console.log(`RESUMEN ${pass}/${results.length} OK · capturas en ${OUT}`);
fs.writeFileSync(path.join(OUT, 'resultado.json'), JSON.stringify({ manifiesto: MAN, resultados: results, errores_pagina: pageErrors }, null, 2));
process.exit(pass === results.length && pageErrors.length === 0 ? 0 : 1);
