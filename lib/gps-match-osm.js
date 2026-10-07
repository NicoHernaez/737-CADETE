// gps-match-osm.js — map-matching LOCAL (HMM + Viterbi) sobre la red vial de OpenStreetMap. Modo Reparto v202.
// Ningún punto sale del equipo: la red vial se descarga UNA vez (Overpass, solo el mapa) y el matching corre acá.
// Rol: COMPARACIÓN contra el edge existente snap-to-road (Google Roads, interpolate=false). Ver
// docs/MODO-REPARTO.md §MATCHED para el laudo de cuál se usa.
// Modelo (Newson & Krumm 2009, simplificado):
//   · candidatos: proyección de cada punto CLEAN sobre segmentos de calle a ≤ R (max(2·acc, 35 m), tope 80 m)
//   · emisión: N(dist; σ = max(acc, 8 m))
//   · transición: exp(−|d_ruta − d_recta| / β), β = 60 m; d_ruta = Dijkstra sobre el grafo (doble mano: en Pico
//     el sentido de circulación no está bien cargado en OSM y una moto lo viola igual; se ignora oneway).
//   · salida: polilínea que sigue las calles entre candidatos elegidos (esa es la "interpolación" que
//     el snap punto-a-punto NO hace y que mata el zigzag/diagonales).
// Si en un tramo no hay camino plausible (d_ruta > 3·d_recta + 300 m) se corta la cadena y se reinicia
// (no se inventa recorrido: ese tramo se dibuja recto y se marca).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GpsMatchOsm = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var R_EARTH = 6371000;
  function rad(d) { return d * Math.PI / 180; }
  function hav(a, b) {
    var dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
    var s = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R_EARTH * Math.asin(Math.min(1, Math.sqrt(s)));
  }

  // Grafo desde JSON de Overpass (out body con nodos).
  function buildGraph(osm) {
    var nodes = {}, adj = {}, segs = [];
    osm.elements.forEach(function (e) { if (e.type === 'node') nodes[e.id] = { lat: e.lat, lng: e.lon }; });
    osm.elements.forEach(function (e) {
      if (e.type !== 'way' || !e.nodes) return;
      for (var i = 1; i < e.nodes.length; i++) {
        var a = e.nodes[i - 1], b = e.nodes[i];
        if (!nodes[a] || !nodes[b]) continue;
        var w = hav(nodes[a], nodes[b]);
        (adj[a] = adj[a] || []).push([b, w]);
        (adj[b] = adj[b] || []).push([a, w]);
        segs.push({ a: a, b: b, len: w, name: (e.tags && e.tags.name) || null });
      }
    });
    // grilla espacial ~0.002° (~200 m)
    var G = 0.002, grid = {};
    segs.forEach(function (s, idx) {
      var A = nodes[s.a], B = nodes[s.b];
      var i0 = Math.floor(Math.min(A.lat, B.lat) / G), i1 = Math.floor(Math.max(A.lat, B.lat) / G);
      var j0 = Math.floor(Math.min(A.lng, B.lng) / G), j1 = Math.floor(Math.max(A.lng, B.lng) / G);
      for (var i = i0; i <= i1; i++) for (var j = j0; j <= j1; j++) (grid[i + ':' + j] = grid[i + ':' + j] || []).push(idx);
    });
    return { nodes: nodes, adj: adj, segs: segs, grid: grid, G: G };
  }

  // proyección de p sobre el segmento AB en plano local (equirectangular, suficiente a escala de ciudad)
  function project(p, A, B) {
    var kx = Math.cos(rad(p.lat)) * 111320, ky = 110540;
    var ax = (A.lng - p.lng) * kx, ay = (A.lat - p.lat) * ky, bx = (B.lng - p.lng) * kx, by = (B.lat - p.lat) * ky;
    var dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
    var t = L2 > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L2)) : 0;
    var px = ax + t * dx, py = ay + t * dy;
    return { t: t, dist: Math.sqrt(px * px + py * py), lat: A.lat + t * (B.lat - A.lat), lng: A.lng + t * (B.lng - A.lng) };
  }

  function candidates(g, p, radius) {
    var i = Math.floor(p.lat / g.G), j = Math.floor(p.lng / g.G), seen = {}, out = [];
    for (var di = -1; di <= 1; di++) for (var dj = -1; dj <= 1; dj++) {
      (g.grid[(i + di) + ':' + (j + dj)] || []).forEach(function (idx) {
        if (seen[idx]) return; seen[idx] = 1;
        var s = g.segs[idx], pr = project(p, g.nodes[s.a], g.nodes[s.b]);
        if (pr.dist <= radius) out.push({ seg: idx, t: pr.t, dist: pr.dist, lat: pr.lat, lng: pr.lng });
      });
    }
    out.sort(function (x, y) { return x.dist - y.dist; });
    return out.slice(0, 8);
  }

  // Dijkstra acotado desde un candidato (sale por sus dos extremos) → distancias a nodos
  function dijkstra(g, src, maxD) {
    var dist = {}, prev = {}, heap = [];
    function push(n, d, pv) { if (dist[n] != null && dist[n] <= d) return; dist[n] = d; prev[n] = pv; heap.push([d, n]); }
    src.forEach(function (s) { push(s[0], s[1], null); });
    while (heap.length) {
      var mi = 0; for (var k = 1; k < heap.length; k++) if (heap[k][0] < heap[mi][0]) mi = k;
      var cur = heap.splice(mi, 1)[0];
      if (cur[0] > dist[cur[1]] || cur[0] > maxD) continue;
      (g.adj[cur[1]] || []).forEach(function (e) { push(e[0], cur[0] + e[1], cur[1]); });
    }
    return { dist: dist, prev: prev };
  }

  function route(g, c1, c2, maxD) {
    var s1 = g.segs[c1.seg], s2 = g.segs[c2.seg];
    if (c1.seg === c2.seg && c2.t >= c1.t) return { d: s1.len * (c2.t - c1.t), path: [[c1.lat, c1.lng], [c2.lat, c2.lng]] };
    if (c1.seg === c2.seg) return { d: s1.len * (c1.t - c2.t), path: [[c1.lat, c1.lng], [c2.lat, c2.lng]] };
    var D = dijkstra(g, [[s1.a, s1.len * c1.t], [s1.b, s1.len * (1 - c1.t)]], maxD);
    var best = null;
    [[s2.a, s2.len * c2.t], [s2.b, s2.len * (1 - c2.t)]].forEach(function (e) {
      if (D.dist[e[0]] == null) return;
      var tot = D.dist[e[0]] + e[1];
      if (!best || tot < best.d) best = { d: tot, end: e[0] };
    });
    if (!best) return null;
    var nodesPath = [], n = best.end;
    while (n != null) { nodesPath.unshift(n); n = D.prev[n]; }
    var path = [[c1.lat, c1.lng]].concat(nodesPath.map(function (id) { return [g.nodes[id].lat, g.nodes[id].lng]; })).concat([[c2.lat, c2.lng]]);
    return { d: best.d, path: path };
  }

  // points: [{lat,lng,acc,t}] (CLEAN). Devuelve { path: [[lat,lng]...], breaks, matched, unmatched }
  function match(g, points, opts) {
    opts = opts || {};
    var BETA = opts.beta || 60;
    var layers = points.map(function (p) {
      var acc = p.acc == null ? 25 : p.acc;
      var radius = Math.min(80, Math.max(35, 2 * acc));
      var cs = candidates(g, p, radius);
      var sigma = Math.max(acc, 8);
      cs.forEach(function (c) { c.em = -0.5 * Math.pow(c.dist / sigma, 2); });
      return cs;
    });
    var chains = [], cur = null;   // cadenas Viterbi independientes separadas por quiebres
    for (var i = 0; i < points.length; i++) {
      var L = layers[i];
      if (!L.length) { if (cur) chains.push(cur); cur = null; continue; }
      if (!cur) { cur = { idx: [i], score: [L.map(function (c) { return c.em; })], back: [L.map(function () { return -1; })], tr: [null] }; continue; }
      var pi = cur.idx[cur.idx.length - 1], PL = layers[pi], ps = cur.score[cur.score.length - 1];
      var straight = hav(points[pi], points[i]);
      var maxD = 3 * straight + 300;
      var sc = [], bk = [], trs = [];
      L.forEach(function (c, ci) {
        var best = -Infinity, bj = -1, btr = null;
        PL.forEach(function (pc, pj) {
          if (ps[pj] === -Infinity) return;
          var r = route(g, pc, c, maxD);
          if (!r || r.d > maxD) return;
          var v = ps[pj] + c.em - Math.abs(r.d - straight) / BETA;
          if (v > best) { best = v; bj = pj; btr = r; }
        });
        sc.push(best); bk.push(bj); trs.push(btr);
      });
      if (sc.every(function (x) { return x === -Infinity; })) { chains.push(cur); cur = { idx: [i], score: [L.map(function (c) { return c.em; })], back: [L.map(function () { return -1; })], tr: [null] }; continue; }
      cur.idx.push(i); cur.score.push(sc); cur.back.push(bk); cur.tr.push(trs);
    }
    if (cur) chains.push(cur);
    var path = [], matched = 0, breaks = 0;
    chains.forEach(function (ch, k) {
      var last = ch.score.length - 1, bj = 0, bv = -Infinity;
      ch.score[last].forEach(function (v, j) { if (v > bv) { bv = v; bj = j; } });
      var sel = [];
      for (var s = last; s >= 0; s--) { sel.unshift(bj); bj = ch.back[s][bj]; }
      var seg = [];
      for (var s2 = 0; s2 < sel.length; s2++) {
        if (s2 === 0) { var c0 = layers[ch.idx[0]][sel[0]]; seg.push([c0.lat, c0.lng]); }
        else seg = seg.concat(ch.tr[s2][sel[s2]].path.slice(1));
        matched++;
      }
      if (k > 0) breaks++;
      path = path.concat(seg);
    });
    return { path: path, matched: matched, unmatched: points.length - matched, breaks: breaks, chains: chains.length };
  }

  function pathLength(path) { var s = 0; for (var i = 1; i < path.length; i++) s += hav({ lat: path[i - 1][0], lng: path[i - 1][1] }, { lat: path[i][0], lng: path[i][1] }); return s; }

  return { buildGraph: buildGraph, match: match, pathLength: pathLength, candidates: candidates };
});
