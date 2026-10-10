// Harness Cadete OK · alerta URGENTE v2 (laudo Nico 30-sep noche: TECLA que titila, NO pantalla que tape).
// App del cadete (iPhone 13) + despacho (desktop 1280) + veredicto de push del edge (función pura).
// supabase-js real, **/rest/v1/** stubeado (fixtures / eco), Realtime con un servidor Phoenix FALSO (routeWebSocket:
// se puede "tirar" y "levantar" y empujar eventos postgres_changes), sesiones fake en localStorage. Cero escrituras
// reales, cero conexiones a Supabase.
// Uso: node test-harness-alerta-urgente.mjs <carpeta-capturas>   (Playwright: C:/Users/Nico/6to-sentido/node_modules/playwright)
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
const OUT = path.resolve(process.argv[2] || path.join(HERE, 'capturas-alerta'));
fs.mkdirSync(OUT, { recursive: true });
const BIZ = 'd162fbc2-7dfc-4afb-88d0-75c491876ca5';
const PORT = 8771;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  let u = req.url.split('?')[0];
  if (u === '/') u = '/index.html';
  if (u === '/despacho') u = '/despacho.html';
  const p = path.join(ROOT, decodeURIComponent(u));
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
});
await new Promise(r => server.listen(PORT, r));

const NOW = Date.now();
const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
const CAD = { id: '33333333-3333-4333-8333-333333333333', name: 'Manuel', phone: '2302111111', role: 'cadete', is_active: true, business_id: BIZ, trip_fee: 4000, session_epoch: 7, driver_status: 'online' };
const CAD2 = { id: '44444444-4444-4444-8444-444444444444', name: 'Fernando', phone: '2302222222', role: 'cadete', is_active: true, business_id: BIZ, trip_fee: 4000, session_epoch: 1, driver_status: 'offline' };
const ENC = { id: 'f013fdbd-0000-4000-8000-000000000000', name: 'Nico', phone: '2302515656', role: 'encargado', business_id: BIZ, business_name: '7Tres7' };
const mkOrder = (n, drv, dir, extra = {}) => ({ id: `bbbbbbb${n}-0000-4000-8000-00000000000${n}`, order_number: 7000 + n, status: 'delivering', delivery_type: 'delivery', business_id: BIZ, delivery_address: dir, delivery_notes: 'Timbre 2B', customer_notes: `Nombre: Cliente ${n}`, items: [{ name: 'Docena empanadas', quantity: 1, price: 18000 }], total: 18000, payment_method: 'cash', payment_status: 'pending', driver_id: drv.id, assigned_to: drv.name, created_at: ago(30 - n), delivered_at: null, delivering_at: ago(10), scheduled_for: null, accepted_at: ago(28), accepted_eta_minutes: 15, customers: { name: `Cliente ${n}`, phone: '+549230233333' + n, address_notes: null }, delivery_order: n, delivery_lat: -35.66 + n / 1000, delivery_lng: -63.75, ...extra });
const ORDERS = [mkOrder(1, CAD, 'Calle 20 n° 455'), mkOrder(2, CAD, 'Calle 9 n° 1200'), mkOrder(3, CAD, 'Calle 15 n° 870'), mkOrder(4, CAD2, 'Calle 3 n° 150')];
const XSS = '<img src=x onerror=window.__xss=1>';
const ALERTS = [];   // la fuente "de la base" — se muta a lo largo de la prueba
let alertSeq = 0;
function nuevaAlerta(drv, msg, extra = {}) {
  alertSeq++;
  const a = { id: `a${String(alertSeq).padStart(7, '0')}-0000-4000-8000-000000000000`, business_id: BIZ, driver_id: drv.id, order_id: null, order_number: null, message: msg, level: 'urgente', created_by: ENC.id, created_by_name: 'Nico', created_at: new Date().toISOString(), seen_at: null, seen_via: null, seen_ack_at: null, push_status: 'queued', push_result: { status: 'queued', request_id: 100 + alertSeq }, push_at: null, ...extra };
  ALERTS.unshift(a);
  return a;
}
const FIX = { staff: [CAD, CAD2, ENC], orders: ORDERS, driver_alerts: ALERTS, delivery_zones: [], business_config: [{ id: BIZ, slug: '7tres7', business_name: '7Tres7', intake_acceptance_mode: 'direct', panel_enabled: true, delivery_base_fee: 4000, operator_type: 'restaurant_with_fleet' }], daily_roster: [], roster_template: [], delivery_settlements: [], delivery_locations: [], merchant_integrations: [], onboarding_events: [], device_checks: [], gps_debug: [], delivery_handoffs: [] };
const asDate = (v) => { const d = new Date(v); return isNaN(d) ? null : d.getTime(); };
function applyFilters(rows, sp) {
  let out = rows;
  for (const [k, v] of sp.entries()) {
    if (['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'].includes(k)) continue;
    let m;
    if (k === 'or') continue;   // .or(driver_id…,assigned_to…) — el fixture ya es del cadete
    if ((m = v.match(/^eq\.(.*)$/))) out = out.filter(r => String(r[k]) === decodeURIComponent(m[1]));
    else if ((m = v.match(/^neq\.(.*)$/))) out = out.filter(r => String(r[k]) !== m[1]);
    else if ((m = v.match(/^in\.\((.*)\)$/))) { const set = m[1].split(',').map(s => s.replace(/^"|"$/g, '')); out = out.filter(r => set.includes(String(r[k]))); }
    else if ((m = v.match(/^not\.in\.\((.*)\)$/))) { const set = m[1].split(',').map(s => s.replace(/^"|"$/g, '')); out = out.filter(r => !set.includes(String(r[k]))); }
    else if (v === 'is.null') out = out.filter(r => r[k] == null);
    else if ((m = v.match(/^(gte|gt|lte|lt)\.(.*)$/))) out = out.filter(r => {
      if (r[k] == null) return false;
      const a = asDate(r[k]) ?? r[k], b = asDate(decodeURIComponent(m[2])) ?? m[2];
      return m[1] === 'gte' ? a >= b : m[1] === 'gt' ? a > b : m[1] === 'lte' ? a <= b : a < b;
    });
  }
  const ord = sp.get('order');
  if (ord && /created_at\.desc/.test(ord)) out = [...out].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  const lim = sp.get('limit'); if (lim) out = out.slice(0, Number(lim));
  return out;
}
const st = { writes: [], rpcs: [], gets: [], ackMode: 'ok', offline: false };
const json = (route, body, status = 200, headers = {}) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });
async function routeAll(page) {
  await page.route(/supabase\.co|maps\.googleapis|tile\.openstreetmap|cartocdn|mt[01]\.google/, async (route) => {
    const req = route.request(), u = new URL(req.url()), m = req.method();
    if (!/supabase\.co/.test(u.hostname)) return route.abort();
    if (st.offline) return route.abort('internetdisconnected');
    const single = /vnd\.pgrst\.object/.test(req.headers()['accept'] || '');
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (u.pathname.startsWith('/functions/') || u.pathname.startsWith('/auth/')) return route.abort();
    const rpc = (u.pathname.match(/\/rest\/v1\/rpc\/([a-z_0-9]+)/) || [])[1];
    if (rpc) {
      const body = req.postDataJSON?.() || {};
      st.rpcs.push({ name: rpc, body, at: Date.now() });
      if (rpc === 'driver_alert_ack') {
        if (st.ackMode === 'session') return json(route, { code: 'P0001', message: 'Tu sesión venció (entraste desde otro dispositivo). Volvé a entrar.' }, 400);
        const a = ALERTS.find(x => x.id === body.p_alert_id);
        if (a && !a.seen_at) {
          const now = Date.now(), c = Date.parse(a.created_at), p = body.p_seen_at ? Date.parse(body.p_seen_at) : now;
          a.seen_at = new Date(Math.min(now, Math.max(c, p))).toISOString(); a.seen_ack_at = new Date(now).toISOString(); a.seen_via = body.p_via || 'app';
        }
        return json(route, a || null);
      }
      if (rpc === 'driver_alert_create') {
        const o = ORDERS.find(x => x.id === body.p_order_id);
        const a = nuevaAlerta({ id: body.p_driver_id }, String(body.p_message || '').trim(), { order_id: body.p_order_id || null, order_number: o ? o.order_number : null, push_status: 'queued' });
        return json(route, a);
      }
      return json(route, rpc.startsWith('wizard_') || rpc.startsWith('match_') ? [] : null);
    }
    const table = (u.pathname.match(/\/rest\/v1\/([a-z_0-9]+)/) || [])[1];
    if (!table) return json(route, []);
    if (m === 'GET' || m === 'HEAD') {
      st.gets.push({ table, at: Date.now() });
      const rows = applyFilters(FIX[table] || [], u.searchParams);
      const prefer = req.headers()['prefer'] || '';
      const headers = /count=exact/.test(prefer) ? { 'content-range': `0-${Math.max(rows.length - 1, 0)}/${rows.length}` } : {};
      if (m === 'HEAD') return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', ...headers, 'content-type': 'application/json' }, body: '' });
      if (single) return rows.length === 1 ? json(route, rows[0], 200, headers) : (rows.length === 0 ? json(route, null, 200, headers) : json(route, { code: 'PGRST116', message: 'multiple rows' }, 406));
      return json(route, rows, 200, headers);
    }
    const body = req.postDataJSON?.() ?? null;
    st.writes.push({ kind: m, table, body });
    return json(route, Array.isArray(body) ? body : [body || {}], 201);
  });
}
// ── Realtime FALSO (Phoenix): 'down' = cierra el socket al conectar · 'up' = acepta joins y guarda los bindings ──
const rt = { mode: 'up', sockets: new Set(), joins: 0, channels: new Map() };   // topic → { ws, joinRef, ids: [{id, table}] , vsn2 }
async function routeRealtime(page) {
  await page.routeWebSocket(/\/realtime\/v1\/websocket/, (ws) => {
    if (rt.mode === 'down') { setTimeout(() => ws.close({ code: 1006, reason: 'caído (arnés)' }), 50); return; }
    rt.sockets.add(ws);
    ws.onClose(() => rt.sockets.delete(ws));
    ws.onMessage((raw) => {
      let msg, arr = false;
      try { msg = JSON.parse(String(raw)); } catch (_) { return; }
      if (Array.isArray(msg)) { arr = true; msg = { join_ref: msg[0], ref: msg[1], topic: msg[2], event: msg[3], payload: msg[4] }; }
      const reply = (topic, payload, ref, join_ref, event = 'phx_reply') => ws.send(JSON.stringify(arr ? [join_ref ?? null, ref ?? null, topic, event, payload] : { topic, event, payload, ref, join_ref }));
      if (msg.event === 'heartbeat') return reply('phoenix', { status: 'ok', response: {} }, msg.ref);
      if (msg.event === 'phx_join') {
        rt.joins++;
        const pc = (msg.payload && msg.payload.config && msg.payload.config.postgres_changes) || [];
        const ids = pc.map((b, i) => ({ ...b, id: 1000 + rt.joins * 10 + i }));
        rt.channels.set(msg.topic, { ws, joinRef: msg.join_ref, ids, arr });
        return reply(msg.topic, { status: 'ok', response: { postgres_changes: ids } }, msg.ref, msg.join_ref);
      }
      if (msg.event === 'phx_leave') { rt.channels.delete(msg.topic); return reply(msg.topic, { status: 'ok', response: {} }, msg.ref, msg.join_ref); }
      if (msg.event === 'access_token') return;
    });
  });
}
function rtPush(table, type, record) {
  let n = 0;
  for (const [topic, ch] of rt.channels) {
    const b = ch.ids.filter(x => x.table === table || x.table === '*');
    if (!b.length) continue;
    const payload = { ids: b.map(x => x.id), data: { schema: 'public', table, commit_timestamp: new Date().toISOString(), type, record, old_record: type === 'UPDATE' ? record : undefined, columns: [], errors: null } };
    try { ch.ws.send(JSON.stringify(ch.arr ? [null, null, topic, 'postgres_changes', payload] : { topic, event: 'postgres_changes', payload, ref: null })); n++; } catch (_) {}
  }
  return n;
}
function rtKillAll() { for (const ws of rt.sockets) { try { ws.close({ code: 1006, reason: 'red cortada (arnés)' }); } catch (_) {} } rt.channels.clear(); }

const results = [];
const ok = (k, pass, det) => { results.push({ k, pass: !!pass, det }); console.log(`${pass ? 'OK  ' : 'FALLA'} ${k} — ${det}`); };
const pageErrors = [];
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const browser = await chromium.launch();
try {
  // ═══ E) VEREDICTO DE PUSH del edge push-notify v3.1 (función pura extraída del archivo) ═══
  {
    const src = fs.readFileSync(path.join(ROOT, 'supabase/functions/push-notify/index.ts'), 'utf8');
    const m = src.match(/\/\/ ALERT_VERDICT_START\r?\n([\s\S]*?)\/\/ ALERT_VERDICT_END/);
    const fnSrc = m ? m[1].replace(/\(out: any\)/, '(out)') : null;
    const verdict = fnSrc ? new Function(fnSrc + '; return alertPushVerdict;')() : null;
    const V = (web, fcm) => verdict({ web: { sent: 0, subs: 0, failed: 0, ...web }, fcm: { sent: 0, tokens: 0, failed: 0, gone: 0, status: 'ok', ...fcm } });
    const casos = [
      ['E1_configurado_enviado', V({}, { tokens: 1, sent: 1 }), 'sent', null, 'FCM configurado, 1 token → 200'],
      ['E2_no_configurado', V({}, { tokens: 1, status: 'not_configured' }), 'not_delivered', 'not_configured', 'token FCM pero sin FCM_SERVICE_ACCOUNT'],
      ['E3_sin_dispositivo', V({}, { status: 'no_tokens' }), 'not_delivered', 'no_device', 'cadete sin APK con avisos ni suscripción web (hoy: Ana/Nico sin token FCM)'],
      ['E4_envio_fallido', V({ subs: 1, failed: 1 }, { tokens: 1, failed: 1 }), 'not_delivered', 'failed', 'Web Push 5xx + FCM error'],
      ['E5_token_muerto', V({}, { tokens: 1, gone: 1 }), 'not_delivered', 'failed', 'FCM 404 UNREGISTERED (token dado de baja)'],
      ['E6_solo_web', V({ subs: 1, sent: 1 }, { status: 'no_tokens' }), 'sent', null, 'iPhone con la web instalada'],
    ];
    for (const [k, r, v, reason, det] of casos) ok(k, r && r.verdict === v && r.reason === reason, `${det} → push_status=${r && r.verdict}${r && r.reason ? ' (' + r.reason + ')' : ''}`);
  }

  // ═══ A) APP DEL CADETE (iPhone 13) ═══
  const ctxA = await browser.newContext({ ...devices['iPhone 13'], locale: 'es-AR', timezoneId: 'America/Argentina/Buenos_Aires', serviceWorkers: 'block' });
  const pa = await ctxA.newPage();
  pa.on('pageerror', e => { pageErrors.push('app: ' + e.message); console.log('  [pageerror app]', e.message.slice(0, 200), (e.stack || '').split(String.fromCharCode(10)).slice(1, 6).join(' | ')); });
  await routeRealtime(pa);
  await routeAll(pa);
  await pa.addInitScript(({ CAD }) => { try { localStorage.setItem('737cadete_session_v1', JSON.stringify({ id: CAD.id, name: CAD.name, phone: CAD.phone, role: 'cadete', business_id: CAD.business_id, epoch: CAD.session_epoch })); localStorage.setItem('cadete-push-dismissed', String(Date.now())); ['pwa-banner-dismissed', 'cadete-pwa-dismissed-ios', 'cadete-pwa-dismissed', 'cadete-apk-dismissed'].forEach(k => localStorage.setItem(k, String(Date.now()))); } catch (_) {} }, { CAD });
  await pa.goto(`http://localhost:${PORT}/index.html?cb=${NOW}`, { waitUntil: 'domcontentloaded' });
  await pa.waitForFunction(() => typeof state !== 'undefined' && state.session && state.session.id && typeof loadAlertas === 'function' && document.querySelectorAll('[data-order-id]').length >= 3, null, { timeout: 25000 });
  await pa.waitForFunction(() => state.realtimeStatus === 'SUBSCRIBED', null, { timeout: 10000 }).catch(() => {});
  await pa.waitForTimeout(800);
  const build = await pa.evaluate(() => document.querySelector('meta[name="build-id"]').content);
  const rtOk = await pa.evaluate(() => state.realtimeStatus);
  ok('A0_carga', build.endsWith('-' + MAN.web), `app del cadete (Manuel, 3 pedidos en curso), build ${build}, Realtime falso ${rtOk}`);
  const sinTecla = await pa.evaluate(() => !document.getElementById('alert-key') && !document.getElementById('urgent-overlay'));
  ok('A1_sin_alertas_sin_tecla', sinTecla, 'sin alertas del día no hay tecla ni overlay');

  // el asistente de GPS se abre solo porque el navegador de prueba no tiene permiso de ubicación: no es parte de esta obra
  await pa.evaluate(() => { const m = document.getElementById('gps-wizard-modal'); if (m) m.remove(); });
  // "Pedido en curso + navegación": scrolleamos hasta el 2º pedido y marcamos una card "abierta"; guardamos la foto del DOM
  await pa.evaluate(() => { const c = document.querySelectorAll('[data-order-id]')[1]; c.classList.add('saas-open'); c.scrollIntoView({ block: 'center' }); });
  await pa.waitForTimeout(300);
  const antes = await pa.evaluate(() => ({ y: Math.round(window.scrollY), html: document.getElementById('screen-home').innerHTML.length, orders: state.orders.map(o => o.id).join(','), url: location.href, open: document.querySelectorAll('.saas-open').length, screen: document.querySelector('.screen.active').id }));

  // ── Llega la 1ª alerta por REALTIME (servidor falso empuja el INSERT) ──
  const a1 = nuevaAlerta(CAD, 'Volvé al local YA — te olvidaste la bebida del #7001', { order_id: ORDERS[0].id, order_number: 7001 });
  const nPush = rtPush('driver_alerts', 'INSERT', a1);
  await pa.waitForFunction(() => document.getElementById('alert-key'), null, { timeout: 8000 });
  await pa.waitForTimeout(400);
  const k1 = await pa.evaluate(() => { const k = document.getElementById('alert-key'); const r = k.getBoundingClientRect(); const hit = document.elementFromPoint(innerWidth / 2, Math.round(r.top) - 12); const hitMid = document.elementFromPoint(innerWidth / 2, innerHeight / 2); return { cls: k.className, n: (document.getElementById('alert-key-n')?.textContent ?? ''), h: Math.round(r.height), top: Math.round(r.top), vh: innerHeight, sonidos: window.__alertasSonidos || 0, overlay: !!document.getElementById('urgent-overlay'), cardVisible: !!(hit && hit.closest('#screen-home') && hitMid && hitMid.closest('#screen-home')), y: Math.round(scrollY), anim: getComputedStyle(k).animationName }; });
  ok('A2_tecla_titila_no_tapa', nPush > 0 && /ak-titila/.test(k1.cls) && /akTitila/.test(k1.anim) && k1.n === '1' && k1.h < 90 && k1.top > k1.vh * 0.8 && !k1.overlay && k1.cardVisible && k1.sonidos === 1 && k1.y === antes.y,
    `Realtime INSERT → tecla fija abajo (${k1.h}px de alto, top ${k1.top}/${k1.vh}), animación ${k1.anim}, contador ${k1.n}, sonó+vibró ${k1.sonidos} vez · SIN overlay · la pantalla del pedido sigue tocable justo arriba de la tecla y en el medio · scroll intacto (${k1.y})`);
  await pa.screenshot({ path: path.join(OUT, 'app-1-tecla-titila-sobre-pedido.png') });
  // la tecla va ARRIBA de los banners de instalar/permiso (z 99999): simulamos uno y tocamos la tecla
  const sobreBanner = await pa.evaluate(() => { const b = document.createElement('div'); b.id = 'pwa-ios-banner'; b.style.cssText = 'position:fixed;bottom:16px;left:16px;right:16px;height:140px;z-index:99999;background:#333'; document.body.appendChild(b); const r = document.getElementById('alert-key').getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); const okk = !!(hit && hit.closest('#alert-key')); b.remove(); return okk; });
  ok('A2b_tecla_sobre_banners', sobreBanner, 'con el banner "instalá la app" (z 99999) abajo, el toque en la tecla le llega a la tecla');

  // ── REPETIDOS: 2 alertas más seguidas; llegan por Realtime + poll + push a la vez → sin duplicar ──
  const a2 = nuevaAlerta(CAD, 'Llamá al cliente del #7002, no atiende');
  const a3 = nuevaAlerta(CAD, 'Mensaje hostil ' + XSS, { created_by_name: 'Nico ' + XSS });
  rtPush('driver_alerts', 'INSERT', a2); rtPush('driver_alerts', 'INSERT', a3);
  await pa.evaluate(() => Promise.all([loadAlertas('poll'), loadAlertas('push'), loadAlertas('realtime')]));
  await pa.waitForTimeout(700);
  const k3 = await pa.evaluate(() => ({ n: (document.getElementById('alert-key-n')?.textContent ?? ''), size: _alertas.size, sonidos: window.__alertasSonidos, xss: !!window.__xss, imgs: document.querySelectorAll('#alert-key img').length }));
  ok('A3_repetidos_se_acumulan', k3.n === '3' && k3.size === 3 && k3.sonidos <= 3 && k3.sonidos >= 2 && !k3.xss && k3.imgs === 0,
    `3 urgentes seguidos al mismo cadete (Realtime ×2 + poll + push + realtime simultáneos) → contador ${k3.n}, ${k3.size} en memoria (sin duplicar), sonó ${k3.sonidos} veces en total (una por tanda nueva, nunca por la misma alerta)`);
  await pa.screenshot({ path: path.join(OUT, 'app-2-tres-urgentes-contador.png') });

  // ── Abrir el detalle: hoja deslizable, no se pierde nada ──
  const getsAntes = st.gets.filter(g => g.table === 'orders').length;
  await pa.click('#alert-key');
  await pa.waitForSelector('#alert-sheet:not(.as-cerrada)', { timeout: 4000 });
  await pa.waitForTimeout(350);
  const sh = await pa.evaluate(() => ({ items: document.querySelectorAll('#alert-sheet .as-item').length, acks: document.querySelectorAll('#alert-sheet [data-alert-ack]').length, txt: document.getElementById('alert-sheet').innerText, imgs: document.querySelectorAll('#alert-sheet img').length, xss: !!window.__xss, h: Math.round(document.getElementById('alert-sheet').getBoundingClientRect().height), vh: innerHeight }));
  ok('A4_hoja_detalle', sh.items === 3 && sh.acks === 3 && /Volvé al local YA/.test(sh.txt) && /Pedido #7001/.test(sh.txt) && sh.imgs === 0 && !sh.xss && sh.txt.includes('<img src=x') && sh.h <= sh.vh * 0.73,
    `hoja desde abajo (${sh.h}px de ${sh.vh}, ≤72%): 3 mensajes, cada uno con SU "✓ VISTO", pedido #7001, quién/hora; <img onerror> como texto`);
  await pa.screenshot({ path: path.join(OUT, 'app-3-hoja-tres-mensajes.png') });
  // cerrar con la tecla ATRÁS (Android) → se cierra la hoja, NO se sale de la pantalla
  await pa.goBack().catch(() => {});
  await pa.waitForTimeout(500);
  const trasAtras = await pa.evaluate(() => ({ open: !!document.getElementById('alert-sheet-bg'), screen: document.querySelector('.screen.active').id, url: location.href, y: Math.round(scrollY), openCards: document.querySelectorAll('.saas-open').length, orders: state.orders.map(o => o.id).join(','), key: !!document.getElementById('alert-key') }));
  const getsDespues = st.gets.filter(g => g.table === 'orders').length;
  ok('A5_cerrar_vuelve_donde_estaba', !trasAtras.open && trasAtras.screen === antes.screen && trasAtras.url === antes.url && trasAtras.y === antes.y && trasAtras.openCards === antes.open && trasAtras.orders === antes.orders && trasAtras.key,
    `tecla ATRÁS cierra la hoja: misma pantalla (${trasAtras.screen}), misma URL, scroll ${trasAtras.y}=${antes.y}, card abierta intacta, mismos pedidos · lecturas de orders durante la hoja: ${getsDespues - getsAntes} (el detalle no recarga la lista)`);

  // ── Visto uno por uno ──
  await pa.click('#alert-key');
  await pa.waitForSelector('#alert-sheet:not(.as-cerrada)');
  // (a) error de la base (sesión vencida) → sigue sin ver, error a la vista, la tecla sigue titilando
  st.ackMode = 'session';
  await pa.click(`[data-alert-ack="${a1.id}"]`);
  await pa.waitForTimeout(600);
  const f = await pa.evaluate((id) => ({ err: document.querySelector(`[data-alert-err="${id}"]`)?.textContent || '', btn: document.querySelector(`[data-alert-ack="${id}"]`)?.textContent, cls: (document.getElementById('alert-key')?.className || ''), n: (document.getElementById('alert-key-n')?.textContent ?? ''), cola: localStorage.getItem('cadete_alert_ack_queue_v1') }), a1.id);
  ok('A6_acuse_rechazado_no_se_pierde', /sesión venció/.test(f.err) && /reintentar/.test(f.btn) && /ak-titila/.test(f.cls) && f.n === '3' && (!f.cola || f.cola === '[]'),
    `RPC rechaza (sesión vencida) → sigue "sin ver", error en la hoja, botón "${f.btn}", tecla titila, NO entra a la cola offline (no es un problema de red)`);
  st.ackMode = 'ok';
  await pa.click(`[data-alert-ack="${a1.id}"]`);
  await pa.waitForTimeout(600);
  const ack1 = st.rpcs.filter(r => r.name === 'driver_alert_ack').pop();
  const k2 = await pa.evaluate(() => ({ n: (document.getElementById('alert-key-n')?.textContent ?? ''), cls: (document.getElementById('alert-key')?.className || ''), vistos: Array.from(document.querySelectorAll('#alert-sheet .as-item')).filter(x => /Visto/.test(x.innerText)).length }));
  ok('A7_visto_uno', ack1 && ack1.body.p_alert_id === a1.id && ack1.body.p_staff_id === CAD.id && ack1.body.p_phone_digits === CAD.phone && ack1.body.p_epoch === CAD.session_epoch && ack1.body.p_via === 'app' && !!ack1.body.p_seen_at && k2.n === '2' && /ak-titila/.test(k2.cls) && k2.vistos === 1,
    `driver_alert_ack(sesión+epoch ${ack1?.body.p_epoch}, via app, p_seen_at) → la #1 pasa a "👁 Visto HH:MM" en la hoja, contador 2, la tecla sigue titilando por las otras`);
  await pa.click(`[data-alert-ack="${a2.id}"]`); await pa.waitForTimeout(400);
  await pa.click(`[data-alert-ack="${a3.id}"]`); await pa.waitForTimeout(600);
  const calma = await pa.evaluate(() => ({ tecla: !!document.getElementById('alert-key'), boton: (() => { const b = document.getElementById('btn-mensajes-local'); return b && b.style.display !== 'none' ? b.innerText.replace(/\s+/g, ' ') : null; })(), items: document.querySelectorAll('#alert-sheet .as-item').length, vistos: Array.from(document.querySelectorAll('#alert-sheet .as-item')).filter(x => /Visto/.test(x.innerText)).length }));
  ok('A8_visto_tecla_se_va', calma.tecla === false && /3/.test(calma.boton || '') && calma.items === 3 && calma.vistos === 3,
    `v194: los 3 vistos → la tecla grande DESAPARECE (tecla=${calma.tecla}); los mensajes del día quedan en el botón del encabezado ("${calma.boton}") y la hoja sigue listando los 3 con su "Visto HH:MM" (no hay "resuelto")`);
  await pa.screenshot({ path: path.join(OUT, 'app-4-todos-vistos-hoja.png') });
  await pa.click('#alert-sheet-close'); await pa.waitForTimeout(400);
  await pa.screenshot({ path: path.join(OUT, 'app-5-tecla-calma.png') });

  // ── RECONEXIÓN 1: red cortada. Llega una alerta, se ve SIN red (cola), mientras tanto llega otra; vuelve la red ──
  const a4 = nuevaAlerta(CAD, 'Pasá por la farmacia de la 15 antes de volver');
  rtPush('driver_alerts', 'INSERT', a4);
  await pa.waitForFunction(() => /ak-titila/.test((document.getElementById('alert-key')?.className || '')), null, { timeout: 5000 });
  st.offline = true; rt.mode = 'down'; rtKillAll();
  await ctxA.setOffline(true);
  await pa.waitForTimeout(600);
  await pa.click('#alert-key'); await pa.waitForSelector('#alert-sheet:not(.as-cerrada)');
  const vistoOfflineAt = Date.now();
  await pa.click(`[data-alert-ack="${a4.id}"]`); await pa.waitForTimeout(500);
  const off = await pa.evaluate((id) => ({ cola: JSON.parse(localStorage.getItem('cadete_alert_ack_queue_v1') || '[]'), txt: document.querySelector(`[data-alert-id="${id}"]`).innerText, banner: /Sin señal/.test(document.getElementById('alert-sheet').innerText), tecla: !!document.getElementById('alert-key') }), a4.id);
  await pa.screenshot({ path: path.join(OUT, 'app-6-visto-sin-senal.png') });
  await pa.click('#alert-sheet-close'); await pa.waitForTimeout(300);
  const a5 = nuevaAlerta(CAD, 'Cuando vuelvas traé cambio de $10.000');   // llega a la base con el cadete sin red
  await sleep(2500);   // tiempo "sin señal" (el visto guardado tiene que conservar su hora, no la de la reconexión)
  const rpcAntes = st.rpcs.length;
  ok('R1_visto_offline_en_cola', off.cola.length === 1 && off.cola[0].id === a4.id && /se avisa al local al volver la red/.test(off.txt) && off.banner && off.tecla === false,
    `sin red: "✓ VISTO" guarda {id, hora} en la cola local, la hoja avisa "Sin señal…", la alerta figura "Visto · se avisa al local al volver la red" y la tecla deja de titilar`);
  st.offline = false; rt.mode = 'up';
  await ctxA.setOffline(false);
  await pa.evaluate(() => window.dispatchEvent(new Event('online')));
  await pa.waitForFunction((id) => _alertas.has(id), a5.id, { timeout: 10000 }).catch(() => {});
  await pa.waitForTimeout(800);
  const acks4 = st.rpcs.slice(rpcAntes).filter(r => r.name === 'driver_alert_ack' && r.body.p_alert_id === a4.id);
  const on = await pa.evaluate(() => ({ cola: JSON.parse(localStorage.getItem('cadete_alert_ack_queue_v1') || '[]').length, size: _alertas.size, n: (document.getElementById('alert-key-n')?.textContent ?? ''), cls: (document.getElementById('alert-key')?.className || '') }));
  const seenDelta = Math.abs(Date.parse(a4.seen_at) - vistoOfflineAt);
  ok('R2_vuelve_la_red', acks4.length === 1 && on.cola === 0 && seenDelta < 1500 && (Date.parse(a4.seen_ack_at) - Date.parse(a4.seen_at)) >= 2000 && on.size === 5 && on.n === '1' && /ak-titila/.test(on.cls),
    `al volver: 1 solo acuse de la #4 (seen_at = hora real del toque, desfase ${seenDelta} ms; seen_ack_at ${Math.round((Date.parse(a4.seen_ack_at) - Date.parse(a4.seen_at)) / 1000)} s después), cola vacía, la #5 que llegó sin señal aparece (5 en memoria, sin duplicar), tecla titila con 1`);
  await pa.waitForFunction(() => state.realtimeStatus === 'SUBSCRIBED', null, { timeout: 30000 }).catch(() => {});

  // ── RECONEXIÓN 2: Realtime se cae con la red OK → la app se re-suscribe sola y trae lo pendiente ──
  await pa.evaluate(() => ackUrgentAlert(Array.from(_alertas.values()).find(a => !a.seen_at).id, 'app'));
  await pa.waitForTimeout(400);
  const joinsAntes = rt.joins;
  rt.mode = 'down'; rtKillAll();
  await pa.waitForFunction(() => state._rtCaido === true, null, { timeout: 15000 }).catch(() => {});
  const a6 = nuevaAlerta(CAD, 'Esperá en la esquina, sale otro pedido');   // entra con el canal caído (nadie la empuja)
  await sleep(1200);
  const sinVerCaido = await pa.evaluate((id) => _alertas.has(id), a6.id);
  rt.mode = 'up';
  await pa.waitForFunction((id) => state.realtimeStatus === 'SUBSCRIBED' && _alertas.has(id), a6.id, { timeout: 45000 }).catch(() => {});
  const re = await pa.evaluate((id) => ({ st: state.realtimeStatus, has: _alertas.has(id), size: _alertas.size, n: (document.getElementById('alert-key-n')?.textContent ?? '') }), a6.id);
  ok('R3_realtime_resuscribe', !sinVerCaido && re.st === 'SUBSCRIBED' && re.has && re.size === 6 && re.n === '1' && rt.joins > joinsAntes,
    `canal caído (CHANNEL_ERROR/CLOSED) → re-suscripción con espera creciente (${rt.joins - joinsAntes} join(s) nuevos) → al volver SUBSCRIBED re-lee: la #6 (entró con el canal caído) aparece, ${re.size} en memoria sin duplicar`);
  // y después de re-suscribir, un evento Realtime nuevo llega por el canal NUEVO
  const a7 = nuevaAlerta(CAD, 'Último: avisá cuando salgas');
  rtPush('driver_alerts', 'INSERT', a7);
  await pa.waitForFunction((id) => _alertas.has(id), a7.id, { timeout: 5000 }).catch(() => {});
  ok('R4_canal_nuevo_vivo', await pa.evaluate((id) => _alertas.has(id), a7.id), 'tras re-suscribir, un INSERT empujado por el canal nuevo llega y suma a la tecla');

  // ── Segundo plano / vuelta al frente ──
  await pa.evaluate(() => { for (const a of _alertas.values()) if (!a.seen_at) a.seen_at = new Date().toISOString(); renderAlertKey(); });   // limpiamos (local) para medir solo la vuelta
  ALERTS.forEach(a => { if (!a.seen_at) { a.seen_at = new Date().toISOString(); a.seen_via = 'app'; } });
  await pa.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); });
  rt.mode = 'down'; rtKillAll();   // en segundo plano Android corta el socket
  const a8 = nuevaAlerta(CAD, 'Volvé, se cayó un pedido');
  await sleep(600);
  const enFondo = await pa.evaluate((id) => _alertas.has(id), a8.id);
  rt.mode = 'up';
  const sonAntes = await pa.evaluate(() => window.__alertasSonidos);
  await pa.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' }); document.dispatchEvent(new Event('visibilitychange')); });
  await pa.waitForFunction((id) => _alertas.has(id), a8.id, { timeout: 8000 }).catch(() => {});
  const fr = await pa.evaluate((id) => ({ has: _alertas.has(id), n: (document.getElementById('alert-key-n')?.textContent ?? ''), cls: (document.getElementById('alert-key')?.className || ''), son: window.__alertasSonidos }), a8.id);
  ok('F1_vuelta_al_frente', !enFondo && fr.has && fr.n === '1' && /ak-titila/.test(fr.cls) && fr.son === sonAntes + 1,
    `en segundo plano (socket cortado) entra una alerta; al volver al frente se lee sola (visibilitychange) → tecla titila con 1 y suena 1 vez`);
  // tocar el aviso del sistema (Web Push) con la app abierta → abre la hoja
  await pa.evaluate(() => navigator.serviceWorker && navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'urgent_alert_tap' } })));
  await pa.waitForSelector('#alert-sheet:not(.as-cerrada)', { timeout: 4000 }).catch(() => {});
  const tap = await pa.evaluate(() => !!document.getElementById('alert-sheet'));
  if (tap) { await pa.click(`[data-alert-ack="${a8.id}"]`); await pa.waitForTimeout(500); }
  const viaPush = st.rpcs.filter(r => r.name === 'driver_alert_ack' && r.body.p_alert_id === a8.id).pop();
  ok('F2_tocar_aviso_abre_hoja', tap && viaPush && viaPush.body.p_via === 'push', `tocar la notificación → la hoja se abre (sin tapar nada) y el VISTO se registra via "${viaPush?.body.p_via}"`);
  await pa.screenshot({ path: path.join(OUT, 'app-7-hoja-desde-aviso.png') });
  await ctxA.close();

  // ═══ B) DESPACHO (desktop) ═══
  // Fixture del día: Manuel = 3 repetidos (1 visto con aviso, 1 visto sin señal, 1 sin ver NO recibido por push) ·
  // Fernando = 1 sin ver con push "queued" hace 3 min (edge caído → sin confirmación) + 1 visto desde el aviso.
  ALERTS.length = 0;
  const T = (m) => new Date(Date.now() - m * 60000).toISOString();
  ALERTS.push(
    { id: 'b0000001-0000-4000-8000-000000000001', business_id: BIZ, driver_id: CAD.id, order_id: ORDERS[0].id, order_number: 7001, message: 'Volvé al local YA — falta la bebida', created_by_name: 'Nico', created_at: T(20), seen_at: T(19), seen_ack_at: T(19), seen_via: 'app', push_status: 'sent', push_at: T(20), push_result: { status: 'sent', fcm: { sent: 1, tokens: 1 } } },
    { id: 'b0000002-0000-4000-8000-000000000002', business_id: BIZ, driver_id: CAD.id, order_id: ORDERS[0].id, order_number: 7001, message: 'Llamame cuando puedas', created_by_name: 'Nico', created_at: T(12), seen_at: T(11), seen_ack_at: T(6), seen_via: 'app', push_status: 'sent', push_at: T(12), push_result: { status: 'sent' } },
    { id: 'b0000003-0000-4000-8000-000000000003', business_id: BIZ, driver_id: CAD.id, order_id: ORDERS[0].id, order_number: 7001, message: 'URGENTE ' + XSS, created_by_name: 'Nico ' + XSS, created_at: T(2), seen_at: null, seen_via: null, push_status: 'not_delivered', push_at: T(2), push_result: { status: 'not_delivered', reason: 'not_configured' } },
    { id: 'b0000004-0000-4000-8000-000000000004', business_id: BIZ, driver_id: CAD2.id, order_id: null, order_number: null, message: 'Vení al local', created_by_name: 'Nico', created_at: T(3), seen_at: null, seen_via: null, push_status: 'queued', push_result: { status: 'queued', request_id: 9 } },
    { id: 'b0000005-0000-4000-8000-000000000005', business_id: BIZ, driver_id: CAD2.id, order_id: ORDERS[3].id, order_number: 7004, message: 'Timbre roto, golpeá', created_by_name: 'Nico', created_at: T(30), seen_at: T(29), seen_ack_at: T(29), seen_via: 'push', push_status: 'sent', push_at: T(30), push_result: { status: 'sent' } },
  );
  ALERTS.sort((a, b) => b.created_at.localeCompare(a.created_at));
  const ctxB = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'es-AR', timezoneId: 'America/Argentina/Buenos_Aires', serviceWorkers: 'block' });
  const pb = await ctxB.newPage();
  pb.on('pageerror', e => { pageErrors.push('despacho: ' + e.message); console.log('  [pageerror despacho]', e.message.slice(0, 200)); });
  pb.on('dialog', d => d.accept(d.type() === 'prompt' ? (d.defaultValue() === '1' ? '2' : 'Volvé al local YA, falta la bebida') : undefined).catch(() => {}));
  await routeRealtime(pb);
  await routeAll(pb);
  await pb.addInitScript(({ ENC }) => { try { localStorage.setItem('despacho_session_v0', JSON.stringify({ id: ENC.id, name: ENC.name, phone: ENC.phone, business_id: ENC.business_id, business_name: ENC.business_name, sesion_token: 'fake-sesion' })); } catch (_) {} }, { ENC });
  await pb.goto(`http://localhost:${PORT}/despacho.html?cb=${NOW}`, { waitUntil: 'domcontentloaded' });
  await pb.waitForFunction(() => window.SESSION && SESSION.id && document.querySelectorAll('[data-order-id]').length >= 4, null, { timeout: 25000 });
  await pb.evaluate(() => switchTab('pedidos'));
  await pb.waitForTimeout(800);
  const dBuild = await pb.evaluate(() => document.querySelector('meta[name="build-id"]').content);
  ok('B0_carga', dBuild.endsWith('-' + MAN.despacho), `despacho (Nico), build ${dBuild}`);
  const panel = await pb.evaluate(() => { const p = document.getElementById('alertasPanel'); return p ? { open: p.open, sum: p.querySelector('summary').innerText.replace(/\s+/g, ' '), cads: Array.from(p.querySelectorAll('.alertaCad')).map(c => c.innerText.replace(/\s+/g, ' ')), imgs: p.querySelectorAll('img').length, xss: !!window.__xss } : null; });
  const man = panel && panel.cads.find(c => /^Manuel/.test(c)) || '', fer = panel && panel.cads.find(c => /^Fernando/.test(c)) || '';
  ok('B1_panel_por_cadete', panel && panel.open && /5 · 2 sin ver/.test(panel.sum) && /2 no recibida\(s\) por push/.test(panel.sum) && /Manuel · 3 mensaje\(s\) · 1 sin ver/.test(man) && /Fernando · 2 mensaje\(s\) · 1 sin ver/.test(fer),
    `panel "${panel?.sum}" abierto (hay sin ver) · Manuel: 3 mensajes, cada uno con su estado · Fernando: 2`);
  ok('B2_sin_ver_y_no_push', /⏳ sin ver/.test(man) && /📵 no recibido por push · avisos sin configurar en el servidor/.test(man) && /📵 sin confirmación de push · el servidor de avisos no respondió/.test(fer),
    'Manuel #3: "⏳ sin ver" + "📵 no recibido por push · avisos sin configurar en el servidor" · Fernando: "📵 sin confirmación de push" (quedó queued > 90 s = edge caído)');
  ok('B3_visto_hora_y_sin_senal', /👁 visto \d\d:\d\d/.test(man) && /avisó \d\d:\d\d \(sin señal\)/.test(man) && /visto \d\d:\d\d \(desde el aviso\)/.test(fer) && !/resuelto/i.test(man + fer),
    'visto HH:MM por mensaje; el visto sin señal dice "avisó HH:MM (sin señal)"; "desde el aviso" cuando lo abrió desde la notificación; ningún "resuelto"');
  ok('B4_xss', panel && panel.imgs === 0 && !panel.xss && man.includes('<img src=x'), 'mensaje y nombre hostiles se ven como texto en el panel');
  const card1 = await pb.evaluate((id) => document.querySelector(`[data-order-id="${id}"] .oHead`).innerText.replace(/\s+/g, ' '), ORDERS[0].id);
  ok('B5_chip_card', /🚨 sin ver/.test(card1) && /📵 no recibido por push/.test(card1), `card #7001 (cerrada): "${(card1.match(/🚨.*push/) || [''])[0]}"`);
  await pb.screenshot({ path: path.join(OUT, 'despacho-1-panel-estados.png') });
  // mandar una nueva desde el detalle del #7002 → "sin ver" + "mandando aviso…"
  await pb.click(`[data-order-id="${ORDERS[1].id}"] .oHead`); await pb.waitForTimeout(300);
  const nR = st.rpcs.length;
  await pb.click(`[data-order-id="${ORDERS[1].id}"] .alertaBtn`);
  await pb.waitForTimeout(1200);
  const cr = st.rpcs.slice(nR).find(r => r.name === 'driver_alert_create');
  const det = await pb.evaluate((id) => document.querySelector(`[data-order-id="${id}"]`).innerText.replace(/\s+/g, ' '), ORDERS[1].id);
  ok('B6_enviar', cr && cr.body.p_order_id === ORDERS[1].id && cr.body.p_driver_id === CAD.id && cr.body.p_staff_id === ENC.id && /⏳ sin ver/.test(det) && /mandando aviso/.test(det),
    `driver_alert_create(Manuel, #7002, sesión del encargado) → detalle "⏳ sin ver · ⏳ mandando aviso…"`);
  // el edge contesta (push sent) y el cadete lo ve → el despacho pinta "aviso enviado" y luego "visto HH:MM"
  const nueva = ALERTS.find(a => a.order_id === ORDERS[1].id);
  nueva.push_status = 'sent'; nueva.push_at = new Date().toISOString(); nueva.push_result = { status: 'sent' };
  await pb.evaluate(() => loadOrders()); await pb.waitForTimeout(400);
  const det2 = await pb.evaluate((id) => document.querySelector(`[data-order-id="${id}"]`).innerText.replace(/\s+/g, ' '), ORDERS[1].id);
  nueva.seen_at = new Date().toISOString(); nueva.seen_ack_at = nueva.seen_at; nueva.seen_via = 'app';
  await pb.evaluate(() => loadOrders()); await pb.waitForTimeout(400);
  const det3 = await pb.evaluate((id) => document.querySelector(`[data-order-id="${id}"]`).innerText.replace(/\s+/g, ' '), ORDERS[1].id);
  ok('B7_ciclo_en_vivo', /📲 aviso enviado/.test(det2) && /⏳ sin ver/.test(det2) && /👁 visto \d\d:\d\d/.test(det3) && !/sin ver/.test(det3.match(/🚨[^📦]*/)?.[0] || ''),
    'enviado → "📲 aviso enviado (Google lo aceptó)" + "sin ver" (enviado ≠ visto) → acuse → "👁 visto HH:MM"');
  await pb.screenshot({ path: path.join(OUT, 'despacho-2-detalle-visto.png') });
  // mensaje sin pedido (elige cadete por número) → Fernando
  const n2 = st.rpcs.length;
  await pb.evaluate(() => alertaUrgenteCadete()); await pb.waitForTimeout(800);
  const cr2 = st.rpcs.slice(n2).find(r => r.name === 'driver_alert_create');
  ok('B8_sin_pedido', cr2 && !cr2.body.p_order_id && cr2.body.p_driver_id === CAD2.id, cr2 ? `driver_alert_create(Fernando, sin pedido) → entra al panel de Fernando` : 'no se llamó');
  // v195 (laudo Nico 1-oct): la alerta se manda desde el tab MAPA, en la tarjeta de cada cadete
  await pb.evaluate(() => switchTab('flota'));
  await pb.waitForFunction(() => document.querySelectorAll('#fleetCarousel [data-fl-alerta], #fleetSideCads [data-fl-alerta]').length >= 2, null, { timeout: 15000 });
  const mapa = await pb.evaluate((ids) => ids.map(id => {
    const card = document.querySelector('#fleetCarousel [data-fl-alerta="' + id + '"]')?.closest('.flCard');
    return card ? card.innerText.replace(/\s+/g, ' ') : null;
  }), [CAD.id, CAD2.id]);
  ok('M1_mapa_tarjetas', mapa[0] && mapa[1] && /🚨 Alerta/.test(mapa[0]) && /(⏳ sin ver · |👁 visto )\d\d:\d\d/.test(mapa[0]) && /🚨 Alerta/.test(mapa[1]),
    `tab Mapa: cada cadete tiene "🚨 Alerta" + estado de su última alerta · Manuel: "${mapa[0]}" · Fernando: "${mapa[1]}"`);
  const n3 = st.rpcs.length;
  const vis = await pb.evaluate((id) => { const b = Array.from(document.querySelectorAll('[data-fl-alerta="' + id + '"]')).find(x => x.offsetParent); if (b) b.click(); return b ? b.closest('#fleetCarousel') ? 'carrusel' : 'lista' : null; }, CAD.id); await pb.waitForTimeout(900);
  const cr3 = st.rpcs.slice(n3).find(r => r.name === 'driver_alert_create');
  const tabSigue = await pb.evaluate(() => document.getElementById('pane-flota').classList.contains('on'));
  ok('M2_mapa_manda', cr3 && cr3.body.p_driver_id === CAD.id && !cr3.body.p_order_id && tabSigue,
    cr3 ? `tocar 🚨 en la tarjeta de Manuel → driver_alert_create(Manuel, "${cr3.body.p_message}") y el Mapa sigue abierto` : 'no llamó a driver_alert_create');
  await pb.screenshot({ path: path.join(OUT, 'despacho-3-mapa-alerta.png') });
  await ctxB.close();
} catch (e) {
  ok('X_excepcion', false, String(e.message || e).replace(/[[0-9;]*m/g, '').slice(0, 1500));
} finally {
  await browser.close(); server.close();
}
const reales = st.writes.filter(w => !['gps_debug', 'device_checks', 'onboarding_events', 'delivery_locations', 'staff'].includes(w.table));
console.log(`escrituras interceptadas (ninguna llegó a Supabase): ${st.writes.map(w => w.kind + ' ' + w.table).join(', ') || '(ninguna)'} · RPCs: ${[...new Set(st.rpcs.map(r => r.name))].join(', ')}`);
console.log(`errores de página: ${pageErrors.length}${pageErrors.length ? ' → ' + pageErrors.join(' | ').slice(0, 400) : ''}`);
const pass = results.filter(r => r.pass).length;
console.log(`RESUMEN ${pass}/${results.length} OK · capturas en ${OUT}`);
fs.writeFileSync(path.join(OUT, 'resultado.json'), JSON.stringify({ builds: 'app v193 · despacho v193 · push-notify v3.1', resultados: results, errores_pagina: pageErrors, escrituras_no_alerta: reales.length }, null, 2));
process.exit(pass === results.length && pageErrors.length === 0 ? 0 : 1);
