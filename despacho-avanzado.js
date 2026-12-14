/* ═══ 🧭 AVANZADO (despacho v225; v226 = etapa 2 📊 Números + mapa de clientes) — lo del Panel avanzado, como pestaña visible al lado de Vespa.
   Maqueta aprobada por Nico 13-dic («Maqueta · Ajustes y Avanzado del despacho»): PIN una vez,
   3 botones grandes: 📋 Historial de pedidos · 📊 Números · ✏️ Zonas avanzado.
   Etapa 1 (esta): Historial de pedidos de cualquier fecha + 📍 Pines a revisar. Corregir dirección,
   pin o zona usa el MISMO «Corregir dirección» del despacho (resolverOpen → dbAudit, regla de plata,
   set_manual): nada de lógica nueva de escritura. «✓ Está bien así» = RPC review_pin_ok (la misma
   del panel). Números y Zonas avanzado siguen en el Panel avanzado hasta su etapa.
   Todo scopeado a BIZ (REGLA 6/7). El PIN se valida contra login_por_telefono y queda SOLO en
   memoria (regla Sprint 6.1: la sesión de encargado no se persiste). */
(function () {
  var AV = { ok: false, sub: 'historial', rows: [], pines: [], pinByOrder: {}, verPines: false,
    periodo: '30', dia: '', cadete: 'all', zona: 'all', pago: 'all', estado: 'entregados', q: '', cargando: false, msg: '' };
  var MAX_FILAS = 5000;

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function plata(n) { return '$' + Math.round(Number(n) || 0).toLocaleString('es-AR'); }
  function dist(m) { var n = Number(m) || 0; return n >= 1000 ? (n / 1000).toLocaleString('es-AR', { maximumFractionDigits: 1 }) + ' km' : Math.round(n).toLocaleString('es-AR') + ' m'; }
  var DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  function fechaHora(iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    var p = new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d);
    var g = {}; p.forEach(function (x) { g[x.type] = x.value; });
    return (g.weekday || '').replace('.', '') + ' ' + g.day + '/' + g.month + ' ' + g.hour + ':' + g.minute;
  }
  function zonaNombre(id) {
    if (!id) return null;
    var z = (window.DESP_ZONES || []).filter(function (x) { return x.id === id; })[0];
    return z ? String(z.name || '').replace(/\s*\(sin agregado\)/i, '') : null;
  }
  function cad(id) { return (id && window.cadeteName && cadeteName(id)) || (id ? 'otro cadete' : '—'); }

  // ── rango de fechas: día operativo arranca 06:00 ART (regla 7Tres7) ──
  function diaISO(ymd) { return ymd + 'T06:00:00-03:00'; }
  function sumarDias(ymd, n) { var d = new Date(ymd + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function rango() {
    var hoy = window.rosterDay ? rosterDay() : new Date().toISOString().slice(0, 10);
    if (AV.periodo === 'hoy') return [diaISO(hoy), diaISO(sumarDias(hoy, 1))];
    if (AV.periodo === 'ayer') return [diaISO(sumarDias(hoy, -1)), diaISO(hoy)];
    if (AV.periodo === 'dia' && AV.dia) return [diaISO(AV.dia), diaISO(sumarDias(AV.dia, 1))];
    var n = parseInt(AV.periodo, 10) || 30;
    return [diaISO(sumarDias(hoy, -(n - 1))), diaISO(sumarDias(hoy, 1))];
  }

  // ── estilos (fieles a la maqueta: .sub / .panel / .chips / tabla) ──
  function css() {
    var ZCSS = '.avZonasGrid{display:grid;grid-template-columns:minmax(0,1.4fr) minmax(0,1fr);gap:16px;align-items:start}#avZonasMapa{height:440px;border-radius:12px;overflow:hidden;border:1px solid #26262f}@media (max-width:760px){.avZonasGrid{grid-template-columns:1fr}#avZonasMapa{height:300px}}';
    if ($('avCss')) return;
    var s = document.createElement('style');
    s.id = 'avCss';
    s.textContent = ZCSS +
      '#pane-avanzado{color:#e5e7eb;font:14px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}' +
      '#pane-avanzado.on{display:flex;flex-direction:column;gap:12px}' +
      '.avSub{display:flex;gap:8px;flex-wrap:wrap}' +
      '.avSub button{flex:1 1 0;min-width:150px;min-height:50px;padding:10px 14px;border-radius:12px;background:#13131a;border:1px solid #2b2b36;color:#e5e7eb;font-size:15px;font-weight:700;cursor:pointer}' +
      '.avSub button.on{background:#2a2108;border-color:#6b4f0c;color:#fcd34d}' +
      '.avPanel{background:#13131a;border:1px solid #26262f;border-radius:12px;padding:14px 16px}' +
      '.avHead{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;margin-bottom:10px}' +
      '.avHead h2{margin:0;font-size:17px;font-weight:800}' +
      '.avHead .s{color:#9ca3af;font-size:12.5px}' +
      '.avChips{display:flex;gap:6px;flex-wrap:wrap;margin:8px 0;align-items:center}' +
      '.avChip{font-size:12.5px;padding:5px 11px;border-radius:99px;border:1px solid #2b2b36;color:#9ca3af;background:none;cursor:pointer;font-family:inherit}' +
      '.avChip.on{color:#fcd34d;border-color:#6b4f0c;background:#2a2108}' +
      '.avChip.alerta{color:#fdba74;border-color:#7c2d12}' +
      '.avChip.alerta.on{background:#2a1a0a;color:#fed7aa;border-color:#c2410c}' +
      '.avIn{background:#0d0d13;border:1px solid #2b2b36;border-radius:8px;padding:5px 9px;color:#e5e7eb;font:inherit;font-size:13px}' +
      '.avBtn{background:#1f1f2b;border:1px solid #2b2b36;color:#e5e7eb;border-radius:8px;padding:5px 10px;font:inherit;font-size:12.5px;font-weight:600;cursor:pointer;white-space:nowrap}' +
      '.avBtn.p{background:#dc2626;border-color:#dc2626;color:#fff}' +
      '.avBtn.ok{background:#064e3b55;border-color:#065f46;color:#6ee7b7}' +
      '.avBtn:disabled{opacity:.5;cursor:default}' +
      '.avTblWrap{overflow-x:auto}' +
      '.avTbl{width:100%;border-collapse:collapse;font-size:13px}' +
      '.avTbl th{text-align:left;color:#6b7280;font-weight:600;padding:6px 8px;border-bottom:1px solid #26262f;white-space:nowrap}' +
      '.avTbl td{padding:7px 8px;border-bottom:1px solid #1b1b24;vertical-align:top}' +
      '.avTbl tr.pin td{background:#2a1a0a}' +
      '.avMini{color:#6b7280;font-size:12.5px;margin-top:8px}' +
      '.avKpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin-bottom:10px}' +
      '.avKpi{border:1px solid #26262f;border-radius:9px;padding:8px 10px}.avKpi b{font-size:18px;display:block}' +
      '.avLock{text-align:center;padding:34px 10px}' +
      '.avLock input{width:150px;text-align:center;letter-spacing:8px;font-size:22px;margin:12px 0;padding:8px}' +
      '.avPines{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:10px}' +
      '.avPinC{border:1px solid #7c2d12;background:#1c130a;border-radius:10px;padding:10px 12px;font-size:13px}' +
      '@media (max-width:640px){.avKpis{grid-template-columns:repeat(2,minmax(0,1fr))}.avSub button{min-width:0;font-size:14px}.avTbl .hideM{display:none}}';
    document.head.appendChild(s);
  }

  // ── entrada ──
  window.initAvanzado = function () { css(); pintar(); };

  function pintar() {
    var pane = $('pane-avanzado');
    if (!pane) return;
    if (!AV.ok) {
      pane.innerHTML = '<div class="avPanel"><div class="avLock"><div style="font-size:30px">🔒</div><b>PIN de encargado</b>' +
        '<div class="avMini">Se pide una vez; después las 3 secciones quedan abiertas hasta que recargás o salís.</div>' +
        '<input id="avPin" class="avIn" type="password" inputmode="numeric" autocomplete="off" maxlength="8" onkeydown="if(event.key===\'Enter\')avAbrir()"><br>' +
        '<button class="avBtn p" style="padding:8px 18px;font-size:14px" onclick="avAbrir()">Abrir</button>' +
        '<div id="avPinMsg" class="avMini" style="color:#f87171;min-height:1.2em"></div></div></div>';
      setTimeout(function () { var i = $('avPin'); if (i) i.focus(); }, 50);
      return;
    }
    var SUBS = [['historial', '📋 Historial de pedidos'], ['numeros', '📊 Números'], ['zonas', '✏️ Zonas avanzado']];
    var nav = '<nav class="avSub">' + SUBS.map(function (s) { return '<button class="' + (AV.sub === s[0] ? 'on' : '') + '" onclick="avIr(\'' + s[0] + '\')">' + s[1] + '</button>'; }).join('') + '</nav>';
    var body = AV.sub === 'historial' ? '<div class="avPanel" id="avHist"></div>'
      : AV.sub === 'numeros' ? '<div class="avPanel" id="avNum"></div><div class="avPanel" id="avMapa"></div>'
      : '<div class="avPanel" id="avZonas"></div>';
    pane.innerHTML = nav + body;
    if (AV.sub === 'historial') { if (!AV.rows.length && !AV.cargando && !AV.msg) cargar(); else pintarHist(); }
    if (AV.sub === 'zonas') pintarZonas();
    if (AV.sub === 'numeros') { if (!NU.rows && !NU.cargando && !NU.msg) cargarNumeros(); else pintarNumeros(); montarMapa(); }
  }

  // ═══ ✏️ ZONAS AVANZADO (v227 — etapa 3) ═══
  // El editor fino (anillos por fórmula, barrios dibujados, plano de fondo) sigue siendo el del
  // Panel avanzado: es el que GUARDA y no se duplica (dos editores = dos lógicas de guardado que
  // se desincronizan). Acá: vista de cómo están las zonas hoy + botón que abre ESE editor directo,
  // con el PIN que ya se puso en esta pestaña (no lo vuelve a pedir).
  var ZV = { mapa: null, barrios: null, msg: '' };
  var ZCOL = ['#22c55e', '#eab308', '#f97316', '#ef4444', '#a855f7', '#38bdf8'];  // mismo orden que el mapa de clientes
  async function pintarZonas() {
    var box = $('avZonas');
    if (!box) return;
    box.innerHTML = '<div class="avHead"><h2>✏️ Zonas avanzado</h2><span class="s">cómo están hoy los anillos y los barrios</span>' +
      '<button class="avBtn p" style="margin-left:auto;padding:8px 14px;font-size:13.5px" onclick="avEditorZonas()">✏️ Abrir el editor de zonas</button></div>' +
      '<div id="avZonasCuerpo" class="avMini">Cargando zonas…</div>';
    try {
      if (window._rsvEnsureData) await _rsvEnsureData();
      if (ZV.barrios == null) {
        var br = await db.from('delivery_zones').select('id, name, color, polygon').eq('business_id', BIZ).eq('is_active', true).eq('description', 'barrio');
        if (br.error) throw new Error(br.error.message);
        ZV.barrios = br.data || [];
      }
      if (ZV.base == null) {
        var bf = await db.from('business_config').select('delivery_base_fee').eq('id', BIZ).limit(1);
        ZV.base = (!bf.error && bf.data && bf.data[0] && Number(bf.data[0].delivery_base_fee)) || 0;
      }
    } catch (e) { $('avZonasCuerpo').innerHTML = '<span style="color:#f87171">⚠ No se pudieron cargar las zonas: ' + esc((e && e.message) || e) + '</span>'; return; }
    var anillos = (window.DESP_ZONES || []).filter(function (z) { return z.polygon && z.polygon.type === 'circle'; })
      .sort(function (x, y) { return (x.polygon.radius || 0) - (y.polygon.radius || 0); });
    var base = ZV.base || 0;
    var filas = anillos.map(function (z, i) {
      var rec = Number(z.surcharge) || 0;
      return '<tr><td style="white-space:nowrap"><span style="color:' + ZCOL[i % ZCOL.length] + '">●</span> ' + esc(zonaNombre(z.id) || z.name) + '</td>' +
        '<td style="text-align:right">' + (Number(z.polygon.radius) || 0).toLocaleString('es-AR') + ' m</td>' +
        '<td style="text-align:right;color:' + (rec > 0 ? '#fbbf24' : rec < 0 ? '#6ee7b7' : '#c3c7cf') + '">' + (rec > 0 ? '+' : rec < 0 ? '−' : '') + plata(Math.abs(rec)) + '</td>' +
        (base ? '<td style="text-align:right;font-weight:700">' + plata(base + rec) + '</td>' : '') + '</tr>';
    }).join('');
    $('avZonasCuerpo').outerHTML =
      '<div class="avZonasGrid"><div id="avZonasMapa"></div><div>' +
        '<div class="avTblWrap"><table class="avTbl"><thead><tr><th>Anillo</th><th style="text-align:right">Hasta</th><th style="text-align:right">Recargo</th>' + (base ? '<th style="text-align:right">Envío total</th>' : '') + '</tr></thead><tbody>' +
        (filas || '<tr><td colspan="4" style="color:#9ca3af">No hay anillos cargados.</td></tr>') + '</tbody></table></div>' +
        '<div class="avMini" style="font-size:13.5px;margin-top:10px">' + (ZV.barrios.length ? '<b>' + ZV.barrios.length + ' barrio' + (ZV.barrios.length === 1 ? '' : 's') + ' dibujado' + (ZV.barrios.length === 1 ? '' : 's') + '</b> (en violeta en el mapa).' : 'No hay barrios dibujados.') + '</div>' +
        '<div class="avMini" style="font-size:13.5px;line-height:1.5;margin-top:10px">En el editor podés:<br>· armar los anillos con una <b>fórmula</b> (alcance, paso y recargo) o uno por uno<br>· <b>dibujar barrios</b> sobre el mapa<br>· usar el <b>plano de Pico</b> de fondo como guía' +
        '<br><br>El precio base del envío se cambia en <b>⚙️ Ajustes › Envíos y zonas</b>.</div>' +
      '</div></div>';
    dibujarZonas(anillos);
  }
  function dibujarZonas(anillos) {
    var el = $('avZonasMapa');
    if (!el || !window.L) return;
    if (ZV.mapa) { try { ZV.mapa.remove(); } catch (e) {} ZV.mapa = null; }
    var c = (window.TENANT_META && TENANT_META.center) || [-35.6606, -63.7539];
    ZV.mapa = L.map(el, { zoomControl: true, scrollWheelZoom: false, zoomSnap: 0.25 }).setView(c, 13);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(ZV.mapa);
    var grupo = L.featureGroup().addTo(ZV.mapa);
    var maxR = 0;
    for (var i = anillos.length - 1; i >= 0; i--) {
      var z = anillos[i], ctr = z.polygon.center || c, rad = Number(z.polygon.radius) || 0;
      maxR = Math.max(maxR, rad);
      L.circle(ctr, { radius: rad, color: ZCOL[i % ZCOL.length], weight: 2.5, fillColor: ZCOL[i % ZCOL.length], fillOpacity: 0.07, interactive: false }).addTo(grupo);
    }
    (ZV.barrios || []).forEach(function (b) {
      var p = b.polygon, capa = null;
      try {
        if (p && p.type === 'rectangle' && p.bounds) capa = L.rectangle(p.bounds, { color: '#a855f7', weight: 1.5, fillOpacity: 0.15 });
        else if (Array.isArray(p)) capa = L.polygon(p, { color: '#a855f7', weight: 1.5, fillOpacity: 0.15 });
        else if (p && Array.isArray(p.coordinates)) capa = L.polygon(p.coordinates, { color: '#a855f7', weight: 1.5, fillOpacity: 0.15 });
      } catch (e) { capa = null; }
      if (capa) capa.bindTooltip(esc(String(b.name || 'barrio'))).addTo(grupo);  // Leaflet interpreta el texto como HTML
    });
    L.circleMarker(c, { radius: 7, color: '#fff', weight: 2, fillColor: '#7c3aed', fillOpacity: 1 }).addTo(ZV.mapa).bindTooltip('El local');
    setTimeout(function () {
      if (!ZV.mapa) return;
      ZV.mapa.invalidateSize();
      // encuadre por cuenta propia (el getBounds de círculos depende del zoom del momento)
      var r = Math.max(maxR, 800) * 1.08, dLat = r / 111320, dLng = r / (111320 * Math.cos(c[0] * Math.PI / 180));
      ZV.mapa.fitBounds([[c[0] - dLat, c[1] - dLng], [c[0] + dLat, c[1] + dLng]], { padding: [8, 8] });
    }, 120);
  }
  window.avEditorZonas = function () {
    var r = AV.enc;
    if (!r) { abrirPanelAvanzado(); return; }
    var session = { id: r.id, name: r.name, phone: r.phone, role: r.role, trip_fee: r.trip_fee != null ? parseFloat(r.trip_fee) : null, business_id: r.business_id || null };
    try {
      sessionStorage.setItem('cadeteok_handoff_v1', JSON.stringify({ session: session, at: new Date().toISOString() }));
      sessionStorage.setItem('cadeteok_enc_tab_v1', 'editor');  // encargado.js abre directo en el editor (one-shot)
    } catch (e) {}
    location.href = (location.hostname === 'app.cadeteok.com') ? '/app' : '/';
  };

  window.avIr = function (sub) { AV.sub = sub; pintar(); };

  window.avAbrir = async function () {
    var inp = $('avPin'), msg = $('avPinMsg');
    var pin = (inp && inp.value || '').trim();
    if (!pin) return;
    if (msg) { msg.style.color = '#9ca3af'; msg.textContent = 'Verificando…'; }
    try {
      var hash = await sha256Hex(pin);
      var res = await db.rpc('login_por_telefono', { p_phone: SESSION.phone, p_pin_hash: hash });
      if (res.error) throw res.error;
      var row = (res.data || []).filter(function (r) {
        return r.business_id === BIZ && String(r.role || '').toLowerCase().indexOf('encargad') === 0 && r.login_status === 'ok';
      })[0];
      if (!row) { if (msg) { msg.style.color = '#f87171'; msg.textContent = 'PIN incorrecto'; } if (inp) { inp.value = ''; inp.focus(); } return; }
      AV.ok = true;
      AV.enc = row;  // solo en memoria: lo usa «Abrir el editor de zonas» para no pedir el PIN otra vez
      pintar();
    } catch (e) {
      if (msg) { msg.style.color = '#f87171'; msg.textContent = 'No se pudo verificar: ' + ((e && e.message) || e); }
    }
  };

  // ── datos ──
  async function cargar() {
    AV.cargando = true; AV.msg = '';
    pintarHist();
    try {
      if (window._rsvEnsureData) await _rsvEnsureData();
      var r = rango();
      var filas = [], PAGE = 1000;
      for (var from = 0; from < MAX_FILAS; from += PAGE) {
        var res = await db.from('orders')
          .select('id, order_number, status, delivery_address, delivery_lat, delivery_lng, delivery_zone_id, payment_method, total, driver_id, created_at, delivered_at, customers(name)')
          .eq('business_id', BIZ).eq('delivery_type', 'delivery')
          .gte('created_at', r[0]).lt('created_at', r[1])
          .order('created_at', { ascending: false }).order('id', { ascending: true })
          .range(from, from + PAGE - 1);
        if (res.error) throw res.error;
        filas = filas.concat(res.data || []);
        if (!res.data || res.data.length < PAGE) break;
      }
      AV.rows = filas;
      AV.tope = filas.length >= MAX_FILAS;
      var pr = await db.from('v_pines_sospechosos').select('*').eq('business_id', BIZ).limit(100);
      if (pr.error) throw new Error('pines a revisar: ' + pr.error.message);
      AV.pines = pr.data || [];
      AV.pinByOrder = {};
      AV.pines.forEach(function (p) { if (p.last_order_id) AV.pinByOrder[p.last_order_id] = p; });
    } catch (e) {
      AV.msg = (e && e.message) || String(e);
      if (/sesi[oó]n requerida|JWT|401/i.test(AV.msg)) AV.msg += ' — salí y volvé a entrar.';
    }
    AV.cargando = false;
    pintarHist();
  }
  window.avRefrescar = function () { if (AV.ok) cargar(); };

  function filtradas() {
    var q = AV.q.trim().toLowerCase().replace(/^#/, '');
    return AV.rows.filter(function (o) {
      if (AV.estado === 'entregados' && o.status !== 'delivered') return false;
      if (AV.estado === 'cancelados' && o.status !== 'cancelled') return false;
      if (AV.cadete !== 'all' && o.driver_id !== AV.cadete) return false;
      if (AV.zona === 'none' ? !!o.delivery_zone_id : (AV.zona !== 'all' && o.delivery_zone_id !== AV.zona)) return false;
      if (AV.pago !== 'all' && (o.payment_method || '') !== AV.pago) return false;
      if (q) {
        var hay = String(o.order_number || '') + ' ' + ((o.customers && o.customers.name) || '') + ' ' + (o.delivery_address || '');
        if (hay.toLowerCase().indexOf(q) < 0) return false;
      }
      return true;
    });
  }

  function opciones(lista, val) {
    return lista.map(function (x) { return '<option value="' + esc(x[0]) + '"' + (x[0] === val ? ' selected' : '') + '>' + esc(x[1]) + '</option>'; }).join('');
  }

  function pintarHist() {
    var box = $('avHist');
    if (!box) return;
    var head = '<div class="avHead"><h2>📋 Historial de pedidos</h2><span class="s">cualquier fecha · corregí pin, dirección o zona</span></div>';
    var nPines = AV.pines.length;
    var chips = '<div class="avChips">' +
      '<button class="avChip ' + (!AV.verPines ? 'on' : '') + '" onclick="avVer(false)">Por pedido</button>' +
      '<button class="avChip" onclick="switchTab(\'pozo\')" title="Los cierres de turno, con ▶ Ver el recorrido, están en 💰 Rendición">Por cierre ↗</button>' +
      '<button class="avChip alerta ' + (AV.verPines ? 'on' : '') + '" onclick="avVer(true)">📍 Pines a revisar (' + nPines + ')</button>' +
      '</div>';
    if (AV.verPines) { box.innerHTML = head + chips + pinesHtml(); return; }

    var cadetes = [['all', 'Todos los cadetes']];
    var vistos = {};
    AV.rows.forEach(function (o) { if (o.driver_id && !vistos[o.driver_id]) { vistos[o.driver_id] = 1; cadetes.push([o.driver_id, cad(o.driver_id)]); } });
    var zonas = [['all', 'Todas las zonas']].concat((window.DESP_ZONES || []).map(function (z) { return [z.id, zonaNombre(z.id)]; }).sort(function (x, y) { return String(x[1]).localeCompare(String(y[1]), 'es', { numeric: true }); })).concat([['none', 'Sin zona']]);
    var pagos = [['all', 'Todos los pagos']];
    var pv = {};
    AV.rows.forEach(function (o) { var m = o.payment_method || ''; if (m && !pv[m]) { pv[m] = 1; pagos.push([m, (window.PAY_METHOD_ES && PAY_METHOD_ES[m]) || m]); } });
    var filtros = '<div class="avChips">' +
      '<select class="avIn" onchange="avSet(\'periodo\',this.value)">' + opciones([['hoy', 'Hoy'], ['ayer', 'Ayer'], ['7', 'Últimos 7 días'], ['30', 'Últimos 30 días'], ['90', 'Últimos 90 días'], ['dia', 'Un día puntual']], AV.periodo) + '</select>' +
      (AV.periodo === 'dia' ? '<input type="date" class="avIn" value="' + esc(AV.dia) + '" onchange="avSet(\'dia\',this.value)">' : '') +
      '<select class="avIn" onchange="avSet(\'estado\',this.value,1)">' + opciones([['entregados', 'Entregados'], ['todos', 'Todos'], ['cancelados', 'Cancelados']], AV.estado) + '</select>' +
      '<select class="avIn" onchange="avSet(\'cadete\',this.value,1)">' + opciones(cadetes, AV.cadete) + '</select>' +
      '<select class="avIn" onchange="avSet(\'zona\',this.value,1)">' + opciones(zonas, AV.zona) + '</select>' +
      '<select class="avIn" onchange="avSet(\'pago\',this.value,1)">' + opciones(pagos, AV.pago) + '</select>' +
      '<input id="avQ" class="avIn" style="min-width:210px;flex:1 1 210px" placeholder="🔎 n.º, cliente o dirección" value="' + esc(AV.q) + '" oninput="avBuscar(this.value)">' +
      '<button class="avBtn" style="margin-left:auto" onclick="avCSV()"' + (AV.rows.length ? '' : ' disabled') + '>⬇ CSV</button>' +
      '</div>';
    if (AV.cargando) { box.innerHTML = head + chips + filtros + '<div class="avMini">Cargando pedidos…</div>'; return; }
    if (AV.msg) {
      box.innerHTML = head + chips + filtros + '<div style="color:#f87171;font-size:13.5px;margin-top:8px">⚠ No se pudo cargar el historial: ' + esc(AV.msg) + '</div>' +
        '<button class="avBtn" style="margin-top:8px" onclick="avRefrescar()">Reintentar</button>';
      return;
    }
    box.innerHTML = head + chips + filtros + '<div id="avTabla"></div>';
    pintarTabla();
  }

  function pintarTabla() {
    var el = $('avTabla');
    if (!el) return;
    var rows = filtradas();
    var tot = rows.reduce(function (s, o) { return s + (Number(o.total) || 0); }, 0);
    var sinZona = rows.filter(function (o) { return !o.delivery_zone_id && o.status === 'delivered'; }).length;
    var kpis = '<div class="avKpis">' +
      '<div class="avKpi"><b>' + rows.length.toLocaleString('es-AR') + '</b><span class="avMini" style="margin:0">pedidos</span></div>' +
      '<div class="avKpi"><b>' + plata(tot) + '</b><span class="avMini" style="margin:0">facturado</span></div>' +
      '<div class="avKpi"><b>' + plata(rows.length ? tot / rows.length : 0) + '</b><span class="avMini" style="margin:0">ticket</span></div>' +
      '<div class="avKpi"><b style="color:' + (sinZona ? '#fbbf24' : '#e5e7eb') + '">' + sinZona + '</b><span class="avMini" style="margin:0">entregados sin zona</span></div></div>';
    var MUESTRA = 400;
    var body = rows.slice(0, MUESTRA).map(function (o) {
      var p = AV.pinByOrder[o.id];
      var z = zonaNombre(o.delivery_zone_id);
      var estado = o.status === 'cancelled' ? ' <span style="color:#f87171;font-size:11.5px">cancelado</span>' : o.status !== 'delivered' ? ' <span style="color:#9ca3af;font-size:11.5px">' + esc(o.status || '') + '</span>' : '';
      return '<tr class="' + (p ? 'pin' : '') + '">' +
        '<td style="white-space:nowrap;font-weight:700">#' + esc(o.order_number) + (p ? ' <span title="Pin a revisar">⚠</span>' : '') + estado + '</td>' +
        '<td style="white-space:nowrap;color:#c3c7cf">' + esc(fechaHora(o.delivered_at || o.created_at)) + '</td>' +
        '<td class="hideM" style="white-space:nowrap">' + esc(cad(o.driver_id)) + '</td>' +
        '<td>' + esc(o.delivery_address || '—') + ((o.customers && o.customers.name) ? '<div style="color:#6b7280;font-size:12px">' + esc(o.customers.name) + '</div>' : '') +
          (p ? '<div style="color:#fdba74;font-size:12px">entregado a ' + esc(dist(p.last_dist_m)) + ' del pin' + (Number(p.veces) > 1 ? ' · pasó ' + esc(p.veces) + ' veces en esta dirección' : '') + '</div>' : '') + '</td>' +
        '<td style="white-space:nowrap">' + (z ? esc(z) : '<span style="color:#fbbf24">sin zona</span>') + '</td>' +
        '<td class="hideM" style="white-space:nowrap;color:#c3c7cf">' + esc((window.PAY_METHOD_ES && PAY_METHOD_ES[o.payment_method]) || o.payment_method || '—') + '</td>' +
        '<td style="white-space:nowrap;text-align:right">' + plata(o.total) + '</td>' +
        '<td style="white-space:nowrap">' + (o.status === 'cancelled' ? '' :
          '<button class="avBtn" onclick="avCorregir(\'' + esc(o.id) + '\',false)">✏️ Dirección</button> ' +
          '<button class="avBtn' + (p ? ' p' : '') + '" onclick="avCorregir(\'' + esc(o.id) + '\',true)">🗺️ ' + (p ? 'Corregir pin' : 'Pin') + '</button>') + '</td></tr>';
    }).join('');
    el.innerHTML = kpis + (rows.length
      ? '<div class="avTblWrap"><table class="avTbl"><thead><tr><th>Pedido</th><th>Fecha</th><th class="hideM">Cadete</th><th>Dirección</th><th>Zona</th><th class="hideM">Pago</th><th style="text-align:right">Total</th><th></th></tr></thead><tbody>' + body + '</tbody></table></div>'
      : '<div class="avMini" style="font-size:13.5px">No hay pedidos con estos filtros.</div>') +
      '<div class="avMini">' + (rows.length > MUESTRA ? 'Se muestran los primeros ' + MUESTRA + ' de ' + rows.length.toLocaleString('es-AR') + ' — afiná con los filtros o el buscador; el CSV baja todos. ' : '') +
      (AV.tope ? '⚠ El período tiene más de ' + MAX_FILAS.toLocaleString('es-AR') + ' pedidos: se cargaron los ' + MAX_FILAS.toLocaleString('es-AR') + ' más recientes. ' : '') +
      'Fecha = hora de entrega (o de entrada si no se entregó). «Por cierre» = los cierres de turno con ▶ Ver el recorrido, en 💰 Rendición. El mapa para corregir se abre solo al tocar «Dirección» o «Pin».</div>';
  }

  var tBuscar = null;
  window.avBuscar = function (v) { AV.q = v; clearTimeout(tBuscar); tBuscar = setTimeout(pintarTabla, 150); };
  window.avSet = function (k, v, soloFiltro) {
    AV[k] = v;
    if (soloFiltro) { pintarTabla(); return; }
    if (k === 'periodo' && v === 'dia' && !AV.dia) { AV.dia = window.rosterDay ? rosterDay() : ''; }
    AV.cadete = 'all'; AV.pago = 'all';
    cargar();
  };
  window.avVer = function (pines) { AV.verPines = !!pines; pintarHist(); };

  // ── 📍 pines a revisar (v_pines_sospechosos — la misma lista del Panel avanzado) ──
  function pinesHtml() {
    if (AV.msg) return '<div style="color:#f87171;font-size:13.5px">⚠ ' + esc(AV.msg) + '</div>';
    if (!AV.pines.length) return '<div class="avMini" style="font-size:13.5px">No hay pines a revisar: todas las entregas recientes terminaron cerca de su pin. ✓</div>';
    return '<div class="avPines">' + AV.pines.map(function (r, i) {
      var f = r.last_delivered_at ? fechaHora(r.last_delivered_at) : '';
      return '<div class="avPinC">' +
        '<div style="font-weight:700;color:#fff">' + esc(r.direccion) + (r.ya_corregida ? ' <span style="font-size:11px;color:#d8b4fe;border:1px solid #6b21a8;border-radius:6px;padding:0 5px" title="Ya se corrigió antes y volvió a dar lejos: puede que el cliente reciba en otro lado — no re-corregir a ciegas">ya corregida antes</span>' : '') + '</div>' +
        '<div style="color:#c3c7cf;margin-top:4px">La entrega <b>#' + esc(r.last_order_number) + '</b> (' + esc(f) + ') terminó a <b style="color:#fdba74">' + esc(dist(r.last_dist_m)) + '</b> del pin' + (Number(r.veces) > 1 ? ' · pasó <b>' + esc(r.veces) + ' veces</b> en esta dirección' : '') + '.</div>' +
        '<div style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap">' +
        '<button class="avBtn p" onclick="avPinFix(' + i + ')">🗺️ Corregir pin</button>' +
        '<button class="avBtn ok" onclick="avPinOk(' + i + ',this)" title="La dirección está bien aunque el GPS haya quedado lejos (vereda, pasillo, otro portón). Sale de la lista.">✓ Está bien así</button></div></div>';
    }).join('') + '</div>' +
      '<div class="avMini">El punto verde del mapa es donde el cadete marcó la entrega: tocalo para usar esa posición, o arrastrá el pin a la puerta.</div>';
  }

  // abre el «Corregir dirección» del despacho sobre un pedido cualquiera (activo o entregado)
  async function abrirResolutor(orderId, pinMano, parada) {
    var o = AV.rows.filter(function (x) { return x.id === orderId; })[0];
    if (!o) {
      var res = await db.from('orders').select('id, order_number, delivery_address, delivery_lat, delivery_lng, delivery_zone_id, driver_id, status').eq('business_id', BIZ).eq('id', orderId).limit(1);
      if (res.error || !res.data || !res.data[0]) { toast('⚠ No encontré el pedido: ' + ((res.error && res.error.message) || 'sin datos'), 'err'); return; }
      o = res.data[0];
    }
    // el snapshot de Pedidos (loadOrders) no trae coordenadas: completar sin pisar la referencia que usa esa pantalla
    var prev = ORDERS_BY_ID[orderId];
    if (prev) { ['delivery_address', 'delivery_lat', 'delivery_lng', 'delivery_zone_id', 'driver_id', 'order_number'].forEach(function (k) { if (o[k] != null) prev[k] = o[k]; }); }
    else ORDERS_BY_ID[orderId] = o;
    await resolverOpen(orderId);
    if (!window.RSV || !RSV.map) return;
    RSV.fromAv = true;
    if (pinMano && window.resolverPinD) resolverPinD();   // antes del encuadre: resolverPinD centra en el pin
    if (parada && isFinite(parada[0]) && isFinite(parada[1])) {
      var icon = L.divIcon({ className: '', html: '<div style="background:#22c55e;color:#fff;width:28px;height:28px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:14px;border:2px solid #fff;box-shadow:0 0 12px #22c55e80">🛵</div>', iconSize: [28, 28], iconAnchor: [14, 14] });
      var m = L.marker(parada, { icon: icon, zIndexOffset: 1500 }).addTo(RSV.map)
        .bindTooltip('Donde el cadete marcó la entrega — tocá para usar esta posición', { direction: 'top' });
      m.on('click', function () { if (!window.RSV) return; RSV.manual = true; _rsvSetPoint(parada[0], parada[1], false, null); });
      // el modal recién se abrió: esperar a que Leaflet conozca su tamaño antes de encuadrar pin + parada
      setTimeout(function () {
        if (!window.RSV || !RSV.map) return;
        try {
          RSV.map.invalidateSize();
          var b = L.latLngBounds([parada]);
          if (RSV.lat != null) b.extend([RSV.lat, RSV.lng]);
          RSV.map.fitBounds(b.pad(0.35), { maxZoom: 17 });
        } catch (e) { console.warn('[avanzado] encuadre pin/parada', e); }
      }, 150);
    }
  }

  window.avCorregir = function (orderId, pinMano) {
    var p = AV.pinByOrder[orderId];
    abrirResolutor(orderId, pinMano, p ? [parseFloat(p.stop_lat), parseFloat(p.stop_lng)] : null);
  };
  window.avPinFix = function (i) {
    var r = AV.pines[i];
    if (!r || !r.last_order_id) { toast('⚠ Esa fila no tiene pedido — recargá', 'err'); return; }
    abrirResolutor(r.last_order_id, true, [parseFloat(r.stop_lat), parseFloat(r.stop_lng)]);
  };
  window.avPinOk = async function (i, btn) {
    var r = AV.pines[i];
    if (!r) return;
    var d = Math.round(Number(r.peor_dist_m) || Number(r.last_dist_m) || 0);
    if (!window.confirm('¿Confirmás que «' + r.direccion + '» está bien así?\n\nEl pin queda como está y la dirección sale de la lista. Vuelve solo si una entrega futura queda todavía más lejos (más de ' + dist(d + 300) + ').')) return;
    if (btn) { btn.disabled = true; btn.textContent = '…'; }
    var res = await db.rpc('review_pin_ok', { p_business_id: BIZ, p_address_key: r.address_key, p_dist_m: d, p_last_order_id: r.last_order_id || null });
    if (res.error) {
      toast('⚠ No se pudo guardar: ' + res.error.message, 'err');
      if (btn) { btn.disabled = false; btn.textContent = '✓ Está bien así'; }
      return;
    }
    toast('✓ Dirección marcada como correcta', 'ok');
    cargar();
  };


  // ═══ 📊 NÚMEROS (v226 — etapa 2; port de Panel avanzado › Inteligencia) ═══
  // Pedidos ENTREGADOS del período por delivered_at, paginado (cap 1000 de Supabase).
  // Rankings: zonas · barrios (si el negocio los tiene dibujados) · horas · días · cadetes ·
  // clientes · pagos. Horas y días en hora argentina; el día es el OPERATIVO (arranca 06:00).
  // Debajo, el mapa de clientes (antes Vespa › Clientes) con el mismo período.
  var NU = { dias: '30', cadete: 'all', zona: 'all', pago: 'all', rank: 'zonas', rows: null, barrios: null, cargando: false, msg: '' };
  var DIAS_L = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
  var fmtH = new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', hour12: false });
  var fmtD = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Argentina/Buenos_Aires', weekday: 'short' });
  var WD = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  function horaAR(iso) { return parseInt(fmtH.format(new Date(iso)), 10) % 24; }
  function diaOperativo(iso) { return WD[fmtD.format(new Date(new Date(iso).getTime() - 6 * 3600000))]; }

  function enPoligono(pt, poly) {
    if (!poly) return false;
    if (poly.type === 'rectangle' && poly.bounds) {
      var s = poly.bounds[0][0], w = poly.bounds[0][1], n = poly.bounds[1][0], e = poly.bounds[1][1];
      return pt[0] >= Math.min(s, n) && pt[0] <= Math.max(s, n) && pt[1] >= Math.min(w, e) && pt[1] <= Math.max(w, e);
    }
    var vs = Array.isArray(poly) ? poly : (Array.isArray(poly.coordinates) ? poly.coordinates : null);
    if (!vs) return false;
    var x = pt[0], y = pt[1], dentro = false;
    for (var i = 0, j = vs.length - 1; i < vs.length; j = i++) {
      var xi = vs[i][0], yi = vs[i][1], xj = vs[j][0], yj = vs[j][1];
      if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) dentro = !dentro;
    }
    return dentro;
  }

  async function cargarNumeros() {
    NU.cargando = true; NU.msg = '';
    pintarNumeros();
    try {
      if (window._rsvEnsureData) await _rsvEnsureData();
      if (NU.barrios == null) {
        var br = await db.from('delivery_zones').select('id, name, polygon').eq('business_id', BIZ).eq('is_active', true).eq('description', 'barrio');
        if (br.error) throw new Error('barrios: ' + br.error.message);
        NU.barrios = br.data || [];
      }
      var hoy = window.rosterDay ? rosterDay() : new Date().toISOString().slice(0, 10);
      var desde = diaISO(sumarDias(hoy, -(parseInt(NU.dias, 10) - 1)));
      var filas = [], PAGE = 1000;
      for (var from = 0; from < 20000; from += PAGE) {
        var res = await db.from('orders')
          .select('id, customer_id, customers(name), driver_id, delivery_lat, delivery_lng, delivery_zone_id, total, payment_method, delivered_at')
          .eq('business_id', BIZ).eq('delivery_type', 'delivery').eq('status', 'delivered')
          .gte('delivered_at', desde).order('id', { ascending: true }).range(from, from + PAGE - 1);
        if (res.error) throw res.error;
        filas = filas.concat(res.data || []);
        if (!res.data || res.data.length < PAGE) break;
      }
      NU.rows = filas;
    } catch (e) { NU.msg = (e && e.message) || String(e); }
    NU.cargando = false;
    pintarNumeros();
  }

  function numFiltradas() {
    return (NU.rows || []).filter(function (o) {
      if (NU.cadete !== 'all' && o.driver_id !== NU.cadete) return false;
      if (NU.zona === 'none' ? !!o.delivery_zone_id : (NU.zona !== 'all' && o.delivery_zone_id !== NU.zona)) return false;
      if (NU.pago !== 'all' && (o.payment_method || '') !== NU.pago) return false;
      return true;
    });
  }

  function agrupar(rows, clave) {
    var m = {};
    rows.forEach(function (o) {
      var k = clave(o); if (k == null) return;
      var g = m[k] || (m[k] = { k: k, n: 0, plata: 0 });
      g.n++; g.plata += Number(o.total) || 0;
    });
    return Object.keys(m).map(function (k) { return m[k]; });
  }

  function ranking(rows) {
    var tot = rows.length || 1, r = NU.rank, lista, col = 'Nombre', orden = 'n', limite = 0;
    if (r === 'zonas') { col = 'Zona'; lista = agrupar(rows, function (o) { return zonaNombre(o.delivery_zone_id) || 'sin zona'; }); }
    else if (r === 'barrios') {
      col = 'Barrio';
      lista = agrupar(rows, function (o) {
        if (o.delivery_lat == null) return 'sin ubicación';
        var pt = [Number(o.delivery_lat), Number(o.delivery_lng)];
        for (var i = 0; i < NU.barrios.length; i++) if (enPoligono(pt, NU.barrios[i].polygon)) return NU.barrios[i].name;
        return 'fuera de los barrios';
      });
    }
    else if (r === 'horas') { col = 'Hora'; orden = 'k'; lista = agrupar(rows, function (o) { return o.delivered_at ? horaAR(o.delivered_at) : null; }); lista.forEach(function (g) { g.label = String(g.k).padStart(2, '0') + ':00 a ' + String((+g.k + 1) % 24).padStart(2, '0') + ':00'; }); }
    else if (r === 'dias') { col = 'Día (operativo)'; lista = agrupar(rows, function (o) { return o.delivered_at ? diaOperativo(o.delivered_at) : null; }); lista.forEach(function (g) { g.label = DIAS_L[g.k]; }); }
    else if (r === 'cadetes') { col = 'Cadete'; lista = agrupar(rows, function (o) { return o.driver_id || null; }); lista.forEach(function (g) { g.label = cad(g.k); }); }
    else if (r === 'clientes') { col = 'Cliente'; orden = 'plata'; limite = 25; var nom = {}; rows.forEach(function (o) { if (o.customer_id) nom[o.customer_id] = (o.customers && o.customers.name) || '—'; }); lista = agrupar(rows, function (o) { return o.customer_id || null; }); lista.forEach(function (g) { g.label = nom[g.k]; }); }
    else { col = 'Forma de pago'; lista = agrupar(rows, function (o) { return o.payment_method || 'sin dato'; }); lista.forEach(function (g) { g.label = (window.PAY_METHOD_ES && PAY_METHOD_ES[g.k]) || g.k; }); }
    lista.sort(orden === 'k' ? function (a, b) { return ((+a.k + 18) % 24) - ((+b.k + 18) % 24); } : function (a, b) { return b[orden] - a[orden]; });
    if (limite) lista = lista.slice(0, limite);
    var max = lista.reduce(function (m, g) { return Math.max(m, g.n); }, 0) || 1;
    NU.ultimo = { col: col, lista: lista, tot: tot };
    return '<div class="avTblWrap"><table class="avTbl"><thead><tr><th>' + esc(col) + '</th><th style="text-align:right">Pedidos</th><th style="width:30%"></th><th style="text-align:right">% del total</th><th style="text-align:right">Facturado</th><th style="text-align:right">Ticket</th></tr></thead><tbody>' +
      lista.map(function (g) {
        return '<tr><td style="white-space:nowrap">' + esc(g.label != null ? g.label : g.k) + '</td><td style="text-align:right;font-weight:700">' + g.n.toLocaleString('es-AR') + '</td>' +
          '<td><div style="height:10px;border-radius:5px;background:#232332"><div style="height:10px;border-radius:5px;background:#fbbf24;width:' + Math.round(100 * g.n / max) + '%"></div></div></td>' +
          '<td style="text-align:right;color:#c3c7cf">' + Math.round(100 * g.n / tot) + ' %</td><td style="text-align:right">' + plata(g.plata) + '</td><td style="text-align:right;color:#c3c7cf">' + plata(g.n ? g.plata / g.n : 0) + '</td></tr>';
      }).join('') + '</tbody></table></div>' +
      (r === 'clientes' ? '<div class="avMini">Los 25 clientes que más facturaron en el período.</div>' : '') +
      (r === 'dias' ? '<div class="avMini">Un pedido entregado a la 1 de la madrugada del domingo cuenta para el sábado (el día arranca a las 6).</div>' : '');
  }

  function pintarNumeros() {
    var box = $('avNum');
    if (!box) return;
    var head = '<div class="avHead"><h2>📊 Números</h2><span class="s">cómo viene el delivery · pedidos entregados</span></div>';
    var cadetes = [['all', 'Todos los cadetes']], vistos = {};
    (NU.rows || []).forEach(function (o) { if (o.driver_id && !vistos[o.driver_id]) { vistos[o.driver_id] = 1; cadetes.push([o.driver_id, cad(o.driver_id)]); } });
    var zonas = [['all', 'Todas las zonas']].concat((window.DESP_ZONES || []).map(function (z) { return [z.id, zonaNombre(z.id)]; }).sort(function (x, y) { return String(x[1]).localeCompare(String(y[1]), 'es', { numeric: true }); })).concat([['none', 'Sin zona']]);
    var pagos = [['all', 'Todos los pagos']], pv = {};
    (NU.rows || []).forEach(function (o) { var m = o.payment_method || ''; if (m && !pv[m]) { pv[m] = 1; pagos.push([m, (window.PAY_METHOD_ES && PAY_METHOD_ES[m]) || m]); } });
    var filtros = '<div class="avChips">' +
      '<select class="avIn" onchange="nuSet(\'dias\',this.value)">' + opciones([['7', 'Últimos 7 días'], ['30', 'Últimos 30 días'], ['90', 'Últimos 90 días'], ['365', 'Último año']], NU.dias) + '</select>' +
      '<select class="avIn" onchange="nuSet(\'cadete\',this.value,1)">' + opciones(cadetes, NU.cadete) + '</select>' +
      '<select class="avIn" onchange="nuSet(\'zona\',this.value,1)">' + opciones(zonas, NU.zona) + '</select>' +
      '<select class="avIn" onchange="nuSet(\'pago\',this.value,1)">' + opciones(pagos, NU.pago) + '</select>' +
      '<button class="avBtn" style="margin-left:auto" onclick="nuCSV()"' + (NU.rows && NU.rows.length ? '' : ' disabled') + '>⬇ CSV del ranking</button></div>';
    if (NU.cargando) { box.innerHTML = head + filtros + '<div class="avMini">Cargando números…</div>'; return; }
    if (NU.msg) { box.innerHTML = head + filtros + '<div style="color:#f87171;font-size:13.5px;margin-top:8px">⚠ No se pudieron cargar los números: ' + esc(NU.msg) + '</div><button class="avBtn" style="margin-top:8px" onclick="nuRecargar()">Reintentar</button>'; return; }
    var rows = numFiltradas();
    var tot = rows.reduce(function (s, o) { return s + (Number(o.total) || 0); }, 0);
    var cli = {}; rows.forEach(function (o) { if (o.customer_id) cli[o.customer_id] = 1; });
    var kpis = '<div class="avKpis">' +
      '<div class="avKpi"><b>' + rows.length.toLocaleString('es-AR') + '</b><span class="avMini" style="margin:0">pedidos</span></div>' +
      '<div class="avKpi"><b>' + plata(tot) + '</b><span class="avMini" style="margin:0">facturado</span></div>' +
      '<div class="avKpi"><b>' + plata(rows.length ? tot / rows.length : 0) + '</b><span class="avMini" style="margin:0">ticket</span></div>' +
      '<div class="avKpi"><b>' + Object.keys(cli).length.toLocaleString('es-AR') + '</b><span class="avMini" style="margin:0">clientes</span></div></div>';
    var RK = [['zonas', 'Zonas']].concat(NU.barrios && NU.barrios.length ? [['barrios', 'Barrios']] : []).concat([['horas', 'Horas'], ['dias', 'Días'], ['cadetes', 'Cadetes'], ['clientes', 'Clientes'], ['pagos', 'Pagos']]);
    if (NU.rank === 'barrios' && !(NU.barrios && NU.barrios.length)) NU.rank = 'zonas';
    var chips = '<div class="avChips">' + RK.map(function (k) { return '<button class="avChip ' + (NU.rank === k[0] ? 'on' : '') + '" onclick="nuRank(\'' + k[0] + '\')">' + k[1] + '</button>'; }).join('') + '</div>';
    box.innerHTML = head + filtros + kpis + chips + (rows.length ? ranking(rows) : '<div class="avMini" style="font-size:13.5px">No hay pedidos entregados con estos filtros.</div>');
  }

  function montarMapa() {
    var el = $('avMapa');
    if (!el) return;
    if (window.mapaClientesEn) mapaClientesEn(el, { dias: NU.dias });
    else el.innerHTML = '<div style="color:#f87171;font-size:13.5px">⚠ No cargó el mapa de clientes: recargá la página.</div>';
  }

  window.nuSet = function (k, v, soloFiltro) {
    NU[k] = v;
    if (soloFiltro) { pintarNumeros(); return; }
    NU.cadete = 'all'; NU.pago = 'all';
    cargarNumeros();
    montarMapa();
  };
  window.nuRank = function (k) { NU.rank = k; pintarNumeros(); };
  window.nuRecargar = function () { cargarNumeros(); };
  window.nuCSV = function () {
    var u = NU.ultimo;
    if (!u || !u.lista.length) return;
    var q = function (v) { var t = String(v == null ? '' : v); if (/^[=+\-@\t\r]/.test(t)) t = "'" + t; return '"' + t.replace(/"/g, '""') + '"'; };
    var out = [[q(u.col), 'pedidos', 'porcentaje', 'facturado', 'ticket'].join(',')];
    u.lista.forEach(function (g) { out.push([q(g.label != null ? g.label : g.k), g.n, Math.round(100 * g.n / u.tot), Math.round(g.plata), Math.round(g.n ? g.plata / g.n : 0)].join(',')); });
    var blob = new Blob(['\ufeff' + out.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'numeros-' + NU.rank + '-' + NU.dias + 'dias-' + new Date().toISOString().slice(0, 10) + '.csv';
    document.body.appendChild(a); a.click(); a.remove();
    toast('⬇ Planilla descargada', 'ok');
  };

  // ── CSV (todos los pedidos filtrados; celdas que arrancan con = + - @ → texto, seguridad 13-dic) ──
  window.avCSV = function () {
    var rows = filtradas();
    if (!rows.length) return;
    var q = function (v) { var t = String(v == null ? '' : v); if (/^[=+\-@\t\r]/.test(t)) t = "'" + t; return '"' + t.replace(/"/g, '""') + '"'; };
    var out = [['pedido', 'fecha', 'estado', 'cadete', 'cliente', 'direccion', 'zona', 'pago', 'total', 'pin_a_revisar'].join(',')];
    rows.forEach(function (o) {
      var p = AV.pinByOrder[o.id];
      out.push([o.order_number, q(fechaHora(o.delivered_at || o.created_at)), q(o.status), q(cad(o.driver_id)), q(o.customers && o.customers.name), q(o.delivery_address),
        q(zonaNombre(o.delivery_zone_id) || 'sin zona'), q((window.PAY_METHOD_ES && PAY_METHOD_ES[o.payment_method]) || o.payment_method), Number(o.total) || 0, p ? q('a ' + dist(p.last_dist_m)) : ''].join(','));
    });
    var blob = new Blob(['﻿' + out.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'pedidos-' + (AV.periodo === 'dia' ? AV.dia : AV.periodo) + '-' + new Date().toISOString().slice(0, 10) + '.csv';
    document.body.appendChild(a); a.click(); a.remove();
    toast('⬇ Planilla descargada (' + rows.length + ' pedidos)', 'ok');
  };
})();
