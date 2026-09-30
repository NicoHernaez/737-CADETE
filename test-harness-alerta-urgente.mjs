// Harness Cadete OK · alerta URGENTE (30-sep-2026). App del cadete (iPhone 13) + despacho (desktop 1280).
// supabase-js real, **/rest/v1/** stubeado (fixtures / eco), sesiones fake en localStorage. Cero escrituras reales.
// Uso: node test-harness-alerta-urgente.mjs <carpeta-capturas>   (requiere Playwright: C:/Users/Nico/6to-sentido/node_modules/playwright)
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium, devices } = require('C:/Users/Nico/6to-sentido/node_modules/playwright');

const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const ROOT = path.resolve(fs.existsSync(path.join(HERE, 'wt-cadete')) ? path.join(HERE, 'wt-cadete') : HERE);
const OUT = path.resolve(process.argv[2] || path.join(HERE, 'capturas-cadete'));
fs.mkdirSync(OUT, { recursive: true });
const BIZ = 'd162fbc2-7dfc-4afb-88d0-75c491876ca5';
const PORT = 8770;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  let u = req.url.split('?')[0];
  if (u === '/' ) u = '/index.html';
  if (u === '/despacho') u = '/despacho.html';
  const p = path.join(ROOT, decodeURIComponent(u));
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
});
await new Promise(r => server.listen(PORT, r));

const NOW = Date.now();
const ago = (min) => new Date(NOW - min * 60000).toISOString();
const CAD = { id: '33333333-3333-4333-8333-333333333333', name: 'Manuel', phone: '2302111111', role: 'cadete', is_active: true, business_id: BIZ, trip_fee: 4000, session_epoch: 7, driver_status: 'online' };
const CAD2 = { id: '44444444-4444-4444-8444-444444444444', name: 'Fernando', phone: '2302222222', role: 'cadete', is_active: true, business_id: BIZ, trip_fee: 4000, session_epoch: 1, driver_status: 'offline' };
const ENC = { id: 'f013fdbd-0000-4000-8000-000000000000', name: 'Nico', phone: '2302515656', role: 'encargado', business_id: BIZ, business_name: '7Tres7' };
const O1 = { id: 'bbbbbbb1-0000-4000-8000-000000000001', order_number: 7001, status: 'delivering', delivery_type: 'delivery', business_id: BIZ, delivery_address: 'Calle 20 n° 455', delivery_notes: null, customer_notes: 'Nombre: Cliente Uno', items: [{ name: 'Pizza muzza', quantity: 1, price: 15000 }], total: 15000, payment_method: 'cash', payment_status: 'pending', driver_id: CAD.id, assigned_to: 'Manuel', created_at: ago(30), delivered_at: null, scheduled_for: null, accepted_at: ago(28), accepted_eta_minutes: 15, customers: { name: 'Cliente Uno', phone: '+5492302333333', address_notes: null }, delivery_order: 1 };
const O2 = { ...O1, id: 'bbbbbbb2-0000-4000-8000-000000000002', order_number: 7002, delivery_address: 'Calle 9 n° 1200', driver_id: CAD2.id, assigned_to: 'Fernando', customers: { name: 'Cliente Dos', phone: '+5492302444444', address_notes: null }, delivery_order: null };
const XSS = '<img src=x onerror=window.__xss=1>';
const ALERTS = [
  { id: 'a1a1a1a1-0000-4000-8000-000000000001', business_id: BIZ, driver_id: CAD.id, order_id: O1.id, order_number: 7001, message: 'Volvé al local YA — te olvidaste la bebida', level: 'urgente', created_by: ENC.id, created_by_name: 'Nico', created_at: ago(3), seen_at: null, seen_via: null, push_result: null },
  { id: 'a9a9a9a9-0000-4000-8000-000000000009', business_id: BIZ, driver_id: CAD.id, order_id: null, order_number: null, message: 'Mensaje hostil ' + XSS, level: 'urgente', created_by: ENC.id, created_by_name: 'Nico ' + XSS, created_at: ago(1), seen_at: null, seen_via: null, push_result: null },
  { id: 'a2a2a2a2-0000-4000-8000-000000000002', business_id: BIZ, driver_id: CAD2.id, order_id: O2.id, order_number: 7002, message: 'Llamá al cliente, no atiende el timbre', level: 'urgente', created_by: ENC.id, created_by_name: 'Nico', created_at: ago(12), seen_at: ago(11), seen_via: 'push', push_result: { fcm: { sent: 1 } } },
];
const FIX = { staff: [CAD, CAD2, ENC], orders: [O1, O2], driver_alerts: ALERTS, delivery_zones: [], business_config: [{ id: BIZ, slug: '7tres7', business_name: '7Tres7', intake_acceptance_mode: 'direct', panel_enabled: true, delivery_base_fee: 4000, operator_type: 'restaurant_with_fleet' }], daily_roster: [], roster_template: [], delivery_settlements: [], delivery_locations: [], merchant_integrations: [], onboarding_events: [], device_checks: [], gps_debug: [] };
function applyFilters(rows, sp) {
  let out = rows;
  for (const [k, v] of sp.entries()) {
    if (['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'].includes(k)) continue;
    let m;
    if ((m = v.match(/^eq\.(.*)$/))) out = out.filter(r => String(r[k]) === m[1]);
    else if ((m = v.match(/^neq\.(.*)$/))) out = out.filter(r => String(r[k]) !== m[1]);
    else if ((m = v.match(/^in\.\((.*)\)$/))) { const set = m[1].split(',').map(s => s.replace(/^"|"$/g, '')); out = out.filter(r => set.includes(String(r[k]))); }
    else if ((m = v.match(/^not\.in\.\((.*)\)$/))) { const set = m[1].split(',').map(s => s.replace(/^"|"$/g, '')); out = out.filter(r => !set.includes(String(r[k]))); }
    else if (v === 'is.null') out = out.filter(r => r[k] == null);
    else if ((m = v.match(/^(gte|gt|lte|lt)\.(.*)$/))) out = out.filter(r => { const a = r[k], b = m[2]; return a == null ? false : m[1] === 'gte' ? a >= b : m[1] === 'gt' ? a > b : m[1] === 'lte' ? a <= b : a < b; });
  }
  const lim = sp.get('limit'); if (lim) out = out.slice(0, Number(lim));
  return out;
}
const state = { writes: [], rpcs: [], ackFails: false };
const json = (route, body, status = 200, headers = {}) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });
async function routeAll(page) {
  await page.route(/supabase\.co|maps\.googleapis|tile\.openstreetmap|cartocdn|mt[01]\.google/, async (route) => {
    const req = route.request(), u = new URL(req.url()), m = req.method();
    if (!/supabase\.co/.test(u.hostname)) return route.abort();
    const single = /vnd\.pgrst\.object/.test(req.headers()['accept'] || '');
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (u.pathname.startsWith('/realtime/') || u.pathname.startsWith('/functions/') || u.pathname.startsWith('/auth/')) return route.abort();
    const rpc = (u.pathname.match(/\/rest\/v1\/rpc\/([a-z_0-9]+)/) || [])[1];
    if (rpc) {
      const body = req.postDataJSON?.() || {};
      state.rpcs.push({ name: rpc, body });
      if (rpc === 'driver_alert_ack') {
        if (state.ackFails) return json(route, { code: 'P0001', message: 'Tu sesión venció (entraste desde otro dispositivo). Volvé a entrar.' }, 400);
        const a = ALERTS.find(x => x.id === body.p_alert_id);
        if (a && !a.seen_at) { a.seen_at = new Date().toISOString(); a.seen_via = body.p_via || 'app'; }
        return json(route, a || null);
      }
      if (rpc === 'driver_alert_create') {
        const a = { id: 'a3a3a3a3-0000-4000-8000-000000000003', business_id: BIZ, driver_id: body.p_driver_id, order_id: body.p_order_id || null, order_number: body.p_order_id ? 7001 : null, message: String(body.p_message || '').trim(), level: 'urgente', created_by: body.p_staff_id, created_by_name: 'Nico', created_at: new Date().toISOString(), seen_at: null, seen_via: null, push_result: null };
        ALERTS.unshift(a);
        return json(route, a);
      }
      if (rpc === 'wizard_equipo_zonas' || rpc === 'match_zone_by_coords') return json(route, []);
      return json(route, null);
    }
    const table = (u.pathname.match(/\/rest\/v1\/([a-z_0-9]+)/) || [])[1];
    if (!table) return json(route, []);
    if (m === 'GET' || m === 'HEAD') {
      const rows = applyFilters(FIX[table] || [], u.searchParams);
      const prefer = req.headers()['prefer'] || '';
      const headers = /count=exact/.test(prefer) ? { 'content-range': `0-${Math.max(rows.length - 1, 0)}/${rows.length}` } : {};
      if (m === 'HEAD') return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', ...headers, 'content-type': 'application/json' }, body: '' });
      if (single) return rows.length === 1 ? json(route, rows[0], 200, headers) : (rows.length === 0 ? json(route, null, 200, headers) : json(route, { code: 'PGRST116', message: 'multiple rows' }, 406));
      return json(route, rows, 200, headers);
    }
    const body = req.postDataJSON?.() ?? null;
    state.writes.push({ kind: m, table, body });
    return json(route, Array.isArray(body) ? body : [body || {}], 201);
  });
}

const results = [];
const ok = (k, pass, det) => { results.push({ k, pass: !!pass, det }); console.log(`${pass ? 'OK  ' : 'FALLA'} ${k} — ${det}`); };
const pageErrors = [];
const browser = await chromium.launch();
try {
  // ═══ A) APP DEL CADETE (iPhone 13) ═══
  const ctxA = await browser.newContext({ ...devices['iPhone 13'], locale: 'es-AR', timezoneId: 'America/Argentina/Buenos_Aires', serviceWorkers: 'block' });
  const pa = await ctxA.newPage();
  pa.on('pageerror', e => { pageErrors.push('app: ' + e.message); console.log('  [pageerror app]', e.message.slice(0, 200)); });
  pa.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load|realtime|WebSocket|leaflet|tile/i.test(m.text())) console.log('  [console.error app]', m.text().slice(0, 160)); });
  await routeAll(pa);
  await pa.addInitScript(({ CAD }) => { try { localStorage.setItem('737cadete_session_v1', JSON.stringify({ id: CAD.id, name: CAD.name, phone: CAD.phone, role: 'cadete', business_id: CAD.business_id, epoch: CAD.session_epoch })); localStorage.setItem('cadete-push-dismissed', String(Date.now())); localStorage.setItem('pwa-banner-dismissed', String(Date.now())); } catch (_) {} }, { CAD });
  await pa.goto(`http://localhost:${PORT}/index.html?cb=${NOW}`, { waitUntil: 'domcontentloaded' });
  await pa.waitForFunction(() => typeof state !== 'undefined' && state.session && state.session.id && typeof loadAlertas === 'function', null, { timeout: 20000 });
  await pa.waitForTimeout(1500);
  const build = await pa.evaluate(() => document.querySelector('meta[name="build-id"]').content);
  // la alerta pendiente llega por el poll/realtime → simulamos el evento
  await pa.evaluate(() => loadAlertas('realtime'));
  await pa.waitForFunction(() => !!document.getElementById('urgent-overlay'), null, { timeout: 8000 });
  await pa.waitForTimeout(400);
  const ov = await pa.evaluate(() => ({ text: document.getElementById('urgent-overlay').innerText, imgs: document.querySelectorAll('#urgent-overlay img').length, xss: !!window.__xss, btn: !!document.getElementById('urgent-ack'), z: getComputedStyle(document.getElementById('urgent-overlay')).zIndex }));
  ok('A0_carga', /v192/.test(build), `app del cadete con sesión fake (Manuel), build ${build}`);
  ok('A1_pantalla_roja', /ALERTA URGENTE DEL LOCAL/.test(ov.text) && /Volvé al local YA/.test(ov.text) && /Pedido #7001/.test(ov.text) && /Nico/.test(ov.text) && ov.btn && /\+1 más/.test(ov.text),
    `overlay a pantalla completa (z ${ov.z}) con mensaje, pedido #7001, quién y hora, botón VISTO · '+1 más' porque hay otra detrás`);
  await pa.screenshot({ path: path.join(OUT, 'cadete-A-alerta-pantalla-roja.png') });
  // sonido/vibración en bucle hasta VISTO
  const loops = await pa.evaluate(() => ({ vib: !!_alertasVib, beep: !!_alertasBeep }));
  ok('A2_bucle_hasta_visto', loops.vib && loops.beep, 'intervalos de vibración (3 s) y beep (2,5 s) activos mientras la alerta está en pantalla');
  // acuse falla → la pantalla se queda, botón reintentar
  state.ackFails = true;
  await pa.click('#urgent-ack');
  await pa.waitForTimeout(600);
  const f = await pa.evaluate(() => ({ ov: !!document.getElementById('urgent-overlay'), btn: document.getElementById('urgent-ack')?.textContent }));
  ok('A3_acuse_fallido_no_se_pierde', f.ov && /reintentar/i.test(f.btn || ''), `RPC rechazada (sesión vencida) → la pantalla sigue, botón "${f.btn}"`);
  // acuse OK → RPC con sesión + epoch, overlay se va, bucles cortados
  state.ackFails = false;
  await pa.click('#urgent-ack');
  // la primera se acusa → la SIGUIENTE pendiente (hostil) aparece sola en su lugar
  await pa.waitForFunction(() => !!document.getElementById('urgent-overlay') && /Mensaje hostil/.test(document.getElementById('urgent-overlay').innerText), null, { timeout: 8000 });
  const ack = state.rpcs.filter(r => r.name === 'driver_alert_ack').pop();
  const toast1 = await pa.evaluate(() => document.body.innerText.includes('El local ya sabe que lo viste'));
  ok('A4_visto', ack && ack.body.p_alert_id === ALERTS[0].id && ack.body.p_staff_id === CAD.id && ack.body.p_phone_digits === CAD.phone && ack.body.p_epoch === CAD.session_epoch && ack.body.p_via === 'app',
    ack ? `driver_alert_ack(alerta ${ack.body.p_alert_id.slice(0, 8)}, staff Manuel, teléfono + epoch ${ack.body.p_epoch}, via ${ack.body.p_via}) → toast ${toast1 ? 'visible' : 'AUSENTE'} · pasa a la siguiente pendiente` : 'no se llamó a driver_alert_ack');
  const ov2 = await pa.evaluate(() => ({ text: document.getElementById('urgent-overlay').innerText, imgs: document.querySelectorAll('#urgent-overlay img').length, xss: !!window.__xss }));
  ok('A4b_segunda_alerta_escapada', /Mensaje hostil/.test(ov2.text) && ov2.imgs === 0 && !ov2.xss && ov2.text.includes('<img src=x'), `la siguiente alerta pendiente aparece sola; el <img onerror> del mensaje y del nombre se ven como texto (${ov2.imgs} img, xss ${ov2.xss ? 'EJECUTADO' : 'no ejecutado'})`);
  await pa.screenshot({ path: path.join(OUT, 'cadete-C-segunda-alerta-xss-como-texto.png') });
  await pa.click('#urgent-ack');
  await pa.waitForFunction(() => !document.getElementById('urgent-overlay'), null, { timeout: 8000 });
  const after = await pa.evaluate(() => ({ vib: !!_alertasVib, beep: !!_alertasBeep }));
  ok('A4c_ultima_vista_cierra', !after.vib && !after.beep, 'sin más pendientes: overlay cerrado y bucles de sonido/vibración cortados');
  await pa.screenshot({ path: path.join(OUT, 'cadete-B-despues-de-visto.png') });
  const sinPend = await pa.evaluate(async () => { await loadAlertas('poll'); return !document.getElementById('urgent-overlay'); });
  ok('A5_sin_pendientes_nada', sinPend, 'con todas las alertas vistas, el poll no muestra nada');
  await ctxA.close();

  // ═══ B) DESPACHO (desktop) ═══
  const ctxB = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'es-AR', timezoneId: 'America/Argentina/Buenos_Aires', serviceWorkers: 'block' });
  const pb = await ctxB.newPage();
  pb.on('pageerror', e => { pageErrors.push('despacho: ' + e.message); console.log('  [pageerror despacho]', e.message.slice(0, 200)); });
  pb.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load|realtime|WebSocket|leaflet|tile|Map container/i.test(m.text())) console.log('  [console.error despacho]', m.text().slice(0, 160)); });
  pb.on('dialog', d => d.accept(d.type() === 'prompt' ? (d.defaultValue() === '1' ? '1' : 'Volvé al local YA, falta la bebida') : undefined).catch(() => {}));
  await routeAll(pb);
  await pb.addInitScript(({ ENC }) => { try { localStorage.setItem('despacho_session_v0', JSON.stringify({ id: ENC.id, name: ENC.name, phone: ENC.phone, business_id: ENC.business_id, business_name: ENC.business_name, sesion_token: 'fake-sesion' })); } catch (_) {} }, { ENC });
  await pb.goto(`http://localhost:${PORT}/despacho.html?cb=${NOW}`, { waitUntil: 'domcontentloaded' });
  await pb.waitForFunction(() => window.SESSION && SESSION.id && document.querySelectorAll('[data-order-id]').length >= 2, null, { timeout: 25000 });
  await pb.evaluate(() => switchTab('pedidos'));
  await pb.waitForTimeout(800);
  const dBuild = await pb.evaluate(() => document.querySelector('meta[name="build-id"]').content);
  const cards = await pb.evaluate(() => Array.from(document.querySelectorAll('[data-order-id]')).map(c => ({ id: c.getAttribute('data-order-id'), chips: c.querySelector('.oHead').innerText.replace(/\s+/g, ' ') })));
  const c1 = cards.find(c => c.id === O1.id), c2 = cards.find(c => c.id === O2.id);
  ok('B0_carga', /despacho.*v87/.test(dBuild) && cards.length === 2, `despacho con sesión fake (Nico), build ${dBuild}, ${cards.length} pedidos en curso`);
  ok('B1_chips_visto', c1 && /🚨 visto \d\d:\d\d/.test(c1.chips) && c2 && /🚨 visto \d\d:\d\d/.test(c2.chips),
    `card #7001 → "${(c1?.chips.match(/🚨[^▼]*/) || [''])[0].trim()}" (la acaba de ver Manuel desde la app, parte A) · card #7002 → "${(c2?.chips.match(/🚨[^▼]*/) || [''])[0].trim()}" (Fernando, desde el aviso push) — visible sin abrir el detalle`);
  const header = await pb.evaluate(() => document.getElementById('ordersList').innerText.split('\n').slice(0, 3).join(' | '));
  ok('B2_boton_general', /Urgente a un cadete/.test(header) && /alerta\(s\) hoy/.test(header), `arriba de la lista: "${header.slice(0, 120)}"`);
  // abrir el detalle del #7002 (Fernando, alerta vista) → botón 🚨 + fila de la alerta con quién/cuándo
  await pb.click(`[data-order-id="${O2.id}"] .oHead`);
  await pb.waitForTimeout(400);
  const det2 = await pb.evaluate((id) => document.querySelector(`[data-order-id="${id}"]`).innerText.replace(/\s+/g, ' '), O2.id);
  ok('B3_detalle_alerta_vista', /Avisar URGENTE al cadete/.test(det2) && /👁 visto \d\d:\d\d \(desde el aviso\)/.test(det2) && /Llamá al cliente/.test(det2) && /Nico/.test(det2),
    'detalle #7002: botón 🚨 + "🚨 HH:MM · mensaje · Nico · 👁 visto HH:MM (desde el aviso)"');
  await pb.screenshot({ path: path.join(OUT, 'despacho-A-pedidos-alertas.png') });
  // mandar una alerta nueva desde el detalle del #7001 (Manuel) → RPC create con sesión del encargado
  await pb.click(`[data-order-id="${O1.id}"] .oHead`);
  await pb.waitForTimeout(300);
  const nRpc = state.rpcs.length;
  await pb.click(`[data-order-id="${O1.id}"] .alertaBtn`);
  await pb.waitForFunction((n) => true, nRpc);
  await pb.waitForTimeout(1200);
  const cr = state.rpcs.slice(nRpc).find(r => r.name === 'driver_alert_create');
  const c1b = await pb.evaluate((id) => document.querySelector(`[data-order-id="${id}"]`).innerText.replace(/\s+/g, ' '), O1.id);
  ok('B4_enviar_alerta', cr && cr.body.p_driver_id === CAD.id && cr.body.p_order_id === O1.id && cr.body.p_message === 'Volvé al local YA, falta la bebida' && cr.body.p_staff_id === ENC.id && cr.body.p_phone_digits === ENC.phone && /sin ver/.test(c1b),
    cr ? `driver_alert_create(cadete Manuel, pedido #7001, "${cr.body.p_message}", encargado Nico + teléfono) → la card pasa a "⏳ sin ver todavía"` : 'no se llamó a driver_alert_create');
  await pb.screenshot({ path: path.join(OUT, 'despacho-B-alerta-enviada-sin-ver.png') });
  // el cadete la ve (simulado por el acuse en la base) → el refresco pinta "visto HH:MM"
  ALERTS[0].seen_at = new Date().toISOString(); ALERTS[0].seen_via = 'app';
  await pb.evaluate(() => loadOrders());
  await pb.waitForTimeout(600);
  const c1c = await pb.evaluate((id) => document.querySelector(`[data-order-id="${id}"] .oHead`).innerText.replace(/\s+/g, ' '), O1.id);
  ok('B5_visto_en_vivo', /🚨 visto \d\d:\d\d/.test(c1c), `tras el acuse del cadete (Realtime/poll) la card dice "${(c1c.match(/🚨[^·]*/) || [''])[0].trim()}"`);
  // mensaje sin pedido (elige cadete por número)
  const n2 = state.rpcs.length;
  await pb.evaluate(() => alertaUrgenteCadete());
  await pb.waitForTimeout(800);
  const cr2 = state.rpcs.slice(n2).find(r => r.name === 'driver_alert_create');
  ok('B6_alerta_sin_pedido', cr2 && !cr2.body.p_order_id && [CAD.id, CAD2.id].includes(cr2.body.p_driver_id), cr2 ? `driver_alert_create(cadete ${cr2.body.p_driver_id === CAD.id ? 'Manuel' : 'Fernando'}, sin pedido, "${cr2.body.p_message}")` : 'no se llamó');
  await ctxB.close();
} catch (e) {
  ok('X_excepcion', false, e.message.slice(0, 300));
} finally {
  await browser.close(); server.close();
}
console.log(`escrituras interceptadas (ninguna llegó a Supabase): ${state.writes.map(w => w.kind + ' ' + w.table).join(', ') || '(ninguna)'} · RPCs: ${state.rpcs.map(r => r.name).join(', ')}`);
console.log(`errores de página: ${pageErrors.length}`);
const pass = results.filter(r => r.pass).length;
console.log(`RESUMEN ${pass}/${results.length} OK · capturas en ${OUT}`);
fs.writeFileSync(path.join(OUT, 'cadete-resultado.json'), JSON.stringify({ builds: 'app v192 · despacho v87', resultados: results, errores_pagina: pageErrors }, null, 2));
process.exit(pass === results.length && pageErrors.length === 0 ? 0 : 1);
