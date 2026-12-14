/* despacho-vespa.js — pestaña 🧠 Vespa del despacho.
   v224 (13-dic): PORTADA FIEL de las maquetas aprobadas del canvas «Vespa aprende de los viajes»
   (tableros 1 Main, 2 Anoche, 3 NochesManuel, 4 EnVivo, 5 Charla). Nico: «las maquetas son mejores que lo
   aplicado» → mismo HTML/CSS (tokens: fondo #0f0f16, tarjetas #16161f/#2d2d3d radio 12, h1 30px, números 34px
   ámbar, barras 14px), alimentado con los datos reales de las RPC (00161 + 00165).
   Sub-pestañas: Lo que aprendió · La noche · Charla · Noches de Manuel · En vivo · Clientes.
   Todo entra por RPC que validan la sesión (seguridad.fn_comercio_exigido). Fallas RUIDOSAS: cada error se ve.
   Usa los globales del despacho: db, BIZ, toast, logout, TENANT_META, L. */
(function () {
  'use strict';
  var VS = { sub: 'panel', panel: null, charla: null, fecha: null, viaje: null, abiertos: {}, borrador: {}, noches: null, todos: false,
             noche: null, nocheFecha: null, vivo: 'pregunta', vivoMotivo: null,
             mapa: null, mapaCfg: { dias: 30, horario: 'todo', color: 'zona', vista: 'calles' }, mapaData: null, capa: null };
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function plata(n) { return '$' + Number(n || 0).toLocaleString('es-AR'); }
  function pct(a, b) { return b ? Math.round(100 * a / b) : 0; }
  function km(m) { return m == null ? '—' : (m / 1000).toLocaleString('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' km'; }
  var DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  var MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  function fdate(d) { if (!d) return null; var p = String(d).slice(0, 10).split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function fechaCorta(d) { var dt = fdate(d); return dt ? DIAS[dt.getDay()].slice(0, 3) + ' ' + dt.getDate() + '-' + MESES[dt.getMonth()] : '—'; }
  function fechaLarga(d) { var dt = fdate(d); return dt ? DIAS[dt.getDay()] + ' ' + dt.getDate() + '-' + MESES[dt.getMonth()] : '—'; }
  function diaMes(d) { var dt = fdate(d); return dt ? dt.getDate() + '-' + MESES[dt.getMonth()] : '—'; }
  function zonaCorta(z) { return String(z || 'sin zona').replace(/\s*\(sin agregado\)/i, ''); }
  function comboLabel(zs) {
    zs = (zs || []).map(zonaCorta);
    if (zs.length <= 2) return zs.join(' + ');
    return zs[0] + ' + ' + zs.slice(1).map(function (z) { return z.replace(/^Zona\s*/i, ''); }).join(' + ');
  }
  function errBox(el, msg) {
    var ses = /sesi[oó]n requerida|token/i.test(String(msg));
    el.innerHTML = '<div class="vsWrap"><section class="vsC" style="border-color:#7f1d1d;color:#fca5a5;font-size:14px">⚠ ' + esc(msg) +
      (ses ? '<div style="color:#c3c7cf">Tu sesión del despacho venció. Salí y volvé a entrar con tu PIN para ver Vespa.</div>' +
             '<button type="button" class="vsBtnP" style="align-self:flex-start" onclick="logout()">Salir y volver a entrar</button>' : '') +
      '</section></div>';
  }
  function cargando(el, t) { el.innerHTML = '<div class="vsWrap"><section class="vsC" style="font-size:14px;color:#9ca3af">' + esc(t) + '</section></div>'; }
  async function rpc(nombre, args) {
    var r = await db.rpc(nombre, Object.assign({ p_business_id: BIZ }, args || {}));
    if (r.error) throw new Error(r.error.message || String(r.error));
    return r.data;
  }
  async function asegurarPanel() { if (!VS.panel) VS.panel = await rpc('vespa_viajes_panel'); return VS.panel; }
  function minutos(hhmm) { if (!hhmm) return null; var m = /^(\d{1,2}):(\d{2})/.exec(hhmm); return m ? (+m[1]) * 60 + (+m[2]) : null; }
  function hhmm(min) { if (min == null) return '—'; min = ((min % 1440) + 1440) % 1440; return String(Math.floor(min / 60)).padStart(2, '0') + ':' + String(min % 60).padStart(2, '0'); }
  function difMin(a, b) { if (a == null || b == null) return null; var d = a - b; if (d < -720) d += 1440; if (d > 720) d -= 1440; return d; }
  var AGUANTA = { ensaladas: 1, postres: 1, 'postres-salon': 1 };
  var PAGO = { cash: 'Cobra en efectivo en la puerta', mercadopago: 'Pagado · Mercado Pago', transfer: 'Transferencia', qr: 'Pagado · QR', debito: 'Débito', credito: 'Crédito', prepaga: 'Pagado', cuenta_corriente: 'Cuenta corriente', mixto: 'Pago mixto' };
  var CATCOL = { pizzas: '#fbbf24', minutas: '#fbbf24', ensaladas: '#7dd3fc', postres: '#7dd3fc', empanadas: '#fca5a5', restaurant: '#fca5a5', bebidas: '#7dd3fc' };
  function limpiarNota(n) {
    if (!n) return '';
    var vistos = {}, out = [];
    String(n).split(/[|·]/).forEach(function (p) { p = p.trim(); if (!p || /^(tel|nombre)\s*:/i.test(p) || vistos[p.toLowerCase()]) return; vistos[p.toLowerCase()] = 1; out.push(p); });
    return out.join(' · ');
  }
  function kpi(label, num, sub, color) {
    return '<div class="vsK"><span class="vsKl">' + label + '</span><strong style="color:' + (color || '#fbbf24') + '">' + num + '</strong><span class="vsKs">' + sub + '</span></div>';
  }
  function barras(filas, colLabel) {
    return '<div class="vsBars" style="grid-template-columns:' + colLabel + ' 1fr 48px">' + filas.map(function (f) {
      return '<span style="color:#c3c7cf">' + esc(f.label) + '</span><div class="vsTrack"><div style="width:' + Math.max(0, Math.min(100, f.w)) + '%;background:' + f.color + '"></div></div>' +
        '<span style="text-align:right;' + (f.fuerte ? 'color:#fbbf24;font-weight:700' : '') + '">' + esc(f.valor) + '</span>';
    }).join('') + '</div>';
  }

  // ─── Estructura ─────────────────────────────────────────────────────────────
  var SUBS = [['panel', 'Lo que aprendió'], ['noche', 'La noche'], ['charla', 'Charla'], ['noches', 'Noches de Manuel'], ['vivo', 'En vivo']];  // v226: «Clientes» se mudó a 🧭 Avanzado › Números
  function montar() {
    var pane = $('pane-vespa');
    if (!pane || pane.getAttribute('data-ok')) return;
    pane.setAttribute('data-ok', '1');
    pane.innerHTML =
      '<div class="vsWrap" style="gap:0"><nav class="vsNav" aria-label="Vespa">' +
        SUBS.map(function (s) { return '<button type="button" class="vsTab" data-vs="' + s[0] + '">' + s[1] + '<span class="vsBadge" id="vsBadge-' + s[0] + '"></span></button>'; }).join('') +
      '</nav></div>' +
      SUBS.map(function (s) { return '<div id="vsSub-' + s[0] + '" class="vsSub"></div>'; }).join('');
    pane.querySelectorAll('.vsTab').forEach(function (b) { b.addEventListener('click', function () { ir(b.getAttribute('data-vs')); }); });
  }
  function ir(sub) {
    VS.sub = sub;
    document.querySelectorAll('#pane-vespa .vsTab').forEach(function (b) { var on = b.getAttribute('data-vs') === sub; b.classList.toggle('on', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    document.querySelectorAll('#pane-vespa .vsSub').forEach(function (d) { d.style.display = d.id === 'vsSub-' + sub ? '' : 'none'; });
    if (sub === 'panel') cargarPanel();
    if (sub === 'noche') cargarNoche(VS.nocheFecha);
    if (sub === 'charla') cargarCharla(VS.fecha);
    if (sub === 'noches') cargarNoches();
    if (sub === 'vivo') pintarVivo();
  }
  window.initVespa = function () { montar(); ir(VS.sub); };
  window.vespaIr = function (sub) { montar(); ir(sub); };
  function badges() {
    var c = (VS.panel && VS.panel.charla) || {}, pend = (c.pendientes || 0) + (c.repreguntas || 0);
    var b = $('vsBadge-charla'); if (b) b.textContent = pend ? String(pend) : '';
    if (b) b.style.display = pend ? '' : 'none';
  }

  // ─── 1 · LO QUE APRENDIÓ (tablero Main) ─────────────────────────────────────
  async function cargarPanel() {
    var el = $('vsSub-panel');
    cargando(el, 'Cargando lo que aprendió Vespa…');
    try { VS.panel = await rpc('vespa_viajes_panel'); } catch (e) { errBox(el, 'No se pudo leer el panel de Vespa: ' + e.message); return; }
    badges();
    var p = VS.panel, a = p.armado || {}, t = p.trayecto || {}, n = p.noches || {}, c = p.charla || {}, s = p.sombra || {}, pt = p.patrones || {};
    var pend = (c.pendientes || 0) + (c.repreguntas || 0);
    var errs = (p.errores || []).map(function (e) { return '<li>' + fechaCorta(e.fecha) + ': ' + esc(e.error) + '</li>'; }).join('');
    var franjas = (pt.franjas || []).map(function (f) { var v = pct(f.compartidos, f.viajes); return { label: f.franja, w: v, valor: v + ' %', color: v >= 50 ? '#fbbf24' : '#7dd3fc', fuerte: v >= 50 }; });
    var fuertes = (pt.franjas || []).filter(function (f) { return pct(f.compartidos, f.viajes) >= 50; }).map(function (f) { return f.franja; });
    var combos = pt.combos || [], maxC = combos.reduce(function (m, x) { return Math.max(m, x.veces); }, 1);
    var conZ4 = combos.filter(function (x) { return (x.zonas || []).some(function (z) { return /zona\s*4/i.test(z); }); }).reduce(function (m, x) { return m + x.veces; }, 0);
    var sug = pt.sugeridor || {}, radio = sug.radio_m, maxV = sug.max_viaje;
    var co = pct(s.coinciden, s.viajes), habria = (s.viajes || 0) - (s.coinciden || 0);
    var actual = p.actualizado ? new Date(p.actualizado).toLocaleString('es-AR', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
    var EST = { confirmada: ['CONFIRMADA POR VOS', '#6ee7b7'], a_prueba: ['A PRUEBA', '#fbbf24'], solo_esa_vez: ['SOLO ESA VEZ', '#9ca3af'], esperando: ['ESPERANDO TU RESPUESTA', '#fbbf24'], descartada: ['DESCARTADA', '#6b7280'] };
    var lec = (p.lecciones || []).filter(function (l) { return l.estado !== 'descartada'; });
    el.innerHTML = '<div class="vsWrap">' +
      '<div class="vsHead"><h1 class="vsH1">Lo que Vespa aprendió de cómo arman los viajes</h1>' +
        '<p class="vsLead">' + (a.viajes || 0) + ' viajes reales, del ' + diaMes(a.desde) + ' al ' + diaMes(a.hasta) + ' · se actualiza solo cada mañana a las 06:50 (última: ' + actual + ') · en sombra: todavía no le cambia nada a nadie</p></div>' +
      (errs ? '<section class="vsC" style="border-color:#7f1d1d;color:#fca5a5;font-size:14px"><b>⚠ Vespa tuvo errores al repasar estas noches:</b><ul style="margin:0;padding-left:18px">' + errs + '</ul></section>' : '') +
      (pend ? '<button type="button" class="vsC vsAviso" onclick="vespaIr(\'charla\')"><span style="font-size:15px"><b style="color:#fbbf24">Vespa tiene ' + pend + ' pregunta' + (pend === 1 ? '' : 's') + '</b> sobre la noche del ' + fechaLarga(c.ultima_fecha) + '. Cada respuesta le enseña.</span><span style="font-size:14px;font-weight:700;color:#fbbf24">Ir a la Charla →</span></button>' : '') +
      '<section aria-label="Resumen" class="vsKpis">' +
        kpi('Viajes que salen compartidos', pct(a.compartidos, a.viajes) + ' %', (a.compartidos || 0) + ' de ' + (a.viajes || 0) + ' llevan 2 o más pedidos') +
        kpi('Distancia que juntan', km(pt.dist_p50), 'entre las paradas más lejanas (mediana) · 9 de cada 10 hasta ' + km(pt.dist_p90)) +
        kpi('Lo que esperan para juntar', (pt.espera_p50 != null ? pt.espera_p50 : '—') + ' min', 'entre el primer y el último pedido del viaje (mediana)' + (pt.espera_max ? ' · a veces hasta ' + pt.espera_max : '')) +
        kpi('Tamaño del viaje compartido', (pt.de4 ? '2 – 4' : '2 – 3'), (pt.de2 || 0) + ' de 2 · ' + (pt.de3 || 0) + ' de 3 · ' + (pt.de4 || 0) + ' de 4 o más') +
      '</section>' +
      '<div class="vsRow">' +
        '<div class="vsColx">' +
          '<section class="vsC"><h2>Cuándo comparten viaje</h2>' + barras(franjas, '90px') +
            '<p class="vsNote">' + (fuertes.length ? 'Vespa aprende que ' + (fuertes.length > 1 ? 'de ' + fuertes[0].split(' a ')[0] + ' a ' + fuertes[fuertes.length - 1].split(' a ').pop() : fuertes[0]) + ' se junta más de la mitad: ahí es donde más va a sugerir.' : 'Todavía ninguna franja comparte más de la mitad de los viajes.') + '</p></section>' +
          '<section class="vsC"><h2>Zonas que más juntan en un mismo viaje</h2>' +
            (combos.length ? barras(combos.map(function (x) { return { label: comboLabel(x.zonas), w: pct(x.veces, maxC), valor: x.veces, color: '#6ee7b7' }; }), '170px') : '<p class="vsNote">Sin viajes compartidos todavía.</p>') +
            '<p class="vsNote">Viajes compartidos entre ' + diaMes(a.desde) + ' y ' + diaMes(a.hasta) + '.' + (conZ4 < 5 ? ' Zona 4 casi nunca se junta: Vespa no la va a ofrecer salvo que el despacho empiece a hacerlo.' : '') + '</p></section>' +
        '</div>' +
        '<div class="vsColx">' +
          '<section class="vsC"><h2>Qué cambia en el sugeridor</h2><div style="overflow-x:auto"><table class="vsT"><thead><tr><th>Regla</th><th>Hoy (fija)</th><th style="color:#fbbf24">Aprendida del despacho</th></tr></thead><tbody>' +
            '<tr><td>Distancia para sumar un pedido</td><td>' + (radio ? radio + ' m' : '—') + '</td><td class="vsAm">hasta ' + km(pt.dist_p50) + '</td></tr>' +
            '<tr><td>Cuánto esperar para juntar</td><td>sin regla</td><td class="vsAm">hasta ' + (pt.espera_p50 != null ? pt.espera_p50 : '—') + ' min</td></tr>' +
            '<tr><td>Zonas que combina</td><td>cualquiera</td><td class="vsAm">las que el despacho junta</td></tr>' +
            '<tr><td>Pedidos por viaje</td><td>' + (maxV ? 'hasta ' + maxV : '—') + '</td><td class="vsAm">' + (pt.de4 ? 'hasta 4' : 'hasta 3') + '</td></tr>' +
            '<tr><td>Viajes donde habría sumado algo (14 días)</td><td>' + habria + '</td><td class="vsAm">se mide cuando se aplique</td></tr>' +
          '</tbody></table></div>' +
          '<p class="vsNote">' + (radio ? 'La regla de hoy busca a ' + radio + ' m, pero el despacho junta a ' + km(pt.dist_p50) + ': por eso el sugeridor casi nunca encuentra nada. ' : '') + 'Lo aprendido todavía no se aplicó: pasar el sugeridor a estas reglas es el próximo paso, con tu dale.</p></section>' +
          '<section class="vsC" style="gap:10px"><h2>¿Arma Vespa como el despacho?</h2>' +
            '<div style="display:flex;align-items:baseline;gap:12px;flex-wrap:wrap"><strong style="font-size:30px;color:' + (co >= 80 ? '#6ee7b7' : '#fbbf24') + '">' + co + ' %</strong><span style="font-size:14px;color:#c3c7cf">en ' + (s.coinciden || 0) + ' de ' + (s.viajes || 0) + ' viajes de las últimas 2 semanas no habría cambiado nada</span></div>' +
            '<p style="margin:0;font-size:14px;color:#c3c7cf">Cada noche Vespa arma los viajes de su lado, solo con lo que sabía hasta ese momento, y los compara con los que salieron de verdad. Cuando coincida 8 de cada 10 veces durante 2 semanas, está listo para sugerir en vivo.</p></section>' +
          '<section class="vsC" style="gap:12px"><h2>De qué aprende</h2>' +
            [ 'Armado: todos los viajes que armó el despacho (qué pedidos salieron juntos, cuánto esperaron, a qué distancia). Las ' + (n.solas || 0) + ' noches en que Manuel trabajó solo cuentan doble',
              'Trayecto: solo las noches de Manuel en que siguió el orden planeado de punta a punta (' + (n.aptas || 0) + ' noches, ' + (t.viajes || 0) + ' viajes); las desprolijas se descartan',
              'Tus explicaciones: lo que le contestás cuando pregunta por un desvío, y las observaciones que le contás sin que pregunte',
              'Los tiempos de cocina de Admin, para saber cuándo está listo cada pedido',
              'Más adelante: cada «Sumar» o «No» que se toque cuando sugiera en vivo, con el motivo' ].map(function (x, i) {
              return '<div class="vsCheck"><span class="vsBox' + (i === 4 ? ' off' : '') + '" aria-hidden="true">' + (i === 4 ? '' : '✓') + '</span><span>' + esc(x) + '</span></div>';
            }).join('') + '</section>' +
          '<section class="vsC" style="gap:10px"><h2>Lo que Vespa fue entendiendo</h2>' +
            (lec.length ? lec.map(function (l) { var e = EST[l.estado] || [String(l.estado || '').toUpperCase(), '#9ca3af']; return '<div class="vsLec"><span style="color:' + e[1] + '">' + e[0] + '</span><span>' + esc(l.texto) + '</span></div>'; }).join('')
                        : '<p class="vsNote">Todavía nada: las lecciones nacen de tus respuestas en la Charla.</p>') +
          '</section>' +
        '</div>' +
      '</div></div>';
  }

  // ─── 2 · LA NOCHE (tablero Anoche) ──────────────────────────────────────────
  async function cargarNoche(fecha) {
    var el = $('vsSub-noche');
    cargando(el, 'Cargando la noche…');
    try {
      if (!fecha) { var p = await asegurarPanel(); fecha = (p.armado || {}).hasta; }
      if (!fecha) { el.innerHTML = '<div class="vsWrap"><section class="vsC vsNote">Todavía no hay noches guardadas.</section></div>'; return; }
      VS.noche = await rpc('vespa_viajes_noche', { p_fecha: fecha });
    } catch (e) { errBox(el, 'No se pudo leer la noche: ' + e.message); return; }
    VS.nocheFecha = fecha;
    pintarNoche();
  }
  function anotaVespa(v, top) {
    var m = v.metricas || {}, zs = m.zonas || [], h = String(v.salida || '').slice(0, 2);
    if (v.mediodia) return 'mediodía: se guarda aparte';
    if (v.n === 1) return 'salió solo: no había con qué juntar';
    if (v.n >= 5) return 'viaje de ' + v.n + ' en el pico' + (m.dist_m != null && m.dist_m < 2500 ? ', cerca entre sí' : '');
    if (zs.some(function (z) { return /zona\s*4/i.test(z); }) && zs.length >= 2) return 'Zona 4 sí se junta con ' + zs.filter(function (z) { return !/zona\s*4/i.test(z); }).map(function (z) { return zonaCorta(z).replace(/^Zona\s*/i, ''); }).join(' y ');
    if (zs.length >= 3) return zs.length + ' zonas juntas a las ' + h + ' h';
    if (zs.length === 1) return v.n + ' de la misma zona';
    var lab = comboLabel(zs);
    return lab === top ? 'la combinación más común' + (m.espera_min != null && m.espera_min <= 10 ? ', rápida' : '') : lab + ' en un mismo viaje';
  }
  function pintarNoche() {
    var el = $('vsSub-noche'), d = VS.noche || {}, viajes = d.viajes || [];
    var top = ((VS.panel && VS.panel.patrones && VS.panel.patrones.combos) || [])[0];
    top = top ? comboLabel(top.zonas) : '';
    var noct = viajes.filter(function (v) { return !v.mediodia; }), md = viajes.length - noct.length;
    var porCad = {}; noct.forEach(function (v) { porCad[v.cadete] = (porCad[v.cadete] || 0) + 1; });
    var cads = Object.keys(porCad).sort(function (a, b) { return porCad[b] - porCad[a]; });
    var multi = noct.filter(function (v) { return v.n >= 2; });
    var dists = multi.map(function (v) { return (v.metricas || {}).dist_m; }).filter(function (x) { return x != null; });
    var esps = multi.map(function (v) { return (v.metricas || {}).espera_min; }).filter(function (x) { return x != null; });
    var tam = {}; noct.forEach(function (v) { tam[v.n] = (tam[v.n] || 0) + 1; });
    var tamTxt = Object.keys(tam).sort().map(function (k) { return tam[k] + ' de ' + k; }).join(' · ');
    var ref = (d.noches || []).filter(function (x) { return x.referencia; })[0];
    var tray;
    if (!ref) tray = '<div class="vsVer gris"><span class="vsVl" style="color:#9ca3af">TRAYECTO · sin cadete de referencia</span><strong>Esta noche no trabajó el cadete de referencia</strong><span class="vsVs">Vespa toma la noche para el armado, no para el orden de paradas.</span></div>';
    else {
      var ok = !!ref.apta;
      tray = '<div class="vsVer ' + (ok ? 'verde' : 'ambar') + '"><span class="vsVl" style="color:' + (ok ? '#6ee7b7' : '#fbbf24') + '">TRAYECTO · ' + (ok ? 'entra como referencia' : 'no entra como referencia') + (ref.forzar != null ? ' (a mano)' : '') + '</span>' +
        '<strong>' + esc(ref.cadete) + ' siguió el plan en ' + (ref.viajes_plan_ok || 0) + ' de ' + (ref.viajes_multi || 0) + '</strong>' +
        '<span class="vsVs">GPS en la puerta: ' + Math.round(ref.pct_gps || 0) + ' % · marcadas juntas: ' + (ref.en_lote || 0) + '. ' + (ok ? 'Vespa aprende el orden de paradas de sus viajes de esta noche.' : 'Vespa toma la noche para el armado, no para el orden de paradas.' + (ref.motivo ? ' Motivo: ' + esc(ref.motivo) + '.' : '')) + '</span></div>';
    }
    var filas = viajes.map(function (v) {
      var m = v.metricas || {};
      var tr = v.n < 2 ? ['1 parada', '#8b8b98'] : (!v.mide_orden ? ['sin dato', '#8b8b98'] : (v.siguio ? ['siguió el plan', '#6ee7b7'] : ['cambió el orden', '#fbbf24']));
      return '<tr' + (v.mediodia ? ' style="color:#8b8b98"' : '') + '><td>' + esc(v.salida) + '</td><td>' + esc(v.cadete) + '</td><td>' + (v.numeros || []).map(function (x) { return '#' + x; }).join(' ') + '</td>' +
        '<td>' + esc((m.zonas || []).map(function (z) { return zonaCorta(z).replace(/^Zona\s*/i, ''); }).join(' + ')) + '</td><td>' + (v.n >= 2 ? km(m.dist_m) : '—') + '</td><td>' + (v.n >= 2 && m.espera_min != null ? m.espera_min + ' min' : '—') + '</td>' +
        '<td style="color:' + tr[1] + '">' + tr[0] + '</td><td>' + esc(anotaVespa(v, top)) + '</td></tr>';
    }).join('');
    el.innerHTML = '<div class="vsWrap">' +
      '<div class="vsHead"><span class="vsEyebrow">Lección de la noche · ' + esc(fechaLarga(d.fecha)) + '</span>' +
        '<div style="display:flex;flex-wrap:wrap;align-items:center;gap:12px"><h1 class="vsH1">La noche del ' + esc(fechaLarga(d.fecha)) + '</h1>' +
        '<label style="font-size:13px;color:#9ca3af;display:flex;align-items:center;gap:6px">Ver otra noche <input type="date" id="vsNocheFecha" class="vsIn" value="' + esc(d.fecha) + '"></label></div>' +
        '<p class="vsLead">' + noct.length + ' viajes de noche' + (cads.length ? ' (' + cads.map(function (c) { return esc(c) + ' ' + porCad[c]; }).join(', ') + ')' : '') + (md ? ' más ' + md + ' de mediodía' : '') + '. Vespa aprende dos cosas distintas de cada viaje: el <strong style="color:#e5e7eb">armado</strong> (qué pedidos se juntaron) y el <strong style="color:#e5e7eb">trayecto</strong> (si el cadete siguió el orden planeado).</p></div>' +
      (viajes.length ? '<section aria-label="Veredicto de la noche" class="vsVers">' +
        '<div class="vsVer verde"><span class="vsVl" style="color:#6ee7b7">ARMADO · entra completo</span><strong>' + noct.length + ' de ' + noct.length + ' viajes de noche</strong>' +
          '<span class="vsVs">' + (tamTxt ? 'Tamaños: ' + tamTxt + '. ' : '') + (dists.length ? 'Juntaron a ' + km(Math.min.apply(null, dists)) + ' – ' + km(Math.max.apply(null, dists)) : '') + (esps.length ? ' y esperaron de ' + Math.min.apply(null, esps) + ' a ' + Math.max.apply(null, esps) + ' min.' : '') + '</span></div>' + tray +
      '</section>' +
      '<section class="vsC" style="gap:12px"><h2>Viaje por viaje</h2><div style="overflow-x:auto"><table class="vsT" style="min-width:1000px"><thead><tr><th>Sale</th><th>Cadete</th><th>Pedidos (orden planeado)</th><th>Zonas</th><th>Distancia</th><th>Esperó para juntar</th><th>Trayecto</th><th style="color:#fbbf24">Lo que anota Vespa</th></tr></thead><tbody>' + filas + '</tbody></table></div>' +
        '<p class="vsNote">Distancia = entre las dos paradas más lejanas del viaje. Esperó para juntar = del primer al último pedido que entró al viaje.</p></section>' +
      (ref && !ref.apta || (ref && ref.forzar != null) ? '<section class="vsC" style="flex-direction:row;flex-wrap:wrap;align-items:center;gap:16px 28px"><label style="display:flex;gap:10px;align-items:center;font-size:15px;cursor:pointer"><input type="checkbox" id="vsNocheRef"' + (ref.forzar === true ? ' checked' : '') + ' style="width:20px;height:20px;accent-color:#fbbf24"><span>Tomar esta noche igual como referencia de trayecto</span></label>' +
        '<span class="vsNote">Si lo marcás, Vespa también aprende el orden de paradas de los viajes de ' + esc(ref.cadete) + ' de esta noche, incluidos los que cambiaron el orden.</span><span id="vsNocheMsg" class="vsNote"></span></section>' : '')
      : '<section class="vsC vsNote">No hay viajes guardados para esta noche.</section>') +
      '</div>';
    $('vsNocheFecha').addEventListener('change', function () { if (this.value) cargarNoche(this.value); });
    var chk = $('vsNocheRef');
    if (chk) chk.addEventListener('change', async function () {
      var msg = $('vsNocheMsg'); msg.textContent = 'Recalculando…'; msg.style.color = '#9ca3af';
      try { await rpc('vespa_viajes_noche_forzar', { p_noche_id: ref.id, p_forzar: chk.checked ? true : null }); }
      catch (e) { msg.textContent = '⚠ No se guardó: ' + e.message; msg.style.color = '#fca5a5'; chk.checked = !chk.checked; return; }
      VS.panel = null; VS.noches = null; cargarNoche(VS.nocheFecha);
    });
  }

  // ─── 3 · CHARLA (tablero Charla) ────────────────────────────────────────────
  async function cargarCharla(fecha) {
    var el = $('vsSub-charla');
    cargando(el, 'Cargando la noche…');
    try { VS.charla = await rpc('vespa_charla_ver', { p_fecha: fecha || null }); await asegurarPanel(); }
    catch (e) { errBox(el, 'No se pudo leer la Charla: ' + e.message); return; }
    badges();
    VS.fecha = VS.charla.fecha;
    var preg = VS.charla.preguntas || [];
    var abierta = preg.filter(function (q) { return q.estado === 'pendiente' || (q.estado === 'respondida' && q.repregunta && !q.respuesta2); })[0] || preg.filter(function (q) { return q.estado !== 'descartada'; })[0];
    if (!VS.viaje || !viajeDe(VS.viaje.oid)) VS.viaje = abierta ? { oid: abierta.order_id } : ((VS.charla.viajes || [])[0] ? { oid: VS.charla.viajes[0].order_ids[0] } : null);
    pintarCharla();
  }
  function viajeDe(orderId) { return (VS.charla.viajes || []).filter(function (v) { return (v.order_ids || []).indexOf(orderId) >= 0; })[0] || null; }
  function preguntasDe(v) { return (VS.charla.preguntas || []).filter(function (q) { return (v.order_ids || []).indexOf(q.order_id) >= 0; }); }
  function abiertaQ(q) { return q.estado === 'pendiente' || (q.estado === 'respondida' && q.repregunta && !q.respuesta2); }
  function ordenDe(v, clave) {
    var ids = v[clave];
    if (ids && ids.length) return ids;
    var ped = VS.charla.pedidos || {};
    return (v.order_ids || []).slice().sort(function (a, b) { return (minutos((ped[a] || {}).entregado) || 0) - (minutos((ped[b] || {}).entregado) || 0); });
  }
  function esMd(v) { if (v.mediodia != null) return !!v.mediodia; var h = parseInt(String(v.salida || '').slice(0, 2), 10); return h >= 6 && h <= 16; }
  function zonasDe(v) { var ped = VS.charla.pedidos || {}, z = {}; (v.order_ids || []).forEach(function (id) { var p = ped[id]; if (p) z[zonaCorta(p.zona).replace(/^Zona\s*/i, 'Z')] = 1; }); return Object.keys(z).sort().join('+'); }
  function pintarCharla() {
    var el = $('vsSub-charla'), ch = VS.charla, viajes = ch.viajes || [];
    var sel = VS.viaje ? viajeDe(VS.viaje.oid) : null;
    var fechas = (ch.fechas || []).map(function (f) { return '<option value="' + esc(f) + '"' + (f === ch.fecha ? ' selected' : '') + '>' + esc(fechaLarga(f)) + '</option>'; }).join('');
    var lista = viajes.map(function (v, i) {
      var qs = preguntasDe(v), ab = qs.filter(abiertaQ).length, on = sel === v;
      var marca = ab ? ['? PREGUNTA', '#fbbf24'] : (qs.length ? ['✓ ENTENDIDO', '#6ee7b7'] : (esMd(v) ? ['mediodía', '#9ca3af'] : ['', '#9ca3af']));
      var res = [v.n + (v.n === 1 ? ' pedido' : ' pedidos'), zonasDe(v), v.n >= 2 ? (v.siguio === true ? 'siguió el plan' : v.siguio === false ? 'cambió el orden' : 'orden sin medir') : ''].filter(Boolean).join(' · ');
      return '<button type="button" class="vsViaje' + (on ? ' on' : '') + '" data-i="' + i + '" aria-pressed="' + (on ? 'true' : 'false') + '">' +
        '<span class="vsViajeTop"><strong>' + esc(v.salida || '—') + ' · ' + esc(v.cadete) + '</strong><span style="color:' + marca[1] + '">' + marca[0] + '</span></span>' +
        '<span class="vsViajeSub">' + esc(res) + '</span></button>';
    }).join('');
    var lec = ((VS.panel && VS.panel.lecciones) || []).filter(function (l) { return l.estado !== 'descartada'; });
    var EST = { confirmada: ['CONFIRMADA POR VOS', '#6ee7b7'], a_prueba: ['A PRUEBA', '#fbbf24'], solo_esa_vez: ['SOLO ESA VEZ', '#9ca3af'], esperando: ['ESPERANDO TU RESPUESTA', '#fbbf24'] };
    el.innerHTML = '<div class="vsWrap" style="gap:18px">' +
      '<div class="vsHead"><span class="vsEyebrow">Despacho › Vespa › Charla · repaso de la noche del ' + esc(fechaLarga(ch.fecha)) + '</span>' +
        '<h1 class="vsH1" style="font-size:28px">Vespa pregunta con la noche entera a la vista</h1>' +
        '<p class="vsLead" style="max-width:1000px">Todos los viajes de la noche a la izquierda. Al elegir uno ves el plan, lo que hizo el cadete y cada pedido: tocalo para abrir la comanda, la hora en que entró, la hora pactada, el pago y las notas. La pregunta de Vespa cita los pedidos en los que se apoya.</p></div>' +
      '<div class="vsCh">' +
        '<nav aria-label="Viajes de la noche" class="vsChNav"><div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px"><h2 style="margin:0;font-size:14px;color:#9ca3af;font-weight:600">' + viajes.length + ' viajes</h2>' +
          (fechas ? '<select id="vsFecha" class="vsIn" aria-label="Noche">' + fechas + '</select>' : '') + '</div>' +
          (lista || '<p class="vsNote">No hay viajes guardados para esta noche.</p>') + '</nav>' +
        '<div class="vsChMid" id="vsDetalle">' + (sel ? detalleViaje(sel) : '<section class="vsC vsNote">Elegí un viaje de la lista.</section>') + '</div>' +
        '<aside class="vsChAside">' +
          '<section class="vsC" style="padding:16px 18px;gap:10px"><h2 style="font-size:16px">Lo que Vespa fue entendiendo</h2>' +
            (lec.length ? lec.map(function (l) { var e = EST[l.estado] || [String(l.estado || '').toUpperCase(), '#9ca3af']; return '<div class="vsLec2"><span style="color:' + e[1] + '">' + e[0] + '</span><span>' + esc(l.texto) + '</span><span class="vsFuente">' + (l.fecha ? 'desde el ' + esc(fechaCorta(String(l.fecha).slice(0, 10))) : '') + '</span></div>'; }).join('') : '<p class="vsNote">Todavía nada: nacen de tus respuestas.</p>') +
          '</section>' +
          '<section class="vsC" style="padding:16px 18px;gap:8px"><h2 style="font-size:16px">Razones que Vespa sabe buscar</h2><ul class="vsRazones">' +
            '<li><strong>Hora pactada:</strong> el pedido se cuenta listo 15 min antes de su hora (no apenas se marcha), y se mira si llegó antes o tarde.</li>' +
            '<li><strong>Tiempo de cocina por categoría</strong> (Admin › Tiempos de cocina): listo estimado = marcha + el plato más lento.</li>' +
            '<li><strong>Tipo de comida:</strong> lo que se enfría primero (pizzas, minutas) y lo frío que puede esperar (ensaladas, postres).</li>' +
            '<li><strong>Espera ya listo:</strong> si un pedido quedó 30 minutos o más listo en el local, Vespa pregunta por qué.</li>' +
            '<li><strong>Mal menor:</strong> si cumplir una hora atrasa a varios otros, puede convenir que ese llegue un poco tarde.</li>' +
            '<li><strong>Cercanía:</strong> dos casas a una cuadra, entregadas en el mismo minuto.</li>' +
            '<li><strong>Cobro:</strong> efectivo en la puerta o ya pagado.</li>' +
            '<li><strong>Urgente / pedido del cliente:</strong> hoy solo está si se escribió en la nota. Para que Vespa lo vea siempre haría falta una marca «urgente» en Caja.</li>' +
          '</ul></section>' +
          '<section class="vsC" style="padding:16px 18px;gap:8px"><h2 style="font-size:16px">Contarle algo sin que pregunte</h2>' +
            '<label for="vsContar" class="vsSr">Observación para Vespa</label><textarea id="vsContar" rows="2" maxlength="500" class="vsTa" style="font-size:14px" placeholder="«Llovía», «Fernando no conoce Zona 4»…"></textarea>' +
            '<button type="button" id="vsContarBtn" class="vsBtnS" style="align-self:flex-start">Contarle</button><span id="vsContarMsg" class="vsNote"></span></section>' +
        '</aside>' +
      '</div></div>';
    var fs = $('vsFecha'); if (fs) fs.addEventListener('change', function () { VS.viaje = null; VS.abiertos = {}; cargarCharla(this.value); });
    el.querySelectorAll('.vsViaje').forEach(function (b) { b.addEventListener('click', function () { var v = viajes[+b.getAttribute('data-i')]; VS.viaje = { oid: v.order_ids[0] }; pintarCharla(); if (window.innerWidth < 1024) { var dd = $('vsDetalle'); if (dd) dd.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }); });
    $('vsContarBtn').addEventListener('click', contar);
    cablearDetalle();
  }
  function detalleViaje(v) {
    var ped = VS.charla.pedidos || {}, plan = ordenDe(v, 'plan'), hizo = ordenDe(v, 'hizo'), qs = preguntasDe(v);
    var num = function (id) { return '#' + ((ped[id] || {}).n || '?'); };
    var basa = {};
    qs.forEach(function (q) { basa[q.order_id] = 1; var pa = (q.pistas && q.pistas.pasados) || ''; (String(pa).match(/\d+/g) || []).forEach(function (n) { Object.keys(ped).forEach(function (k) { if (String(ped[k].n) === n) basa[k] = 1; }); }); });
    var cambio = v.n >= 2 && v.siguio === false;
    var estado = v.n < 2 ? ['Viaje de una parada', '#9ca3af'] : (v.siguio === true ? ['Siguió el plan', '#6ee7b7'] : (v.siguio === false ? ['Cambió el orden', '#fbbf24'] : ['Orden sin medir', '#9ca3af']));
    var orden = hizo.length ? hizo : plan;
    var sinQ = '';
    if (!qs.length) sinQ = '<section class="vsC" style="padding:16px 18px;font-size:14px;color:#c3c7cf">' + (esMd(v) ? 'Viaje de mediodía: se guarda aparte y no genera preguntas sobre la noche.'
      : v.n === 1 ? 'Viaje de una sola parada: no hay orden que aprender. Vespa sí anota que no había con qué juntarlo.'
      : v.siguio == null ? 'Sin pregunta: el orden real de este viaje no se midió. Para el armado sí cuenta (qué pedidos se juntaron).'
      : 'Sin pregunta: ' + (v.siguio ? 'salió en el orden planeado' : 'el cambio de orden no hizo falta explicarlo') + ' y Vespa no encontró nada raro. Lo toma como ejemplo.') + '</section>';
    return '<section aria-label="Viaje elegido" class="vsC" style="padding:18px;gap:12px">' +
        '<div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:baseline"><h2 style="font-size:19px">Viaje de ' + esc(v.salida) + ' · ' + esc(v.cadete) + ' · ' + v.n + (v.n === 1 ? ' pedido' : ' pedidos') + '</h2><span style="font-size:14px;color:' + estado[1] + '">' + estado[0] + (v.peso > 1 ? ' · cuenta ×' + v.peso : '') + '</span></div>' +
        (v.n >= 2 ? '<div class="vsPlan"><span>Plan: <strong style="color:#e5e7eb">' + plan.map(num).join(' → ') + '</strong></span><span>Hizo: <strong style="color:' + (cambio ? '#fbbf24' : '#e5e7eb') + '">' + (v.hizo && v.hizo.length ? hizo.map(num).join(' → ') : 'sin dato') + '</strong></span></div>' : '') +
        orden.map(function (id, i) { return tarjetaPedido(id, ped[id], i + 1, !!basa[id]); }).join('') +
      '</section>' + qs.map(function (q) { return tarjetaPregunta(q, ped); }).join('') + sinQ;
  }
  function chipsDe(o) {
    var conf = minutos(o.confirmado), sal = minutos(o.salio), ent = minutos(o.entregado), pac = minutos(o.pactada);
    var listo = conf != null ? conf + (o.cocina_min || 0) : null;
    if (pac != null) listo = Math.max(listo == null ? -1e9 : listo, pac - 15);
    var chips = [];
    if (pac != null) { var d = difMin(ent, pac); chips.push(['hora ' + hhmm(pac), d != null && d > 5 ? '#3b1d1d' : '#2a2410', d != null && d > 5 ? '#fca5a5' : '#fbbf24']); }
    if ((o.items || []).some(function (it) { return AGUANTA[String(it.cat || '').toLowerCase()]; })) chips.push(['lleva algo frío', '#182234', '#7dd3fc']);
    if (o.pago === 'cash') chips.push(['cobra efectivo', '#1c1c28', '#c3c7cf']);
    if (limpiarNota(o.nota)) chips.push(['tiene nota', '#1c1c28', '#c3c7cf']);
    if (o.cocina_min && o.cocina_min <= 10) chips.push(['sale rápido · ' + o.cocina_min + '′', '#10231b', '#6ee7b7']);
    else if ((o.cocina_min || 0) >= 25) chips.push(['cocina lenta · ' + o.cocina_min + '′', '#2a1d10', '#fdba74']);
    var esp = difMin(sal, listo); if (esp != null && esp >= 30) chips.push(['esperó ' + esp + '′ listo', '#3b1d1d', '#fca5a5']);
    return { chips: chips, conf: conf, sal: sal, ent: ent, pac: pac, listo: listo, esp: esp };
  }
  function tarjetaPedido(id, o, pos, hl) {
    if (!o) return '<div class="vsPed" style="padding:12px 14px;font-size:14px;color:#9ca3af">Pedido sin datos</div>';
    var c = chipsDe(o), abierto = !!VS.abiertos[id], nota = limpiarNota(o.nota);
    var dif = c.pac != null ? difMin(c.ent, c.pac) : null;
    return '<div class="vsPed" style="border-color:' + (hl ? '#6b5313' : '#2b2b36') + '">' +
      '<button type="button" class="vsPedHead" data-oid="' + esc(id) + '" aria-expanded="' + (abierto ? 'true' : 'false') + '">' +
        '<strong style="font-size:15px;min-width:90px">' + pos + '. #' + esc(o.n) + '</strong><span style="color:#9ca3af;min-width:60px">' + esc(zonaCorta(o.zona)) + '</span>' +
        '<span style="flex:1 1 200px;color:#c3c7cf">' + esc((o.items || []).map(function (it) { return it.q + 'x ' + it.nombre; }).join(' · ')) + '</span>' +
        '<span style="display:flex;gap:6px;flex-wrap:wrap">' + c.chips.map(function (x) { return '<span class="vsChip" style="background:' + x[1] + ';color:' + x[2] + '">' + esc(x[0]) + '</span>'; }).join('') + '</span>' +
        '<span aria-hidden="true" style="color:#9ca3af">' + (abierto ? '▲' : '▼') + '</span></button>' +
      (abierto ? '<div class="vsPedBody">' +
        '<div class="vsPedCol"><span class="vsLbl">COMANDA</span>' + (o.items || []).map(function (it) { var cat = String(it.cat || '').toLowerCase(); return '<span style="display:flex;justify-content:space-between;gap:8px"><span>' + esc(it.q) + 'x ' + esc(it.nombre) + '</span><span style="font-size:12px;color:' + (CATCOL[cat] || '#9ca3af') + '">' + esc(it.cat || '') + (AGUANTA[cat] ? ' · frío' : '') + '</span></span>'; }).join('') + '</div>' +
        '<div class="vsPedCol" style="color:#c3c7cf"><span class="vsLbl">TIEMPOS</span>' +
          '<span>Se marchó ' + hhmm(c.conf) + '</span>' +
          '<span>Cocina: <strong style="color:#e5e7eb">~' + (o.cocina_min || 0) + ' min</strong></span>' +
          (c.pac != null ? '<span style="color:#9ca3af">Con hora pactada: se prepara para 15 min antes (' + hhmm(c.pac - 15) + '), no apenas se marcha.</span>' : '') +
          '<span>Listo estimado ' + hhmm(c.listo) + ' · salió ' + hhmm(c.sal) + (c.esp != null && c.esp < 0 ? ' <span style="color:#fdba74">(salió ' + (-c.esp) + ' min antes de lo estimado)</span>' : c.esp != null && c.esp >= 30 ? ' <span style="color:#fca5a5">(esperó ' + c.esp + ' min ya listo)</span>' : '') + '</span>' +
          '<span>Hora pactada: <strong style="color:' + (c.pac != null ? '#fbbf24' : '#9ca3af') + '">' + (c.pac != null ? hhmm(c.pac) : 'sin hora') + '</strong></span>' +
          '<span>Entregado ' + hhmm(c.ent) + (dif != null ? ' <span style="color:' + (dif > 5 ? '#fca5a5' : '#6ee7b7') + '">(' + (dif > 5 ? dif + ' min tarde' : dif < -5 ? (-dif) + ' min antes' : 'a tiempo') + ')</span>' : '') + '</span></div>' +
        '<div class="vsPedCol" style="color:#c3c7cf"><span class="vsLbl">ENTREGA Y PAGO</span><span>' + esc(o.direccion || '—') + ' · ' + esc(zonaCorta(o.zona)) + '</span>' + (o.cliente ? '<span style="color:#9ca3af">' + esc(o.cliente) + '</span>' : '') +
          '<span>Nota: ' + (nota ? esc(nota) : '—') + '</span><span>' + esc(PAGO[o.pago] || o.pago || '—') + ' · ' + plata(o.total) + '</span></div>' +
      '</div>' : '') + '</div>';
  }
  function pistasDe(q, ped) {
    var out = [], pi = q.pistas || {}, pp = pi.pedido || {};
    var porNum = {}; Object.keys(ped).forEach(function (k) { porNum[String(ped[k].n)] = ped[k]; });
    var linea = function (n, o) {
      var c = chipsDe(o), bits = [];
      bits.push((o.items || []).map(function (it) { return it.q + 'x ' + it.nombre; }).join(', '));
      if (o.cocina_min != null) bits.push('cocina ' + o.cocina_min + ' min, listo ~' + hhmm(c.listo));
      if (c.pac != null) bits.push('hora pactada ' + hhmm(c.pac));
      bits.push('salió ' + hhmm(c.sal));
      var d = c.pac != null ? difMin(c.ent, c.pac) : null;
      bits.push('entregado ' + hhmm(c.ent) + (d != null ? (d > 5 ? ', ' + d + ' min tarde' : ' (a tiempo)') : ''));
      bits.push(PAGO[o.pago] ? (o.pago === 'cash' ? 'cobra en efectivo' : 'ya pagado') : '');
      return '#' + n + ': ' + bits.filter(Boolean).join(' · ');
    };
    var o = porNum[String(q.order_number)];
    if (o) out.push(linea(q.order_number, o));
    else {
      var b = [];
      if (pp.pactada) b.push('hora pactada ' + pp.pactada);
      if (pp.entregado) b.push('entregado ' + pp.entregado);
      if (pp.cocina_min != null) b.push('cocina ' + pp.cocina_min + ' min');
      if (pp.listo_estimado) b.push('listo ~' + pp.listo_estimado);
      out.push('#' + q.order_number + (b.length ? ': ' + b.join(' · ') : ''));
    }
    (String(pi.pasados || '').match(/\d{3,}/g) || []).forEach(function (n) { if (porNum[n] && n !== String(q.order_number)) out.push(linea(n, porNum[n])); });
    return out;
  }
  function tarjetaPregunta(q, ped) {
    var pistas = pistasDe(q, ped), cuerpo = '';
    var bot = function (txt) { return '<div class="vsBotRow"><span class="vsAvatar" aria-hidden="true">V</span><p class="vsBotMsg">' + esc(txt) + '</p></div>'; };
    var yo = function (txt) { return '<div style="display:flex;justify-content:flex-end"><p class="vsYoMsg">' + esc(txt) + '</p></div>'; };
    if (q.estado === 'descartada') cuerpo = '<p class="vsNote" style="padding-left:46px">Descartada: «' + esc(q.respuesta) + '».</p>';
    else if (q.estado === 'pendiente') cuerpo = '<div style="padding-left:46px;display:flex;flex-direction:column;gap:10px">' +
        '<div class="vsOps" data-q="' + esc(q.id) + '">' + (q.opciones || []).map(function (o) { return '<button type="button" class="vsOp vsResp" data-r="' + esc(o) + '">' + esc(o) + '</button>'; }).join('') + '</div>' +
        '<label for="vsTxt-' + esc(q.id) + '" style="font-size:13px;color:#9ca3af">O contale con tus palabras</label>' +
        '<textarea id="vsTxt-' + esc(q.id) + '" rows="2" maxlength="400" class="vsTa vsTxt" data-q="' + esc(q.id) + '" placeholder="Ej.: la ensalada es fría, puede esperar; las pizzas tenían hora">' + esc(VS.borrador[q.id] || '') + '</textarea>' +
        '<button type="button" class="vsBtnP vsEnviar" data-q="' + esc(q.id) + '" style="align-self:flex-start">Responder</button><span class="vsNote vsMsg" data-q="' + esc(q.id) + '"></span></div>';
    else if (q.repregunta && !q.respuesta2) cuerpo = yo(q.respuesta_texto || q.respuesta) + bot(q.repregunta) +
        '<div class="vsOps" style="padding-left:46px" data-q="' + esc(q.id) + '">' + (q.repregunta_opciones || []).map(function (o, i) { return '<button type="button" class="vsOp vsResp' + (i === 0 ? ' prim' : '') + '" data-r="' + esc(o) + '">' + esc(o) + '</button>'; }).join('') + '</div>' +
        '<span class="vsNote vsMsg" style="padding-left:46px" data-q="' + esc(q.id) + '"></span>';
    else cuerpo = yo((q.respuesta_texto || q.respuesta) + (q.respuesta2 ? ' → ' + q.respuesta2 : '')) +
        '<div class="vsHecho"><strong style="font-size:14px;color:#6ee7b7">Lección guardada</strong><span style="font-size:14px;color:#c3c7cf">Quedó en «Lo que Vespa fue entendiendo».</span></div>';
    return '<section aria-label="Pregunta de Vespa" class="vsC vsPregC">' +
      '<div class="vsBotRow" style="align-items:flex-start"><span class="vsAvatar" aria-hidden="true">V</span><div style="display:flex;flex-direction:column;gap:10px;min-width:0">' +
        '<p style="margin:0;font-size:15px;line-height:1.55">' + esc(q.pregunta) + '</p>' +
        (pistas.length ? '<div style="display:flex;flex-direction:column;gap:4px"><span class="vsLbl">EN QUÉ ME BASO</span>' + pistas.map(function (x) { return '<span style="font-size:14px;color:#c3c7cf">• ' + esc(x) + '</span>'; }).join('') + '</div>' : '') +
      '</div></div>' + cuerpo + '</section>';
  }
  function cablearDetalle() {
    var d = $('vsDetalle'); if (!d) return;
    d.querySelectorAll('.vsPedHead').forEach(function (b) { b.addEventListener('click', function () { var id = b.getAttribute('data-oid'); VS.abiertos[id] = !VS.abiertos[id]; pintarCharla(); }); });
    d.querySelectorAll('.vsTxt').forEach(function (t) { t.addEventListener('input', function () { VS.borrador[t.getAttribute('data-q')] = t.value; }); });
    d.querySelectorAll('.vsResp').forEach(function (b) { b.addEventListener('click', function () { var qid = b.parentNode.getAttribute('data-q'); var txt = d.querySelector('.vsTxt[data-q="' + qid + '"]'); responder(qid, b.getAttribute('data-r'), txt ? txt.value : ''); }); });
    d.querySelectorAll('.vsEnviar').forEach(function (b) { b.addEventListener('click', function () { var qid = b.getAttribute('data-q'); var txt = d.querySelector('.vsTxt[data-q="' + qid + '"]'); var v = txt ? txt.value.trim() : ''; if (!v) { msgQ(qid, '⚠ Escribí algo o tocá una opción.', '#fca5a5'); return; } responder(qid, 'Lo explico yo', v); }); });
  }
  function msgQ(qid, t, c) { var m = document.querySelector('.vsMsg[data-q="' + qid + '"]'); if (m) { m.textContent = t; m.style.color = c; } }
  async function responder(qid, resp, texto) {
    msgQ(qid, 'Guardando…', '#9ca3af');
    try { await rpc('vespa_charla_responder', { p_id: qid, p_respuesta: resp, p_texto: texto || null }); }
    catch (e) { msgQ(qid, '⚠ No se guardó: ' + e.message, '#fca5a5'); return; }
    delete VS.borrador[qid];
    toast('✓ Vespa anotó tu respuesta', 'ok');
    VS.panel = null;
    cargarCharla(VS.fecha);
  }
  async function contar() {
    var inp = $('vsContar'), msg = $('vsContarMsg'), v = (inp.value || '').trim();
    if (!v) { msg.textContent = '⚠ Escribí algo primero.'; msg.style.color = '#fca5a5'; return; }
    msg.textContent = 'Guardando…'; msg.style.color = '#9ca3af';
    try { await rpc('vespa_charla_contar', { p_texto: v }); } catch (e) { msg.textContent = '⚠ No se guardó: ' + e.message; msg.style.color = '#fca5a5'; return; }
    inp.value = ''; msg.textContent = '✓ Anotado como lección a prueba.'; msg.style.color = '#6ee7b7';
    VS.panel = null;
  }

  // ─── 4 · NOCHES DE MANUEL (tablero NochesManuel) ────────────────────────────
  async function cargarNoches() {
    var el = $('vsSub-noches');
    cargando(el, 'Cargando noches…');
    try { VS.noches = await rpc('vespa_viajes_noches_lista'); } catch (e) { errBox(el, 'No se pudieron leer las noches: ' + e.message); return; }
    pintarNoches();
  }
  function pintarNoches() {
    var el = $('vsSub-noches'), all = VS.noches || [];
    var ref = all.filter(function (n) { return n.referencia; });
    var lista = VS.todos ? all : ref;
    var entra = function (n) { return n.forzar != null ? n.forzar : n.apta; };
    var aptas = ref.filter(entra), solas = ref.filter(function (n) { return n.sola; });
    var nov = function (n) { return /-11-/.test(n.fecha); };
    var viajesAporta = aptas.reduce(function (s, n) { return s + (n.viajes_plan_ok || 0); }, 0);
    var desde = ref.length ? ref[ref.length - 1].fecha : null, hasta = ref.length ? ref[0].fecha : null;
    if (desde && hasta && desde > hasta) { var tmp = desde; desde = hasta; hasta = tmp; }
    var nombre = ref.length ? ref[0].cadete : 'el cadete de referencia';
    el.innerHTML = '<div class="vsWrap">' +
      '<div class="vsHead"><span class="vsEyebrow">Base de aprendizaje · armado y trayecto</span>' +
        '<h1 class="vsH1">Las noches de ' + esc(nombre) + ': todas enseñan a armar, las prolijas también el trayecto</h1>' +
        '<p class="vsLead" style="max-width:980px">Del ' + diaMes(desde) + ' al ' + diaMes(hasta) + ', turno noche. Son dos lecciones distintas. <strong style="color:#e5e7eb">Armado</strong> (qué pedidos se juntaron en cada viaje): entran todas las noches, el GPS no importa. Las ' + solas.length + ' noches en que ' + esc(nombre) + ' trabajó solo cuentan doble: ahí el armado tuvo que ser muy eficaz. <strong style="color:#e5e7eb">Trayecto</strong> (en qué orden se entregó): solo las noches prolijas; las demás se descartan solas, y podés incluir o descartar cualquiera a mano.</p></div>' +
      '<section aria-label="Resumen" class="vsKpis" style="grid-template-columns:repeat(auto-fit,minmax(220px,1fr))">' +
        '<div class="vsK" style="background:#10231b;border-color:#1f5c43;padding:16px 20px;gap:4px"><span class="vsKl" style="color:#6ee7b7">Armado · noches que entran</span><strong style="font-size:32px;color:#f3f4f6">' + ref.length + ' de ' + ref.length + '</strong><span class="vsKs">' + solas.length + ' trabajadas solo (cuentan doble) · ' + solas.filter(nov).length + ' de noviembre</span></div>' +
        '<div class="vsK" style="padding:16px 20px;gap:4px"><span class="vsKl">Trayecto · noches que entran</span><strong style="font-size:32px;color:#f3f4f6">' + aptas.length + '</strong><span class="vsKs">' + aptas.filter(nov).length + ' de noviembre · ' + (aptas.length - aptas.filter(nov).length) + ' de diciembre · ' + viajesAporta + ' viajes en el orden planeado</span></div>' +
        '<div class="vsK" style="padding:16px 20px;gap:4px"><span class="vsKl">Trayecto · descartadas</span><strong style="font-size:32px;color:#f3f4f6">' + (ref.length - aptas.length) + '</strong><span class="vsKs">siguen sumando al armado</span></div>' +
        '<div class="vsK" style="padding:16px 20px;gap:6px"><span class="vsKl">Criterio del trayecto</span><span style="font-size:14px;color:#e5e7eb">orden planeado en todos los viajes · GPS en la puerta ≥ 60 % · marcadas juntas ≤ 1 · al menos 2 viajes de varias paradas</span></div>' +
      '</section>' +
      '<section class="vsC" style="gap:12px"><div style="display:flex;justify-content:flex-end"><label style="font-size:13px;color:#9ca3af;display:flex;align-items:center;gap:6px;cursor:pointer"><input type="checkbox" id="vsTodos"' + (VS.todos ? ' checked' : '') + ' style="accent-color:#fbbf24"> ver también otros cadetes</label></div>' +
        '<div style="overflow-x:auto"><table class="vsT vsTn" style="min-width:1160px"><thead><tr><th>Noche</th>' + (VS.todos ? '<th>Cadete</th>' : '') + '<th>Entregas</th><th>Armado</th><th>Siguió el orden planeado</th><th>GPS en la puerta</th><th>Marcadas juntas</th><th>Trayecto</th><th>Por qué</th><th><span class="vsSr">Acción</span></th></tr></thead><tbody>' +
        lista.map(function (n) {
          var en = entra(n), ok = '#6ee7b7', bad = '#fca5a5';
          var plan = n.viajes_multi ? n.viajes_plan_ok + ' de ' + n.viajes_multi : '—';
          var planCol = n.viajes_multi && n.viajes_plan_ok === n.viajes_multi ? ok : (n.viajes_multi ? bad : '#e5e7eb');
          var motivo = n.forzar != null ? (n.forzar ? 'incluida a mano' : 'descartada a mano') + (n.motivo && n.forzar ? ' (' + n.motivo + ')' : '') : (n.apta ? 'noche prolija' : (n.motivo || '—'));
          return '<tr style="background:' + (en && n.referencia ? '#10231b' : 'transparent') + '"><td style="white-space:nowrap;font-weight:600">' + esc(fechaCorta(n.fecha)) + '</td>' + (VS.todos ? '<td>' + esc(n.cadete) + '</td>' : '') +
            '<td>' + (n.entregas || 0) + '</td>' +
            '<td style="font-weight:700;white-space:nowrap;color:' + (n.sola ? '#fbbf24' : '#6ee7b7') + '">' + (n.referencia ? (n.sola ? 'Entra ×2 · solo' : 'Entra') : 'Entra') + '</td>' +
            '<td style="color:' + planCol + '">' + plan + '</td>' +
            '<td style="color:' + ((n.pct_gps || 0) >= 60 ? ok : bad) + '">' + Math.round(n.pct_gps || 0) + ' %</td>' +
            '<td style="color:' + ((n.en_lote || 0) <= 1 ? ok : bad) + '">' + (n.en_lote || 0) + '</td>' +
            '<td style="font-weight:700;color:' + (n.referencia ? (en ? '#6ee7b7' : '#9ca3af') : '#6b7280') + '">' + (n.referencia ? (en ? 'Entra' : 'Descartada') : 'no es referencia') + '</td>' +
            '<td style="color:#c3c7cf">' + esc(n.referencia ? motivo : '—') + '</td>' +
            '<td style="text-align:right;white-space:nowrap">' + (n.referencia ? '<button type="button" class="vsBtnS vsForzar" data-id="' + esc(n.id) + '" data-f="' + (en ? 'no' : 'si') + '">' + (en ? 'Descartar' : 'Incluir') + '</button>' +
              (n.forzar != null ? ' <button type="button" class="vsLink vsForzar" data-id="' + esc(n.id) + '" data-f="auto">volver a automático</button>' : '') : '') + '</td></tr>';
        }).join('') + '</tbody></table></div>' +
        '<p class="vsNote">Siguió el orden = viajes de 2 o más paradas en que entregó exactamente en el orden planeado. GPS en la puerta = entregas con un punto de su celular cerca de la casa en los minutos antes de marcar. Marcadas juntas = entregas marcadas a menos de 1 minuto de la anterior (señal de que las marcó después). Ojo: el celular de ' + esc(nombre) + ' manda un punto cada 30–70 s, así que el GPS puede quedar corto aunque haya ido bien.</p><p id="vsNochesMsg" class="vsNote"></p></section>' +
      '</div>';
    $('vsTodos').addEventListener('change', function () { VS.todos = this.checked; pintarNoches(); });
    el.querySelectorAll('.vsForzar').forEach(function (b) { b.addEventListener('click', function () { forzar(b.getAttribute('data-id'), b.getAttribute('data-f')); }); });
  }
  async function forzar(id, f) {
    var msg = $('vsNochesMsg');
    msg.textContent = 'Recalculando esa noche…'; msg.style.color = '#9ca3af';
    try { await rpc('vespa_viajes_noche_forzar', { p_noche_id: id, p_forzar: f === 'auto' ? null : f === 'si' }); }
    catch (e) { msg.textContent = '⚠ No se guardó: ' + e.message; msg.style.color = '#fca5a5'; return; }
    VS.panel = null; VS.noche = null;
    await cargarNoches();
    var m2 = $('vsNochesMsg'); if (m2) { m2.textContent = '✓ Guardado. Vespa ya recalculó qué viajes de esa noche enseñan el orden.'; m2.style.color = '#6ee7b7'; }
  }

  // ─── 5 · EN VIVO (tablero EnVivo) ───────────────────────────────────────────
  async function pintarVivo() {
    var el = $('vsSub-vivo');
    try { await asegurarPanel(); } catch (e) { errBox(el, e.message); return; }
    var s = VS.panel.sombra || {}, c = VS.panel.charla || {}, co = pct(s.coinciden, s.viajes), sug = (s.viajes || 0) - (s.coinciden || 0);
    var paso = VS.vivo, motivos = ['Está lejos', 'No está listo', 'Va con otro cadete', 'El cliente pidió hora', 'Otro'];
    var anotado = paso === 'sumado' ? 'Aceptaste sumar Zona 2 a 900 m a las 21:40. Esa combinación gana peso para la próxima.'
      : paso === 'motivo' ? 'No, porque «' + VS.vivoMotivo + '». Baja el peso de esta sugerencia y se ajusta lo que indica el motivo.' : '';
    el.innerHTML = '<div class="vsWrap">' +
      '<div class="vsHead"><span class="vsEyebrow" style="color:#9ca3af">Etapa siguiente · solo cuando la sombra coincida 8 de cada 10 durante 2 semanas</span>' +
        '<h1 class="vsH1">Vespa sugiere en el despacho y aprende de tu respuesta</h1>' +
        '<p class="vsLead">Hoy está <strong style="color:#fbbf24">APAGADO</strong>: coincide en sombra el ' + co + ' % (' + (s.coinciden || 0) + ' de ' + (s.viajes || 0) + ' viajes, últimas 2 semanas) · habría sugerido algo en ' + sug + ' · ' + (c.respondidas || 0) + ' preguntas contestadas en la Charla. Abajo, un ejemplo ilustrativo (números de pedido inventados): probá los botones.</p></div>' +
      '<div class="vsRow">' +
        '<section aria-label="Viaje en armado" class="vsC" style="flex:1 1 560px;min-width:0;gap:14px">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap"><h2 style="font-size:18px">Manuel · viaje en armado</h2><span class="vsChip" style="background:#182234;color:#7dd3fc;font-size:13px;padding:4px 10px">en el local · sale en breve</span></div>' +
          '<div style="display:flex;flex-direction:column;gap:8px">' +
            '<div class="vsParada"><span><strong>1.</strong> #11328 · Zona 1</span><span style="color:#6ee7b7">listo</span></div>' +
            '<div class="vsParada"><span><strong>2.</strong> #11330 · Zona 2</span><span style="color:#6ee7b7">listo</span></div>' +
            (paso === 'sumado' ? '<div class="vsParada" style="background:#2a2410;border:1px solid #6b5313"><span><strong>3.</strong> #11333 · Zona 2</span><span style="color:#fbbf24">sumado por Vespa</span></div>' : '') +
          '</div>' +
          (paso === 'pregunta' ? '<div class="vsSugiere"><span style="font-size:13px;color:#fbbf24;font-weight:700;letter-spacing:.04em">VESPA SUGIERE</span><strong style="font-size:18px;color:#f3f4f6">Sumá #11333 · Zona 2 · a 900 m de #11330</strong>' +
            '<span style="font-size:14px;color:#c3c7cf">Listo hace 3 min (pizzas). Por qué: a esta hora se comparte más de la mitad de los viajes, y Zona 1 + Zona 2 es lo que más se junta.</span>' +
            '<div style="display:flex;gap:10px;flex-wrap:wrap"><button type="button" class="vsBtnP vsVivo" data-p="sumado" style="min-height:48px;font-size:16px;padding:10px 22px">Sumar al viaje</button><button type="button" class="vsBtnS vsVivo" data-p="no" style="min-height:48px;font-size:16px;padding:10px 22px">No</button></div></div>' : '') +
          (paso === 'no' ? '<div class="vsC" style="background:transparent;padding:16px;gap:12px"><strong style="font-size:16px;color:#f3f4f6">¿Por qué no? (un toque, opcional)</strong><div class="vsOps">' + motivos.map(function (m) { return '<button type="button" class="vsOp vsVivoM" data-m="' + esc(m) + '">' + esc(m) + '</button>'; }).join('') + '</div></div>' : '') +
          (anotado ? '<div class="vsHecho" style="margin:0"><strong style="font-size:15px;color:#6ee7b7">Vespa lo anotó</strong><span style="font-size:14px;color:#c3c7cf">' + esc(anotado) + '</span><button type="button" class="vsBtnS vsVivo" data-p="pregunta" style="align-self:flex-start;min-height:40px;font-size:13px;color:#9ca3af;background:transparent">Volver a probar</button></div>' : '') +
        '</section>' +
        '<aside style="flex:1 1 380px;min-width:0;display:flex;flex-direction:column;gap:14px">' +
          '<section class="vsC" style="padding:18px 20px;gap:10px"><h2 style="font-size:16px">Cada respuesta es una lección</h2><ul class="vsRazones">' +
            '<li><strong>Sumar:</strong> refuerza esa combinación de zonas, distancia y hora.</li>' +
            '<li><strong>No + motivo:</strong> la baja, y el motivo dice qué ajustar (más cerca, esperar la cocina, otro cadete).</li>' +
            '<li><strong>Sumaste uno que Vespa no vio:</strong> también lo anota, como una sugerencia que le faltó.</li>' +
            '<li><strong>Nadie toca nada:</strong> no aprende nada de esa sugerencia; no cuenta como sí ni como no.</li></ul></section>' +
          '<section class="vsC" style="padding:18px 20px;gap:8px"><h2 style="font-size:16px">Lo que no hace</h2><p style="margin:0;font-size:14px;line-height:1.55;color:#c3c7cf">No suma pedidos solo, no le cambia el viaje al cadete en la calle y no aparece en la app del cadete. Solo propone en el despacho; decide la persona.</p></section>' +
          '<section class="vsC" style="padding:18px 20px;gap:8px"><h2 style="font-size:16px">Para encenderlo</h2><p style="margin:0;font-size:14px;line-height:1.55;color:#c3c7cf">Que la coincidencia se mantenga en 8 de 10 o más, revisar si esas ' + sug + ' sugerencias habrían sido buenas, y tu «dale».</p></section>' +
        '</aside>' +
      '</div></div>';
    el.querySelectorAll('.vsVivo').forEach(function (b) { b.addEventListener('click', function () { VS.vivo = b.getAttribute('data-p'); VS.vivoMotivo = null; pintarVivo(); }); });
    el.querySelectorAll('.vsVivoM').forEach(function (b) { b.addEventListener('click', function () { VS.vivo = 'motivo'; VS.vivoMotivo = b.getAttribute('data-m'); pintarVivo(); }); });
  }

  // ─── 6 · CLIENTES — v226: vive en 🧭 Avanzado › Números (lo monta window.mapaClientesEn).
  // El período lo manda Números (opts.dias), así hay UN solo selector de fechas en la pantalla.
  var COL_ZONA = ['#9ca3af', '#22c55e', '#eab308', '#f97316', '#ef4444', '#a855f7'];
  function colorZona(z) { var m = /zona\s*(\d)/i.exec(z || ''); return m ? COL_ZONA[Math.min(+m[1], 5)] : '#e5e7eb'; }
  var COL_CAD = ['#38bdf8', '#f472b6', '#a3e635', '#fbbf24', '#c084fc', '#fb7185'];
  window.mapaClientesEn = function (el, opts) {
    if (!el) return;
    if (opts && opts.dias) VS.mapaCfg.dias = +opts.dias;
    VS.mapaEl = el;
    cargarMapa();
  };
  async function cargarMapa() {
    var el = VS.mapaEl, cfg = VS.mapaCfg;
    if (!el) return;
    if (!el.querySelector('#vsMapaBox')) {
      // contenedor nuevo (Avanzado re-pinta su panel): el mapa viejo quedó huérfano → se descarta
      if (VS.mapa) { try { VS.mapa.remove(); } catch (e) {} VS.mapa = null; VS.capa = null; }
      var seg = function (k, ops) { return '<span class="vsSeg">' + ops.map(function (o) { return '<button type="button" class="vsMcfg" data-k="' + k + '" data-v="' + o[0] + '">' + o[1] + '</button>'; }).join('') + '</span>'; };
      el.innerHTML = '<div class="vsWrap" style="gap:16px">' +
        '<div class="vsHead"><h2 style="font-size:19px;font-weight:800">De dónde piden los clientes</h2><p class="vsLead" style="font-size:14px">A · el mapa de calles con cada dirección del período · B · la ciudad en cuadrados de unas 5 × 5 cuadras con el número exacto de pedidos.</p></div>' +
        '<section class="vsC" style="flex-direction:row;flex-wrap:wrap;align-items:center;gap:10px;padding:14px 16px">' +
          seg('vista', [['calles', 'A · Calles'], ['cuadras', 'B · Cuadras']]) +
          seg('horario', [['todo', 'Todo el día'], ['mediodia', 'Mediodía'], ['noche', 'Noche']]) + seg('color', [['zona', 'Por zona'], ['cadete', 'Por cadete']]) +
          '<span id="vsMapaTot" style="font-size:14px;color:#9ca3af;margin-left:auto"></span>' +
        '</section>' +
        '<div class="vsMapaWrap"><section class="vsC" style="padding:8px;gap:6px"><div id="vsMapaBox"></div><p id="vsMapaLey" class="vsNote" style="padding:0 6px 6px"></p></section>' +
        '<div style="display:flex;flex-direction:column;gap:16px"><section class="vsC"><h2>Lo que ve Vespa</h2><ul id="vsLee" class="vsRazones"></ul></section>' +
        '<section class="vsC" style="padding:12px"><div style="overflow-x:auto"><table id="vsZonas" class="vsT"></table></div></section></div></div></div>';
      el.querySelectorAll('.vsMcfg').forEach(function (b) { b.addEventListener('click', function () { var k = b.getAttribute('data-k'); VS.mapaCfg[k] = b.getAttribute('data-v'); if (k === 'dias' || k === 'horario') cargarMapa(); else dibujarMapa(); }); });
    }
    el.querySelectorAll('.vsMcfg').forEach(function (b) { b.classList.toggle('on', String(cfg[b.getAttribute('data-k')]) === b.getAttribute('data-v')); });
    $('vsMapaTot').textContent = 'Cargando…';
    try { VS.mapaData = await rpc('vespa_mapa_clientes', { p_dias: +cfg.dias, p_horario: cfg.horario }); }
    catch (e) { $('vsMapaTot').textContent = '⚠ ' + e.message; $('vsMapaTot').style.color = '#fca5a5'; return; }
    if (!VS.mapa) {
      var c = (window.TENANT_META && TENANT_META.center) || [-35.6606, -63.7539];
      VS.mapa = L.map('vsMapaBox', { zoomControl: true }).setView(c, 13);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(VS.mapa);
      L.circleMarker(c, { radius: 7, color: '#fff', weight: 2, fillColor: '#7c3aed', fillOpacity: 1 }).addTo(VS.mapa).bindTooltip('El local');
    }
    setTimeout(function () { VS.mapa.invalidateSize(); }, 60);
    dibujarMapa(); leer();
  }
  function dibujarMapa() {
    var d = VS.mapaData, cfg = VS.mapaCfg; if (!d || !VS.mapa) return;
    if (VS.mapaEl) VS.mapaEl.querySelectorAll('.vsMcfg').forEach(function (b) { b.classList.toggle('on', String(cfg[b.getAttribute('data-k')]) === b.getAttribute('data-v')); });
    if (VS.capa) { VS.mapa.removeLayer(VS.capa); }
    VS.capa = L.layerGroup().addTo(VS.mapa);
    var cads = {}; (d.cadetes || []).forEach(function (c, i) { cads[c.cadete] = COL_CAD[i % COL_CAD.length]; });
    var pts = d.puntos || [];
    if (cfg.vista === 'calles') {
      pts.forEach(function (p) {
        var col = cfg.color === 'cadete' ? (cads[p[5]] || '#e5e7eb') : colorZona(p[4]);
        L.circleMarker([p[0], p[1]], { radius: Math.min(4 + Math.sqrt(p[2]) * 2.2, 16), color: '#0b0b10', weight: 1, fillColor: col, fillOpacity: 0.85 })
          .bindPopup('<b>' + p[2] + ' pedido' + (p[2] === 1 ? '' : 's') + '</b><br>' + esc(p[4] || 'sin zona') + '<br>' + p[3] + ' mediodía · ' + (p[2] - p[3]) + ' noche' + (p[5] ? '<br>Lo llevó más: ' + esc(p[5]) : ''))
          .addTo(VS.capa);
      });
      $('vsMapaLey').innerHTML = 'Cada punto es una dirección donde se entregó; más grande = pidió más veces. Color: ' + (cfg.color === 'cadete' ? Object.keys(cads).map(function (k) { return '<span style="color:' + cads[k] + '">● ' + esc(k) + '</span>'; }).join(' ') : '<span style="color:#22c55e">● Zona 1</span> <span style="color:#eab308">● Zona 2</span> <span style="color:#f97316">● Zona 3</span> <span style="color:#ef4444">● Zona 4</span> <span style="color:#e5e7eb">● sin zona</span>') + '. Tocá un punto para ver el detalle.';
    } else {
      var celdas = {}, dLat = 0.0045, dLng = 0.0055;
      pts.forEach(function (p) { var k = Math.floor(p[0] / dLat) + ':' + Math.floor(p[1] / dLng); celdas[k] = (celdas[k] || 0) + p[2]; });
      var max = 0; Object.keys(celdas).forEach(function (k) { max = Math.max(max, celdas[k]); });
      Object.keys(celdas).forEach(function (k) {
        var a = k.split(':'), la = +a[0] * dLat, lo = +a[1] * dLng, n = celdas[k], f = n / Math.max(max, 1);
        L.rectangle([[la, lo], [la + dLat, lo + dLng]], { color: '#fbbf24', weight: 0.6, fillColor: '#fbbf24', fillOpacity: 0.08 + 0.55 * f }).addTo(VS.capa);
        L.marker([la + dLat / 2, lo + dLng / 2], { icon: L.divIcon({ className: 'vsCelda', html: '<span>' + n + '</span>', iconSize: [36, 18] }) }).addTo(VS.capa);
      });
      $('vsMapaLey').innerHTML = '<b style="color:#c3c7cf">Cómo leerla:</b> la ciudad dividida en cuadrados de unas 5 × 5 cuadras. El número es la cantidad exacta de pedidos del período en ese cuadrado; cuanto más fuerte el color, más pedidos. Sirve para comparar barrios sin que los puntos se tapen.';
    }
    $('vsMapaTot').textContent = d.total + ' pedidos · ' + pts.length + ' direcciones';
    $('vsMapaTot').style.color = '';
  }
  function leer() {
    var d = VS.mapaData, cfg = VS.mapaCfg, li = [];
    var per = { '7': 'la semana', '30': 'el mes', '90': 'los 3 meses', '365': 'el año' }[cfg.dias] || 'el período';
    var zs = (d.zonas || []).filter(function (z) { return z.zona !== 'Sin zona'; });
    var cambio = d.total_prev ? Math.round(100 * (d.total - d.total_prev) / d.total_prev) : null;
    if (cambio != null) li.push('En ' + per + ' entraron <b>' + d.total + ' pedidos</b>, ' + (cambio >= 0 ? cambio + ' % más' : Math.abs(cambio) + ' % menos') + ' que el período anterior (' + d.total_prev + ').');
    var crece = zs.filter(function (z) { return z.prev >= 5; }).map(function (z) { return { z: z, c: Math.round(100 * (z.n - z.prev) / z.prev) }; }).sort(function (a, b) { return b.c - a.c; });
    if (crece.length && crece[0].c > 5) li.push('<b>' + esc(crece[0].z.zona) + '</b> es la que más crece: ' + crece[0].z.n + ' pedidos contra ' + crece[0].z.prev + ' antes (+' + crece[0].c + ' %).');
    if (crece.length && crece[crece.length - 1].c < -5) { var b = crece[crece.length - 1]; li.push('<b>' + esc(b.z.zona) + '</b> bajó: ' + b.z.n + ' contra ' + b.z.prev + ' (' + b.c + ' %)' + (b.z.ticket ? ', con ticket promedio de ' + plata(b.z.ticket) : '') + '.'); }
    var lenta = zs.slice().sort(function (a, b) { return (b.demora || 0) - (a.demora || 0); })[0];
    if (lenta && lenta.demora) li.push('La que más tarda es <b>' + esc(lenta.zona) + '</b>: la mitad de sus pedidos llega en más de ' + lenta.demora + ' min desde que entra.');
    var horas = (d.horas || []).slice().sort(function (a, b) { return b.n - a.n; });
    if (horas.length && cfg.horario !== 'mediodia') li.push('El pico es de <b>' + horas[0].h + ' a ' + (horas[0].h + 1) + ' h</b> (' + horas[0].n + ' pedidos en esa hora).');
    var tot = d.total || 0, nc = zs.reduce(function (s, z) { return s + z.nc; }, 0) + ((d.zonas || []).filter(function (z) { return z.zona === 'Sin zona'; })[0] || { nc: 0 }).nc;
    if (cfg.horario === 'todo' && tot) li.push('El <b>' + pct(nc, tot) + ' %</b> de los pedidos es de noche.');
    var pts = d.puntos || [], rep = pts.filter(function (p) { return p[2] >= 2; }), repN = rep.reduce(function (s, p) { return s + p[2]; }, 0);
    if (rep.length) li.push('<b>' + rep.length + ' direcciones</b> pidieron 2 veces o más y suman el ' + pct(repN, tot) + ' % de los pedidos.');
    var soloMd = pts.filter(function (p) { return p[2] >= 2 && p[3] === p[2]; }).length;
    if (soloMd && cfg.horario === 'todo') li.push('<b>' + soloMd + ' direcciones</b> piden solo al mediodía: pueden ser oficinas o comercios.');
    var cad = d.cadetes || []; if (cad.length && tot) li.push('<b>' + esc(cad[0].cadete) + '</b> llevó el ' + pct(cad[0].n, tot) + ' % de los pedidos.');
    if (d.sin_zona) li.push('<b>' + d.sin_zona + ' pedidos quedaron sin zona</b> (no cobraron recargo): conviene revisar esos pines.');
    $('vsLee').innerHTML = li.map(function (t) { return '<li>' + t + '</li>'; }).join('') || '<li>Sin pedidos en este período.</li>';
    $('vsZonas').innerHTML = '<thead><tr><th>Zona</th><th>Pedidos</th><th>vs antes</th><th>Mediodía</th><th>Noche</th><th>Demora</th><th>Ticket</th></tr></thead><tbody>' +
      (d.zonas || []).map(function (z) { var c = z.prev ? Math.round(100 * (z.n - z.prev) / z.prev) : null; return '<tr><td style="white-space:nowrap"><span style="color:' + colorZona(z.zona) + '">●</span> ' + esc(z.zona) + '</td><td><b>' + z.n + '</b></td><td style="color:' + (c == null ? '#9ca3af' : c >= 0 ? '#6ee7b7' : '#fca5a5') + '">' + (c == null ? '—' : (c >= 0 ? '+' : '') + c + ' %') + '</td><td>' + z.md + '</td><td>' + z.nc + '</td><td>' + (z.demora || '—') + ' min</td><td>' + plata(z.ticket) + '</td></tr>'; }).join('') + '</tbody>';
  }
})();
