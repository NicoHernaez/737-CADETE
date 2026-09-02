// ============================================================
// permisos.js — capítulo "DEJÁ TU TELÉFONO LISTO" del onboarding del cadete (2-sep-2026, laudo Nico)
// ============================================================
// Reemplaza la lista de permisos (renderPerms v19/v20) por una EXPERIENCIA: un permiso por pantalla con la fórmula
//   historia (qué ganás vos) → "así tiene que quedar" → botón que abre el ajuste → verificación al volver → festejo.
//   1 · Ubicación, siempre     (verificable: Permissions API + re-check al volver de Ajustes)
//   2 · Batería sin restricciones (APK: abre el diálogo del sistema; web: camino a mano; se confirma "Ya lo hice")
//   3 · Retoques de tu marca   (los pasos finos de guias-gps.js: plegado lo hecho, abierto lo pendiente, con "Cómo llegar")
//   4 · Probá tu GPS           (lo hace el wizard, paso E3: onDone)
// Verde honesto: lo verificable se VERIFICA; lo demás queda "confirmado por vos", nunca "verificado".
// Spec: docs/SPEC-ONBOARDING-PERMISOS-EXPERIENCIA.md · diseño: .superdesign (drafts Ubicación/Batería/Retoques).
// Contrato: window.CADETE_PERMISOS.mount(rootEl, { D, guides, bg, onDone, onSkip, onGoInstall, onProgress })
//   D = detección del wizard (brand, model, androidVer, isNative, isAndroid) · guides = CADETE_GPS.GUIDES
//   bg = Capacitor.Plugins.BackgroundGeolocation (APK) o null. Reusa el CSS `.ar-scope` de arranque.js.
// ES5 a propósito (WebViews viejos). Sin dependencias.
// ============================================================
(function (global) {
  'use strict';

  var CSS = ''
    + '.pm-scope .pm-diag{background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.1);border-radius:12px;padding:11px 13px;display:flex;flex-direction:column;gap:9px}'
    + '.pm-scope .pm-radio{display:flex;align-items:center;gap:10px;font-size:14px}'
    + '.pm-scope .pm-radio i{width:18px;height:18px;border-radius:50%;border:1px solid #a3a3a3;display:inline-flex;align-items:center;justify-content:center;flex:0 0 18px}'
    + '.pm-scope .pm-radio.on i{border-color:#4ade80}.pm-scope .pm-radio.on i::after{content:"";width:10px;height:10px;border-radius:50%;background:#4ade80}'
    + '.pm-scope .pm-radio.off{opacity:.5}'
    + '.pm-scope .pm-tgl{display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:14px;border-top:1px solid rgba(255,255,255,.06);padding-top:9px}'
    + '.pm-scope .tgl{flex:0 0 auto;width:40px;height:22px;border-radius:11px;background:#3f3f46;position:relative}'
    + '.pm-scope .tgl::after{content:"";position:absolute;top:2px;left:2px;width:18px;height:18px;border-radius:50%;background:#a1a1aa}'
    + '.pm-scope .tgl.on{background:#22c55e}.pm-scope .tgl.on::after{left:20px;background:#fff}'
    + '.pm-scope .pm-estado{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;font-size:12px;color:#a3a3a3}'
    + '.pm-scope details.pm-ruta{border-radius:12px}.pm-scope details.pm-ruta summary{cursor:pointer;list-style:none;font-size:12px;color:#737373;font-weight:600;padding:6px 0}'
    + '.pm-scope details.pm-ruta summary::-webkit-details-marker{display:none}'
    + '.pm-scope .ruta{font-size:12.5px;color:#cbd5e1;background:rgba(255,255,255,.05);border-radius:10px;padding:9px 12px;line-height:1.7}.pm-scope .ruta b{color:#fff}'
    + '.pm-scope .pm-item{border:1px solid rgba(255,255,255,.08);border-radius:14px;padding:12px 14px;background:rgba(255,255,255,.03)}'
    + '.pm-scope .pm-item.pend{border-color:rgba(245,158,11,.35)}.pm-scope .pm-item.hecho{opacity:.75}'
    + '.pm-scope .pm-num{flex:0 0 24px;width:24px;height:24px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:800;background:rgba(245,158,11,.25);color:#fbbf24}'
    + '.pm-scope .pm-num.ok{background:rgba(52,211,153,.25);color:#34d399}'
    + '.pm-scope .pm-pills{display:flex;flex-wrap:wrap;gap:6px}'
    + '.pm-scope .pm-pill{padding:5px 10px;border-radius:999px;font-size:12px;font-weight:600;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.05);color:#fff;font-family:inherit;cursor:pointer}'
    + '.pm-scope .pm-pill.on{border-color:#dc2626;background:rgba(220,38,38,.25)}'
    + '.pm-scope .pm-btn2{display:flex;gap:8px}.pm-scope .pm-btn2 button{flex:1;padding:9px 12px;border-radius:10px;font-size:12.5px;font-weight:700;font-family:inherit;cursor:pointer}'
    + '.pm-scope .pm-abrir{background:rgba(220,38,38,.85);color:#fff;border:none}.pm-scope .pm-hice{background:rgba(255,255,255,.07);color:#fff;border:1px solid rgba(255,255,255,.2)}'
    + '.pm-scope .pm-hice.on{background:rgba(34,197,94,.15);color:#4ade80;border-color:rgba(34,197,94,.4)}';

  var MASCOT = '/assets/brand/mascot-casco-v2.webp';
  var NOMBRE = { samsung: 'Samsung', motorola: 'Motorola', xiaomi: 'Xiaomi', tcl: 'TCL / otros', generico: 'tu equipo' };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  function mount(root, opts) {
    opts = opts || {};
    var D = opts.D || {}, G = opts.guides || {}, bg = opts.bg || null;
    var progreso = function (ev, data) { try { if (opts.onProgress) opts.onProgress(ev, data || {}); } catch (_) {} };
    var reduce = false; try { reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (_) {}
    if (global.CADETE_ARRANQUE && global.CADETE_ARRANQUE.injectCSS) global.CADETE_ARRANQUE.injectCSS(); // CSS compartido .ar-scope
    else console.warn('[permisos] arranque.js no cargó: el capítulo se ve sin el estilo compartido');
    if (!document.getElementById('pm-css')) { var st = document.createElement('style'); st.id = 'pm-css'; st.textContent = CSS; document.head.appendChild(st); }
    root.className = (root.className ? root.className + ' ' : '') + 'ar-scope pm-scope';

    // ── estado ──
    var brand = localStorage.getItem('onboard_brand_override') || D.brand || 'generico';
    if (!G[brand]) brand = 'generico';
    var hechos = {}; try { hechos = JSON.parse(localStorage.getItem('onboard_gps_steps_v1') || '{}'); } catch (_) {}
    // 'bat' no depende de la marca (es el mismo ajuste en todo Android) → se guarda en un cajón común;
    // los retoques sí son por marca (cambiar de marca cambia la lista).
    function cajon(id) { return id === 'bat' ? '_comun' : brand; }
    function marcado(id) { return !!((hechos[cajon(id)] || {})[id]); }
    function marcar(id, v) { var c = cajon(id); hechos[c] = hechos[c] || {}; hechos[c][id] = !!v; try { localStorage.setItem('onboard_gps_steps_v1', JSON.stringify(hechos)); } catch (_) {} }
    var loc = null; // null = sin verificar · true/false = estado REAL (Permissions API)
    var paso = 'loc';
    var v11 = D.androidVer && parseInt(D.androidVer, 10) <= 11;

    function guia() { return G[brand] || G.generico || { steps: [], quirks: [] }; }
    function stepDe(id) { var s = guia().steps; for (var i = 0; i < s.length; i++) if (s[i].id === id) return s[i]; return null; }
    function retoques() { return guia().steps.filter(function (s) { return s.id !== 'loc' && s.id !== 'bat'; }); }
    function retoquesHechos() { return retoques().filter(function (s) { return marcado(s.id); }).length; }

    // ── shell ──
    root.innerHTML = ''
      + '<div style="display:flex;flex-direction:column;gap:14px">'
      + '<div class="ar-chips" id="pm-chips"><span class="ar-chip on" data-c="loc">📍 Ubicación</span><span class="ar-chip" data-c="bat">🔋 Batería</span><span class="ar-chip" data-c="ret">⚙️ Retoques</span><span class="ar-chip" data-c="gps">📡 Probá tu GPS</span></div>'
      + '<div class="ar-sub" id="pm-sub"></div>'
      + '<div class="ar-guia"><div class="ar-av" id="pm-av"><img src="' + MASCOT + '" alt=""></div><div class="ar-globo" id="pm-globo"></div></div>'
      + (D.isNative ? '' : '<div class="card" style="padding:10px 14px;display:flex;align-items:center;justify-content:space-between;gap:10px;border-color:rgba(245,158,11,.35)"><div style="font-size:12.5px;color:#e5e5e5;line-height:1.4">Estás en el navegador. <b>Con la app instalada</b>, estos botones abren la pantalla justa.</div><button type="button" class="ar-btn ar-ghost" id="pm-instalar" style="width:auto;padding:8px 12px;font-size:12.5px;white-space:nowrap">📦 Instalar</button></div>')
      + '<div id="pm-body"></div>'
      + '</div>';
    var $ = function (id) { return root.querySelector('#' + id); };
    function globo(t, feliz) { $('pm-globo').textContent = t; $('pm-av').className = 'ar-av' + (feliz ? ' feliz' : ''); }
    function chips() {
      var est = { loc: loc === true ? 'ok' : '', bat: marcado('bat') ? 'ok' : '', ret: (retoques().length && retoquesHechos() === retoques().length) ? 'ok' : '', gps: '' };
      Array.prototype.forEach.call(root.querySelectorAll('#pm-chips .ar-chip'), function (c) { var k = c.getAttribute('data-c'); c.className = 'ar-chip' + (k === paso ? ' on' : (est[k] ? ' ' + est[k] : '')); if (k === 'ret') c.textContent = '⚙️ Retoques de ' + NOMBRE[brand]; });
    }
    if ($('pm-instalar')) $('pm-instalar').addEventListener('click', function () { if (opts.onGoInstall) opts.onGoInstall(); });

    // ── verificación REAL de ubicación (Permissions API) + bucle al volver de Ajustes ──
    function refreshLoc() {
      if (!navigator.permissions || !navigator.permissions.query) return;
      try {
        navigator.permissions.query({ name: 'geolocation' }).then(function (st) {
          var g = st.state === 'granted';
          if (g !== loc) { var antes = loc; loc = g; if (paso === 'loc') { render(); if (g && antes !== null) { globo('¡Eso! Ya se marcan solas.', true); progreso('loc_verificado'); } } else chips(); }
          st.onchange = function () { var g2 = st.state === 'granted'; if (g2 !== loc) { loc = g2; if (paso === 'loc') render(); else chips(); } };
        }).catch(function () {});
      } catch (_) {}
    }
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') refreshLoc(); });
    function pedirLoc() {
      progreso('abrir', { paso: 'loc' });
      if (bg && bg.requestPermission) { try { bg.requestPermission().then(refreshLoc).catch(refreshLoc); return; } catch (_) {} }
      if (!navigator.geolocation) { globo('Este navegador no tiene GPS. Probá desde la app.', false); return; }
      navigator.geolocation.getCurrentPosition(function () { loc = true; render(); globo('¡Eso! Ya se marcan solas.', true); progreso('loc_verificado'); },
        function () { loc = false; render(); globo('Todavía figura sin permiso. Abrí Ajustes con el camino de abajo y volvé: se re-verifica solo.', false); },
        { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 });
    }
    // ── abrir ajustes del sistema (APK) ──
    function abrirNativo(accion, cb) {
      if (!bg || !bg.showSettings) { cb(false); return; }
      try { var p = bg.showSettings({ action: accion }); if (p && p.then) p.then(function () { cb(true); }).catch(function () { cb(false); }); else cb(true); } catch (_) { cb(false); }
    }

    // ── piezas ──
    function historia(lineas) { return '<div class="card" style="padding:14px 16px;display:flex;flex-direction:column;gap:9px"><div class="ar-lbl">Qué ganás vos</div>' + lineas.map(function (l) { return '<div style="display:flex;gap:10px;font-size:14px;line-height:1.35"><span style="color:#4ade80;font-weight:700">✓</span><span>' + l + '</span></div>'; }).join('') + '</div>'; }
    function rutaHTML(st, abierta) {
      if (!st) return '';
      return '<details class="pm-ruta"' + (abierta ? ' open' : '') + '><summary>Ver el camino a mano ▾</summary><div class="ruta">' + st.d + '</div>' + (st.v11 && v11 ? '<div style="font-size:12px;color:#fbbf24;margin-top:6px">📱 Tu Android: ' + esc(st.v11) + '</div>' : '') + '</details>';
    }
    function estado(verificado, confirmado, texto) {
      if (verificado) return '<div class="pm-estado"><span class="eq-chip ok">✓ Verificado en tu teléfono</span><span>' + (texto || 'Lo chequeamos recién') + '</span></div>';
      if (confirmado) return '<div class="pm-estado"><span class="eq-chip ok">✓ Confirmado por vos</span><span>Esto no lo podemos chequear solos</span></div>';
      return '<div class="pm-estado"><span class="eq-chip warn">⏳ Todavía no está</span><span>' + (texto || 'Se verifica solo al volver') + '</span></div>';
    }
    function botonAbrir(id, label, sub) { return '<button type="button" class="ar-btn" id="' + id + '">' + label + '<small>' + sub + '</small></button>'; }

    // ── 1 · Ubicación ──
    function renderLoc() {
      var st = stepDe('loc'), ok = loc === true;
      $('pm-body').innerHTML = ''
        + '<div style="display:flex;flex-direction:column;gap:12px">'
        + '<h2 style="font-size:22px;font-weight:800;line-height:1.15;margin:0">' + (ok ? 'Listo: la app sabe dónde estás' : 'Que la app sepa dónde estás, siempre') + '</h2>'
        + historia(['No tocás nada al entregar: se marca sola.', 'Rendís más rápido a la noche.', 'Nadie te llama a preguntar "¿dónde estás?".'])
        + '<div class="pm-diag"><div class="ar-lbl">' + (ok ? 'Así quedó' : 'Así tiene que quedar') + '</div>'
        +   '<div class="pm-radio on"><i></i><span>Permitir siempre</span>' + (ok ? '<span style="margin-left:auto;color:#4ade80">✓</span>' : '') + '</div>'
        +   '<div class="pm-radio off"><i></i><span>Solo mientras se usa</span></div><div class="pm-radio off"><i></i><span>No permitir</span></div>'
        +   '<div class="pm-tgl"><span>Usar ubicación exacta</span><span class="tgl on"></span></div></div>'
        + estado(ok, false, ok ? 'Lo chequeamos recién' : (loc === false ? 'Figura sin permiso: abrí el ajuste y volvé' : 'Se verifica solo al volver'))
        + (ok ? botonAbrir('pm-next', 'Seguir a Batería →', 'Paso 2 de 3 · 30 segundos') + '<button type="button" class="ar-btn ar-ghost" id="pm-recheck" style="font-size:13px;padding:10px">Volver a chequear</button>'
              : botonAbrir('pm-abrir', 'Abrir el ajuste', (D.isNative ? 'Te lleva a la pantalla justa. ' : 'Te pide el permiso. ') + 'Cuando vuelvas, lo chequeamos solos.'))
        + rutaHTML(st, !D.isNative && loc === false)
        + (ok ? '' : '<a href="#" class="ar-link" id="pm-skip">Lo hago después</a>')
        + '</div>';
      if ($('pm-abrir')) $('pm-abrir').addEventListener('click', pedirLoc);
      if ($('pm-recheck')) $('pm-recheck').addEventListener('click', function () { refreshLoc(); pedirLoc(); });
      if ($('pm-next')) $('pm-next').addEventListener('click', function () { ir('bat'); });
      if ($('pm-skip')) $('pm-skip').addEventListener('click', function (e) { e.preventDefault(); progreso('skip', { paso: 'loc' }); ir('bat'); });
    }

    // ── 2 · Batería ──
    function renderBat() {
      var st = stepDe('bat'), ok = marcado('bat');
      $('pm-body').innerHTML = ''
        + '<div style="display:flex;flex-direction:column;gap:12px">'
        + '<h2 style="font-size:22px;font-weight:800;line-height:1.15;margin:0">' + (ok ? 'Listo: el teléfono no duerme la app' : 'Que el teléfono no duerma la app') + '</h2>'
        + historia(['No te desaparecés del mapa a mitad de reparto.', 'Te salvás de reclamos por entregas que SÍ hiciste.', 'El encargado te ve y no te llama.'])
        + '<div class="pm-diag"><div class="ar-lbl">' + (ok ? 'Así quedó' : 'Así tiene que quedar') + ' · Batería · Cadete OK</div>'
        +   '<div class="pm-radio on"><i></i><span>Sin restricciones</span>' + (ok ? '<span style="margin-left:auto;color:#4ade80">✓</span>' : '') + '</div>'
        +   '<div class="pm-radio off"><i></i><span>Optimizada</span></div><div class="pm-radio off"><i></i><span>Restringida</span></div></div>'
        + estado(false, ok, '')
        + (ok ? botonAbrir('pm-next', 'Seguir a Retoques →', 'Paso 3 de 3 · 1 minuto')
              : (D.isNative ? botonAbrir('pm-abrir', 'Abrir el ajuste', 'Abre el diálogo del sistema. Elegí "Permitir" y volvé.') : ''))
        + rutaHTML(st, !ok && !D.isNative)
        + (ok ? '<button type="button" class="ar-btn ar-ghost" id="pm-undo" style="font-size:13px;padding:10px">Desmarcar</button>' : '<button type="button" class="ar-btn ar-ghost" id="pm-hice">Ya lo hice ✓</button><a href="#" class="ar-link" id="pm-skip">Lo hago después</a>')
        + '</div>';
      if ($('pm-abrir')) $('pm-abrir').addEventListener('click', function () { progreso('abrir', { paso: 'bat' }); abrirNativo('IGNORE_BATTERY_OPTIMIZATIONS', function (abrio) { if (!abrio) { globo('No pude abrir el diálogo en este equipo. Seguí el camino a mano y marcá "Ya lo hice".', false); var d = root.querySelector('details.pm-ruta'); if (d) d.open = true; } else globo('Cuando vuelvas, marcá "Ya lo hice" si quedó en Sin restricciones.', false); }); });
      if ($('pm-hice')) $('pm-hice').addEventListener('click', function () { marcar('bat', true); progreso('confirmado', { paso: 'bat' }); render(); globo('Confirmado. Tu teléfono ya no te desaparece del mapa.', true); });
      if ($('pm-undo')) $('pm-undo').addEventListener('click', function () { marcar('bat', false); render(); });
      if ($('pm-next')) $('pm-next').addEventListener('click', function () { ir('ret'); });
      if ($('pm-skip')) $('pm-skip').addEventListener('click', function (e) { e.preventDefault(); progreso('skip', { paso: 'bat' }); ir('ret'); });
    }

    // ── 3 · Retoques por marca ──
    function renderRet() {
      var lista = retoques(), n = lista.length, h = retoquesHechos(), q = guia().quirks || [];
      var pills = ['samsung', 'motorola', 'xiaomi', 'tcl', 'generico'].map(function (k) { return '<button type="button" class="pm-pill' + (k === brand ? ' on' : '') + '" data-b="' + k + '">' + ({ samsung: 'Samsung', motorola: 'Motorola', xiaomi: 'Xiaomi', tcl: 'TCL/otros', generico: 'Otro' })[k] + '</button>'; }).join('');
      var items = lista.map(function (s, i) {
        var ok = marcado(s.id);
        if (ok) return '<div class="pm-item hecho"><div style="display:flex;align-items:center;justify-content:space-between;gap:10px"><div style="display:flex;align-items:center;gap:10px;min-width:0"><span class="pm-num ok">✓</span><span style="font-weight:700;font-size:13.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(s.t) + '</span></div><button type="button" class="pm-hice on pm-toggle" data-id="' + s.id + '" style="padding:6px 10px;border-radius:10px;font-size:12px;font-weight:700;font-family:inherit;cursor:pointer;flex:0 0 auto">hecho ✓</button></div></div>';
        return '<div class="pm-item pend"><div style="display:flex;gap:10px;align-items:flex-start"><span class="pm-num">' + (i + 1) + '</span><div style="flex:1;min-width:0">'
          + '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px"><div style="font-weight:700;font-size:13.5px">' + esc(s.t) + '</div><span class="eq-chip warn" style="flex:0 0 auto">pendiente</span></div>'
          + (s.warn ? '<div style="font-size:12.5px;color:#fbbf24;margin-top:4px">' + esc(s.warn) + '</div>' : '')
          + '<div class="ar-lbl" style="margin:10px 0 4px">Cómo llegar</div><div class="ruta">' + s.d + '</div>'
          + (s.v11 && v11 ? '<div style="font-size:12px;color:#fbbf24;margin-top:6px">📱 Tu Android: ' + esc(s.v11) + '</div>' : '')
          + '<div class="pm-btn2" style="margin-top:10px">' + (D.isNative ? '<button type="button" class="pm-abrir pm-open" data-id="' + s.id + '">Abrir Ajustes</button>' : '') + '<button type="button" class="pm-hice pm-toggle" data-id="' + s.id + '">Ya lo hice ✓</button></div>'
          + '</div></div></div>';
      }).join('');
      $('pm-body').innerHTML = ''
        + '<div style="display:flex;flex-direction:column;gap:12px">'
        + '<h2 style="font-size:22px;font-weight:800;line-height:1.15;margin:0">' + (n ? n + ' retoques de ' + NOMBRE[brand] : 'Sin retoques para tu equipo') + '</h2>'
        + '<div class="card" style="padding:10px 14px;display:flex;flex-direction:column;gap:8px"><div style="font-size:12px;color:#a3a3a3">Tu equipo' + (D.model ? ': <b style="color:#fff">' + esc(D.model) + '</b>' : '') + (D.androidVer ? ' · Android ' + esc(String(D.androidVer)) : '') + ' · ¿No es tu marca? Elegila:</div><div class="pm-pills">' + pills + '</div></div>'
        + (n ? '<div style="font-size:12.5px;font-weight:700;color:' + (h === n ? '#34d399' : '#fbbf24') + '">' + (h === n ? '✅ Los ' + n + ' listos' : h + ' de ' + n + ' hechos') + '</div>' : '')
        + '<div style="display:flex;flex-direction:column;gap:8px">' + items + '</div>'
        + (n && h < n ? '<div class="card" style="padding:10px 14px;border-color:rgba(245,158,11,.35);font-size:12.5px;line-height:1.4"><b style="color:#fbbf24">⚠️ Estos no los podemos chequear solos.</b> ' + (D.isNative ? 'El botón te lleva a Ajustes;' : 'Seguí el camino;') + ' hacé el cambio, volvé y marcá <b>Ya lo hice</b>.</div>' : '')
        + (q.length ? '<div class="card" style="padding:12px 14px;border-color:rgba(245,158,11,.25)"><div style="font-weight:700;font-size:13px;color:#fbbf24;margin-bottom:6px">Ojo con esto en tu equipo</div>' + q.map(function (x) { return '<div style="font-size:12.5px;color:#e5e5e5;line-height:1.5;margin-bottom:6px">• ' + esc(x) + '</div>'; }).join('') + '</div>' : '')
        + botonAbrir('pm-next', h === n ? 'Terminar: probá tu GPS →' : 'Probá tu GPS igual →', h === n ? '10 segundos y cerramos con evidencia' : 'Te faltan ' + (n - h) + ' · mañana te los recordamos')
        + '</div>';
      Array.prototype.forEach.call(root.querySelectorAll('.pm-pill'), function (b) { b.addEventListener('click', function () { brand = b.getAttribute('data-b'); localStorage.setItem('onboard_brand_override', brand); progreso('marca', { brand: brand }); render(); }); });
      Array.prototype.forEach.call(root.querySelectorAll('.pm-toggle'), function (b) { b.addEventListener('click', function () { var id = b.getAttribute('data-id'); marcar(id, !marcado(id)); progreso('confirmado', { paso: id, on: marcado(id) }); render(); if (retoquesHechos() === retoques().length) globo('Los ' + retoques().length + ' retoques listos. Ahora probamos el GPS.', true); }); });
      Array.prototype.forEach.call(root.querySelectorAll('.pm-open'), function (b) { b.addEventListener('click', function () { var id = b.getAttribute('data-id'); progreso('abrir', { paso: id }); abrirNativo(/susp|auto|autostart|smart|adapt|candado|boost/.test(id) ? 'POWER_MANAGER' : 'IGNORE_BATTERY_OPTIMIZATIONS', function (abrio) { globo(abrio ? 'Hacé el cambio, volvé y marcá "Ya lo hice".' : 'No pude abrir esa pantalla en este equipo: seguí el camino a mano.', false); }); }); });
      $('pm-next').addEventListener('click', function () { progreso('done', { loc: loc, bat: marcado('bat'), ret: retoquesHechos() + '/' + retoques().length }); if (opts.onDone) opts.onDone(); });
    }

    function render() { chips(); if (paso === 'loc') renderLoc(); else if (paso === 'bat') renderBat(); else renderRet(); }
    function ir(p) {
      paso = p; render();
      try { window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' }); } catch (_) { window.scrollTo(0, 0); }
      if (p === 'loc') { $('pm-sub').textContent = 'Paso 1 de 3 · te lleva 40 segundos'; globo(loc === true ? '¡Eso! Ya se marcan solas.' : 'Con esto tus entregas se marcan SOLAS al llegar.', loc === true); }
      if (p === 'bat') { $('pm-sub').textContent = 'Paso 2 de 3 · 30 segundos'; globo(marcado('bat') ? 'Batería lista. Vamos por los retoques.' : 'Sin esto, tu teléfono te desaparece del mapa a mitad del reparto.', marcado('bat')); }
      if (p === 'ret') { $('pm-sub').textContent = 'Paso 3 de 3 · 1 minuto'; globo(NOMBRE[brand] + ' apaga las apps sola después de unos días. Unos retoques y listo.', false); }
      progreso('ver', { paso: p });
    }
    ir('loc'); refreshLoc();
    return { ir: ir, refresh: refreshLoc };
  }

  global.CADETE_PERMISOS = { mount: mount };
})(window);
