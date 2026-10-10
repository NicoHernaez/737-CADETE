// Harness Cadete OK · ENVÍO GRATIS POR MONTO (rama feat/envio-gratis-por-monto, mig Brigada 00138) — 8-oct-2026.
// La plata de punta a punta del lado del cadete. Cero escrituras reales, cero conexiones a Supabase.
//  E* = edge auto-close-shifts REAL (supabase/functions/auto-close-shifts/index.ts transpilado con TypeScript, corrido
//       en Node con un cliente Supabase falso y Deno.serve falso, dryRun): el MISMO turno con y sin envío gratis.
//  A* = app del cadete REAL (index.html, iPhone 13): tarjeta "envío pagado por el local", rendición en vivo, el INSERT
//       del cierre (body capturado) coincide con el edge, historial con la línea, y SIN la mig la app sigue andando.
//  D* = despacho REAL: card "Envío gratis por monto" (lee config, guarda por RPC set_envio_gratis con el payload exacto,
//       sin la mig se deshabilita y lo dice) + detalle de la rendición con la línea informativa.
// Turno (7Tres7: envío $4.000 que cobra el local al cliente, viaje $4.000 al cadete, recargo de zona lo pone el local):
//   #1 efectivo 18.000 bajo umbral · #2 efectivo 30.000 = umbral · #3 efectivo 42.000 zona 3 · #4 cta cte 35.000 zona 2 ·
//   #5 cta cte 25.000 bajo umbral · #6 transferencia 31.000 zona 2. Umbral $30.000.
// Uso: node test-harness-envio-gratis.mjs [carpeta-capturas]   (Playwright: C:/Users/Nico/6to-sentido/node_modules/playwright ·
//      TypeScript: C:/Users/Nico/737-CADETE/node_modules/typescript o TS_PATH)
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium, devices } = require(process.env.PW_PATH || (process.platform === 'win32' ? (['C:/Users/Nico/6to-sentido/node_modules/playwright', 'C:/Users/HIVE Contenidos/pw-tools/node_modules/playwright'].find(p => require('node:fs').existsSync(p)) || 'playwright') : 'playwright'));
const ts = require(process.env.TS_PATH || (fs.existsSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'node_modules/typescript')) ? './node_modules/typescript' : 'C:/Users/Nico/737-CADETE/node_modules/typescript'));

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE);
const OUT = path.resolve(process.argv[2] || path.join(HERE, 'capturas-envio-gratis'));
fs.mkdirSync(OUT, { recursive: true });
const BIZ = 'd162fbc2-7dfc-4afb-88d0-75c491876ca5';
const results = [];
const ok = (k, pass, det) => { results.push({ k, pass: !!pass, det }); console.log(`${pass ? 'OK  ' : 'FALLA'} ${k} — ${det}`); };
const pageErrors = [];

const Z = { z1: '11111111-1111-4111-8111-111111111111', z2: '22222222-2222-4222-8222-222222222222', z3: '33333333-3333-4333-8333-333333333333' };
const ZONES = [
  { id: Z.z1, name: 'Zona 1 (sin agregado)', surcharge: 0, sort_order: 2, is_active: true, business_id: BIZ, polygon: null },
  { id: Z.z2, name: 'Zona 2', surcharge: 500, sort_order: 3, is_active: true, business_id: BIZ, polygon: null },
  { id: Z.z3, name: 'Zona 3', surcharge: 1000, sort_order: 4, is_active: true, business_id: BIZ, polygon: null },
];
const CAD = { id: '86c56c1a-0000-4000-8000-0000000000e1', name: 'Manuel', phone: '2302999991', role: 'cadete', is_active: true, business_id: BIZ, trip_fee: 4000, session_epoch: 3, driver_status: 'online' };
const ENC = { id: 'e0c0e0c0-0000-4000-8000-0000000000e2', name: 'Nico', phone: '2302999992', role: 'encargado', is_active: true, business_id: BIZ, business_name: '7Tres7' };
const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
const UMBRAL = 30000, FEE = 4000;
const TURNO = [
  { n: 1, neto: 18000, pm: 'cash', z: Z.z1 }, { n: 2, neto: 30000, pm: 'cash', z: Z.z1 }, { n: 3, neto: 42000, pm: 'cash', z: Z.z3 },
  { n: 4, neto: 35000, pm: 'cuenta_corriente', z: Z.z2 }, { n: 5, neto: 25000, pm: 'cuenta_corriente', z: Z.z1 }, { n: 6, neto: 31000, pm: 'transfer', z: Z.z2 },
];
// Lo que escribe Caja (regla de envio/envio-gratis.js; el arnés de Brigada prueba que es la misma que la SQL)
const pedidos = (conPromo) => TURNO.map(t => {
  const bonif = conPromo && t.neto >= UMBRAL;
  const fee = bonif ? 0 : FEE;
  return { id: `dddddd0${t.n}-0000-4000-8000-00000000000${t.n}`, order_number: 8400 + t.n, status: 'delivered', delivery_type: 'delivery', business_id: BIZ,
    driver_id: CAD.id, assigned_to: CAD.name, subtotal: t.neto, delivery_fee: fee, total: t.neto + fee, payment_method: t.pm, payment_status: 'pending',
    delivery_zone_id: t.z, envio_bonificado: bonif, envio_bonificado_monto: bonif ? FEE : 0, items: [{ name: 'Pedido', quantity: 1, price: t.neto }],
    delivery_address: `Calle ${t.n}0 n° 100`, delivery_lat: null, delivery_lng: null, delivery_geocode_source: null, delivery_notes: null,
    customer_notes: `Nombre: Cliente ${t.n}`, customers: { name: `Cliente ${t.n}`, phone: '+5492302333' + t.n, address_notes: null },
    created_at: ago(120 - t.n), delivering_at: ago(60 - t.n), accepted_at: ago(100), delivered_at: ago(40 - t.n), scheduled_for: null, delivery_order: null };
});

// ═══ E) EDGE auto-close-shifts REAL en Node ═══
async function correrEdge(orders) {
  let src = fs.readFileSync(path.join(ROOT, 'supabase/functions/auto-close-shifts/index.ts'), 'utf8');
  src = src.replace(/^import .*$/mg, '');
  const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
  const fixtures = {
    staff: [CAD], business_config: [{ id: BIZ, delivery_base_fee: 4000 }], delivery_zones: ZONES, delivery_settlements: [],
    orders: orders.map(o => ({ id: o.id, driver_id: o.driver_id, business_id: o.business_id, total: o.total, payment_method: o.payment_method, delivery_zone_id: o.delivery_zone_id, delivered_at: o.delivered_at })),
  };
  const inserts = [];
  const qb = (table) => {
    const q = { _t: table, select() { return q; }, eq() { return q; }, in() { return q; }, gte() { return q; }, lte() { return q; }, not() { return q; },
      insert(p) { inserts.push(p); return Promise.resolve({ error: null }); },
      then(res, rej) { return Promise.resolve({ data: fixtures[table] || [], error: null }).then(res, rej); } };
    return q;
  };
  let handler = null;
  globalThis.Deno = { serve: (h) => { handler = h; }, env: { get: () => 'x' } };
  globalThis.createClient = () => ({ from: qb, rpc: async (name) => ({ data: name === 'fn_edge_cron_secret_ok' ? true : null, error: null }) });
  const file = path.join(ROOT, `.harness-edge-${process.pid}.mjs`);
  fs.writeFileSync(file, 'const createClient = globalThis.createClient;\n' + js);
  try { await import(pathToFileURL(file).href + '?t=' + Date.now()); } finally { fs.unlinkSync(file); }
  const res = await handler(new Request('http://x/auto-close-shifts', { method: 'POST', headers: { 'x-cron-secret': 's', 'content-type': 'application/json' }, body: JSON.stringify({ shift: 'noche', dryRun: true }) }));
  const out = await res.json();
  return { out, payload: out.created && out.created[0] && out.created[0].would_insert, inserts };
}
const eSin = await correrEdge(pedidos(false));
const eCon = await correrEdge(pedidos(true));
const ps = eSin.payload || {}, pc = eCon.payload || {};
ok('E0_edge_corre', !!eSin.payload && !!eCon.payload && eSin.inserts.length === 0 && eCon.inserts.length === 0, `dryRun: ${eCon.out.created?.length} cierre(s) calculado(s), 0 INSERT`);
ok('E1_cadete_cobra_igual', ps.base_pay === pc.base_pay && ps.zone_bonuses === pc.zone_bonuses && pc.base_pay === 24000 && pc.zone_bonuses === 2000,
  `viajes ${pc.base_pay} (6 × 4000) + zonas ${pc.zone_bonuses} — iguales con y sin envío gratis`);
ok('E2_efectivo_sin_envio', ps.cash_collected - pc.cash_collected === 8000 && pc.cash_collected === 94000,
  `efectivo ${ps.cash_collected} → ${pc.cash_collected} (−8000: #2 y #3 no pagaron envío en la puerta)`);
ok('E3_local_debe_el_envio', ps.balance - pc.balance === 8000 && pc.balance === 68000,
  `balance (rinde el cadete) ${ps.balance} → ${pc.balance}: el local le "debe" 8000 más = los 2 envíos bonificados en efectivo`);
ok('E4_cc_transfer_fuera_del_balance', ps.other_collected - pc.other_collected === 4000 && ps.transfer_collected - pc.transfer_collected === 4000,
  `cta cte ${ps.other_collected} → ${pc.other_collected} · transferencia ${ps.transfer_collected} → ${pc.transfer_collected} (los cobra el local; balance del cadete intacto por ellos)`);

// ═══ servidor + stub REST ═══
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

const ORD_CON = pedidos(true);
const enCurso = [
  { ...ORD_CON[2], id: 'dddddd07-0000-4000-8000-000000000007', order_number: 8407, status: 'delivering', delivered_at: null },  // bonificado, efectivo
  { ...pedidos(true)[0], id: 'dddddd08-0000-4000-8000-000000000008', order_number: 8408, status: 'delivering', delivered_at: null }, // paga envío
];
const SETTLE = { id: 'aaaaaaa1-0000-4000-8000-000000000001', driver_id: CAD.id, business_id: BIZ, date: new Date().toISOString().slice(0, 10), shift: 'noche',
  total_deliveries: 6, cash_collected: 94000, transfer_collected: 31000, mp_collected: 0, other_collected: 64000, base_pay: 24000, zone_bonuses: 2000,
  balance: 68000, plus_total: 0, order_ids: ORD_CON.map(o => o.id), envios_bonificados: 4, envio_bonificado_total: 16000, created_at: ago(5) };
let SIN_MIG = false;
let CFG = { activo: true, umbral: 30000, incluye_recargo: false, zonas: [Z.z2] };
const FIX = () => ({ staff: [CAD, ENC], orders: [...ORD_CON, ...enCurso], driver_alerts: [], delivery_zones: ZONES,
  business_config: [{ id: BIZ, slug: '7tres7', business_name: '7Tres7', intake_acceptance_mode: 'direct', panel_enabled: true, delivery_base_fee: 4000, delivery_fee: 4000,
    zone_surcharge_paid_by: 'business', operator_type: 'restaurant_with_fleet', lat: -35.6566, lng: -63.7569, envio_gratis: CFG }],
  daily_roster: [], roster_template: [], delivery_settlements: [SETTLE], delivery_locations: [], merchant_integrations: [], onboarding_events: [], device_checks: [], gps_debug: [], delivery_handoffs: [] });
const COLS_00138 = /envio_bonificado|envios_bonificados|envio_gratis/;
function applyFilters(rows, sp) {
  let out = rows;
  for (const [k, v] of sp.entries()) {
    if (['select', 'order', 'limit', 'offset', 'on_conflict', 'columns', 'or'].includes(k)) continue;
    let m;
    if ((m = v.match(/^eq\.(.*)$/))) out = out.filter(r => !(k in r) || String(r[k]) === decodeURIComponent(m[1]));
    else if ((m = v.match(/^in\.\((.*)\)$/))) { const set = m[1].split(',').map(s => s.replace(/^"|"$/g, '')); out = out.filter(r => set.includes(String(r[k]))); }
    else if (v === 'is.null') out = out.filter(r => r[k] == null);
  }
  const lim = sp.get('limit'); if (lim) out = out.slice(0, Number(lim));
  return out;
}
const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify(body) });
const writes = [], rpcs = [];
async function routeAll(page) {
  await page.routeWebSocket(/supabase\.co/, ws => ws.close());
  await page.route(/supabase\.co|tile\.openstreetmap|cartocdn|maps\.googleapis|nominatim/, async (route) => {
    const req = route.request(), u = new URL(req.url()), m = req.method();
    if (!/supabase\.co/.test(u.hostname)) return route.abort();
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (u.pathname.startsWith('/functions/') || u.pathname.startsWith('/auth/') || u.pathname.startsWith('/realtime/')) return route.abort();
    const rpc = (u.pathname.match(/\/rest\/v1\/rpc\/([a-z_0-9]+)/) || [])[1];
    if (rpc) {
      const body = req.postDataJSON?.() ?? null;
      rpcs.push({ name: rpc, body });
      if (rpc === 'set_envio_gratis') return json(route, { ok: true, changed: ['envio_gratis'], config: { ...body.p_config, umbral: Number(body.p_config.umbral) } });
      if (rpc === 'despacho_sesion' || rpc === 'sesion_despacho') return json(route, { ok: true, staff_id: ENC.id, business_id: BIZ });
      return json(route, rpc.startsWith('wizard_') || rpc.startsWith('match_') ? [] : null);
    }
    const table = (u.pathname.match(/\/rest\/v1\/([a-z_0-9]+)/) || [])[1];
    if (!table) return json(route, []);
    if (m === 'GET' || m === 'HEAD') {
      if (SIN_MIG && COLS_00138.test(u.searchParams.get('select') || '')) {
        const col = (u.searchParams.get('select').match(COLS_00138) || [])[0];
        return json(route, { code: '42703', message: `column ${table}.${col} does not exist`, details: null, hint: null }, 400);
      }
      let rows = applyFilters(FIX()[table] || [], u.searchParams);
      // sin la mig las columnas no existen: la fila tampoco las trae
      if (SIN_MIG) rows = rows.map(r => Object.fromEntries(Object.entries(r).filter(([k]) => !COLS_00138.test(k))));
      const single = /vnd\.pgrst\.object/.test(req.headers()['accept'] || '');
      if (single) return rows.length === 1 ? json(route, rows[0]) : json(route, null);
      return json(route, rows);
    }
    const body = req.postDataJSON?.() ?? null;
    writes.push({ kind: m, table, body });
    return json(route, Array.isArray(body) ? body : [body || {}], 201);
  });
}
const browser = await chromium.launch();

async function abrirApp() {
  const ctx = await browser.newContext({ ...devices['iPhone 13'], locale: 'es-AR', timezoneId: 'America/Argentina/Buenos_Aires', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  page.on('pageerror', e => { pageErrors.push('app: ' + e.message); console.log('  [pageerror app]', e.message.slice(0, 200)); });
  page.on('dialog', d => d.accept().catch(() => {}));
  await routeAll(page);
  await page.addInitScript((CAD) => {
    try {
      localStorage.setItem('737cadete_session_v1', JSON.stringify({ id: CAD.id, name: CAD.name, phone: CAD.phone, role: 'cadete', business_id: CAD.business_id, epoch: CAD.session_epoch }));
      localStorage.setItem('cadete-push-dismissed', String(Date.now()));
      ['pwa-banner-dismissed', 'cadete-pwa-dismissed-ios', 'cadete-pwa-dismissed', 'cadete-apk-dismissed'].forEach(k => localStorage.setItem(k, String(Date.now())));
    } catch (_) {}
    window.confirm = () => true;
  }, CAD);
  await page.goto(`http://localhost:${PORT}/index.html?cb=${Date.now()}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof state !== 'undefined' && state.session && state.session.id && document.querySelectorAll('[data-order-id]').length >= 2, null, { timeout: 25000 });
  await page.waitForTimeout(700);
  await page.evaluate(() => { const m = document.getElementById('gps-wizard-modal'); if (m) m.remove(); });
  return { ctx, page };
}

try {
  // ═══ A) APP DEL CADETE ═══
  let { ctx, page } = await abrirApp();
  const build = await page.evaluate(() => document.querySelector('meta[name="build-id"]')?.content);
  const cards = await page.evaluate((ids) => ids.map(id => {
    const c = document.querySelector(`[data-order-id="${id}"]`);
    return { has: !!c, badge: c?.querySelector('[data-envio-bonificado]')?.textContent.trim() || null, total: c?.querySelector('.text-right .text-lg')?.textContent.trim() || null };
  }), enCurso.map(o => o.id));
  ok('A1_tarjeta_envio_pagado', cards[0].has && /Envío pagado por el local/.test(cards[0].badge || '') && /42\.000/.test(cards[0].total || '') && cards[1].has && !cards[1].badge && /22\.000/.test(cards[1].total || ''),
    `build ${build} · #8407 ${cards[0].total} "${cards[0].badge}" · #8408 ${cards[1].total} sin cartel (paga envío)`);
  await page.screenshot({ path: path.join(OUT, 'envio-gratis-app-tarjeta.png') }).catch(() => {});

  const vivo = await page.evaluate(() => {
    state.shiftView = 'all';
    const del = state.orders.filter(o => o.delivered_at);
    renderSettlement(del);
    const row = document.getElementById('calc-envio-gratis-row');
    return { visible: row && !row.classList.contains('hidden'), txt: document.getElementById('calc-envio-gratis')?.textContent || '', cash: document.getElementById('calc-cash')?.textContent,
      bal: document.getElementById('calc-balance')?.textContent, lbl: document.getElementById('calc-balance-label')?.textContent };
  });
  ok('A2_rendicion_en_vivo', vivo.visible && /4 envíos pagados por el local/.test(vivo.txt) && /8\.000 menos de efectivo/.test(vivo.txt) && /94\.000/.test(vivo.cash) && /68\.000/.test(vivo.bal),
    `"${vivo.txt}" · efectivo ${vivo.cash} · ${vivo.lbl} ${vivo.bal}`);

  const w0 = writes.length;
  await page.evaluate(async () => {
    state.shiftView = 'all';
    document.getElementById('btn-close-settlement').classList.remove('hidden');
    document.getElementById('btn-close-settlement').click();
  });
  for (let i = 0; i < 40 && !writes.slice(w0).find(w => w.table === 'delivery_settlements' && w.kind === 'POST'); i++) await new Promise(r => setTimeout(r, 100));
  const ins = writes.slice(w0).find(w => w.table === 'delivery_settlements' && w.kind === 'POST');
  const b = ins && (Array.isArray(ins.body) ? ins.body[0] : ins.body);
  ok('A3_cierre_app_igual_al_edge', b && b.cash_collected === pc.cash_collected && b.base_pay === pc.base_pay && b.zone_bonuses === pc.zone_bonuses && b.balance === pc.balance
    && b.transfer_collected === pc.transfer_collected && b.other_collected === pc.other_collected && !('envio_bonificado_total' in b),
    b ? `app: efectivo ${b.cash_collected} · viajes ${b.base_pay} · zonas ${b.zone_bonuses} · balance ${b.balance} = edge (los totales de envío los pone el trigger de la base)` : 'sin INSERT');

  const hist = await page.evaluate(async () => { await loadMisCierres(); return document.querySelector('#mis-cierres-body [data-envio-cierre]')?.textContent.trim() || null; });
  ok('A4_historial_linea', hist && /4 envíos pagados por el local/.test(hist) && /16\.000/.test(hist), `"${hist}"`);
  await ctx.close();

  // Sin la mig 00138: la app reintenta sin las columnas y reparte igual
  SIN_MIG = true;
  ({ ctx, page } = await abrirApp());
  const sm = await page.evaluate(async () => {
    await loadMisCierres();
    return { ok: _envioColsOk, cards: document.querySelectorAll('[data-order-id]').length, badges: document.querySelectorAll('[data-envio-bonificado]').length,
      hist: document.getElementById('mis-cierres-body').textContent.replace(/\s+/g, ' ').slice(0, 80) };
  });
  ok('A5_sin_mig_reparte_igual', sm.ok === false && sm.cards >= 2 && sm.badges === 0 && !/does not exist/.test(sm.hist),
    `columnas 00138 rechazadas → reintento sin ellas: ${sm.cards} tarjetas, 0 carteles, historial "${sm.hist.slice(0, 50)}…"`);
  await ctx.close();
  SIN_MIG = false;

  // ═══ D) DESPACHO ═══
  const abrirDesp = async () => {
    const c = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'es-AR', timezoneId: 'America/Argentina/Buenos_Aires', serviceWorkers: 'block' });
    const p = await c.newPage();
    p.on('pageerror', e => { pageErrors.push('despacho: ' + e.message); console.log('  [pageerror despacho]', e.message.slice(0, 200)); });
    p.on('dialog', d => d.accept().catch(() => {}));
    await routeAll(p);
    await p.addInitScript((ENC) => { try { localStorage.setItem('despacho_session_v0', JSON.stringify({ id: ENC.id, name: ENC.name, phone: ENC.phone, business_id: ENC.business_id, business_name: ENC.business_name, sesion_token: 'fake-sesion' })); } catch (_) {} }, ENC);
    await p.goto(`http://localhost:${PORT}/despacho.html?cb=${Date.now()}`, { waitUntil: 'domcontentloaded' });
    await p.waitForFunction(() => window.SESSION && SESSION.id && typeof BIZ !== 'undefined' && BIZ, null, { timeout: 25000 });
    await p.evaluate(() => switchTab('precios'));
    await p.waitForFunction(() => /Activo|Apagado|Falta activar|No se pudo/.test(document.getElementById('egMsg')?.textContent || ''), null, { timeout: 15000 }).catch(() => {});
    return { c, p };
  };
  let { c: dctx, p: dp } = await abrirDesp();
  const card = await dp.evaluate(() => ({ activo: document.getElementById('egActivo').checked, umbral: document.getElementById('egUmbral').value, rec: document.getElementById('egRecargo').checked,
    nota: document.getElementById('egRecargoNota').textContent, zonas: Array.from(document.querySelectorAll('[data-eg-zona]')).map(e => ({ id: e.getAttribute('data-eg-zona'), on: e.checked })), msg: document.getElementById('egMsg').textContent }));
  ok('D1_card_lee_config', card.activo && card.umbral === '30000' && !card.rec && card.zonas.length === 3 && card.zonas.filter(z => z.on).map(z => z.id).join() === Z.z2 && /ya lo pone el local/.test(card.nota),
    `${card.msg} · zonas ${card.zonas.filter(z => z.on).length}/3 marcadas · nota recargo: "${card.nota}"`);
  await dp.evaluate((z3) => {
    document.getElementById('egUmbral').value = '35.000';
    document.querySelector(`[data-eg-zona="${z3}"]`).checked = true;
    document.getElementById('egRecargo').checked = true;
  }, Z.z3);
  const r0 = rpcs.length;
  await dp.evaluate(() => envioGratisGuardar());
  await dp.waitForTimeout(300);
  const call = rpcs.slice(r0).find(r => r.name === 'set_envio_gratis');
  const dmsg = await dp.evaluate(() => document.getElementById('egMsg').textContent);
  const directas = writes.filter(w => w.table === 'business_config');
  ok('D2_guarda_por_rpc', call && call.body.p_business_id === BIZ && call.body.p_config.activo === true && call.body.p_config.umbral === 35000 && call.body.p_config.incluye_recargo === true
    && call.body.p_config.zonas.length === 2 && directas.length === 0 && /desde \$35\.000/.test(dmsg),
    `rpc set_envio_gratis ${JSON.stringify(call?.body.p_config)} · 0 escrituras directas a business_config · "${dmsg}"`);
  // detalle de la rendición
  const det = await dp.evaluate((sid) => { POZO_ROWS = [POZO_ROWS.find(r => r.id === sid) || POZO_ROWS[0]]; return { html: pozoCierreDescHtml(POZO_ROWS[0]), row: POZO_ROWS[0] }; }, SETTLE.id);
  const dline = (det.html.match(/data-envio-cierre="1"><span>([^<]+)<\/span><span>([^<]+)</) || []).slice(1).join(' ');
  ok('D3_rendicion_linea_informativa', /Envíos pagados por el local \(4\)/.test(dline) && /16\.000/.test(dline) && /Te rinde al local<\/span><span>\$68\.000/.test(det.html),
    `"${dline}" · el balance sigue $68.000 (la línea no resta de nuevo)`);
  await dctx.close();

  SIN_MIG = true;
  ({ c: dctx, p: dp } = await abrirDesp());
  const dsm = await dp.evaluate(() => ({ msg: document.getElementById('egMsg').textContent, dis: document.getElementById('egActivo').disabled, base: document.getElementById('precioBase').value }));
  ok('D4_sin_mig_card_lo_dice', /migración 00138/.test(dsm.msg) && dsm.dis && dsm.base === '4000', `"${dsm.msg}" · controles deshabilitados · tarifa base sigue cargando (${dsm.base})`);
  await dctx.close();
  SIN_MIG = false;
} catch (e) {
  ok('X_excepcion_del_arnes', false, e.message.slice(0, 300));
} finally {
  await browser.close();
  server.close();
}
console.log(`\nescrituras interceptadas (ninguna llegó a Supabase): ${writes.length} · rpc: ${rpcs.map(r => r.name).filter((v, i, a) => a.indexOf(v) === i).join(', ')}`);
console.log(`errores de página: ${pageErrors.length}`);
const pass = results.filter(r => r.pass).length;
console.log(`RESUMEN ${pass}/${results.length} OK`);
process.exit(pass === results.length && pageErrors.length === 0 ? 0 : 1);
