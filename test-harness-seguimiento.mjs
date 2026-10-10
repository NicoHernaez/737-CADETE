// test-harness-seguimiento.mjs — página pública de seguimiento + invitación + atribución en el onboarding.
// Uso: node test-harness-seguimiento.mjs [carpeta-capturas]
// Playwright: PW_PATH, o la ruta de la PC de casa en Windows, o `playwright` global (NODE_PATH=$(npm root -g)).
// Todo con la REST de Supabase INTERCEPTADA: ninguna llamada llega a la base real.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium, devices } = require(process.env.PW_PATH || (process.platform === 'win32' ? (['C:/Users/Nico/6to-sentido/node_modules/playwright', 'C:/Users/HIVE Contenidos/pw-tools/node_modules/playwright'].find(p => require('node:fs').existsSync(p)) || 'playwright') : 'playwright'));
const HERE = path.dirname(fileURLToPath(import.meta.url));   // decodifica %20 (la PC del local tiene "HIVE Contenidos")
const OUT = process.argv[2] || path.join(HERE, 'capturas-seguimiento');
fs.mkdirSync(OUT, { recursive: true });

const TOKEN = 's1.EREREQAAAAAAAAAAAAAAAQ.Q3XYKkBZzkN4pOmqujkd4jx_wAvjdnBgTRi_r9SycjQ';
const results = [];
const ok = (name, cond, detail) => { results.push(!!cond); console.log(`${cond ? 'OK  ' : 'FALLA'} ${name} — ${detail}`); };

// servidor estático que emula el rewrite de Vercel: /s/<token> sirve seguimiento.html con la URL intacta
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.png': 'image/png', '.json': 'application/json', '.css': 'text/css' };
const srv = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (/^\/s\/[^/]+\/?$/.test(p)) p = '/seguimiento';
  let f = path.join(HERE, p);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f += '.html';
  if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': mime[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
}).listen(0);
const BASE = `http://localhost:${srv.address().port}`;

const now = Date.now(), iso = (m) => new Date(now - m * 60000).toISOString();
const EN_CAMINO = { ok: true, comercio: 'Tienda <img src=x onerror="window.__xss=1">', cadete: 'Manuel',
  pedido: { numero: 8156, etapa: 'en_camino', tipo: 'delivery', confirmado_at: iso(30), en_camino_at: iso(5), entregado_at: null },
  ubicacion: { lat: -35.66123, lng: -63.75123, at: iso(1) }, vence_at: iso(-2880),
  invitar: { promesa: 'Probalo 60 días gratis, sin tarjeta.', ref: 'tienda-a' }, bloque_comercio: false };

async function abrir(ctx, url, respuesta, extra = {}, tilesReales = false) {
  const page = await ctx.newPage();
  const calls = [], errors = [], tileReferers = [], tileUrls = [];
  page.on('pageerror', e => errors.push(String(e.message)));
  await page.route(/supabase\.co/, async (route) => {
    const req = route.request(), u = new URL(req.url());
    const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'content-type': 'application/json' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...H, 'access-control-allow-methods': '*' } });
    const fn = (u.pathname.match(/\/rpc\/([a-z_]+)/) || u.pathname.match(/\/functions\/v1\/([a-z-]+)/) || [])[1];
    let body = null; try { body = JSON.parse(req.postData() || 'null'); } catch (_) {}
    calls.push({ fn, body, path: u.pathname });
    if (fn === 'seguimiento_publico') return route.fulfill({ status: 200, headers: H, body: JSON.stringify(typeof respuesta === 'function' ? respuesta(calls) : respuesta) });
    if (fn === 'seguimiento_evento') return route.fulfill({ status: 200, headers: H, body: '{"ok":true}' });
    if (fn === 'routes-eta' && extra[fn] === 'caida') return route.fulfill({ status: 500, headers: H, body: '{}' });
    return route.fulfill({ status: 200, headers: H, body: extra[fn] ? JSON.stringify(extra[fn]) : '[]' });
  });
  await page.route(/mt1\.google\.com|unpkg\.com\/leaflet@1\.9\.4\/dist\/leaflet\.(js|css)$/, async (route) => {
    const u = route.request().url();
    if (/mt1\.google/.test(u)) { tileUrls.push(u); tileReferers.push(route.request().headers()['referer'] || ''); if (tilesReales) return route.continue(); return route.fulfill({ status: 200, contentType: 'image/png', body: Buffer.alloc(0) }); }
    return route.continue();
  });
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForTimeout(900);
  return { page, calls, errors, tileReferers, tileUrls };
}

const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices['Pixel 7'] });

// S1 — en camino, token por la RUTA (como lo ve el navegador detrás del rewrite)
{
  const { page, calls, errors, tileReferers } = await abrir(ctx, `${BASE}/s/${TOKEN}`, EN_CAMINO);
  const txt = await page.evaluate(() => document.body.innerText);
  const pub = calls.find(c => c.fn === 'seguimiento_publico');
  ok('S1_token_desde_la_ruta', pub && pub.body.p_token === TOKEN, `p_token=${pub && pub.body.p_token.slice(0, 12)}…`);
  ok('S1_estado_y_cadete', /Va en camino/.test(txt) && /Lo lleva Manuel/.test(txt) && /Pedido #8156/.test(txt), txt.split('\n').slice(0, 6).join(' | '));
  const mapa = await page.evaluate(() => getComputedStyle(document.getElementById('mapa-box')).display);
  ok('S1_mapa_con_ruta_activa', mapa === 'block', `mapa display=${mapa}`);
  const xss = await page.evaluate(() => ({ flag: !!window.__xss, imgs: document.querySelectorAll('header img').length }));
  ok('S1_xss_como_texto', !xss.flag && xss.imgs === 1 && /onerror/.test(txt), `__xss=${xss.flag} · <img> en header=${xss.imgs}`);
  ok('S1_sin_telefonos_en_pantalla', !/\b\d{8,}\b/.test(txt), 'sin secuencias de 8+ dígitos');
  ok('S1_referer_no_viaja_a_tiles', tileReferers.length > 0 && tileReferers.every(r => !r), `${tileReferers.length} tiles, referer vacío=${tileReferers.every(r => !r)}`);
  const vistas = calls.filter(c => c.fn === 'seguimiento_evento' && c.body.p_evento === 'vista');
  ok('S1_vista_registrada', vistas.length === 1 && vistas[0].body.p_bloque === 'pagina', `vistas=${vistas.length}`);
  const btns = await page.evaluate(() => ['btn-comercio-probar', 'btn-comercio-compartir', 'btn-cadete-compartir'].map(id => {
    const e = document.getElementById(id), r = e.getBoundingClientRect(); return { id, href: e.getAttribute('href'), txt: e.textContent.trim(), vis: r.width > 0 && r.height >= 44 }; }));
  ok('S1_botones_visibles', btns.every(b => b.vis) && btns.map(b => b.txt).join('|') === 'Probarlo yo|Pasárselo a alguien|Pasale el link por WhatsApp', btns.map(b => `${b.txt}${b.vis ? '' : ' (OCULTO)'}`).join(' · '));
  const probar = new URL(btns[0].href).searchParams;
  const colores = await page.evaluate(() => ['btn-comercio-probar', 'btn-comercio-compartir', 'btn-cadete-compartir'].map(id => getComputedStyle(document.getElementById(id)).backgroundColor));
  const rgb = (c) => (c.match(/\d+/g) || []).slice(0, 3).map(Number), esRojo = ([r, g, b]) => r > 150 && g < 90 && b < 90, esVerde = ([r, g, b]) => g > 120 && r < 60 && b < 100;
  ok('S1_probar_neutro_whatsapp_verde', !esRojo(rgb(colores[0])) && !esVerde(rgb(colores[0])) && esVerde(rgb(colores[1])) && esVerde(rgb(colores[2])), colores.join(' · '));
  ok('S1_probarlo_yo_al_onboarding_negocio', probar.get('quiero') === 'negocio' && probar.get('ref') === 'tienda-a' && probar.get('seg') === TOKEN && !probar.get('via'), btns[0].href.slice(0, 80) + '…');
  const waTxt = (h) => decodeURIComponent(new URL(h).searchParams.get('text') || '');
  const linkDe = (t) => new URL((t.match(/https?:\/\/\S+/) || [''])[0]).searchParams;
  const wc = waTxt(btns[1].href), wk = waTxt(btns[2].href);
  ok('S1_pasarselo_por_whatsapp', /^https:\/\/wa\.me\/\?text=/.test(btns[1].href) && linkDe(wc).get('quiero') === 'negocio' && linkDe(wc).get('ref') === 'tienda-a' && linkDe(wc).get('seg') === TOKEN && linkDe(wc).get('via') === 'compartido', JSON.stringify(wc.slice(0, 110)) + '…');
  ok('S1_cadete_por_whatsapp_soy_cadete', /^https:\/\/wa\.me\/\?text=/.test(btns[2].href) && linkDe(wk).get('quiero') === 'cadete' && linkDe(wk).get('ref') === 'tienda-a' && linkDe(wk).get('seg') === TOKEN && linkDe(wk).get('via') === 'compartido', JSON.stringify(wk.slice(0, 110)) + '…');
  ok('S1_promesa_configurable', /Probalo 60 días gratis, sin tarjeta\./.test(txt) && !/Probá Cadete OK\./.test(txt), 'promesa sola, sin repetir el verbo');
  ok('S1_bloque_comercio_apagado', !/agregar|olvidaste/i.test(txt), 'sin bloque de venta');
  ok('S1_horas_24h', !/a\.\s?m\.|p\.\s?m\.|AM|PM/.test(txt) && /salió \d{2}:\d{2}/.test(txt), (txt.match(/salió [^\n]*/) || [''])[0]);
  await page.screenshot({ path: path.join(OUT, 'seguimiento-en-camino-390.png'), fullPage: true });
  // clics: cada botón se mide por separado (los de WhatsApp abren pestaña nueva; el de probar navega)
  await page.context().route(/wa\.me/, r => r.fulfill({ status: 200, contentType: 'text/html', body: 'wa' }));
  for (const id of ['btn-comercio-compartir', 'btn-cadete-compartir']) { await page.click('#' + id); await page.waitForTimeout(400); }
  await page.click('#btn-comercio-probar');
  await page.waitForTimeout(700);
  const clics = calls.filter(c => c.fn === 'seguimiento_evento' && c.body.p_evento === 'clic').map(c => c.body.p_bloque + ':' + c.body.p_boton);
  ok('S1_clic_por_boton', ['comercio:compartir', 'cadete:compartir', 'comercio:probar'].every(k => clics.includes(k)) && clics.length === 3, clics.join(' · '));
  ok('S1_sin_errores_js', errors.length === 0, errors.join(' | ') || '0');
  await page.close();
}

// S1b — mapa con tiles REALES de Google (el gris de la captura anterior era el stub del arnés)
{
  const { page, errors, tileUrls } = await abrir(ctx, `${BASE}/s/${TOKEN}`, EN_CAMINO, {}, true);
  await page.waitForFunction(() => Array.from(document.querySelectorAll('#mapa img.leaflet-tile')).filter(i => i.complete && i.naturalWidth > 0).length >= 4, null, { timeout: 15000 }).catch(() => {});
  const tiles = await page.evaluate(() => Array.from(document.querySelectorAll('#mapa img.leaflet-tile')).filter(i => i.complete && i.naturalWidth > 0).length);
  ok('S1b_tiles_reales_cargan', tiles >= 4, `${tiles} tiles con imagen (no-referrer activo)`);
  const conEstilo = tileUrls.filter(u => /[&?]apistyle=([^&]*)/.test(u) && decodeURIComponent(u.match(/[&?]apistyle=([^&]*)/)[1]).includes('s.t:2|p.v:off'))   // los tiles de Google no llevan '?';
  ok('S1b_tiles_sin_poi', tileUrls.length > 0 && conEstilo.length === tileUrls.length, `${conEstilo.length}/${tileUrls.length} tiles con estilo sin POI ni transporte`);
  await page.screenshot({ path: path.join(OUT, 'seguimiento-tiles-reales-390.png'), fullPage: true });
  ok('S1b_sin_errores_js', errors.length === 0, errors.join(' | ') || '0');
  await page.close();
}

// M1–M4 — mapa con el estilo del tab MAPA (9-oct): pin 🏠 en destino + ruta cadete → destino (routes-eta, como el MAPA)
function codificar(pts) {   // encoder del polyline de Google (para simular la respuesta de routes-eta)
  let out = '', pl = 0, pg = 0;
  const enc = (v) => { v = v < 0 ? ~(v << 1) : (v << 1); let r = ''; while (v >= 0x20) { r += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5; } return r + String.fromCharCode(v + 63); };
  for (const [la, ln] of pts) { const a = Math.round(la * 1e5), b = Math.round(ln * 1e5); out += enc(a - pl) + enc(b - pg); pl = a; pg = b; }
  return out;
}
const DESTINO = { lat: -35.65020, lng: -63.75456 };
const RUTA_CALLES = [[-35.66123, -63.75123], [-35.65800, -63.75123], [-35.65800, -63.75456], [-35.65020, -63.75456]];
const ROUTES_OK = { totalDurationSec: 300, totalDistanceMeters: 1400, legs: [], optimizedOrder: null, polyline: codificar(RUTA_CALLES), source: 'google' };
const estadoMapa = (page) => page.evaluate(() => {
  const html = Array.from(document.querySelectorAll('#mapa .leaflet-marker-icon')).map(e => e.innerHTML);
  const lineas = Array.from(document.querySelectorAll('#mapa path.leaflet-interactive')).map(p => ({ stroke: p.getAttribute('stroke'), dash: p.getAttribute('stroke-dasharray'), d: (p.getAttribute('d') || '').split(/[ML]/).filter(Boolean).length }));
  return { marcadores: html.length, destino: html.some(h => h.includes('🏠')), cadeteInicial: html.some(h => />M</.test(h)), pulso: html.some(h => h.includes('segPulse')), lineas,
           box: getComputedStyle(document.getElementById('mapa-box')).display };
});
{
  const { page, calls, errors } = await abrir(ctx, `${BASE}/s/${TOKEN}`, { ...EN_CAMINO, destino: DESTINO }, { 'routes-eta': ROUTES_OK });
  await page.waitForTimeout(500);
  const m = await estadoMapa(page);
  const rq = calls.filter(c => c.fn === 'routes-eta');
  ok('M1_pin_destino', m.destino && m.marcadores === 2, `marcadores=${m.marcadores} · 🏠=${m.destino}`);
  ok('M1_cadete_estilo_mapa', m.cadeteInicial && m.pulso, `inicial M=${m.cadeteInicial} · pulso=${m.pulso}`);
  ok('M1_routes_eta_cadete_a_destino', rq.length === 1 && JSON.stringify(rq[0].body) === JSON.stringify({ origin: [-35.66123, -63.75123], destinations: [[DESTINO.lat, DESTINO.lng]], optimize: false }), JSON.stringify(rq[0] && rq[0].body));
  ok('M1_ruta_por_calles', m.lineas.length === 1 && m.lineas[0].stroke === '#38bdf8' && m.lineas[0].dash === '10,10' && m.lineas[0].d >= 4, JSON.stringify(m.lineas));
  const enCuadro = await page.evaluate(() => { const r = document.getElementById('mapa').getBoundingClientRect();
    return Array.from(document.querySelectorAll('#mapa .leaflet-marker-icon')).every(e => { const b = e.getBoundingClientRect(); return b.left >= r.left - 2 && b.right <= r.right + 2 && b.top >= r.top - 2 && b.bottom <= r.bottom + 2; }); });
  ok('M1_encuadra_cadete_y_destino', enCuadro, `ambos dentro del mapa=${enCuadro}`);
  await page.screenshot({ path: path.join(OUT, 'seguimiento-ruta-destino-390.png'), fullPage: true });
  ok('M1_sin_errores_js', errors.length === 0, errors.join(' | ') || '0');
  await page.close();
}
{ // M1b — captura con tiles REALES de Google, para mirar el resultado
  const { page } = await abrir(ctx, `${BASE}/s/${TOKEN}`, { ...EN_CAMINO, destino: DESTINO }, { 'routes-eta': ROUTES_OK }, true);
  await page.waitForFunction(() => Array.from(document.querySelectorAll('#mapa img.leaflet-tile')).filter(i => i.complete && i.naturalWidth > 0).length >= 4, null, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(OUT, 'seguimiento-ruta-destino-tiles-reales-390.png') });
  await page.close();
}
{ // M2 — Google no responde: recta gris punteada fina (la "ruta aproximada" del MAPA), el pin igual aparece
  const { page, errors } = await abrir(ctx, `${BASE}/s/${TOKEN}`, { ...EN_CAMINO, destino: DESTINO }, { 'routes-eta': 'caida' });
  await page.waitForTimeout(500);
  const m = await estadoMapa(page);
  ok('M2_fallback_recta_gris', m.destino && m.lineas.length === 1 && m.lineas[0].stroke === '#9ca3af' && m.lineas[0].dash === '3,9' && m.lineas[0].d === 2, JSON.stringify(m.lineas));
  ok('M2_sin_errores_js', errors.length === 0, errors.join(' | ') || '0');
  await page.close();
}
{ // M3 — refrescos seguidos con el cadete casi quieto: routes-eta NO se vuelve a pedir (caché 60 s / 120 m como el MAPA)
  let n = 0;
  const resp = () => { n++; return { ...EN_CAMINO, destino: DESTINO, ubicacion: { lat: -35.66123 + n * 0.0002, lng: -63.75123, at: iso(0) } }; };
  const { page, calls } = await abrir(ctx, `${BASE}/s/${TOKEN}`, resp, { 'routes-eta': ROUTES_OK });
  for (let i = 0; i < 3; i++) { await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await page.waitForTimeout(400); }
  const pubs = calls.filter(c => c.fn === 'seguimiento_publico').length, rutas = calls.filter(c => c.fn === 'routes-eta').length;
  ok('M3_cache_de_ruta', pubs >= 4 && rutas === 1, `refrescos=${pubs} · routes-eta=${rutas}`);
  const pico = await page.evaluate(() => Array.from(document.querySelectorAll('#mapa .leaflet-marker-icon')).some(e => /rotate\(\d+deg\)/.test(e.innerHTML)));
  ok('M3_pico_de_rumbo_al_moverse', pico, `pico con rumbo=${pico}`);
  await page.close();
}
{ // M4 — sin destino (pedido sin coordenadas): mapa con el cadete, sin pin ni línea ni consulta de ruta
  const { page, calls, errors } = await abrir(ctx, `${BASE}/s/${TOKEN}`, { ...EN_CAMINO, destino: null }, { 'routes-eta': ROUTES_OK });
  const m = await estadoMapa(page);
  ok('M4_sin_destino_sin_ruta', m.box === 'block' && !m.destino && m.lineas.length === 0 && !calls.some(c => c.fn === 'routes-eta'), JSON.stringify(m));
  ok('M4_sin_errores_js', errors.length === 0, errors.join(' | ') || '0');
  await page.close();
}

// M5–M9 — v5 (9-oct): ETA de Vespa, entregas previas sin datos, GPS cortado, enlace corto
const PARADA = { lat: -35.665, lng: -63.766 };
const ETA_GPS = { min: 14, max: 19, antes: 1, fuente: 'gps', modelo: 'aprendido', llegando: false };
{ // M5/M6 — ETA visible + entrega previa como punto gris sin datos + ruta que pasa por ella
  const { page, calls, errors } = await abrir(ctx, `${BASE}/s/${TOKEN}`,
    { ...EN_CAMINO, destino: DESTINO, paradas_antes: [PARADA], eta: ETA_GPS, gps: { vivo: true, ultima_at: iso(0) }, ubicacion: { ...EN_CAMINO.ubicacion, vivo: true } },
    { 'routes-eta': ROUTES_OK });
  await page.waitForTimeout(500);
  const eta = await page.evaluate(() => document.getElementById('eta').innerText.replace(/\s+/g, ' ').trim());
  ok('M5_eta_rango_y_antes', /Llega en 14–19 min/.test(eta) && /Antes entrega 1 pedido/.test(eta) && !/estimado/.test(eta), eta);
  const info = await page.evaluate(() => {
    const ics = Array.from(document.querySelectorAll('#mapa .leaflet-marker-icon'));
    const grises = ics.filter(e => /background:#6b7280/.test(e.innerHTML.replace(/\s/g, '')) && e.innerText.trim() === '');
    return { total: ics.length, grises: grises.length, interact: grises.map(e => e.classList.contains('leaflet-interactive')) };
  });
  ok('M6_parada_punto_gris_sin_datos', info.total === 3 && info.grises === 1 && info.interact.every(x => !x), JSON.stringify(info));
  const rq = calls.filter(c => c.fn === 'routes-eta');
  ok('M6_ruta_pasa_por_la_parada', rq.length === 1 && JSON.stringify(rq[0].body.destinations) === JSON.stringify([[PARADA.lat, PARADA.lng], [DESTINO.lat, DESTINO.lng]]), JSON.stringify(rq[0] && rq[0].body.destinations));
  await page.screenshot({ path: path.join(OUT, 'seguimiento-v5-eta-parada-390.png'), fullPage: true });
  ok('M5_sin_errores_js', errors.length === 0, errors.join(' | ') || '0');
  await page.close();
}
{ // M7 — GPS cortado con posición (≤ 30 min): cadete gris sin pulso + aviso, ETA "estimado"
  const { page, errors } = await abrir(ctx, `${BASE}/s/${TOKEN}`,
    { ...EN_CAMINO, destino: DESTINO, eta: { ...ETA_GPS, antes: 0, fuente: 'ultima_senal' }, gps: { vivo: false, ultima_at: iso(7) },
      ubicacion: { ...EN_CAMINO.ubicacion, at: iso(7), vivo: false } }, { 'routes-eta': ROUTES_OK });
  await page.waitForTimeout(400);
  const r = await page.evaluate(() => ({ aviso: document.getElementById('ubi-at').innerText, clase: document.getElementById('ubi-at').className,
    pulso: Array.from(document.querySelectorAll('#mapa .leaflet-marker-icon')).some(e => e.innerHTML.includes('segPulse')),
    box: getComputedStyle(document.getElementById('mapa-box')).display, eta: document.getElementById('eta').innerText }));
  ok('M7_aviso_sin_senal_con_mapa', /Sin señal del cadete desde las \d{2}:\d{2} · sigue en camino/.test(r.aviso) && /aviso/.test(r.clase) && r.box === 'block' && !r.pulso, JSON.stringify(r));
  ok('M7_eta_marcado_estimado', /estimado/.test(r.eta), r.eta.replace(/\s+/g, ' '));
  ok('M7_sin_errores_js', errors.length === 0, errors.join(' | ') || '0');
  await page.close();
}
{ // M8 — GPS cortado sin posición (> 30 min): sin mapa pero con aviso (nunca desaparece todo sin explicación)
  const { page } = await abrir(ctx, `${BASE}/s/${TOKEN}`, { ...EN_CAMINO, ubicacion: null, destino: DESTINO, gps: { vivo: false, ultima_at: iso(40) } });
  const r = await page.evaluate(() => ({ aviso: document.getElementById('ubi-at').innerText, vis: getComputedStyle(document.getElementById('ubi-at')).display,
    box: getComputedStyle(document.getElementById('mapa-box')).display }));
  ok('M8_aviso_sin_mapa', r.box === 'none' && r.vis === 'block' && /Sin señal del cadete/.test(r.aviso), JSON.stringify(r));
  await page.close();
}
{ // M9 — enlace corto <pedido>-<6 letras> desde la ruta
  const { page, calls } = await abrir(ctx, `${BASE}/s/8258-4dwyw8`, EN_CAMINO);
  const pub = calls.find(c => c.fn === 'seguimiento_publico');
  ok('M9_enlace_corto', pub && pub.body.p_token === '8258-4dwyw8', JSON.stringify(pub && pub.body));
  await page.close();
}

// S2 — refresco: la vista NO se duplica y el mapa sigue al cadete
{
  let n = 0;
  const resp = () => { n++; return { ...EN_CAMINO, ubicacion: { lat: -35.66 - n * 0.001, lng: -63.751, at: iso(0) } }; };
  const { page, calls } = await abrir(ctx, `${BASE}/seguimiento?t=${TOKEN}`, resp);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForTimeout(700);
  const pubs = calls.filter(c => c.fn === 'seguimiento_publico').length, vistas = calls.filter(c => c.fn === 'seguimiento_evento' && c.body.p_evento === 'vista').length;
  ok('S2_refresco_sin_duplicar_vista', pubs >= 2 && vistas === 1, `consultas=${pubs} · vistas=${vistas}`);
  await page.close();
}

// S3 — entregado: sin mapa aunque el servidor mandara ubicación
{
  const r = { ...EN_CAMINO, pedido: { ...EN_CAMINO.pedido, etapa: 'entregado', entregado_at: iso(10) } };
  const { page, calls } = await abrir(ctx, `${BASE}/s/${TOKEN}`, r);
  const txt = await page.evaluate(() => document.body.innerText);
  const mapa = await page.evaluate(() => getComputedStyle(document.getElementById('mapa-box')).display);
  await page.waitForTimeout(300);
  ok('S3_entregado_sin_mapa', /Entregado/.test(txt) && mapa === 'none', `mapa=${mapa}`);
  ok('S3_no_sigue_consultando', calls.filter(c => c.fn === 'seguimiento_publico').length === 1, 'una sola consulta');
  await page.screenshot({ path: path.join(OUT, 'seguimiento-entregado-390.png'), fullPage: true });
  await page.close();
}

// S4/S5 — vencido, inválido, sin token
for (const [nombre, url, resp, re] of [
  ['S4_vencido', `${BASE}/s/${TOKEN}`, { ok: false, error: 'expirado' }, /ya cerró/],
  ['S5_invalido', `${BASE}/s/${TOKEN}`, { ok: false, error: 'enlace_invalido' }, /no válido/],
  ['S5_sin_token', `${BASE}/seguimiento`, { ok: false }, /incompleto/]]) {
  const { page } = await abrir(ctx, url, resp);
  const txt = await page.evaluate(() => document.body.innerText);
  ok(nombre, re.test(txt) && !/Invitá/.test(txt), txt.split('\n').slice(2, 5).join(' | '));
  await page.close();
}

// S6 — comercio con invitación apagada y promesa vacía
{
  const { page } = await abrir(ctx, `${BASE}/s/${TOKEN}`, { ...EN_CAMINO, invitar: null });
  const vis = await page.evaluate(() => !document.getElementById('invitar').classList.contains('hidden'));
  ok('S6_invitar_apagado', !vis, `bloque visible=${vis}`);
  await page.close();
  const p2 = await abrir(ctx, `${BASE}/s/${TOKEN}`, { ...EN_CAMINO, invitar: { promesa: '', ref: 'x' } });
  const prom = await p2.page.evaluate(() => document.getElementById('promesa').textContent);
  const prob = await p2.page.evaluate(() => !document.getElementById('probala').classList.contains('hidden'));
  ok('S6_promesa_vacia_no_se_muestra', prom === '' && prob, `promesa="${prom}" · "Probá Cadete OK." visible=${prob}`);
  await p2.page.close();
}

// S7 — sin hardcodes de un comercio en la página
{
  const src = fs.readFileSync(path.join(HERE, 'seguimiento.html'), 'utf8');
  ok('S7_sin_hardcode_de_comercio', !/7\s*tres\s*7|737|d162fbc2/i.test(src.replace(/737-cadete/g, '')), 'sin 7Tres7 / business_id fijo');
}

// O1/O2 — onboarding: ?quiero entra directo; el alta se mide con el token; un seg trucho se ignora
{
  const { page, calls } = await abrir(ctx, `${BASE}/onboard?ref=tienda-a&seg=${TOKEN}&quiero=cadete`, { ok: true });
  await page.waitForTimeout(600);
  const cs1 = await page.evaluate(() => { const e = document.getElementById('cs1'); return !!e && getComputedStyle(e).display !== 'none'; });
  ok('O1_quiero_cadete_entra_directo', cs1, `cs1 visible=${cs1}`);
  await page.evaluate(() => segAlta('cadete'));
  await page.waitForTimeout(400);
  const alta = calls.find(c => c.fn === 'seguimiento_evento' && c.body.p_evento === 'alta');
  ok('O1_alta_directa_es_probar', alta && alta.body.p_bloque === 'cadete' && alta.body.p_token === TOKEN && alta.body.p_boton === 'probar', JSON.stringify(alta && alta.body));
  await page.close();
  const pc = await abrir(ctx, `${BASE}/onboard?ref=tienda-a&seg=${TOKEN}&quiero=cadete&via=compartido`, { ok: true });
  await pc.page.waitForTimeout(500);
  await pc.page.evaluate(() => segAlta('cadete'));
  await pc.page.waitForTimeout(400);
  const altaC = pc.calls.find(c => c.fn === 'seguimiento_evento' && c.body.p_evento === 'alta');
  ok('O1b_alta_compartida_es_compartir', altaC && altaC.body.p_boton === 'compartir', JSON.stringify(altaC && altaC.body));
  await pc.page.close();
  if (false) {
  }
  const p2 = await abrir(ctx, `${BASE}/onboard?ref=tienda-a&seg=basura&quiero=negocio`, { ok: true });
  await p2.page.waitForTimeout(600);
  const n1 = await p2.page.evaluate(() => Array.from(document.querySelectorAll('[id^="n"]')).some(e => /^n\d$/.test(e.id) && getComputedStyle(e).display !== 'none'));
  await p2.page.evaluate(() => segAlta('comercio'));
  await p2.page.waitForTimeout(300);
  ok('O2_quiero_negocio_entra_directo', n1, `pantalla de negocio visible=${n1}`);
  ok('O2_seg_trucho_no_se_envia', !p2.calls.some(c => c.fn === 'seguimiento_evento'), 'sin evento');
  await p2.page.close();
  const p3 = await abrir(ctx, `${BASE}/onboard?ref=tienda-a&seg=8258-4dwyw8&quiero=cadete`, { ok: true });
  await p3.page.waitForTimeout(500);
  await p3.page.evaluate(() => segAlta('cadete'));
  await p3.page.waitForTimeout(400);
  const altaCorta = p3.calls.find(c => c.fn === 'seguimiento_evento' && c.body.p_evento === 'alta');
  ok('O3_seg_corto_mide_el_alta', altaCorta && altaCorta.body.p_token === '8258-4dwyw8', JSON.stringify(altaCorta && altaCorta.body));
  await p3.page.close();
}

await browser.close(); srv.close();
const pass = results.filter(Boolean).length;
console.log(`\nRESUMEN ${pass}/${results.length} OK · capturas en ${OUT}`);
process.exit(pass === results.length ? 0 : 1);
