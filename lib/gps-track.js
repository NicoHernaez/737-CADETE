// gps-track.js — capas RAW → CLEAN del recorrido de un cadete (Modo Reparto, v202, rama feat/modo-reparto).
// ES5 + UMD (window.GpsTrack en browser, module.exports en Node). Sin dependencias. NO escribe nada:
// RAW (delivery_locations) queda intacto en la base; CLEAN se calcula al vuelo donde se dibuja.
//
// Reglas de CLEAN (umbrales justificados con los datos reales de las 3 rutas R-1 de Manuel 6/7-oct, J7 nativo):
//  R1 DUPLICADOS  — mismo fix posteado dos veces: el POST nativo (recorded_at real, battery) + geofence.js que
//                   re-postea el mismo fix del listener nativo con la app al frente (speed -1, battery null,
//                   recorded_at null → created_at ~1 s después). 30-40 % de los puntos de la ruta larga son
//                   ese eco. Regla: ≤ DUP_M (3 m) y ≤ DUP_MS (5 s) del anterior → se queda el que trae batería.
//  R2 PRECISIÓN   — accuracy > ACC_MAX_M (65 m) fuera. Datos: p50 ≈ 18 m, p90 ≈ 35 m; los peores (72, 76, 88 m)
//                   son los que tiran la línea a la manzana de al lado. El motor de auto-entrega usa 100 m (otra
//                   pregunta: "¿estuvo cerca?"); para DIBUJAR la calle hace falta más fino.
//  R3 VELOCIDAD   — velocidad implícita imposible respecto del último punto válido: (dist − accA − accB) / dt
//                   > V_MAX_MS (25 m/s = 90 km/h; una moto en Pico no pasa de ~60 km/h). Caso real: eco viejo a
//                   600 m en 11 s (55 m/s) que dibujaba un pico de ida y vuelta al local.
//  R4 IDA-VUELTA  — pico A→B→C con giro < SPIKE_DEG (35°), AB y BC > SPIKE_M (40 m) y AC < 0,5·min(AB,BC) en
//                   menos de SPIKE_MS (90 s): B fuera. Es el "zigzag" de un fix suelto lateral.
//  R5 PARADO      — racimo de puntos dentro de max(acc, STAY_M=20 m) del ancla durante ≥ STAY_MS (60 s) → un solo
//                   punto (centroide ponderado por 1/acc²) con t de entrada y salida. Mata la "estrella" en el local
//                   (Manuel: 15 min esperando = 30 puntos con 2-10 m de jitter) y en cada puerta.
//  R6 SUAVIZADO   — solo cuando el muestreo es denso (dt ≤ SMOOTH_MAX_DT_MS = 15 s, o sea Modo Reparto a 5 s):
//                   promedio de 3 ponderado por 1/acc². Con 30-40 s entre puntos (modo normal) suavizar CORTA
//                   ESQUINAS: ahí no se suaviza y la reconstrucción la hace MATCHED.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GpsTrack = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var P = {
    DUP_M: 3, DUP_MS: 5000,
    ACC_MAX_M: 65,
    V_MAX_MS: 25,
    SPIKE_DEG: 35, SPIKE_M: 40, SPIKE_MS: 90000,
    STAY_M: 20, STAY_MS: 60000,
    SMOOTH_MAX_DT_MS: 15000,
    GAP_MS: 60000          // hueco "sin GPS" para métricas (modo reparto pide ≤ 60 s)
  };

  function rad(d) { return d * Math.PI / 180; }
  function hav(a, b) {
    var R = 6371000, dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
    var s = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
  }
  function bearing(a, b) {
    var y = Math.sin(rad(b.lng - a.lng)) * Math.cos(rad(b.lat));
    var x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lng - a.lng));
    return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
  }
  function turn(a, b, c) { var d = Math.abs(bearing(b, a) - bearing(b, c)); return d > 180 ? 360 - d : d; } // ángulo en B
  function acc(p) { return (p.acc == null || p.acc < 0) ? 30 : p.acc; }

  // Normaliza filas de delivery_locations (o del fixture) a {t, lat, lng, acc, spd, bat, c, src}.
  function fromRows(rows) {
    return (rows || []).map(function (r) {
      var t = r.recorded_at || r.created_at || r.t;
      return {
        t: typeof t === 'number' ? t : new Date(t).getTime(),
        c: r.created_at ? new Date(r.created_at).getTime() : (r.c || null),
        lat: Number(r.latitude != null ? r.latitude : r.lat), lng: Number(r.longitude != null ? r.longitude : r.lng),
        acc: r.accuracy != null ? Number(r.accuracy) : (r.acc != null ? r.acc : null),
        spd: r.speed != null ? Number(r.speed) : (r.spd != null ? r.spd : null),
        bat: r.battery_level != null ? r.battery_level : (r.bat != null ? r.bat : null),
        src: (r.battery_level != null || (r.bat != null && r.bat >= 0)) ? 'native' : 'js'
      };
    }).filter(function (p) { return isFinite(p.lat) && isFinite(p.lng) && isFinite(p.t); })
      .sort(function (a, b) { return a.t - b.t; });
  }

  function clean(points, opts) {
    var o = {}, k; for (k in P) o[k] = P[k]; if (opts) for (k in opts) o[k] = opts[k];
    var log = { in: points.length, dup: 0, acc: 0, speed: 0, spike: 0, stay_in: 0, stay_out: 0, smoothed: 0 };
    // R1 duplicados
    var a = [];
    points.forEach(function (p) {
      var q = a[a.length - 1];
      if (q && Math.abs(p.t - q.t) <= o.DUP_MS && hav(p, q) <= o.DUP_M) {
        log.dup++;
        if (q.src !== 'native' && p.src === 'native') a[a.length - 1] = p;   // se queda el nativo
        return;
      }
      a.push(p);
    });
    // R2 precisión
    var b = a.filter(function (p) { if (p.acc != null && p.acc > o.ACC_MAX_M) { log.acc++; return false; } return true; });
    // R3 velocidad implícita imposible (contra el último válido)
    var c = [];
    b.forEach(function (p) {
      var q = c[c.length - 1];
      if (q) {
        var dt = (p.t - q.t) / 1000;
        var d = Math.max(0, hav(p, q) - acc(p) - acc(q));
        if (dt > 0 && d / dt > o.V_MAX_MS) { log.speed++; return; }
      }
      c.push(p);
    });
    // R4 ida-vuelta (una pasada; repetir mientras saque)
    var changed = true, d4 = c;
    while (changed) {
      changed = false;
      var out = [];
      for (var i = 0; i < d4.length; i++) {
        var A = out[out.length - 1], B = d4[i], C = d4[i + 1];
        if (A && C && (C.t - A.t) <= o.SPIKE_MS) {
          var ab = hav(A, B), bc = hav(B, C), ac = hav(A, C);
          if (ab > o.SPIKE_M && bc > o.SPIKE_M && ac < 0.5 * Math.min(ab, bc) && turn(A, B, C) < o.SPIKE_DEG) { log.spike++; changed = true; continue; }
        }
        out.push(B);
      }
      d4 = out;
    }
    // R5 parado: racimos → 1 punto
    var e = [], j = 0;
    while (j < d4.length) {
      var anc = d4[j], k2 = j + 1;
      while (k2 < d4.length && hav(anc, d4[k2]) <= Math.max(o.STAY_M, Math.min(acc(d4[k2]), 35))) k2++;
      var span = d4[k2 - 1].t - anc.t;
      if (k2 - j >= 3 && span >= o.STAY_MS) {
        var sw = 0, la = 0, ln = 0;
        for (var m = j; m < k2; m++) { var w = 1 / Math.pow(acc(d4[m]), 2); sw += w; la += d4[m].lat * w; ln += d4[m].lng * w; }
        var cen = { lat: la / sw, lng: ln / sw };
        e.push({ t: anc.t, lat: cen.lat, lng: cen.lng, acc: acc(anc), stay: true, t_out: d4[k2 - 1].t, n: k2 - j });
        e.push({ t: d4[k2 - 1].t, lat: cen.lat, lng: cen.lng, acc: acc(d4[k2 - 1]), stay: true, n: 0 });
        log.stay_in += (k2 - j); log.stay_out += 2;
        j = k2;
      } else { e.push(anc); j++; }
    }
    // R6 suavizado solo con muestreo denso
    var f = e.map(function (p, i2) {
      var A2 = e[i2 - 1], C2 = e[i2 + 1];
      if (!A2 || !C2 || p.stay || A2.stay || C2.stay) return p;
      if ((p.t - A2.t) > o.SMOOTH_MAX_DT_MS || (C2.t - p.t) > o.SMOOTH_MAX_DT_MS) return p;
      var ws = [A2, p, C2].map(function (x) { return 1 / Math.pow(acc(x), 2); });
      var s = ws[0] + ws[1] + ws[2];
      log.smoothed++;
      return { t: p.t, lat: (A2.lat * ws[0] + p.lat * ws[1] + C2.lat * ws[2]) / s, lng: (A2.lng * ws[0] + p.lng * ws[1] + C2.lng * ws[2]) / s, acc: p.acc, smoothed: true };
    });
    log.out = f.length;
    return { points: f, log: log };
  }

  function distance(points) { var s = 0; for (var i = 1; i < points.length; i++) s += hav(points[i - 1], points[i]); return s; }

  // Métricas del pedido de Nico, sobre una ventana [t0, t1] (ms). "válido" = sobrevive a CLEAN R1-R4.
  function metrics(raw, t0, t1, opts) {
    var o = {}, k; for (k in P) o[k] = P[k]; if (opts) for (k in opts) o[k] = opts[k];
    var w = raw.filter(function (p) { return p.t >= t0 && p.t <= t1; });
    var cl = clean(w, opts);
    // válidos: los que pasan R1-R4 (antes de colapsar parados)
    var valid = w.length - cl.log.dup - cl.log.acc - cl.log.speed - cl.log.spike;
    var mins = Math.max((t1 - t0) / 60000, 1 / 60);
    var accs = w.map(function (p) { return p.acc; }).filter(function (x) { return x != null && x >= 0; }).sort(function (x, y) { return x - y; });
    var q = function (pct) { return accs.length ? accs[Math.min(accs.length - 1, Math.floor(pct * accs.length))] : null; };
    var ts = [t0].concat(w.map(function (p) { return p.t; })).concat([t1]).sort(function (x, y) { return x - y; });
    var maxGap = 0; for (var i = 1; i < ts.length; i++) maxGap = Math.max(maxGap, ts[i] - ts[i - 1]);
    var lagged = w.filter(function (p) { return p.c && p.c - p.t > 120000; }).length;   // subidos >2 min tarde = cola offline sincronizada
    return {
      minutes: +mins.toFixed(1), raw_pts: w.length, valid_pts: valid, valid_per_min: +(valid / mins).toFixed(2),
      acc_p50: q(0.5), acc_p90: q(0.9), max_gap_s: Math.round(maxGap / 1000),
      dist_raw_m: Math.round(distance(w)), dist_clean_m: Math.round(distance(cl.points)),
      late_synced: lagged, clean_log: cl.log
    };
  }

  // Cobertura de una entrega: puntos a ≤ r m del destino entre delivering_at y delivered_at (+ margen).
  function coverage(raw, order, r) {
    r = r || 50;
    var dest = { lat: order.lat, lng: order.lng };
    var w = raw.filter(function (p) { return p.t >= order.delivering_at && p.t <= order.delivered_at + 60000; });
    var near = w.filter(function (p) { return hav(p, dest) <= r; });
    var minD = w.reduce(function (m, p) { return Math.min(m, hav(p, dest)); }, Infinity);
    var span = near.length ? (near[near.length - 1].t - near[0].t) / 1000 : 0;
    return { n: order.n, near_pts: near.length, near_span_s: Math.round(span), min_dist_m: isFinite(minD) ? Math.round(minD) : null, auto: !!order.auto, dudoso: !!order.dudoso };
  }

  return { PARAMS: P, hav: hav, bearing: bearing, fromRows: fromRows, clean: clean, distance: distance, metrics: metrics, coverage: coverage };
});
