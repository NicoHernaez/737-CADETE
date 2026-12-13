/* despacho-vespa.js — pestaña 🧠 Vespa del despacho (v219, maqueta del canvas Vespa aprobada por Nico 13-dic).
   Sub-pestañas: Panel · Charla · Noches · Clientes · En vivo. Todo entra por las RPC de la mig 00161
   (validan la sesión con seguridad.fn_comercio_exigido). Fallas RUIDOSAS: cada error se ve en pantalla.
   Usa los globales del despacho: db, BIZ, toast. */
(function () {
  'use strict';
  var VS = { sub: 'panel', panel: null, charla: null, fecha: null, viaje: null, abiertos: {}, noches: null, todos: false, mapa: null, mapaCfg: { dias: 30, horario: 'todo', color: 'zona', vista: 'calles' }, mapaData: null, capa: null };
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function plata(n) { return '$' + Number(n || 0).toLocaleString('es-AR'); }
  function pct(a, b) { return b ? Math.round(100 * a / b) : 0; }
  function fechaCorta(d) { if (!d) return '—'; var p = String(d).slice(0, 10).split('-'); var dias = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb']; var dt = new Date(+p[0], +p[1] - 1, +p[2]); return dias[dt.getDay()] + ' ' + (+p[2]) + '/' + (+p[1]); }
  function errBox(el, msg) {
    var ses = /sesi[oó]n requerida|token/i.test(String(msg));
    el.innerHTML = '<div class="card p-4 text-[13px]" style="border-color:#7f1d1d;color:#fca5a5">⚠ ' + esc(msg) +
      (ses ? '<div class="mt-2 text-gray-300">Tu sesión del despacho venció. Salí y volvé a entrar con tu PIN para ver Vespa.</div>' +
             '<button class="mt-2 px-3 py-1.5 rounded bg-red-600 text-white font-semibold" onclick="logout()">Salir y volver a entrar</button>' : '') +
      '</div>';
  }
  async function rpc(nombre, args) {
    var r = await db.rpc(nombre, Object.assign({ p_business_id: BIZ }, args || {}));
    if (r.error) throw new Error(r.error.message || String(r.error));
    return r.data;
  }
  function minutos(hhmm) { if (!hhmm) return null; var m = /^(\d{1,2}):(\d{2})/.exec(hhmm); return m ? (+m[1]) * 60 + (+m[2]) : null; }
  function hhmm(min) { if (min == null) return '—'; min = ((min % 1440) + 1440) % 1440; return String(Math.floor(min / 60)).padStart(2, '0') + ':' + String(min % 60).padStart(2, '0'); }
  function difMin(a, b) { if (a == null || b == null) return null; var d = a - b; if (d < -720) d += 1440; if (d > 720) d -= 1440; return d; }
  var AGUANTA = { ensaladas: 1, postres: 1, 'postres-salon': 1 };
  var PAGO = { cash: '💵 Efectivo', mercadopago: '📱 Mercado Pago', transfer: '🏦 Transferencia', qr: '📱 QR', debito: '💳 Débito', credito: '💳 Crédito', prepaga: '✅ Pagado', cuenta_corriente: '📒 Cta. cte.' };
  function limpiarNota(n) {
    if (!n) return '';
    var vistos = {}, out = [];
    String(n).split(/[|·]/).forEach(function (p) { p = p.trim(); if (!p || /^(tel|nombre)\s*:/i.test(p) || vistos[p.toLowerCase()]) return; vistos[p.toLowerCase()] = 1; out.push(p); });
    return out.join(' · ');
  }

  // ─── Estructura ─────────────────────────────────────────────────────────────
  var SUBS = [['panel', '📊 Panel'], ['charla', '💬 Charla'], ['noches', '🌙 Noches'], ['mapa', '🗺️ Clientes'], ['vivo', '⚡ En vivo']];
  function montar() {
    var pane = $('pane-vespa');
    if (!pane || pane.getAttribute('data-ok')) return;
    pane.setAttribute('data-ok', '1');
    pane.innerHTML =
      '<section class="card px-4 py-2.5 flex flex-wrap items-center gap-2">' +
        '<h2 class="font-bold text-sm mr-2">🧠 Vespa <span class="font-normal text-[11px] text-gray-500 hidden sm:inline">· aprende de cada noche del reparto</span></h2>' +
        '<div class="flex flex-wrap gap-1" role="tablist">' + SUBS.map(function (s) { return '<button type="button" class="vsTab" data-vs="' + s[0] + '" role="tab">' + s[1] + '<span class="vsBadge" id="vsBadge-' + s[0] + '"></span></button>'; }).join('') + '</div>' +
      '</section>' +
      SUBS.map(function (s) { return '<div id="vsSub-' + s[0] + '" class="vsSub"></div>'; }).join('');
    pane.querySelectorAll('.vsTab').forEach(function (b) { b.addEventListener('click', function () { ir(b.getAttribute('data-vs')); }); });
  }
  function ir(sub) {
    VS.sub = sub;
    document.querySelectorAll('#pane-vespa .vsTab').forEach(function (b) { var on = b.getAttribute('data-vs') === sub; b.classList.toggle('on', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); });
    document.querySelectorAll('#pane-vespa .vsSub').forEach(function (d) { d.style.display = d.id === 'vsSub-' + sub ? '' : 'none'; });
    if (sub === 'panel') cargarPanel();
    if (sub === 'charla') cargarCharla(VS.fecha);
    if (sub === 'noches') cargarNoches();
    if (sub === 'mapa') cargarMapa();
    if (sub === 'vivo') pintarVivo();
  }
  window.initVespa = function () { montar(); ir(VS.sub); };
  window.vespaIr = function (sub) { montar(); ir(sub); };

  // ─── 📊 PANEL ───────────────────────────────────────────────────────────────
  async function cargarPanel() {
    var el = $('vsSub-panel');
    el.innerHTML = '<div class="card p-4 text-[13px] text-gray-400">Cargando lo que aprendió Vespa…</div>';
    try { VS.panel = await rpc('vespa_viajes_panel'); } catch (e) { errBox(el, 'No se pudo leer el panel de Vespa: ' + e.message); return; }
    var p = VS.panel, a = p.armado || {}, t = p.trayecto || {}, n = p.noches || {}, c = p.charla || {}, s = p.sombra || {};
    var pend = (c.pendientes || 0) + (c.repreguntas || 0);
    $('vsBadge-charla').textContent = pend ? ' ' + pend : '';
    var tile = function (num, tit, sub, color) { return '<div class="card p-3"><div class="text-[22px] font-bold" style="color:' + (color || '#f3f4f6') + '">' + num + '</div><div class="text-[12px] font-semibold text-gray-300">' + tit + '</div><div class="text-[11px] text-gray-500 mt-0.5">' + sub + '</div></div>'; };
    var errs = (p.errores || []).map(function (e) { return '<li>' + fechaCorta(e.fecha) + ': ' + esc(e.error) + '</li>'; }).join('');
    var lec = (p.lecciones || []);
    var EST = { confirmada: ['✓ Confirmada por vos', '#6ee7b7'], a_prueba: ['🧪 A prueba', '#fbbf24'], solo_esa_vez: ['· Solo esa vez', '#9ca3af'], esperando: ['⏳ Esperando', '#93c5fd'], descartada: ['✗ Descartada', '#6b7280'] };
    el.innerHTML =
      (errs ? '<div class="card p-3 text-[12px]" style="border-color:#7f1d1d;color:#fca5a5"><b>⚠ Vespa tuvo errores al repasar estas noches:</b><ul class="list-disc pl-5 mt-1">' + errs + '</ul></div>' : '') +
      (pend ? '<button type="button" class="card p-3 w-full text-left flex items-center justify-between gap-2" style="border-color:#fbbf24" onclick="vespaIr(\'charla\')"><span class="text-[13px]"><b style="color:#fbbf24">💬 Vespa tiene ' + pend + ' pregunta' + (pend === 1 ? '' : 's') + '</b> sobre la noche del ' + fechaCorta(c.ultima_fecha) + '. Cada respuesta le enseña.</span><span class="text-[12px] font-bold" style="color:#fbbf24">Ir a la Charla →</span></button>' : '') +
      '<div class="vsTiles">' +
        tile(a.viajes || 0, 'viajes aprendidos', (a.noches || 0) + ' noches · ' + fechaCorta(a.desde) + ' → ' + fechaCorta(a.hasta)) +
        tile(pct(a.compartidos, a.viajes) + '%', 'salen compartidos', (a.compartidos || 0) + ' viajes con 2 pedidos o más · ' + (a.de3omas || 0) + ' con 3 o más') +
        tile('×2', 'noches de Manuel solo', (n.solas || 0) + ' noches cuentan doble (' + (a.dobles || 0) + ' viajes)', '#fbbf24') +
        tile(t.viajes || 0, 'viajes enseñan el orden', 'de ' + (n.aptas || 0) + ' noches prolijas · siguió el plan en ' + (t.siguio || 0) + ' de ' + (t.viajes || 0)) +
        tile(pct(s.coinciden, s.viajes) + '%', 'coincide con el despacho', 'últimas 2 semanas: en ' + (s.coinciden || 0) + ' de ' + (s.viajes || 0) + ' viajes Vespa no habría cambiado nada', '#6ee7b7') +
      '</div>' +
      '<div class="vsCols">' +
        '<section class="card p-4 space-y-2"><h3 class="font-semibold text-sm">De qué aprende</h3><ul class="text-[12.5px] text-gray-300 space-y-1.5">' +
          '<li>📦 <b>Armado:</b> qué pedidos se juntan en un viaje. Entran todas las noches; las de Manuel solo valen doble.</li>' +
          '<li>🧭 <b>Trayecto:</b> en qué orden se entregan. Solo las noches prolijas (sigue el plan, GPS en la puerta, sin marcar de golpe).</li>' +
          '<li>💬 <b>Tus explicaciones:</b> lo que le contestás en la Charla y lo que le contás sin que pregunte.</li>' +
          '<li>📍 <b>Correcciones de pines y zonas</b> que hace el equipo cada noche.</li>' +
          '<li>🍳 <b>Tiempos de cocina</b> de Admin, para saber cuándo está listo cada pedido.</li>' +
        '</ul><p class="text-[11px] text-gray-500">Nada se vuelve regla sin tu «sí». Repasa la noche anterior todos los días a las 06:50. Última vez: ' + (p.actualizado ? new Date(p.actualizado).toLocaleString('es-AR', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—') + '.</p></section>' +
        '<section class="card p-4 space-y-2"><h3 class="font-semibold text-sm">Lo que Vespa fue entendiendo</h3>' +
          (lec.length ? '<ul class="space-y-1.5">' + lec.map(function (l) { var e = EST[l.estado] || [l.estado, '#9ca3af']; return '<li class="text-[12.5px] flex gap-2"><span class="shrink-0 text-[11px] font-semibold" style="color:' + e[1] + ';min-width:118px">' + e[0] + '</span><span class="text-gray-300">' + esc(l.texto) + '</span></li>'; }).join('') + '</ul>'
                      : '<p class="text-[12px] text-gray-500">Todavía nada: las lecciones nacen de tus respuestas en la Charla.</p>') +
        '</section>' +
      '</div>';
  }

  // ─── 💬 CHARLA ──────────────────────────────────────────────────────────────
  async function cargarCharla(fecha) {
    var el = $('vsSub-charla');
    el.innerHTML = '<div class="card p-4 text-[13px] text-gray-400">Cargando la noche…</div>';
    try { VS.charla = await rpc('vespa_charla_ver', { p_fecha: fecha || null }); } catch (e) { errBox(el, 'No se pudo leer la Charla: ' + e.message); return; }
    VS.fecha = VS.charla.fecha;
    var preg = VS.charla.preguntas || [];
    var primera = preg.filter(function (q) { return q.estado !== 'descartada'; })[0];
    if (!VS.viaje || !viajeDe(VS.viaje.oid)) VS.viaje = primera ? { oid: primera.order_id } : null;
    pintarCharla();
  }
  function viajeDe(orderId) { return (VS.charla.viajes || []).filter(function (v) { return (v.order_ids || []).indexOf(orderId) >= 0; })[0] || null; }
  function preguntasDe(v) { return (VS.charla.preguntas || []).filter(function (q) { return (v.order_ids || []).indexOf(q.order_id) >= 0; }); }
  function pintarCharla() {
    var el = $('vsSub-charla'), ch = VS.charla, viajes = ch.viajes || [], preg = ch.preguntas || [];
    var sel = VS.viaje ? viajeDe(VS.viaje.oid) : null;
    var fechas = (ch.fechas || []).map(function (f) { return '<option value="' + f + '"' + (f === ch.fecha ? ' selected' : '') + '>' + fechaCorta(f) + '</option>'; }).join('');
    var lista = viajes.map(function (v, i) {
      var qs = preguntasDe(v), abiertas = qs.filter(function (q) { return q.estado === 'pendiente' || (q.repregunta && !q.respuesta2 && q.estado === 'respondida'); }).length;
      var on = sel === v;
      return '<button type="button" class="vsViaje' + (on ? ' on' : '') + '" data-i="' + i + '">' +
        '<span class="flex items-center justify-between gap-2"><b>' + esc(v.salida || '—') + '</b>' + (abiertas ? '<span class="vsChip" style="background:#2a2410;color:#fbbf24">? PREGUNTA</span>' : (qs.length ? '<span class="vsChip" style="color:#6ee7b7">✓ contestada</span>' : '')) + '</span>' +
        '<span class="text-[11px] text-gray-400">' + esc(v.cadete) + ' · ' + v.n + ' pedido' + (v.n === 1 ? '' : 's') + (v.n >= 2 ? (v.siguio === true ? ' · siguió el plan' : v.siguio === false ? ' · cambió el orden' : '') : '') + '</span></button>';
    }).join('');
    el.innerHTML =
      '<section class="card p-3 flex flex-wrap items-center gap-2 text-[12.5px]">' +
        '<span class="text-gray-400">Noche del</span><select id="vsFecha" class="ajIn">' + fechas + '</select>' +
        '<span class="text-gray-500">' + viajes.length + ' viajes · ' + preg.length + ' pregunta' + (preg.length === 1 ? '' : 's') + '</span>' +
        '<span class="flex-1"></span><span class="text-[11px] text-gray-500">Tocá un pedido para ver su comanda, horarios y dirección.</span>' +
      '</section>' +
      '<div class="vsCharla">' +
        '<section class="card p-2 vsLista"><div class="text-[11px] font-semibold text-gray-400 px-1 pb-1">VIAJES DE LA NOCHE</div>' + (lista || '<p class="text-[12px] text-gray-500 p-2">No hay viajes guardados para esta noche.</p>') + '</section>' +
        '<section class="card p-3 space-y-3" id="vsDetalle">' + (sel ? detalleViaje(sel) : '<p class="text-[13px] text-gray-500">Elegí un viaje de la lista.</p>') + '</section>' +
      '</div>' +
      '<section class="card p-3 space-y-2"><h3 class="font-semibold text-sm">✍️ Contale algo a Vespa</h3><p class="text-[11.5px] text-gray-500">Sin que pregunte: «llovía», «Fernando no conoce Zona 4», «ese cliente pide timbre»… Queda como lección a prueba.</p>' +
        '<div class="flex gap-2"><input id="vsContar" class="ajIn flex-1" style="max-width:none" maxlength="500" placeholder="Escribí acá…"><button type="button" id="vsContarBtn" class="px-4 py-1.5 rounded-lg bg-red-600 text-white text-[13px] font-bold">Contar</button></div><p id="vsContarMsg" class="text-[11px] text-gray-500"></p></section>';
    $('vsFecha').addEventListener('change', function () { VS.viaje = null; VS.abiertos = {}; cargarCharla(this.value); });
    el.querySelectorAll('.vsViaje').forEach(function (b) { b.addEventListener('click', function () { var v = viajes[+b.getAttribute('data-i')]; VS.viaje = { oid: v.order_ids[0] }; pintarCharla(); if (window.innerWidth < 1024) { var dd = $('vsDetalle'); if (dd) dd.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }); });
    $('vsContarBtn').addEventListener('click', contar);
    cablearDetalle();
  }
  function ordenDe(v, clave) {
    var ids = v[clave];
    if (ids && ids.length) return ids;
    var ped = VS.charla.pedidos || {};
    return (v.order_ids || []).slice().sort(function (a, b) { return (minutos((ped[a] || {}).entregado) || 0) - (minutos((ped[b] || {}).entregado) || 0); });
  }
  function detalleViaje(v) {
    var ped = VS.charla.pedidos || {}, plan = ordenDe(v, 'plan'), hizo = ordenDe(v, 'hizo'), qs = preguntasDe(v);
    var num = function (id) { return '#' + ((ped[id] || {}).n || '?'); };
    var basa = {};
    qs.forEach(function (q) { basa[q.order_id] = 1; var pa = (q.pistas && q.pistas.pasados) || ''; (pa.match(/\d+/g) || []).forEach(function (n) { Object.keys(ped).forEach(function (k) { if (String(ped[k].n) === n) basa[k] = 1; }); }); });
    var filaOrden = function (ids) { return ids.map(function (id, i) { return '<span class="vsNum' + (basa[id] ? ' hl' : '') + '">' + (i + 1) + '. ' + num(id) + '</span>'; }).join('<span class="text-gray-600">→</span>'); };
    return '<div class="flex flex-wrap items-baseline justify-between gap-2"><h3 class="font-semibold text-sm">🛵 Viaje de las ' + esc(v.salida) + ' · ' + esc(v.cadete) + '</h3><span class="text-[11px] text-gray-500">' + v.n + ' pedido' + (v.n === 1 ? '' : 's') + (v.trayecto ? ' · enseña trayecto' : '') + (v.peso > 1 ? ' · cuenta ×' + v.peso : '') + '</span></div>' +
      (v.n >= 2 ? '<div class="text-[12px] space-y-1"><div class="flex flex-wrap items-center gap-1"><span class="text-gray-500" style="min-width:64px">Plan</span>' + filaOrden(plan) + '</div><div class="flex flex-wrap items-center gap-1"><span class="text-gray-500" style="min-width:64px">Hizo</span>' + filaOrden(hizo) + '</div></div>' : '') +
      qs.map(tarjetaPregunta).join('') +
      '<div class="space-y-1.5">' + hizo.map(function (id, i) { return tarjetaPedido(id, ped[id], i + 1, !!basa[id]); }).join('') + '</div>';
  }
  function tarjetaPedido(id, o, pos, hl) {
    if (!o) return '<div class="vsPed text-[12px] text-gray-500">Pedido sin datos</div>';
    var conf = minutos(o.confirmado), sal = minutos(o.salio), ent = minutos(o.entregado), pac = minutos(o.pactada);
    var listo = conf != null ? conf + (o.cocina_min || 0) : null;
    if (pac != null && listo != null) listo = Math.max(listo, pac - 15);
    var chips = [];
    if (pac != null) { var d = difMin(ent, pac); chips.push(['⏰ pactada ' + hhmm(pac) + (d == null ? '' : d > 10 ? ' · ' + d + ' min tarde' : ' · a tiempo'), d != null && d > 10 ? '#fca5a5' : '#93c5fd']); }
    if ((o.cocina_min || 0) && o.cocina_min <= 10) chips.push(['⚡ sale rápido', '#6ee7b7']);
    if ((o.cocina_min || 0) >= 25) chips.push(['🔥 cocina lenta', '#fdba74']);
    var espera = difMin(sal, listo); if (espera != null && espera >= 30) chips.push(['⏳ esperó ' + espera + ' min listo', '#fbbf24']);
    if ((o.items || []).some(function (it) { return AGUANTA[String(it.cat || '').toLowerCase()]; })) chips.push(['🥗 lleva algo que aguanta', '#a7f3d0']);
    var abierto = !!VS.abiertos[id];
    var nota = limpiarNota(o.nota);
    return '<div class="vsPed' + (hl ? ' hl' : '') + '">' +
      '<button type="button" class="vsPedHead" data-oid="' + id + '"><span class="flex items-center gap-2 flex-wrap"><b>' + pos + '. #' + o.n + '</b><span class="text-[11px] text-gray-400">' + esc(o.zona || 'sin zona') + '</span>' + chips.map(function (c) { return '<span class="vsChip" style="color:' + c[1] + '">' + esc(c[0]) + '</span>'; }).join('') + '</span><span class="text-[11px] text-gray-500">' + (abierto ? '▲' : '▼') + '</span></button>' +
      (abierto ? '<div class="vsPedBody">' +
        '<div class="vsGrid2"><div><div class="vsLbl">Comanda</div>' + (o.items || []).map(function (it) { var ag = AGUANTA[String(it.cat || '').toLowerCase()]; return '<div class="text-[12px]">' + esc(it.q) + '× ' + esc(it.nombre) + ' <span class="text-[10.5px] text-gray-500">' + esc(it.cat || '') + (it.coccion ? ' · ' + esc(it.coccion) : '') + (ag ? ' · aguanta' : '') + '</span></div>'; }).join('') + '</div>' +
        '<div><div class="vsLbl">Horarios</div><div class="text-[12px] text-gray-300 leading-5">Se marchó ' + hhmm(conf) + ' · cocina ' + (o.cocina_min || 0) + ' min<br>Listo ~' + hhmm(listo) + ' · salió ' + hhmm(sal) + '<br>Entregado ' + hhmm(ent) + (pac != null ? ' · pactado ' + hhmm(pac) : '') + '</div></div></div>' +
        '<div class="vsGrid2 mt-2"><div><div class="vsLbl">Dirección</div><div class="text-[12px] text-gray-300">' + esc(o.direccion || '—') + (o.cliente ? '<br><span class="text-gray-500">' + esc(o.cliente) + '</span>' : '') + (nota ? '<br><span class="text-[11.5px]" style="color:#93c5fd">💡 ' + esc(nota) + '</span>' : '') + '</div></div>' +
        '<div><div class="vsLbl">Cobro</div><div class="text-[12px] text-gray-300">' + esc(PAGO[o.pago] || o.pago || '—') + ' · ' + plata(o.total) + '</div></div></div>' +
      '</div>' : '') + '</div>';
  }
  function tarjetaPregunta(q) {
    var pi = q.pistas || {}, pp = pi.pedido || {};
    var base = [];
    if (pp.pactada) base.push('hora pactada ' + pp.pactada);
    if (pp.entregado) base.push('entregado ' + pp.entregado);
    if (pp.vs_pactada_min != null && pp.pactada) base.push((pp.vs_pactada_min > 10 ? pp.vs_pactada_min + ' min tarde' : 'a tiempo'));
    if (pp.cocina_min != null) base.push('cocina ' + pp.cocina_min + ' min');
    if (pp.listo_estimado) base.push('listo ~' + pp.listo_estimado);
    if (pi.pasados) base.push('pasó adelante de ' + pi.pasados);
    if (pp.aguanta) base.push('lleva algo que aguanta');
    var cuerpo;
    if (q.estado === 'descartada') cuerpo = '<p class="text-[12px] text-gray-500">Descartada: «' + esc(q.respuesta) + '».</p>';
    else if (q.estado === 'pendiente') cuerpo = opciones(q, q.opciones || [], 1);
    else if (q.repregunta && !q.respuesta2) cuerpo = '<p class="text-[12px] text-gray-400">Contestaste: «' + esc(q.respuesta) + '»</p><p class="text-[13px] font-semibold" style="color:#fbbf24">↳ ' + esc(q.repregunta) + '</p>' + opciones(q, q.repregunta_opciones || [], 2);
    else cuerpo = '<p class="text-[12px]" style="color:#6ee7b7">✓ «' + esc(q.respuesta) + '»' + (q.respuesta2 ? ' → «' + esc(q.respuesta2) + '»' : '') + '. Quedó en «Lo que Vespa fue entendiendo».</p>';
    return '<div class="vsPreg"><div class="text-[11px] font-bold" style="color:#fbbf24">? VESPA PREGUNTA</div><p class="text-[13.5px] text-gray-100 leading-snug">' + esc(q.pregunta) + '</p>' +
      (base.length ? '<p class="text-[11px] text-gray-500"><b class="text-gray-400">En qué me baso:</b> #' + esc(q.order_number) + ' · ' + esc(base.join(' · ')) + '</p>' : '') + cuerpo + '</div>';
  }
  function opciones(q, ops, paso) {
    return '<div class="flex flex-wrap gap-1.5" data-q="' + q.id + '">' + ops.map(function (o) { return '<button type="button" class="ajOpt vsResp" style="border:1px solid #3a3a4a;border-radius:8px" data-r="' + esc(o) + '">' + esc(o) + '</button>'; }).join('') + '</div>' +
      '<div class="flex gap-2 mt-1"><input class="ajIn flex-1 vsTxt" style="max-width:none" data-q="' + q.id + '" maxlength="400" placeholder="' + (ops.length ? 'O contalo con tus palabras (opcional)…' : 'Contalo con tus palabras…') + '"><button type="button" class="px-3 py-1 rounded-lg text-[12px] font-bold vsEnviar" style="background:#1c1c28;border:1px solid #3a3a4a;color:#e5e7eb" data-q="' + q.id + '">Enviar</button></div><p class="text-[11px] vsMsg" data-q="' + q.id + '"></p>';
  }
  function cablearDetalle() {
    var d = $('vsDetalle'); if (!d) return;
    d.querySelectorAll('.vsPedHead').forEach(function (b) { b.addEventListener('click', function () { var id = b.getAttribute('data-oid'); VS.abiertos[id] = !VS.abiertos[id]; pintarCharla(); }); });
    d.querySelectorAll('.vsResp').forEach(function (b) { b.addEventListener('click', function () { var qid = b.parentNode.getAttribute('data-q'); var txt = d.querySelector('.vsTxt[data-q="' + qid + '"]'); responder(qid, b.getAttribute('data-r'), txt ? txt.value : ''); }); });
    d.querySelectorAll('.vsEnviar').forEach(function (b) { b.addEventListener('click', function () { var qid = b.getAttribute('data-q'); var txt = d.querySelector('.vsTxt[data-q="' + qid + '"]'); var v = txt ? txt.value.trim() : ''; if (!v) { msgQ(qid, '⚠ Escribí algo o tocá una opción.', '#fca5a5'); return; } responder(qid, 'Lo explico yo', v); }); });
  }
  function msgQ(qid, t, c) { var m = document.querySelector('.vsMsg[data-q="' + qid + '"]'); if (m) { m.textContent = t; m.style.color = c; } }
  async function responder(qid, resp, texto) {
    msgQ(qid, 'Guardando…', '#9ca3af');
    try { await rpc('vespa_charla_responder', { p_id: qid, p_respuesta: resp, p_texto: texto || null }); }
    catch (e) { msgQ(qid, '⚠ No se guardó: ' + e.message, '#fca5a5'); return; }
    toast('✓ Vespa anotó tu respuesta', 'ok');
    VS.panel = null;
    cargarCharla(VS.fecha);
  }
  async function contar() {
    var inp = $('vsContar'), msg = $('vsContarMsg'), v = (inp.value || '').trim();
    if (!v) { msg.textContent = '⚠ Escribí algo primero.'; msg.style.color = '#fca5a5'; return; }
    msg.textContent = 'Guardando…'; msg.style.color = '#9ca3af';
    try { await rpc('vespa_charla_contar', { p_texto: v }); } catch (e) { msg.textContent = '⚠ No se guardó: ' + e.message; msg.style.color = '#fca5a5'; return; }
    inp.value = ''; msg.textContent = '✓ Anotado como lección a prueba (lo ves en el Panel).'; msg.style.color = '#6ee7b7';
  }

  // ─── 🌙 NOCHES ──────────────────────────────────────────────────────────────
  async function cargarNoches() {
    var el = $('vsSub-noches');
    el.innerHTML = '<div class="card p-4 text-[13px] text-gray-400">Cargando noches…</div>';
    try { VS.noches = await rpc('vespa_viajes_noches_lista'); } catch (e) { errBox(el, 'No se pudieron leer las noches: ' + e.message); return; }
    pintarNoches();
  }
  function pintarNoches() {
    var el = $('vsSub-noches'), all = VS.noches || [];
    var lista = VS.todos ? all : all.filter(function (n) { return n.referencia; });
    var ref = all.filter(function (n) { return n.referencia; });
    var aptas = ref.filter(function (n) { return n.forzar != null ? n.forzar : n.apta; }).length;
    var solas = ref.filter(function (n) { return n.sola; }).length;
    el.innerHTML =
      '<div class="vsCols">' +
        '<section class="card p-3"><h3 class="font-semibold text-sm">📦 Armado — qué pedidos se juntan</h3><p class="text-[12px] text-gray-400 mt-1">Entran <b class="text-gray-200">todas las noches</b>: el GPS no importa para esto. Las <b style="color:#fbbf24">' + solas + ' noches en que Manuel trabajó solo cuentan doble</b>: ahí el armado tuvo que ser más fino.</p></section>' +
        '<section class="card p-3"><h3 class="font-semibold text-sm">🧭 Trayecto — en qué orden se entregan</h3><p class="text-[12px] text-gray-400 mt-1">Solo las <b class="text-gray-200">' + aptas + ' noches prolijas</b>: siguió el plan en todos los viajes de varias paradas, el GPS lo ubica en la puerta (60 % o más), no marcó entregas de golpe y hizo 2 viajes de varias paradas o más. Podés incluir o descartar cualquiera a mano.</p></section>' +
      '</div>' +
      '<section class="card p-2"><div class="flex items-center justify-between px-1 pb-2"><span class="text-[11px] font-semibold text-gray-400">' + lista.length + ' NOCHES</span><label class="text-[12px] text-gray-400 flex items-center gap-1"><input type="checkbox" id="vsTodos"' + (VS.todos ? ' checked' : '') + '> ver también otros cadetes</label></div>' +
        '<div class="vsTabla"><table><thead><tr><th>Noche</th><th>Cadete</th><th>Entregas</th><th>Viajes</th><th>GPS</th><th>De golpe</th><th>Plan</th><th>Armado</th><th>Trayecto</th><th></th></tr></thead><tbody>' +
        lista.map(function (n) {
          var tray = n.forzar != null ? n.forzar : n.apta;
          var modo = n.forzar == null ? 'auto' : (n.forzar ? 'si' : 'no');
          return '<tr><td><b>' + fechaCorta(n.fecha) + '</b></td><td>' + esc(n.cadete) + '</td><td>' + n.entregas + '</td><td>' + n.viajes + '</td>' +
            '<td style="color:' + (n.pct_gps >= 60 ? '#6ee7b7' : '#fca5a5') + '">' + n.pct_gps + '%</td><td style="color:' + (n.en_lote > 1 ? '#fca5a5' : '#9ca3af') + '">' + n.en_lote + '</td>' +
            '<td style="color:' + (n.viajes_plan_ok === n.viajes_multi && n.viajes_multi ? '#6ee7b7' : '#9ca3af') + '">' + n.viajes_plan_ok + '/' + n.viajes_multi + '</td>' +
            '<td>' + (n.referencia ? (n.sola ? '<span class="vsChip" style="color:#fbbf24">entra ×2 · solo</span>' : '<span class="vsChip" style="color:#9ca3af">entra</span>') : '<span class="vsChip" style="color:#9ca3af">entra</span>') + '</td>' +
            '<td>' + (n.referencia ? (tray ? '<span class="vsChip" style="color:#6ee7b7">✓ enseña</span>' : '<span class="vsChip" style="color:#6b7280" title="' + esc(n.motivo || '') + '">✗ ' + esc(n.motivo || 'no') + '</span>') : '<span class="text-[11px] text-gray-600">no es referencia</span>') + (modo !== 'auto' ? ' <span class="text-[10px] text-gray-500">(a mano)</span>' : '') + '</td>' +
            '<td>' + (n.referencia ? '<span class="ajSeg"><button type="button" class="ajOpt vsForzar' + (modo === 'auto' ? ' on' : '') + '" data-id="' + n.id + '" data-f="auto">Auto</button><button type="button" class="ajOpt vsForzar' + (modo === 'si' ? ' on' : '') + '" data-id="' + n.id + '" data-f="si">Incluir</button><button type="button" class="ajOpt vsForzar' + (modo === 'no' ? ' on' : '') + '" data-id="' + n.id + '" data-f="no">Descartar</button></span>' : '') + '</td></tr>';
        }).join('') + '</tbody></table></div><p id="vsNochesMsg" class="text-[11px] text-gray-500 px-1 pt-2"></p></section>';
    $('vsTodos').addEventListener('change', function () { VS.todos = this.checked; pintarNoches(); });
    el.querySelectorAll('.vsForzar').forEach(function (b) { b.addEventListener('click', function () { forzar(b.getAttribute('data-id'), b.getAttribute('data-f')); }); });
  }
  async function forzar(id, f) {
    var msg = $('vsNochesMsg');
    msg.textContent = 'Recalculando esa noche…'; msg.style.color = '#9ca3af';
    try { await rpc('vespa_viajes_noche_forzar', { p_noche_id: id, p_forzar: f === 'auto' ? null : f === 'si' }); }
    catch (e) { msg.textContent = '⚠ No se guardó: ' + e.message; msg.style.color = '#fca5a5'; return; }
    VS.panel = null;
    await cargarNoches();
    var m2 = $('vsNochesMsg'); if (m2) { m2.textContent = '✓ Guardado. Vespa ya recalculó qué viajes de esa noche enseñan el orden.'; m2.style.color = '#6ee7b7'; }
  }

  // ─── 🗺️ CLIENTES (mapa) ─────────────────────────────────────────────────────
  var COL_ZONA = ['#9ca3af', '#22c55e', '#eab308', '#f97316', '#ef4444', '#a855f7'];
  function colorZona(z) { var m = /zona\s*(\d)/i.exec(z || ''); return m ? COL_ZONA[Math.min(+m[1], 5)] : '#e5e7eb'; }
  var COL_CAD = ['#38bdf8', '#f472b6', '#a3e635', '#fbbf24', '#c084fc', '#fb7185'];
  async function cargarMapa() {
    var el = $('vsSub-mapa'), cfg = VS.mapaCfg;
    if (!$('vsMapaBox')) {
      var seg = function (k, ops) { return '<span class="ajSeg">' + ops.map(function (o) { return '<button type="button" class="ajOpt vsMcfg" data-k="' + k + '" data-v="' + o[0] + '">' + o[1] + '</button>'; }).join('') + '</span>'; };
      el.innerHTML =
        '<section class="card p-2.5 flex flex-wrap items-center gap-2">' +
          seg('vista', [['calles', 'A · Calles'], ['cuadras', 'B · Cuadras']]) + seg('dias', [['7', 'Semana'], ['30', 'Mes'], ['90', '3 meses'], ['365', 'Año']]) +
          seg('horario', [['todo', 'Todo el día'], ['mediodia', 'Mediodía'], ['noche', 'Noche']]) + seg('color', [['zona', 'Por zona'], ['cadete', 'Por cadete']]) +
          '<span id="vsMapaTot" class="text-[12px] text-gray-400 ml-auto"></span>' +
        '</section>' +
        '<div class="vsMapaWrap"><section class="card p-1.5"><div id="vsMapaBox"></div><p id="vsMapaLey" class="text-[11px] text-gray-500 px-1 pt-1"></p></section>' +
        '<div class="space-y-3"><section class="card p-3"><h3 class="font-semibold text-sm">👁️ Lo que ve Vespa</h3><ul id="vsLee" class="text-[12.5px] text-gray-300 space-y-1.5 mt-1.5"></ul></section>' +
        '<section class="card p-2"><div class="vsTabla"><table id="vsZonas"></table></div></section></div></div>';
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
    document.querySelectorAll('#vsSub-mapa .vsMcfg').forEach(function (b) { b.classList.toggle('on', String(cfg[b.getAttribute('data-k')]) === b.getAttribute('data-v')); });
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
      $('vsMapaLey').innerHTML = '<b class="text-gray-300">Cómo leerla:</b> la ciudad dividida en cuadrados de unas 5 × 5 cuadras. El número es la cantidad exacta de pedidos del período en ese cuadrado; cuanto más fuerte el color, más pedidos. Sirve para comparar barrios sin que los puntos se tapen.';
    }
    $('vsMapaTot').textContent = d.total + ' pedidos · ' + pts.length + ' direcciones';
    $('vsMapaTot').style.color = '';
  }
  function leer() {
    var d = VS.mapaData, cfg = VS.mapaCfg, li = [];
    var per = { '7': 'la semana', '30': 'el mes', '90': 'los 3 meses', '365': 'el año' }[cfg.dias] || 'el período';
    var zs = (d.zonas || []).filter(function (z) { return z.zona !== 'Sin zona'; });
    var cambio = d.total_prev ? Math.round(100 * (d.total - d.total_prev) / d.total_prev) : null;
    if (cambio != null) li.push((cambio >= 0 ? '📈' : '📉') + ' En ' + per + ' entraron <b>' + d.total + ' pedidos</b>, ' + (cambio >= 0 ? cambio + ' % más' : Math.abs(cambio) + ' % menos') + ' que el período anterior (' + d.total_prev + ').');
    var crece = zs.filter(function (z) { return z.prev >= 5; }).map(function (z) { return { z: z, c: Math.round(100 * (z.n - z.prev) / z.prev) }; }).sort(function (a, b) { return b.c - a.c; });
    if (crece.length && crece[0].c > 5) li.push('🔼 <b>' + esc(crece[0].z.zona) + '</b> es la que más crece: ' + crece[0].z.n + ' pedidos contra ' + crece[0].z.prev + ' antes (+' + crece[0].c + ' %).');
    if (crece.length && crece[crece.length - 1].c < -5) { var b = crece[crece.length - 1]; li.push('🔽 <b>' + esc(b.z.zona) + '</b> bajó: ' + b.z.n + ' contra ' + b.z.prev + ' (' + b.c + ' %)' + (b.z.ticket ? ', con ticket promedio de ' + plata(b.z.ticket) : '') + '.'); }
    var lenta = zs.slice().sort(function (a, b) { return (b.demora || 0) - (a.demora || 0); })[0];
    if (lenta && lenta.demora) li.push('⏱️ La que más tarda es <b>' + esc(lenta.zona) + '</b>: la mitad de sus pedidos llega en más de ' + lenta.demora + ' min desde que entra.');
    var horas = (d.horas || []).slice().sort(function (a, b) { return b.n - a.n; });
    if (horas.length && cfg.horario !== 'mediodia') li.push('🕘 El pico es de <b>' + horas[0].h + ' a ' + (horas[0].h + 1) + ' h</b> (' + horas[0].n + ' pedidos en esa hora).');
    var tot = d.total || 0, nc = zs.reduce(function (s, z) { return s + z.nc; }, 0) + ((d.zonas || []).filter(function (z) { return z.zona === 'Sin zona'; })[0] || { nc: 0 }).nc;
    if (cfg.horario === 'todo' && tot) li.push('🌙 El <b>' + pct(nc, tot) + ' %</b> de los pedidos es de noche.');
    var pts = d.puntos || [], rep = pts.filter(function (p) { return p[2] >= 2; }), repN = rep.reduce(function (s, p) { return s + p[2]; }, 0);
    if (rep.length) li.push('🔁 <b>' + rep.length + ' direcciones</b> pidieron 2 veces o más y suman el ' + pct(repN, tot) + ' % de los pedidos.');
    var soloMd = pts.filter(function (p) { return p[2] >= 2 && p[3] === p[2]; }).length;
    if (soloMd && cfg.horario === 'todo') li.push('🏢 <b>' + soloMd + ' direcciones</b> piden solo al mediodía: pueden ser oficinas o comercios.');
    var cad = d.cadetes || []; if (cad.length && tot) li.push('🛵 <b>' + esc(cad[0].cadete) + '</b> llevó el ' + pct(cad[0].n, tot) + ' % de los pedidos.');
    if (d.sin_zona) li.push('⚠️ <b>' + d.sin_zona + ' pedidos quedaron sin zona</b> (no cobraron recargo): conviene revisar esos pines.');
    $('vsLee').innerHTML = li.map(function (t) { return '<li>' + t + '</li>'; }).join('') || '<li class="text-gray-500">Sin pedidos en este período.</li>';
    $('vsZonas').innerHTML = '<thead><tr><th>Zona</th><th>Pedidos</th><th>vs antes</th><th>Mediodía</th><th>Noche</th><th>Demora</th><th>Ticket</th></tr></thead><tbody>' +
      (d.zonas || []).map(function (z) { var c = z.prev ? Math.round(100 * (z.n - z.prev) / z.prev) : null; return '<tr><td><span style="color:' + colorZona(z.zona) + '">●</span> ' + esc(z.zona) + '</td><td><b>' + z.n + '</b></td><td style="color:' + (c == null ? '#9ca3af' : c >= 0 ? '#6ee7b7' : '#fca5a5') + '">' + (c == null ? '—' : (c >= 0 ? '+' : '') + c + ' %') + '</td><td>' + z.md + '</td><td>' + z.nc + '</td><td>' + (z.demora || '—') + ' min</td><td>' + plata(z.ticket) + '</td></tr>'; }).join('') + '</tbody>';
  }

  // ─── ⚡ EN VIVO ─────────────────────────────────────────────────────────────
  async function pintarVivo() {
    var el = $('vsSub-vivo');
    if (!VS.panel) { el.innerHTML = '<div class="card p-4 text-[13px] text-gray-400">Cargando…</div>'; try { VS.panel = await rpc('vespa_viajes_panel'); } catch (e) { errBox(el, e.message); return; } }
    var s = VS.panel.sombra || {}, c = VS.panel.charla || {}, sug = (s.viajes || 0) - (s.coinciden || 0), co = pct(s.coinciden, s.viajes);
    el.innerHTML =
      '<div class="vsCols">' +
        '<section class="card p-4 space-y-2"><h3 class="font-semibold text-sm">⚡ Vespa sugiere en vivo · <span style="color:#9ca3af">APAGADO</span></h3>' +
          '<p class="text-[12.5px] text-gray-300">Cuando esté encendido, en plena noche Vespa va a proponer «sumá el #… a este viaje» y vos tocás <b>Sumar</b> o <b>No</b>. Si es «No», elegís el motivo y eso también le enseña.</p>' +
          '<div class="text-[12.5px] space-y-1.5 pt-1"><div class="flex justify-between gap-2"><span class="text-gray-400">Coincidencia en sombra (últimas 2 semanas)</span><b style="color:' + (co >= 80 ? '#6ee7b7' : '#fbbf24') + '">' + co + ' % · ' + (s.coinciden || 0) + ' de ' + (s.viajes || 0) + '</b></div>' +
          '<div class="flex justify-between gap-2"><span class="text-gray-400">Viajes donde habría sugerido algo</span><b>' + sug + '</b></div>' +
          '<div class="flex justify-between gap-2"><span class="text-gray-400">Preguntas contestadas en la Charla</span><b>' + (c.respondidas || 0) + '</b></div></div>' +
          '<p class="text-[11.5px] text-gray-500 pt-1">Para encenderlo hacen falta dos cosas: que la coincidencia se mantenga en 8 de 10 o más, y tu «dale». Hoy Vespa casi siempre coincide porque sugiere poco: antes de encenderlo conviene ver si esas ' + sug + ' sugerencias habrían sido buenas.</p></section>' +
        '<section class="card p-4 space-y-2" style="opacity:.75"><h3 class="font-semibold text-sm">Así se va a ver <span class="text-[11px] text-gray-500 font-normal">(vista previa, no funciona todavía)</span></h3>' +
          '<div class="vsPreg"><div class="text-[11px] font-bold" style="color:#fbbf24">⚡ VESPA SUGIERE</div><p class="text-[13px]">Sumá el <b>#11290</b> (Zona 2, listo hace 4 min) al viaje de Manuel que sale ahora: queda a 2 cuadras del #11288.</p>' +
          '<div class="flex flex-wrap gap-1.5"><button type="button" class="ajOpt" disabled style="border:1px solid #3a3a4a;border-radius:8px">✓ Sumar</button><button type="button" class="ajOpt" disabled style="border:1px solid #3a3a4a;border-radius:8px">No</button></div>' +
          '<p class="text-[11px] text-gray-500">Si tocás «No»: ¿por qué? · todavía no está listo · el cadete ya va cargado · el cliente pidió hora · otra cosa</p></div></section>' +
      '</div>';
  }
})();
