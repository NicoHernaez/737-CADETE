// version-check.js — versión del teléfono del cadete vs el MANIFIESTO (/version.json) · v206 (rama feat/manifiesto-version).
// ES5 + UMD (window.CadeteVersion / module.exports). Lógica PURA → testeable en Node (test-harness-manifiesto.mjs).
//
//  · App (index.html): detectApk(window) va en cada fila de gps_debug (info.apk / info.apk_det) junto al info.build de siempre.
//    El APK carga la web en vivo, así que el JS no sabe el versionName nativo. Dos caminos:
//      1. UA "CadeteOKAPK/x.y" (capacitor.config.ts → android.appendUserAgent, lo toma el PRÓXIMO APK que se compile).
//      2. Huella de plugins nativos (APK ya instalados): PushNotifications entró en el shell 1.3 (2-sep, FCM);
//         BackgroundGeolocation sin push = shell 1.2 o anterior. 'plugins' = "al menos esa versión".
//  · Despacho: classify(reporte, manifiesto) → solo AVISO para el comercio. Nada de esto bloquea al cadete.
//  · gps_debug lo escribe anon: todo valor de ahí se trata como texto hostil (se parsea con regex estricta y el que lo
//    pinta en HTML lo escapa). Un valor que no parsea = "desconocido" (no alerta, no rompe).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CadeteVersion = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var DATO_VIEJO_MS = 14 * 24 * 3600 * 1000;   // reporte de hace más de 14 días = sin dato (no grita por un teléfono que no se usa)

  function webNum(b) {
    var m = /^v(\d{1,5})$/.exec(String(b == null ? '' : b).trim());
    return m ? parseInt(m[1], 10) : null;
  }
  function apkParts(v) {
    var m = /^(\d{1,3})(?:\.(\d{1,3}))?(?:\.(\d{1,3}))?$/.exec(String(v == null ? '' : v).trim());
    return m ? [parseInt(m[1], 10), parseInt(m[2] || '0', 10), parseInt(m[3] || '0', 10)] : null;
  }
  function apkCmp(a, b) {
    var x = apkParts(a), y = apkParts(b);
    if (!x || !y) return null;
    for (var i = 0; i < 3; i++) { if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1; }
    return 0;
  }

  function detectApk(win) {
    var cap = win && win.Capacitor;
    if (!cap || typeof cap.isNativePlatform !== 'function' || !cap.isNativePlatform()) return null;
    var ua = (win.navigator && win.navigator.userAgent) || '';
    var m = /CadeteOKAPK\/(\d{1,3}(?:\.\d{1,3}){0,2})/.exec(ua);
    if (m) return { v: m[1], det: 'ua' };
    if (typeof cap.isPluginAvailable !== 'function') return { v: null, det: 'desconocido' };
    var has = function (n) { try { return !!cap.isPluginAvailable(n); } catch (_) { return false; } };
    if (has('PushNotifications')) return { v: '1.3', det: 'plugins' };
    if (has('BackgroundGeolocation')) return { v: '1.2', det: 'plugins' };
    return { v: '1.0', det: 'plugins' };
  }

  // rep = { build, apk, apk_det, native, at } (la última fila de gps_debug del cadete) · man = version.json
  function classify(rep, man, nowMs) {
    var out = { k: 'sin_dato', webViejo: false, apkViejo: false, rep: rep || null };
    if (!rep || !man) return out;
    var at = rep.at ? new Date(rep.at).getTime() : NaN;
    if (!isFinite(at) || (nowMs || Date.now()) - at > DATO_VIEJO_MS) return out;
    var wn = webNum(rep.build), wmin = webNum(man.web_minimo);
    out.webViejo = wn != null && wmin != null && wn < wmin;
    var native = rep.native === true || rep.native === 'true';
    var amin = man.apk && man.apk.minimo;
    out.apkViejo = native && rep.apk != null && apkCmp(rep.apk, amin) === -1;
    out.webDesconocido = wn == null;
    out.k = (out.webViejo || out.apkViejo) ? 'bajo_minimo' : 'ok';
    return out;
  }

  return { webNum: webNum, apkParts: apkParts, apkCmp: apkCmp, detectApk: detectApk, classify: classify, DATO_VIEJO_MS: DATO_VIEJO_MS };
});
