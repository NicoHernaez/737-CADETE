// Harness «Estoy afuera» (v231 + Caja v47.48, mig 00173): app del cadete, despacho, Caja y seguimiento contra UNA base simulada.
// Todo Supabase interceptado: cero conexiones y cero escrituras reales.
// Uso: node test-harness-estoy-afuera.mjs <carpeta-capturas> <carpeta-de-Caja>
import fs from 'node:fs'; import http from 'node:http'; import path from 'node:path';
import { createRequire } from 'node:module'; import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium, devices } = require(['C:/Users/Nico/6to-sentido/node_modules/playwright', 'C:/Users/HIVE Contenidos/pw-tools/node_modules/playwright'].find(p => fs.existsSync(p)) || 'playwright');
const HERE = path.dirname(fileURLToPath(import.meta.url)), OUT = path.resolve(process.argv[2] || 'capturas-estoy-afuera'), CAJA = process.argv[3] && path.resolve(process.argv[3]);
fs.mkdirSync(OUT, { recursive: true });
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg' };
const servir = async (root) => { const s = http.createServer((q, r) => {
  let u = decodeURIComponent(q.url.split('?')[0]); if (u === '/') u = '/index.html'; if (/^\/s\//.test(u)) u = '/seguimiento.html';
  const p = path.join(root, u); if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(r); });
  await new Promise(r => s.listen(0, r)); return { s, url: 'http://localhost:' + s.address().port }; };
const A = await servir(HERE), C = CAJA && await servir(CAJA);
const BIZ = 'd162fbc2-7dfc-4afb-88d0-75c491876ca5', ago = m => new Date(Date.now() - m * 60000).toISOString();
const CAD = { id: '33333333-3333-4333-8333-333333333333', name: 'Manuel', phone: '2302111111', role: 'cadete', is_active: true, business_id: BIZ, trip_fee: 4000, session_epoch: 7, driver_status: 'online', vehicle_type: 'moto', license_plate: 'A123BCD' };
const ENC = { id: 'f013fdbd-0000-4000-8000-000000000000', name: 'Nico', phone: '2302515656', role: 'encargado', is_active: true, business_id: BIZ, business_name: '7Tres7' };
const ord = (n, x = {}) => ({ id: `bbbbbbb${n}-0000-4000-8000-00000000000${n}`, order_number: 11479 + n, status: 'delivering', delivery_type: 'delivery', business_id: BIZ, driver_id: CAD.id, assigned_to: 'Manuel', delivery_order: n, created_at: ago(40), confirmed_at: ago(35), delivering_at: ago(12), updated_at: ago(12), delivered_at: null,
  delivery_lat: -35.6605, delivery_lng: -63.7500, delivery_zone_id: 'z', delivery_address: 'Calle 20 N° 500', items: [{ name: 'Empanada', price: 1800, quantity: 6 }], subtotal: 28200, delivery_fee: 4000, total: 32200, payment_method: 'cash', payment_status: 'pending', customer_notes: 'Nombre: Laura | Tel: 2302444444', customers: { name: 'Laura', phone: '2302444444' }, ...x });
const ORDERS = [ord(1), ord(2, { delivery_address: 'Calle 9 N° 1200', delivery_lat: -35.6700, customer_notes: 'Nombre: <img src=x onerror=window.__xss=1>', customers: { name: 'x', phone: '2302555555' } }), ord(3, { delivery_address: 'Calle 15 N° 870', delivery_lat: -35.6800, customer_notes: 'Nombre: Rita', customers: null })];
const CLI = ['Laura', '<img src=x onerror=window.__xss=1>', 'Rita'], TEL = ['2302444444', '2302555555', null];
const FIX = { orders: ORDERS, staff: [CAD, ENC], delivery_zones: [], business_config: [{ id: BIZ, slug: '7tres7', business_name: '7Tres7', intake_acceptance_mode: 'direct', panel_enabled: true, delivery_base_fee: 4000, operator_type: 'restaurant_with_fleet' }] };
const db = { activo: false, llegadas: [], cortada: false, rechazo: null, rpcs: [], marcarFalla: false };
const estado = sid => ({ ok: true, ahora: new Date().toISOString(), activo: db.activo && !!sid, llegadas: db.llegadas.filter(a => ORDERS.find(o => o.id === a.order_id).status === 'delivering') });
const PUB = () => { const o = ORDERS[0], a = db.llegadas.find(x => x.order_id === o.id); return { ok: true, comercio: '7Tres7', cadete: 'Manuel', pedido: { numero: o.order_number, etapa: o.status === 'delivered' ? 'entregado' : 'en_camino', tipo: 'delivery', en_camino_at: ago(12), entregado_at: o.delivered_at, en_puerta_at: a && o.status === 'delivering' ? a.arrived_at : null }, eta: { min: 3, max: 6 }, ubicacion: null, invitar: null }; };
function rpc(name, b) {
  db.rpcs.push({ name, b });
  if (name === 'estoy_afuera_estado') return estado(b.p_staff_id);
  if (name === 'cadete_llego') {
    if (db.rechazo) return { _err: db.rechazo };
    let a = db.llegadas.find(x => x.order_id === b.p_order_id);
    if (!a) { const i = ORDERS.findIndex(o => o.id === b.p_order_id); a = { id: 'aaaaaaa' + i + '-0000-4000-8000-000000000000', order_id: b.p_order_id, driver_id: CAD.id, numero: ORDERS[i].order_number, direccion: ORDERS[i].delivery_address, cadete: 'Manuel', cliente: CLI[i], telefono: TEL[i], arrived_at: b.p_at, avisado_at: null, avisado_desde: null }; db.llegadas.push(a); }
    return { ok: true, id: a.id, arrived_at: a.arrived_at, avisado_at: a.avisado_at };
  }
  if (name === 'llegada_avisada') { if (db.marcarFalla) return { _err: 'base caída' }; const a = db.llegadas.find(x => x.id === b.p_arrival_id), primero = !a.avisado_at; if (primero) { a.avisado_at = new Date().toISOString(); a.avisado_desde = b.p_desde; } return { ok: true, primero, avisado_at: a.avisado_at, avisado_desde: a.avisado_desde }; }
  if (name === 'seguimiento_publico') return PUB();
  if (name === 'sesion_actual') return { ok: true, mecanismo: 'membresia', business_id: BIZ };
  if (name === 'health_table_exists') return true;
  return null;
}
const results = [], errs = []; const ok = (k, c, d = '') => { results.push(!!c); console.log(`${c ? 'OK   ' : 'FALLA'} ${k} ${c ? '' : d}`); };
const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const EMAIL = CAJA && (fs.readFileSync(path.join(CAJA, 'index.html'), 'utf8').match(/AUTHORIZED_EMAILS = \[([^\]]+)\]/) || [])[1].split(',')[0].trim().replace(/['"]/g, '');
async function pagina(opts, ls, url, nombre) {
  const ctx = await browser.newContext({ locale: 'es-AR', timezoneId: 'America/Argentina/Buenos_Aires', serviceWorkers: 'block', ...opts }), p = await ctx.newPage();
  p.on('pageerror', e => errs.push(nombre + ': ' + e.message)); p._dialogos = []; p.on('dialog', d => { p._dialogos.push(d.message()); p._aceptar === false ? d.dismiss() : d.accept(); });
  await p.routeWebSocket(/\/realtime\/v1\/websocket/, () => {});
  await p.route(/supabase\.co|maps\.googleapis|openstreetmap|cartocdn|mt[01]\.google/, async r => {
    const q = r.request(), u = new URL(q.url()), json = (b, s = 200) => r.fulfill({ status: s, contentType: 'application/json', headers: H, body: JSON.stringify(b) });
    if (!/supabase\.co/.test(u.hostname)) return r.abort();
    if (p._sinRed) return r.abort('internetdisconnected');
    if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: H });
    if (u.pathname.endsWith('/auth/v1/user')) return json({ id: 'u-fake', email: EMAIL, aud: 'authenticated', role: 'authenticated' });
    if (/^\/(functions|auth|realtime)\//.test(u.pathname)) return r.abort();
    const f = (u.pathname.match(/\/rpc\/([a-z_0-9]+)/) || [])[1];
    if (f) { const x = rpc(f, q.postDataJSON() || {}); return x && x._err ? json({ code: 'P0001', message: x._err }, 400) : json(x); }
    const t = (u.pathname.match(/\/rest\/v1\/([a-z_0-9]+)/) || [])[1]; let rows = FIX[t] || [];
    for (const k of ['id', 'status', 'role', 'delivery_type', 'slug']) { const v = u.searchParams.get(k); if (v && v.startsWith('eq.')) rows = rows.filter(x => String(x[k]) === v.slice(3)); }
    if (q.method() !== 'GET') return json([], 201);
    return json(/pgrst\.object/.test(q.headers().accept || '') ? rows[0] ?? null : rows);
  });
  await p.addInitScript(l => { for (const k in l) localStorage.setItem(k, l[k]); window.__wa = []; window.open = u => { window.__wa.push(String(u)); return { closed: false, focus() {}, location: {} }; }; window.__vib = 0; Object.defineProperty(navigator, 'vibrate', { value: () => { window.__vib++; return true; }, configurable: true }); }, ls);
  await p.goto(url, { waitUntil: 'domcontentloaded' }); return p;
}
const browser = await chromium.launch();
try {
  const gps = (p, lat) => p.evaluate(l => state.geofence._onPosition({ coords: { latitude: l, longitude: -63.75, accuracy: 8, speed: 0, heading: 0 }, timestamp: Date.now() }), lat);
  const ses = { '737cadete_session_v1': JSON.stringify({ id: CAD.id, name: CAD.name, phone: CAD.phone, role: 'cadete', business_id: BIZ, epoch: 7 }), 'cadete-push-dismissed': String(Date.now()) };
  const app = await pagina(devices['iPhone 13'], ses, A.url + '/index.html', 'app');
  await app.waitForFunction(() => typeof state !== 'undefined' && state.geofence && document.querySelectorAll('[data-order-id]').length === 3 && _afuera.leidoAt, null, { timeout: 30000 });
  const card = (n, s = '') => app.locator(`[data-order-id="${ORDERS[n].id}"] ${s}`);
  ok('1 apagado: sin botón y con 💬 como siempre', await app.locator('[data-act="afuera"]').count() === 0 && await card(0, '[data-wa-cliente]').isVisible());
  db.activo = true; await app.evaluate(() => loadAfuera(true)); await app.waitForTimeout(300);
  ok('2 encendido: botón en los 3 y sin 💬', await app.locator('[data-act="afuera"]').count() === 3 && !(await card(0, '[data-wa-cliente]').isVisible()) && await card(0, 'a[href^="tel:"]').isVisible());
  await app.addStyleTag({ content: '#gps-wizard-modal,#pwa-ios-banner,#pwa-install-banner,[id^=pwa-]{display:none!important}' });
  await card(0).first().scrollIntoViewIfNeeded().catch(() => {});
  await gps(app, -35.6660); app._aceptar = false; await card(0, '[data-act="afuera"]').click();
  ok('3 lejos: pregunta antes y no avisa si dice que no', /Estás a 6\d\d m|Estás a 610 m/.test(app._dialogos[0] || '') && db.llegadas.length === 0, app._dialogos[0]);
  const v0 = await app.evaluate(() => window.__vib); await gps(app, -35.6606); await app.waitForTimeout(200);
  ok('4 a 50 m: se enciende y vibra, pero no avisa solo', /rgb\(250, 204, 21\)/.test(await card(0, '[data-act="afuera"]').evaluate(e => getComputedStyle(e).backgroundColor)) && await app.evaluate(() => window.__vib) > v0 && db.llegadas.length === 0);
  await app.locator(`[data-order-id="${ORDERS[0].id}"]`).screenshot({ path: path.join(OUT, '1-cadete-boton.png') });

  const desp = await pagina({ viewport: { width: 1180, height: 800 } }, { despacho_session_v0: JSON.stringify({ ...ENC, sesion_token: 'fake' }) }, A.url + '/despacho.html', 'despacho');
  await desp.waitForFunction(() => window.AFUERA && AFUERA.timer, null, { timeout: 30000 });
  ok('5 despacho sin llegadas: nada', (await desp.innerHTML('#afuera-box')) === '');
  let caja = null;
  if (CAJA) {
    const tok = { access_token: 'x.' + Buffer.from(JSON.stringify({ sub: 'u-fake', email: EMAIL, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 86400 })).toString('base64url') + '.y', refresh_token: 'r', token_type: 'bearer', expires_in: 86400, expires_at: Math.floor(Date.now() / 1000) + 86400, user: { id: 'u-fake', email: EMAIL, aud: 'authenticated', role: 'authenticated' } };
    caja = await pagina({ viewport: { width: 1440, height: 900 } }, { 'sb-yfdustfjfmifvgybwinr-auth-token': JSON.stringify(tok) }, C.url + '/index.html', 'caja');
    await caja.waitForFunction(() => window.AFUERA && AFUERA.timer, null, { timeout: 30000 });
  }
  const cli = await pagina(devices['Pixel 7'], {}, A.url + '/s/s1.x.y', 'seguimiento');
  await cli.waitForSelector('#vista-pedido:not(.hidden)'); ok('6 cliente: todavía no', !(await cli.isVisible('#puerta'))); await cli.tap('#estado');

  await card(0, '[data-act="afuera"]').dblclick(); await app.waitForTimeout(500);
  const ll = db.rpcs.filter(x => x.name === 'cadete_llego');
  ok('7 un toque avisa una sola vez, con lugar y hora', ll.length === 1 && ll[0].b.p_lat === -35.6606 && ll[0].b.p_epoch === 7 && !!ll[0].b.p_at, JSON.stringify(ll));
  ok('8 el cadete ve que avisó', /Avisaste que estás afuera/.test(await card(0).first().innerText()));
  await desp.evaluate(() => loadAfuera()); await desp.waitForTimeout(200);
  ok('9 despacho: franja con cliente, número y dirección', /Manuel está afuera: Laura, #11480/.test(await desp.innerText('#afuera-box')) && /Calle 20/.test(await desp.innerText('#afuera-box')), await desp.innerText('#afuera-box'));
  await desp.screenshot({ path: path.join(OUT, '2-despacho.png') });
  const TXT = 'Hola Laura! Manuel ya está en la puerta con tu pedido #11480.';
  const manda = async (pg) => { const u = await pg.evaluate(() => window.__wa); return u.map(x => new URL(x, 'http://x')).map(x => [x.searchParams.get('phone'), x.searchParams.get('text')]); };
  const primero = caja || desp;
  if (caja) { await caja.evaluate(() => loadAfuera()); await caja.waitForTimeout(200); ok('10 Caja: la misma franja', /Manuel está afuera: Laura, #11480/.test(await caja.innerText('#afuera-box'))); await caja.screenshot({ path: path.join(OUT, '3-caja.png') }); }
  await primero.click('#afuera-box button'); await primero.waitForTimeout(400);
  let w = await manda(primero); ok('11 abre el WhatsApp del negocio con el texto listo', w.length === 1 && w[0][0] === '5492302444444' && w[0][1] === TXT, JSON.stringify(w));
  ok('12 queda como avisado', /Laura \(#11480\) avisado a las/.test(await primero.innerText('#afuera-box')));
  if (caja) { await desp.click('#afuera-box button'); await desp.waitForTimeout(400); ok('13 la otra pantalla no lo manda dos veces', (await manda(desp)).length === 0 && /desde Caja/.test(await desp.innerText('#afuera-box'))); await caja.screenshot({ path: path.join(OUT, '4-caja-avisado.png') }); }
  await app.evaluate(() => loadAfuera(true)); await app.waitForTimeout(200); ok('14 el cadete ve que el local ya escribió', /el local ya le escribió/.test(await card(0).first().innerText()));
  await app.locator(`[data-order-id="${ORDERS[0].id}"]`).screenshot({ path: path.join(OUT, '5-cadete-avisado.png') });
  await cli.waitForSelector('#puerta:not(.hidden)', { timeout: 12000 });
  ok('15 cliente: «en la puerta» solo, en menos de 12 s, y vibra', /Manuel te está esperando afuera/.test(await cli.innerText('#detalle')) && !(await cli.isVisible('#eta')) && await cli.evaluate(() => window.__vib) === 1);
  await cli.screenshot({ path: path.join(OUT, '6-cliente.png') });

  app._aceptar = true; app._sinRed = true; await card(1, '[data-act="afuera"]').click(); await app.waitForTimeout(500);
  ok('16 sin señal: lo dice y queda en cola', /Sin señal/.test(await card(1).first().innerText()) && db.llegadas.length === 1);
  app._sinRed = false; await app.evaluate(() => loadAfuera(true)); await app.waitForTimeout(400);
  ok('17 vuelve la red: sale solo', db.llegadas.length === 2 && /Avisaste/.test(await card(1).first().innerText()));
  db.rechazo = 'El pedido #11482 ya no está en camino'; await card(2, '[data-act="afuera"]').click(); await app.waitForTimeout(400);
  ok('18 si la base rechaza, se ve el motivo y el botón vuelve', /ya no está en camino/.test(await app.innerText('.toast')) && await card(2, '[data-act="afuera"]').isEnabled()); db.rechazo = null;
  await card(2, '[data-act="afuera"]').click(); await app.waitForTimeout(400);
  await primero.evaluate(() => loadAfuera()); await primero.waitForTimeout(200);
  const t = await primero.innerText('#afuera-box'); ok('19 varios a la vez; sin teléfono lo dice; nombre raro no se ejecuta', /sin teléfono cargado/.test(t) && /Ya le avisé/.test(t) && /<img/.test(t) && !(await primero.evaluate(() => window.__xss)), t);
  db.marcarFalla = true; await primero.locator('#afuera-box [role=alert] button').first().click(); await primero.waitForTimeout(400);
  ok('20 si no se puede marcar, igual abre WhatsApp y avisa', (await manda(primero)).length === 2 && /No quedó marcado/.test(await primero.innerText('body'))); db.marcarFalla = false;
  Object.assign(ORDERS[0], { status: 'delivered', delivered_at: new Date().toISOString() }); await primero.evaluate(() => loadAfuera()); await primero.waitForTimeout(200);
  ok('21 entregado: se va del local', !/11480/.test(await primero.innerText('#afuera-box')));
  await cli.waitForFunction(() => document.getElementById('estado').textContent === 'Entregado' && document.getElementById('puerta').classList.contains('hidden'), null, { timeout: 13000 }); ok('22 entregado: el cliente ve «Entregado»', await cli.isVisible('#estado'));
  if (caja) { const m = await caja.evaluate(async ([o, cad]) => { allOrders = [o]; staffCache = [cad]; window.__wa = []; await notifyCustomerWhatsApp(o.id, 'delivering', 12, 'Manuel'); return new URL(_waWin.location.href || window.__wa[0], 'http://x').searchParams.get('text'); }, [ORDERS[1], CAD]); ok('23 «en camino» dice vehículo y patente', /Lo lleva \*Manuel\* en moto \(patente A123BCD\)\./.test(m), m); }
  ok('24 sin errores de pantalla', errs.length === 0, errs.join(' | '));
} catch (e) { ok('corrida', false, e.message); } finally { await browser.close(); A.s.close(); C && C.s.close(); }
console.log(`${results.filter(Boolean).length}/${results.length}`); process.exit(results.every(Boolean) ? 0 : 1);
