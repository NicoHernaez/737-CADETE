// modo-reparto.js — MODO REPARTO del GPS nativo (Transistorsoft) atado a la Route Session R-1 (v202, rama feat/modo-reparto).
// ES5 + UMD (window.ModoReparto / module.exports). Lógica PURA con dependencias inyectadas → testeable en Node/Playwright.
//
// Qué hace
//  · Dos perfiles: NORMAL (= la config de hoy, byte a byte) y REPARTO (cada 5 s, cola local grande, batch al recuperar red).
//  · Entra a REPARTO cuando el servidor dice que el cadete tiene una ruta ABIERTA (delivery_routes.status='open', R-1),
//    y vuelve a NORMAL cuando la ruta se cierra. Fuente de verdad = delivery_routes; nada se infiere en el teléfono.
//  · Señales (la primera que llegue manda):
//      1. RESPUESTA de ingest-location (evento nativo `http`, responseText.reparto) — sin push, sin toque del cadete.
//      2. Red de seguridad: SELECT de delivery_routes al arrancar, al volver al frente y cada 60 s con la WebView viva.
//  · SOLO para pilotos: business_config.route_shadow.modo_reparto.staff_ids (jsonb existente, sin DDL).
//    Sin flag → nunca llama a setConfig → la config es exactamente la de hoy (rollback = sacar el id de la lista).
//  · TOPE de seguridad: 90 min SIN confirmación de ruta abierta → NORMAL. El reloj del tope SOLO corre con red:
//    sin Internet el modo se mantiene (el GPS sigue capturando a 5 s y encolando en el SQLite nativo; sube al volver).
//  · RED ≠ GPS: perder Internet NUNCA baja el modo ni dispara alerta de calidad (solo "sin conexión, N en cola").
//    GPS apagado / permiso / precisión / batería / frecuencia efectiva baja → alerta de calidad (gps_debug reparto_health).
//  · Cada cambio de modo queda en gps_debug {ev:'reparto_mode', on, motivo, route_id}.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ModoReparto = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var STORE_KEY = 'cadete_modo_reparto_v1';
  var TOPE_MS = 90 * 60 * 1000;          // 90 min ≈ 1,35× la ruta más larga vista (67 min) y 2,6× la media (34 min)
  var CHECK_MS = 60 * 1000;              // red de seguridad: SELECT de la ruta cada 60 s (solo con WebView viva)
  var HEALTH_MS = 5 * 60 * 1000;         // chequeo de salud del teléfono cada 5 min en REPARTO
  var MIN_PTS_MIN = 6;                   // frecuencia efectiva mínima aceptable en REPARTO (esperado 12/min)

  // NORMAL = exactamente los valores de _startNativeTracking hoy (index.html v200). No tocar sin tocar allá.
  var NORMAL = {
    desiredAccuracy: -1, disableStopDetection: true, distanceFilter: 0,
    locationUpdateInterval: 30000, fastestLocationUpdateInterval: 10000,
    stopTimeout: 5, heartbeatInterval: 60,
    batchSync: false, autoSyncThreshold: 0, maxRecordsToPersist: 200,
    notification: { title: 'Cadete OK activo', text: 'Registrando tus entregas en tiempo real' }
  };
  // REPARTO — justificación en docs/MODO-REPARTO.md §Perfil
  var REPARTO = {
    desiredAccuracy: -1,                 // HIGH (GPS). Ya es el máximo en Android; NAVIGATION (-2) es iOS.
    disableStopDetection: true,          // parado en la puerta TAMBIÉN tiene que postear (dwell de auto-entrega)
    distanceFilter: 0,                   // por TIEMPO, no por distancia: con >0 un cadete parado deja de postear
    locationUpdateInterval: 5000,        // 5 s ≈ 40 m a 30 km/h → ≥2 puntos por cuadra de Pico (~100-120 m)
    fastestLocationUpdateInterval: 5000, // tope de frecuencia (no más de 1 cada 5 s → batería/datos acotados)
    stopTimeout: 5, heartbeatInterval: 60,
    batchSync: true, maxBatchSize: 50,   // en vivo manda de a 1; al volver la red vacía la cola de a 50 por POST
    autoSyncThreshold: 0,
    maxRecordsToPersist: 5000,           // 5000 × 5 s ≈ 7 h sin red sin perder un punto (hoy: 200 ≈ 1,5 h a 30 s)
    maxDaysToPersist: 3,
    notification: { title: 'Cadete OK · en reparto', text: 'Registrando tu recorrido en alta precisión' }
  };
  // Pilotos: aun en NORMAL conservan la cola grande, para que al salir de REPARTO no se poden puntos sin subir.
  var PILOTO_PERSIST = { maxRecordsToPersist: 5000, maxDaysToPersist: 3 };

  function assign(a) { for (var i = 1; i < arguments.length; i++) { var s = arguments[i]; if (s) for (var k in s) a[k] = s[k]; } return a; }

  function create(deps) {
    var d = deps || {};
    var now = d.now || function () { return Date.now(); };
    var storage = d.storage || null;
    var log = d.log || function () {};
    var bg = d.bgGeo || null;                       // Capacitor.Plugins.BackgroundGeolocation (null en web/iPhone)
    var native = !!bg;
    var st = load() || { mode: 'normal', route_id: null, since: null, lastConfirmAt: null, onlineMs: 0, lastTick: null };
    var pilot = !!(d.pilot != null ? d.pilot : st.pilot);
    var online = true;
    var lastCheckAt = 0, lastHealthAt = 0, locTimes = [], webWarnedRoute = null, lastNetLog = null;

    function load() { try { var r = storage && storage.getItem(STORE_KEY); return r ? JSON.parse(r) : null; } catch (_) { return null; } }
    function save() { try { st.pilot = pilot; storage && storage.setItem(STORE_KEY, JSON.stringify(st)); } catch (_) {} }

    function profile(mode) {
      if (mode === 'reparto') return assign({}, REPARTO);
      return assign({}, NORMAL, pilot ? PILOTO_PERSIST : null);
    }

    function apply(mode, motivo, routeId) {
      var prev = st.mode;
      st.mode = mode;
      if (mode === 'reparto') { st.route_id = routeId || st.route_id; st.since = st.since || now(); }
      else { st.route_id = null; st.since = null; st.lastConfirmAt = null; st.onlineMs = 0; }
      save();
      if (prev === mode) return Promise.resolve(false);
      log('reparto_mode', { on: mode === 'reparto', motivo: motivo, route_id: routeId || null, native: native });
      if (!native || typeof bg.setConfig !== 'function') return Promise.resolve(true);
      return Promise.resolve(bg.setConfig({ options: profile(mode) })).then(function () { return true; }, function (e) {
        log('reparto_setconfig_err', { error: String((e && e.message) || e), mode: mode });
        return true;
      });
    }

    // ── API ───────────────────────────────────────────────────────────
    // Config para ready(): parte de la cfg de hoy y le pisa el perfil vigente. ready() corre con reset:true en cada
    // apertura → si la ruta sigue abierta (estado persistido y vigente) arranca DIRECTO en REPARTO, sin bache.
    function readyConfig(cfg) {
      var mode = (pilot && st.mode === 'reparto' && !expired()) ? 'reparto' : 'normal';
      if (mode === 'normal' && st.mode === 'reparto') {   // sin setConfig: ready() ya aplica la cfg que devolvemos
        log('reparto_mode', { on: false, motivo: pilot ? 'tope_al_abrir' : 'piloto_off', route_id: st.route_id, native: native });
        st = { mode: 'normal', route_id: null, since: null, lastConfirmAt: null, onlineMs: 0, lastTick: null }; save();
      }
      if (!pilot) return cfg;                        // sin flag: EXACTAMENTE la config de hoy
      return assign({}, cfg, profile(mode));
    }

    function expired() { return st.mode === 'reparto' && st.onlineMs >= TOPE_MS; }

    // Señal de ruta: {open, route_id} desde la respuesta de ingest-location o desde el SELECT.
    function signal(sig, source) {
      if (!sig) return Promise.resolve(false);
      // iPhone / web: no hay motor nativo → alerta explícita UNA vez por ruta, piloto o no (nada en silencio).
      if (sig.open && !native && webWarnedRoute !== sig.route_id) {
        webWarnedRoute = sig.route_id;
        log('reparto_health', { issues: ['sin_motor_nativo'], route_id: sig.route_id || null, detalle: 'web/iPhone: el GPS se duerme con pantalla bloqueada o en otra app' });
      }
      if (!pilot) return st.mode === 'reparto' ? apply('normal', 'piloto_off') : Promise.resolve(false);
      if (sig.open) {
        st.lastConfirmAt = now(); st.onlineMs = 0; st.lastTick = now();
        return apply('reparto', 'ruta_abierta:' + source, sig.route_id);
      }
      return st.mode === 'reparto' ? apply('normal', 'ruta_cerrada:' + source) : Promise.resolve(false);
    }

    // Evento nativo `http` de Transistorsoft. Respuesta de ingest-location: {inserted, reparto:{route_open, route_id}}.
    function onHttp(res) {
      var ok = !!(res && res.success);
      var status = res && res.status;
      setOnline(ok || (status != null && status > 0), 'http');   // status 0 / sin respuesta = sin red
      if (!ok || !res.responseText) return Promise.resolve(false);
      var body = null; try { body = JSON.parse(res.responseText); } catch (_) {}
      if (!body || !body.reparto) return Promise.resolve(false);   // edge viejo sin el campo → no cambia nada
      return signal({ open: !!body.reparto.route_open, route_id: body.reparto.route_id || null }, 'http');
    }

    function setOnline(v, source) {
      tick();
      if (online === !!v) return;
      online = !!v;
      if (st.mode === 'reparto' && lastNetLog !== online) {
        lastNetLog = online;
        log('reparto_red', { online: online, source: source || null, route_id: st.route_id });   // RED: informativo, no baja el modo
      }
    }

    // Reloj del tope: suma solo el tiempo CON red. Llamar seguido (location/heartbeat/intervalo).
    function tick() {
      var t = now();
      if (st.mode === 'reparto' && st.lastTick != null && online) st.onlineMs += Math.max(0, Math.min(t - st.lastTick, 5 * 60 * 1000));
      st.lastTick = t;
      if (expired()) { apply('normal', 'tope_90min_sin_confirmacion'); return true; }
      save();
      return false;
    }

    // Red de seguridad periódica (WebView viva): consulta ruta + flag. fetchState → {pilot, route:{open, route_id}} | null.
    function check(source, force) {
      tick();
      if (!d.fetchState) return Promise.resolve(false);
      if (!force && now() - lastCheckAt < CHECK_MS) return Promise.resolve(false);
      if (!online && !force) return Promise.resolve(false);
      lastCheckAt = now();
      return Promise.resolve(d.fetchState()).then(function (s) {
        if (!s) return false;                                 // falla de red/servidor: se mantiene el modo vigente
        if (s.pilot != null && !!s.pilot !== pilot) {
          pilot = !!s.pilot; save();
          log('reparto_piloto', { pilot: pilot });
          // recién habilitado: agrandar la cola local YA (sin tocar frecuencia) para no podar puntos sin subir
          if (pilot && native && typeof bg.setConfig === 'function') { try { bg.setConfig({ options: assign({}, PILOTO_PERSIST) }); } catch (_) {} }
        }
        return signal(s.route || { open: false }, source || 'check');
      }, function () { setOnline(false, 'check'); return false; });
    }

    function onLocation() {
      var t = now(); locTimes.push(t);
      while (locTimes.length && t - locTimes[0] > 120000) locTimes.shift();
      return tick();
    }

    // Salud del TELÉFONO (no de la red). providerState: {enabled, status, gps, accuracyAuthorization}; battery: bool ignorando
    // optimizaciones; powerSave: bool. Devuelve la lista de problemas y la registra (nada en silencio).
    function health(info) {
      info = info || {};
      var issues = [];
      var ps = info.provider || {};
      if (ps.enabled === false) issues.push('gps_apagado');
      if (ps.status != null && ps.status !== 3) issues.push('permiso_no_siempre');          // 3 = ALWAYS
      if (ps.accuracyAuthorization === 1) issues.push('ubicacion_imprecisa');                // Android 12+ "aproximada"
      if (ps.gps === false && ps.enabled !== false) issues.push('sin_proveedor_gps');
      if (info.battery === false) issues.push('optimizacion_bateria');
      if (info.powerSave === true) issues.push('ahorro_energia');
      if (st.mode === 'reparto' && st.since && now() - st.since > 120000) {
        var perMin = locTimes.length / 2;
        if (perMin < MIN_PTS_MIN) issues.push('frecuencia_baja:' + perMin.toFixed(1) + '/min');
      }
      if (!native) issues.push('sin_motor_nativo');
      lastHealthAt = now();
      log('reparto_health', { issues: issues, mode: st.mode, route_id: st.route_id, online: online, queue: info.queue != null ? info.queue : null, model: info.model || null });
      return issues;
    }
    function healthDue() { return st.mode === 'reparto' && now() - lastHealthAt >= HEALTH_MS; }

    function reset(motivo) {   // logout / cambio de cadete
      var was = st.mode;
      st = { mode: 'normal', route_id: null, since: null, lastConfirmAt: null, onlineMs: 0, lastTick: null };
      try { storage && storage.removeItem(STORE_KEY); } catch (_) {}
      if (was === 'reparto') log('reparto_mode', { on: false, motivo: motivo || 'logout', route_id: null, native: native });
      if (native && was === 'reparto' && typeof bg.setConfig === 'function') { try { bg.setConfig({ options: profile('normal') }); } catch (_) {} }
    }

    return {
      readyConfig: readyConfig, signal: signal, onHttp: onHttp, setOnline: setOnline, tick: tick, check: check,
      onLocation: onLocation, health: health, healthDue: healthDue, reset: reset,
      setPilot: function (v) { pilot = !!v; save(); if (!pilot && st.mode === 'reparto') return apply('normal', 'piloto_off'); return Promise.resolve(false); },
      state: function () { return { mode: st.mode, route_id: st.route_id, since: st.since, onlineMs: st.onlineMs, pilot: pilot, online: online, native: native }; },
      profile: profile
    };
  }

  return { create: create, NORMAL: NORMAL, REPARTO: REPARTO, PILOTO_PERSIST: PILOTO_PERSIST, TOPE_MS: TOPE_MS, CHECK_MS: CHECK_MS, STORE_KEY: STORE_KEY };
});
