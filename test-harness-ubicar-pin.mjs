// Harness despacho v230: «Ubicar PIN» se exige también en ENTREGADOS y en la Rendición (turno en vivo, cerrado, cualquier filtro).
// supabase-js real con REST stubeado: cero conexiones a Supabase, cero escrituras reales.
// Uso: node test-harness-ubicar-pin.mjs <carpeta-capturas>
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require((['C:/Users/Nico/6to-sentido/node_modules/playwright', 'C:/Users/HIVE Contenidos/pw-tools/node_modules/playwright'].find(p => require('node:fs').existsSync(p)) || 'playwright'));

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE);
const OUT = path.resolve(process.argv[2] || path.join(HERE, 'capturas-ubicar-pin'));
fs.mkdirSync(OUT, { recursive: true });
const BIZ = 'd162fbc2-7dfc-4afb-88d0-75c491876ca5';
const PORT = 8774;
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

const uid = (p, n) => `${p}${String(n).padStart(7, '0')}-0000-4000-8000-000000000000`;
const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
const MANUEL = { id: uid('c', 1), name: 'Manuel', phone: '2302111111', role: 'cadete', is_active: true, business_id: BIZ, trip_fee: 4000 };
const ENC = { id: 'f013fdbd-0000-4000-8000-000000000000', name: 'Nico', phone: '2302515656', role: 'encargado', business_id: BIZ, business_name: '7Tres7' };
const ring = (n, name, surcharge, radius) => ({ id: uid('a', n), name, surcharge, business_id: BIZ, is_active: true, sort_order: n, color: '#22c55e', polygon: { type: 'circle', center: [-35.6605, -63.7542], radius } });
const ZONAS = [ring(1, 'Zona 1 (sin agregado)', 0, 1500), ring(2, 'Zona 2', 500, 4000)];
const ord = (n, extra = {}) => ({ id: uid('b', n), order_number: 9000 + n, status: 'delivered', delivery_type: 'delivery', business_id: BIZ, delivery_address: 'Calle ' + n + ' 100', total: 10000, payment_method: 'cash', payment_details: null, driver_id: MANUEL.id, created_at: ago(9), delivered_at: ago(4), delivering_at: ago(8), scheduled_for: null, accepted_at: null, accepted_eta_minutes: null, customers: { name: 'Cliente ' + n }, delivery_lat: -35.661, delivery_lng: -63.751, delivery_zone_id: ZONAS[0].id, delivery_zones: { name: 'Zona 1' }, items: [], ...extra });
const SIN = { delivery_lat: null, delivery_lng: null, delivery_zone_id: null, delivery_zones: null };
const ORDERS = [ord(1), ord(2, { ...SIN, delivery_address: '24 bis 791' }), ord(3, { ...SIN, status: 'delivering', delivered_at: null, delivery_address: '1 Num 1571' }),
  ord(4, { ...SIN, created_at: '2026-12-10T23:00:00Z', delivered_at: '2026-12-10T23:30:00Z' })];
const opDay = new Date(Date.now() - 9 * 3600000).toISOString().slice(0, 10);
const CIERRE = { id: uid('d', 1), driver_id: MANUEL.id, business_id: BIZ, date: opDay, shift: null, total_deliveries: 2, cash_collected: 20000, transfer_collected: 0, mp_collected: 0, other_collected: 0, base_pay: 8000, zone_bonuses: 0, balance: 12000, plus_total: 0, order_ids: [ORDERS[0].id, ORDERS[1].id], envios_bonificados: 0, envio_bonificado_total: 0 };
const FIX = { staff: [MANUEL, ENC], orders: ORDERS, delivery_routes: [], delivery_locations: [], driver_alerts: [], delivery_zones: ZONAS, place_aliases: [], delivery_events: [],
  business_config: [{ id: BIZ, slug: '7tres7', business_name: '7Tres7', intake_acceptance_mode: 'direct', delivery_base_fee: 4000, operator_type: 'restaurant_with_fleet' }],
  daily_roster: [], roster_template: [], delivery_settlements: [CIERRE], merchant_integrations: [], device_checks: [], gps_debug: [] };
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
    st.writes.push({ m, table, body: req.postDataJSON() });
    if (m === 'PATCH' && table === 'orders') { const id = u.searchParams.get('id').slice(3), o = ORDERS.find(x => x.id === id); Object.assign(o, req.postDataJSON()); const z = ZONAS.find(x => x.id === o.delivery_zone_id); o.delivery_zones = z ? { name: z.name } : null; return json(rt, [{ delivery_zone_id: o.delivery_zone_id }]); }
    return json(rt, [], 201);
  });
}
const results = [];
const ok = (k, pass, det = '') => { results.push(!!pass); console.log(`${pass ? 'OK  ' : 'FALLA'} ${k} ${det}`); };
const errs = [];
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ viewport: { width: 1180, height: 900 }, locale: 'es-AR', timezoneId: 'America/Argentina/Buenos_Aires', serviceWorkers: 'block' });
  const pg = await ctx.newPage();
  pg.on('pageerror', e => { errs.push(e.message); });
  await routeAll(pg);
  await pg.addInitScript(({ ENC }) => localStorage.setItem('despacho_session_v0', JSON.stringify({ ...ENC, sesion_token: 'fake-sesion' })), { ENC });
  await pg.goto(`http://localhost:${PORT}/despacho.html`, { waitUntil: 'domcontentloaded' });
  await pg.waitForFunction(() => window.SESSION && Object.keys(ORDERS_BY_ID).length >= 3, null, { timeout: 30000 });
  const tab = await pg.evaluate(() => Array.from(document.querySelectorAll('[id^=tabbtn-]')).find(b => /Pedidos|Env/.test(b.innerText)).id);
  await pg.click('#' + tab); await pg.waitForTimeout(500);
  const btn = (box, n) => pg.locator(`${box} [data-ubicar-pin="${uid('b', n)}"]`);
  ok('1 entregado sin pin lo sigue pidiendo', await btn('#ordersList', 2).count() === 1 && /Ubicar PIN/.test(await btn('#ordersList', 2).innerText()));
  ok('2 en curso sin pin lo pide', await btn('#ordersList', 3).count() === 1);
  ok('3 entregado con zona no lo pide', await btn('#ordersList', 1).count() === 0);
  await pg.screenshot({ path: path.join(OUT, '1-pedidos.png') });
  await pg.click('#tabbtn-pozo'); await pg.waitForSelector('#pozoLive [data-sin-pin]');
  ok('4 rendición con «Todos»', await pg.getAttribute('#pozoLive [data-sin-pin]', 'data-sin-pin') === '1');
  await pg.click(`[data-pozo-row="${CIERRE.id}"]`); await pg.waitForTimeout(500);
  ok('5 turno cerrado: en la lista del cierre', await btn('#pozoByCadete', 2).count() === 1 && await btn('#pozoByCadete', 1).count() === 0);
  await pg.screenshot({ path: path.join(OUT, '2-rendicion.png'), fullPage: true });
  await pg.click(`[data-pozo-cad="${MANUEL.id}"]`); await pg.waitForTimeout(600);
  ok('6 con Manuel elegido, listado una sola vez', await btn('#pozoLive', 2).count() === 1);
  await pg.selectOption('#pozoPeriod', '30'); await pg.waitForTimeout(700);
  ok('7 los viejos (antes 14-dic) no reaparecen', await btn('#pozoLive', 4).count() === 0 && await btn('#pozoLive', 2).count() === 1);
  await pg.selectOption('#pozoPeriod', 'hoy'); await pg.waitForTimeout(600);
  await btn('#pozoLive', 2).click(); await pg.waitForSelector('#rsv-map.leaflet-container');
  ok('8 abre el mapa de siempre', /Corregir direcci/.test(await pg.innerText('body')));
  await pg.evaluate(() => { RSV.manual = true; _rsvSetPoint(-35.6605, -63.7300, false, null); }); await pg.waitForTimeout(400);
  await pg.screenshot({ path: path.join(OUT, '3-mapa.png') });
  await pg.click('#rsv-ok'); await pg.waitForTimeout(1500);
  const w = st.writes.find(x => x.table === 'orders');
  ok('9 guarda pin y zona', w && w.body.delivery_zone_id === ZONAS[1].id && w.body.delivery_geocode_source === 'manual_pin', JSON.stringify(w && w.body));
  ok('10 el cartel desaparece de la rendición', await pg.locator('#pozoLive [data-sin-pin]').count() === 0);
  await pg.click('#' + tab); await pg.waitForTimeout(400);
  ok('11 y del pedido', await btn('#ordersList', 2).count() === 0);
  ok('12 sin errores de pantalla', errs.length === 0, errs.join(' | '));
} catch (e) { ok('corrida', false, e.message); } finally { await browser.close(); server.close(); }
console.log(`${results.filter(Boolean).length}/${results.length}`);
process.exit(results.every(Boolean) ? 0 : 1);
