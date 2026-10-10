// tools/reparto-analisis.mjs — RAW / CLEAN / MATCHED sobre rutas reales (Modo Reparto v202).
// Todo LOCAL: lee el fixture exportado por SELECT (NO versionado: tiene coords de clientes), la red vial OSM
// descargada (Overpass) y el resultado YA guardado del edge snap-to-road. No llama a ningún servicio.
// Dibuja SVG con la red vial de fondo (sin tiles externos) → HTML + PNG por Playwright.
// Uso: node tools/reparto-analisis.mjs <fixtures_dir> <osm_json> <out_dir>
//
// ES TAMBIÉN EL DIAGNÓSTICO ETAPA 1 (reconstrucción del recorrido): una sola herramienta, no dos.
// Regla (Nico, 7-oct): PRIMERO snap-to-road existente (edge, Google Roads). El matcher OSM local SOLO corre con evidencia
// de que el snap falla en ESA ruta: sin snap guardado, o snap con más de UMBRAL_OFF_PCT % de la línea fuera de calle.
// FORZAR_OSM=1 lo corre igual (solo para comparar). La red OSM se usa siempre, pero como REGLA DE MEDIR (fondo + "fuera de calle").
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
const snapG = fs.existsSync(path.join(FIX, 'snap-google.json')) ? JSON.parse(fs.readFileSync(path.join(FIX, 'snap-google.json'), 'utf8')) : { rutas: {} };
const g = M.buildGraph(JSON.parse(fs.readFileSync(OSM, 'utf8')));
const UMBRAL_OFF_PCT = Number(process.env.UMBRAL_OFF_PCT || 10);  // calibrado 7-oct con A1-A3 (ver docs/MODO-REPARTO.md): piso de una línea bien pegada 0-7,4 % (calles que faltan en OSM), fallas de Google 15,7-26,6 %. % de la línea snap a > 18 m de una calle
const FORZAR_OSM = process.env.FORZAR_OSM === '1';

const parse = s => s.split(';').map(r => { const a = r.split(',').map(Number); return { t: a[0], lat: a[1], lng: a[2], acc: a[3] < 0 ? null : a[3], spd: a[4] === -9 ? null : a[4], bat: a[5] < 0 ? null : a[5], c: a[6], src: a[5] >= 0 ? 'native' : 'js' }; }).sort((x, y) => x.t - y.t);
const parseO = s => s.split(';').map(r => { const a = r.split(','); return { n: +a[0], lat: +a[1], lng: +a[2], delivering_at: +a[3], delivered_at: +a[4], auto: a[5] === '1', dudoso: a[6] === '1' }; });

// "fuera de calle": metros de polilínea (muestreada cada 5 m) a > 18 m de la calle más cercana = cruza manzanas.
function offRoad(line) {
  let off = 0, tot = 0;
  for (let i = 1; i < line.length; i++) {
    const A = { lat: line[i - 1][0], lng: line[i - 1][1] }, B = { lat: line[i][0], lng: line[i][1] };
    const L = T.hav(A, B), n = Math.max(1, Math.ceil(L / 5));
    for (let k = 0; k < n; k++) {
      const f = (k + 0.5) / n, p = { lat: A.lat + f * (B.lat - A.lat), lng: A.lng + f * (B.lng - A.lng) };
      const c = M.candidates(g, p, 18);
      tot += L / n; if (!c.length) off += L / n;
    }
  }
  return { tot: Math.round(tot), off: Math.round(off), pct: tot ? +(100 * off / tot).toFixed(1) : 0 };
}
const ll = pts => pts.map(p => [p.lat, p.lng]);

const results = [];
for (const r of fx.rutas) {
  const raw = parse(r.pts), ords = parseO(r.ords);
  const win = raw.filter(p => p.t >= r.s && p.t <= r.e);
  const cl = T.clean(win);
  const met = T.metrics(raw, r.s, r.e);
  const sg = snapG.rutas[r.id];
  // el snap de Google se pidió sobre la ventana extendida (±2 min); recortamos a la ventana de la ruta por índice de tiempo
  const clAll = T.clean(raw).points;
  const gLine = sg ? sg.snapped.filter((_, i) => clAll[i] && clAll[i].t >= r.s && clAll[i].t <= r.e) : null;
  const cov = ords.map(o => T.coverage(raw, o, 50));
  const gOff = gLine ? offRoad(gLine) : null;
  const evidencia = !gLine ? 'sin snap-to-road guardado' : (gOff.pct > UMBRAL_OFF_PCT ? `snap fuera de calle ${gOff.pct}% > ${UMBRAL_OFF_PCT}%` : null);
  let mo = null, ms = 0;
  if (evidencia || FORZAR_OSM) { const t0 = Date.now(); mo = M.match(g, cl.points); ms = Date.now() - t0; }
  const res = {
    id: r.id, min: met.minutes, orders: ords.length,
    raw: { pts: win.length, dist: Math.round(T.distance(win)), off: offRoad(ll(win)) },
    clean: { pts: cl.points.length, dist: Math.round(T.distance(cl.points)), off: offRoad(ll(cl.points)), log: cl.log },
    google: gLine ? { pts: gLine.length, dist: Math.round(M.pathLength(gLine)), off: gOff, source: sg.source } : null,
    osm: mo ? { pts: mo.path.length, dist: Math.round(M.pathLength(mo.path)), off: offRoad(mo.path), matched: mo.matched, unmatched: mo.unmatched, breaks: mo.breaks, ms } : null,
    veredicto: evidencia ? `OSM corrido: ${evidencia}` : (FORZAR_OSM ? 'snap-to-road alcanza (OSM forzado para comparar)' : 'snap-to-road alcanza: OSM no corrido'),
    metrics: met, coverage: cov,
    _draw: { raw: ll(win), clean: ll(cl.points), google: gLine, osm: mo ? mo.path : null, ords }
  };
  results.push(res);
}

// ── render SVG ──
function svgPanel(title, lines, ords, bbox, color, dots) {
  const W = 420, H = 420, pad = 10;
  const sx = lng => pad + (lng - bbox.w) / (bbox.e - bbox.w) * (W - 2 * pad);
  const sy = lat => pad + (bbox.n - lat) / (bbox.n - bbox.s) * (H - 2 * pad);
  let roads = '';
  for (const s of g.segs) {
    const A = g.nodes[s.a], B = g.nodes[s.b];
    if ((A.lat < bbox.s && B.lat < bbox.s) || (A.lat > bbox.n && B.lat > bbox.n) || (A.lng < bbox.w && B.lng < bbox.w) || (A.lng > bbox.e && B.lng > bbox.e)) continue;
    roads += `M${sx(A.lng).toFixed(1)},${sy(A.lat).toFixed(1)}L${sx(B.lng).toFixed(1)},${sy(B.lat).toFixed(1)}`;
  }
  const poly = lines ? `<polyline fill="none" stroke="${color}" stroke-width="2.4" stroke-linejoin="round" points="${lines.map(p => sx(p[1]).toFixed(1) + ',' + sy(p[0]).toFixed(1)).join(' ')}"/>` : '';
  const pts = dots ? lines.map(p => `<circle cx="${sx(p[1]).toFixed(1)}" cy="${sy(p[0]).toFixed(1)}" r="2.2" fill="${color}"/>`).join('') : '';
  const od = ords.map(o => `<circle cx="${sx(o.lng)}" cy="${sy(o.lat)}" r="6" fill="none" stroke="#111" stroke-width="2"/><text x="${sx(o.lng) + 7}" y="${sy(o.lat) - 5}" font-size="10" fill="#111">${o.auto ? 'A' : 'M'}</text>`).join('');
  const loc = `<rect x="${sx(fx.local[1]) - 5}" y="${sy(fx.local[0]) - 5}" width="10" height="10" fill="#7c3aed"/>`;
  return `<figure><figcaption>${title}</figcaption><svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="100%" height="100%" fill="#f6f6f4"/><path d="${roads}" stroke="#c9c9c9" stroke-width="1.4" fill="none"/>${poly}${pts}${od}${loc}</svg></figure>`;
}
let html = `<!doctype html><meta charset="utf-8"><title>Modo Reparto RAW CLEAN MATCHED</title><style>body{font-family:system-ui,sans-serif;background:#fff;color:#111;margin:16px}figure{display:inline-block;margin:4px}figcaption{font-size:12px;font-weight:600}.r{margin-bottom:18px;border-top:1px solid #ddd}table{border-collapse:collapse;font-size:12px}td,th{border:1px solid #ccc;padding:3px 6px;text-align:right}</style>
<h2>Modo Reparto · 3 rutas reales R-1 (Manuel, J7, 6/7-oct) · RAW / CLEAN / MATCHED</h2><p style="font-size:12px">Fondo: red vial OSM local. Cuadrado violeta = local. Círculos = destinos (A = auto-entregado, M = a mano). "Fuera de calle" = metros de línea a más de 18 m de cualquier calle (= cruza manzanas).</p>`;
for (const r of results) {
  const all = [...r._draw.raw, ...r._draw.ords.map(o => [o.lat, o.lng]), fx.local];
  const lats = all.map(p => p[0]), lngs = all.map(p => p[1]);
  let bbox = { s: Math.min(...lats) - 0.0015, n: Math.max(...lats) + 0.0015, w: Math.min(...lngs) - 0.0015, e: Math.max(...lngs) + 0.0015 };
  const kx = Math.cos(Math.PI / 180 * 35.66);
  const hLat = bbox.n - bbox.s, wLng = (bbox.e - bbox.w) * kx;
  if (hLat > wLng) { const extra = (hLat - wLng) / kx / 2; bbox.w -= extra; bbox.e += extra; } else { const extra = (wLng - hLat) / 2; bbox.s -= extra; bbox.n += extra; }
  html += `<div class="r"><h3>Ruta ${r.id.slice(0, 8)} · ${r.min} min · ${r.orders} pedidos</h3>`;
  html += svgPanel(`RAW · ${r.raw.pts} pts · ${r.raw.dist} m · fuera de calle ${r.raw.off.pct}%`, r._draw.raw, r._draw.ords, bbox, '#dc2626', true);
  html += svgPanel(`CLEAN · ${r.clean.pts} pts · ${r.clean.dist} m · fuera de calle ${r.clean.off.pct}%`, r._draw.clean, r._draw.ords, bbox, '#2563eb', true);
  if (r.google) html += svgPanel(`MATCHED Google snap (edge existente) · ${r.google.dist} m · fuera ${r.google.off.pct}%`, r._draw.google, r._draw.ords, bbox, '#ea580c', true);
  if (r.osm) html += svgPanel(`MATCHED OSM HMM local · ${r.osm.dist} m · fuera ${r.osm.off.pct}% · quiebres ${r.osm.breaks}`, r._draw.osm, r._draw.ords, bbox, '#059669', false);
  html += `<p style="font-size:12px"><b>Veredicto:</b> ${r.veredicto}</p>`;
  html += `<table><tr><th>pts válidos/min</th><th>acc p50/p90</th><th>hueco máx</th><th>CLEAN quitó</th><th>cobertura ≤50 m (pts / span s / dist mín)</th></tr><tr><td>${r.metrics.valid_per_min}</td><td>${r.metrics.acc_p50}/${r.metrics.acc_p90}</td><td>${r.metrics.max_gap_s} s</td><td>dup ${r.clean.log.dup} · acc ${r.clean.log.acc} · vel ${r.clean.log.speed} · pico ${r.clean.log.spike} · parado ${r.clean.log.stay_in}→${r.clean.log.stay_out}</td><td style="text-align:left">${r.coverage.map(c => `#${c.n} ${c.near_pts}/${c.near_span_s}s/${c.min_dist_m}m ${c.auto ? 'auto' : 'mano'}`).join(' · ')}</td></tr></table></div>`;
}
fs.writeFileSync(path.join(OUT, 'reparto-raw-clean-matched.html'), html);
const slim = results.map(r => { const { _draw, ...x } = r; return x; });
fs.writeFileSync(path.join(OUT, 'reparto-resultados.json'), JSON.stringify(slim, null, 1));
for (const r of slim) console.log(r.id.slice(0, 8), `min=${r.min}`, `RAW ${r.raw.pts}pts ${r.raw.dist}m off ${r.raw.off.pct}%`, `| CLEAN ${r.clean.pts}pts ${r.clean.dist}m off ${r.clean.off.pct}%`, r.google ? `| GOOG ${r.google.dist}m off ${r.google.off.pct}%` : '', r.osm ? `| OSM ${r.osm.dist}m off ${r.osm.off.pct}% brk ${r.osm.breaks} ${r.osm.ms}ms` : '', `| ${r.veredicto}`, `| v/min ${r.metrics.valid_per_min} gap ${r.metrics.max_gap_s}s`);

// PNG
try {
  const { chromium } = require(process.env.PW_PATH || (process.platform === 'win32' ? 'C:/Users/Nico/6to-sentido/node_modules/playwright' : 'playwright'));
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1760, height: 1000 } });
  await p.goto('file:///' + path.join(OUT, 'reparto-raw-clean-matched.html').replace(/\\/g, '/'));
  await p.screenshot({ path: path.join(OUT, 'reparto-raw-clean-matched.png'), fullPage: true });
  const figs = await p.$$('.r');
  for (let i = 0; i < figs.length; i++) await figs[i].screenshot({ path: path.join(OUT, `ruta-${i + 1}.png`) });
  await b.close();
} catch (e) { console.warn('PNG no generado:', e.message); }
