// tools/reparto-simulacion.mjs — ¿cuánto mejora la FIDELIDAD si se muestrea cada 5 s en vez de cada ~35 s?
// No hay datos reales a 5 s (el modo de hoy nunca baja de ~30 s en movimiento: 1.087 de 1.481 intervalos de
// Fernando en movimiento caen en 30-40 s, ~200 m entre puntos). Experimento controlado y LOCAL:
//  1) recorrido "verdad" = camino por calles OSM que une, en orden, el local y los destinos REALES de la ruta
//     larga (a99820e0), a 8 m/s (~29 km/h) con 60 s parado en cada puerta;
//  2) se muestrea a 5 s y a 35 s con ruido gaussiano σ=15 m (p50 real de accuracy 17 m) y 3 % de picos de 80 m;
//  3) RAW → CLEAN → MATCHED (OSM HMM local) para cada frecuencia, 20 semillas;
//  4) fidelidad = % del recorrido verdadero a ≤ 15 m de la línea dibujada (recall) y % de la línea dibujada a
//     ≤ 15 m del verdadero (precisión); + "fuera de calle".
// Es SIMULACIÓN: cuantifica el techo de la reconstrucción por frecuencia. La prueba de verdad es la de campo.
// Uso: node tools/reparto-simulacion.mjs <fixtures_dir> <osm_json> <out_dir>
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const T = require(path.join(HERE, '..', 'lib', 'gps-track.js'));
const M = require(path.join(HERE, '..', 'lib', 'gps-match-osm.js'));
const [,, FIX, OSM, OUT] = process.argv;
fs.mkdirSync(OUT, { recursive: true });
const fx = JSON.parse(fs.readFileSync(path.join(FIX, 'rutas-reales.json'), 'utf8'));
const g = M.buildGraph(JSON.parse(fs.readFileSync(OSM, 'utf8')));
const larga = fx.rutas.find(r => r.id.startsWith('a99820e0'));
const ords = larga.ords.split(';').map(s => { const a = s.split(','); return { n: +a[0], lat: +a[1], lng: +a[2], at: +a[4] }; }).sort((a, b) => a.at - b.at);
const stops = [{ lat: fx.local[0], lng: fx.local[1] }, ...ords, { lat: fx.local[0], lng: fx.local[1] }];

// camino verdadero
let truth = [];
for (let i = 1; i < stops.length; i++) {
  const c1 = M.candidates(g, stops[i - 1], 120)[0], c2 = M.candidates(g, stops[i], 120)[0];
  const D = [[g.segs[c1.seg].a, 0], [g.segs[c1.seg].b, 0]];
  // reutilizamos match con 2 puntos exactos para obtener el camino por calles
  const r = M.match(g, [{ lat: c1.lat, lng: c1.lng, acc: 1 }, { lat: c2.lat, lng: c2.lng, acc: 1 }], { beta: 1e9 });
  truth = truth.concat(i === 1 ? r.path : r.path.slice(1));
  truth.push('STOP');
}
// posición en función del tiempo
const V = 8, DWELL = 60;
const timeline = []; let t = 0;
for (let i = 0; i < truth.length; i++) {
  if (truth[i] === 'STOP') { const last = timeline[timeline.length - 1]; timeline.push({ t: t + DWELL, lat: last.lat, lng: last.lng }); t += DWELL; continue; }
  const p = { lat: truth[i][0], lng: truth[i][1] };
  if (timeline.length) t += T.hav(timeline[timeline.length - 1], p) / V;
  timeline.push({ t, lat: p.lat, lng: p.lng });
}
const truthLine = timeline.map(p => [p.lat, p.lng]);
function posAt(tt) {
  for (let i = 1; i < timeline.length; i++) if (timeline[i].t >= tt) {
    const a = timeline[i - 1], b = timeline[i], f = b.t > a.t ? (tt - a.t) / (b.t - a.t) : 0;
    return { lat: a.lat + f * (b.lat - a.lat), lng: a.lng + f * (b.lng - a.lng) };
  }
  return timeline[timeline.length - 1];
}
let seed = 1; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
function sample(dt) {
  const out = [], kLat = 1 / 110540, kLng = 1 / (111320 * Math.cos(35.66 * Math.PI / 180));
  for (let tt = 0; tt <= t; tt += dt * (0.9 + 0.2 * rnd())) {
    const p = posAt(tt); const spike = rnd() < 0.03; const s = spike ? 80 : 15;
    const acc = spike ? 20 + 20 * rnd() : 10 + 15 * rnd();
    out.push({ t: tt * 1000, lat: p.lat + gauss() * s * kLat, lng: p.lng + gauss() * s * kLng, acc, src: 'native' });
  }
  return out;
}
function densify(line, step) { const out = []; for (let i = 1; i < line.length; i++) { const A = { lat: line[i - 1][0], lng: line[i - 1][1] }, B = { lat: line[i][0], lng: line[i][1] }; const n = Math.max(1, Math.ceil(T.hav(A, B) / step)); for (let k = 0; k < n; k++) { const f = k / n; out.push({ lat: A.lat + f * (B.lat - A.lat), lng: A.lng + f * (B.lng - A.lng) }); } } return out; }
function near(pts, line, tol) { // % de pts a ≤ tol de la polilínea
  const segs = []; for (let i = 1; i < line.length; i++) segs.push([line[i - 1], line[i]]);
  let ok = 0;
  for (const p of pts) {
    let best = Infinity;
    for (const [a, b] of segs) {
      const kx = Math.cos(p.lat * Math.PI / 180) * 111320, ky = 110540;
      const ax = (a[1] - p.lng) * kx, ay = (a[0] - p.lat) * ky, bx = (b[1] - p.lng) * kx, by = (b[0] - p.lat) * ky;
      const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy, f = L2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L2)) : 0;
      const d = Math.hypot(ax + f * dx, ay + f * dy); if (d < best) best = d; if (best <= tol) break;
    }
    if (best <= tol) ok++;
  }
  return 100 * ok / pts.length;
}
const truthD = densify(truthLine, 5);
const res = {};
for (const dt of [5, 35]) {
  const acc = { recall_clean: [], prec_clean: [], recall_m: [], prec_m: [], pts: [] };
  for (seed = 1; seed <= 20; seed++) {
    const s0 = seed * 7919; seed = s0;
    const raw = sample(dt); const cl = T.clean(raw).points; const mm = M.match(g, cl);
    const clLine = cl.map(p => [p.lat, p.lng]);
    acc.recall_clean.push(near(truthD, clLine, 15)); acc.prec_clean.push(near(densify(clLine, 5), truthLine, 15));
    acc.recall_m.push(near(truthD, mm.path, 15)); acc.prec_m.push(near(densify(mm.path, 5), truthLine, 15));
    acc.pts.push(raw.length);
    seed = s0 / 7919;
    if (seed === 1) res['_ej_' + dt] = { raw: raw.map(p => [p.lat, p.lng]), clean: clLine, matched: mm.path };
  }
  const avg = a => +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(1);
  res[dt] = { pts: avg(acc.pts), clean_recall: avg(acc.recall_clean), clean_prec: avg(acc.prec_clean), matched_recall: avg(acc.recall_m), matched_prec: avg(acc.prec_m) };
  console.log(`cada ${dt}s: pts ${res[dt].pts} | CLEAN recall ${res[dt].clean_recall}% prec ${res[dt].clean_prec}% | MATCHED recall ${res[dt].matched_recall}% prec ${res[dt].matched_prec}%`);
}
res.truth_m = Math.round(M.pathLength(truthLine)); res.truth_s = Math.round(t);
fs.writeFileSync(path.join(OUT, 'reparto-simulacion.json'), JSON.stringify({ 5: res[5], 35: res[35], truth_m: res.truth_m, truth_s: res.truth_s }, null, 1));
// render comparativo (verdad gris oscuro de fondo)
const all = truthLine; const lats = all.map(p => p[0]), lngs = all.map(p => p[1]);
const bb = { s: Math.min(...lats) - 0.002, n: Math.max(...lats) + 0.002, w: Math.min(...lngs) - 0.002, e: Math.max(...lngs) + 0.002 };
const W = 420, H = 420, sx = l => 8 + (l - bb.w) / (bb.e - bb.w) * (W - 16), sy = l => 8 + (bb.n - l) / (bb.n - bb.s) * (H - 16);
let roads = ''; for (const s of g.segs) { const A = g.nodes[s.a], B = g.nodes[s.b]; if (A.lat < bb.s || A.lat > bb.n || A.lng < bb.w || A.lng > bb.e) continue; roads += `M${sx(A.lng).toFixed(1)},${sy(A.lat).toFixed(1)}L${sx(B.lng).toFixed(1)},${sy(B.lat).toFixed(1)}`; }
const pl = (line, c, w) => `<polyline fill="none" stroke="${c}" stroke-width="${w}" points="${line.map(p => sx(p[1]).toFixed(1) + ',' + sy(p[0]).toFixed(1)).join(' ')}"/>`;
const panel = (title, line, c) => `<figure style="display:inline-block;margin:4px"><figcaption style="font:600 12px system-ui">${title}</figcaption><svg width="${W}" height="${H}"><rect width="100%" height="100%" fill="#f6f6f4"/><path d="${roads}" stroke="#d0d0d0" stroke-width="1.3" fill="none"/>${pl(truthLine, '#111', 5)}${pl(line, c, 2.2)}</svg></figure>`;
const html = `<!doctype html><meta charset="utf-8"><title>Simulación 5 s vs 35 s</title><body style="margin:12px;font-family:system-ui"><h3>Simulación (no son datos reales): recorrido verdadero (negro) vs dibujado — 35 s (hoy) vs 5 s (Modo Reparto)</h3>
${panel(`35 s · CLEAN (recall ${res[35].clean_recall}%)`, res._ej_35.clean, '#2563eb')}${panel(`35 s · MATCHED OSM (recall ${res[35].matched_recall}%, prec ${res[35].matched_prec}%)`, res._ej_35.matched, '#059669')}<br>
${panel(`5 s · CLEAN (recall ${res[5].clean_recall}%)`, res._ej_5.clean, '#2563eb')}${panel(`5 s · MATCHED OSM (recall ${res[5].matched_recall}%, prec ${res[5].matched_prec}%)`, res._ej_5.matched, '#059669')}</body>`;
fs.writeFileSync(path.join(OUT, 'reparto-simulacion.html'), html);
try {
  const { chromium } = require(process.env.PW_PATH || (process.platform === 'win32' ? 'C:/Users/Nico/6to-sentido/node_modules/playwright' : 'playwright'));
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 900, height: 900 } });
  await p.goto('file:///' + path.join(OUT, 'reparto-simulacion.html').replace(/\\/g, '/'));
  await p.screenshot({ path: path.join(OUT, 'reparto-simulacion.png'), fullPage: true }); await b.close();
} catch (e) { console.warn('PNG no generado:', e.message); }
