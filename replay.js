/*
 * GPS Replay v0 — "▶ Ver el turno" (estilo Flightradar)
 * ------------------------------------------------------
 * READ-ONLY puro. Reproduce en time-lapse el track GPS real de los cadetes de un
 * turno elegido sobre un mapa Leaflet propio (no toca el mapa de Fleet). Trazas que
 * se dibujan progresivamente (cola de cometa), pins de entrega que caen por su
 * delivered_at, control de velocidad 30x-120x + play/pausa/scrubber + modo pantalla
 * completa limpio para grabar.
 *
 * Fuentes (TODAS born-scoped por business_id — REGLA 6):
 *   - delivery_locations (latitude/longitude/created_at/driver_id/accuracy)
 *   - orders (delivery_lat/lng, delivered_at, ...) status=delivered
 *
 * Se monta dinámicamente desde encargado.js; expone window.CadeteReplay.open(opts).
 * NADA de escrituras / triggers / edges / crons. Solo SELECTs.
 */
(function () {
  'use strict';

  const TZ = 'America/Argentina/Buenos_Aires';
  const MERCHANT_FALLBACK = 'd162fbc2-7dfc-4afb-88d0-75c491876ca5';

  // Limpieza de la traza
  const MAX_ACCURACY_M = 120;   // fixes con accuracy peor = triangulación WiFi/celda → descartar
  const JUMP_SPEED_MS = 45;     // > 162 km/h entre dos fixes = teletransporte GPS → descartar
  const JUMP_MIN_M = 60;        // ...solo si además saltó más de 60m (evita descartar ruido chico)
  const DS_MIN_DT_MS = 7000;    // downsample: 1 punto cada ~7s...
  const DS_MIN_MOVE_M = 9;      // ...o si se movió ≥9m desde el último punto dibujado
  const TAIL_PTS = 10;          // largo de la "cola de cometa" brillante

  // ─── util ──────────────────────────────────────────────────
  function haversine(a, b) {
    const R = 6371000, toRad = Math.PI / 180;
    const dLat = (b[0] - a[0]) * toRad, dLng = (b[1] - a[1]) * toRad;
    const la1 = a[0] * toRad, la2 = b[0] * toRad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  function isoAt(day, hms, tzOffset) { // day 'YYYY-MM-DD'
    return new Date(`${day}T${hms}${tzOffset}`).toISOString();
  }
  function addDays(day, n) {
    const d = new Date(`${day}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }
  const _hmFmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false });
  function artHM(ms) {
    const p = Object.fromEntries(_hmFmt.formatToParts(new Date(ms)).map(x => [x.type, x.value]));
    return `${p.hour}:${p.minute}`;
  }
  const _dayFmt = new Intl.DateTimeFormat('es-AR', { timeZone: TZ, weekday: 'short', day: '2-digit', month: 'short' });
  function artDayLabel(day) {
    // etiqueta linda del día ("vie 10 jul") a partir de 'YYYY-MM-DD'
    const s = _dayFmt.format(new Date(`${day}T15:00:00Z`));
    return s.replace(/\./g, '').replace(/,/g, '');
  }

  // Ventana [startUtc, endUtc] del turno en ART (UTC-3). El corte es TEMPORAL
  // (delivery_locations/orders no tienen columna shift), igual que el cron de auto-close.
  function shiftWindow(day, shift) {
    const next = addDays(day, 1);
    if (shift === 'mediodia') return [isoAt(day, '09:30:00', '-03:00'), isoAt(day, '16:59:59', '-03:00')];
    if (shift === 'noche') return [isoAt(day, '17:30:00', '-03:00'), isoAt(next, '02:59:59', '-03:00')];
    return [isoAt(day, '06:00:00', '-03:00'), isoAt(next, '06:00:00', '-03:00')]; // all = día operativo
  }

  // Paginación (cap 1000 PostgREST) — replay.js standalone, no reusa el helper del panel.
  async function pagedAll(buildQuery, maxRows = 50000) {
    const PAGE = 1000; let all = [];
    for (let off = 0; off < maxRows; off += PAGE) {
      const { data, error } = await buildQuery().range(off, off + PAGE - 1);
      if (error) throw error;
      if (!data || !data.length) break;
      all = all.concat(data);
      if (data.length < PAGE) break;
    }
    return all;
  }

  // Limpia + downsamplea la traza de UN cadete. Devuelve [{t,lat,lng}] lista para dibujar.
  function cleanTrack(rows) {
    const raw = rows
      .map(r => ({ t: Date.parse(r.created_at), lat: Number(r.latitude), lng: Number(r.longitude), acc: r.accuracy == null ? null : Number(r.accuracy) }))
      .filter(p => Number.isFinite(p.t) && Number.isFinite(p.lat) && Number.isFinite(p.lng) && (p.acc == null || p.acc <= MAX_ACCURACY_M))
      .sort((a, b) => a.t - b.t);
    const out = [];
    let prev = null, lastDrawn = null;
    for (const p of raw) {
      if (prev) {
        const d = haversine([prev.lat, prev.lng], [p.lat, p.lng]);
        const dt = (p.t - prev.t) / 1000;
        if (dt > 0 && d > JUMP_MIN_M && d / dt > JUMP_SPEED_MS) continue; // outlier: salto imposible
      }
      prev = p;
      if (!lastDrawn) { out.push({ t: p.t, lat: p.lat, lng: p.lng }); lastDrawn = p; continue; }
      const moved = haversine([lastDrawn.lat, lastDrawn.lng], [p.lat, p.lng]);
      if ((p.t - lastDrawn.t) >= DS_MIN_DT_MS || moved >= DS_MIN_MOVE_M) {
        out.push({ t: p.t, lat: p.lat, lng: p.lng }); lastDrawn = p;
      }
    }
    return out;
  }

  // ─── UI / estilos (inyectados una vez) ─────────────────────
  function injectStyles() {
    if (document.getElementById('replay-styles')) return;
    const css = `
    #replay-overlay{position:fixed;inset:0;z-index:100001;background:#05060a;color:#e5e7eb;font-family:system-ui,-apple-system,'Segoe UI',sans-serif;}
    #replay-overlay .leaflet-control-zoom{margin-bottom:14px;margin-right:14px;}
    #replay-overlay.clean .leaflet-control-zoom{display:none;}
    #replay-map{position:absolute;inset:0;background:#05060a;}
    .replay-top{position:absolute;top:14px;left:16px;z-index:3010;pointer-events:none;}
    .replay-wordmark{font-weight:800;letter-spacing:.5px;font-size:15px;color:#fff;text-shadow:0 1px 6px rgba(0,0,0,.8);}
    .replay-wordmark .dot{color:#ef4444;}
    .replay-sub{font-size:12px;color:#cbd5e1;margin-top:2px;text-shadow:0 1px 6px rgba(0,0,0,.9);}
    .replay-clock{position:absolute;top:12px;left:50%;transform:translateX(-50%);z-index:3010;
      background:rgba(5,6,10,.62);border:1px solid rgba(255,255,255,.12);border-radius:12px;
      padding:6px 16px;text-align:center;backdrop-filter:blur(6px);pointer-events:none;}
    .replay-clock .hh{font-size:26px;font-weight:800;line-height:1;letter-spacing:1px;color:#fff;font-variant-numeric:tabular-nums;}
    .replay-clock .dd{font-size:11px;color:#94a3b8;text-transform:capitalize;margin-top:2px;}
    .replay-count{position:absolute;top:16px;right:16px;z-index:3010;
      background:rgba(5,6,10,.62);border:1px solid rgba(255,255,255,.12);border-radius:10px;
      padding:6px 12px;font-size:13px;backdrop-filter:blur(6px);}
    .replay-count b{color:#22c55e;font-size:16px;}
    .replay-close{position:absolute;top:14px;right:16px;z-index:3020;width:34px;height:34px;border-radius:50%;
      border:1px solid rgba(255,255,255,.18);background:rgba(5,6,10,.7);color:#fff;font-size:16px;cursor:pointer;display:none;}
    #replay-overlay.clean .replay-count{display:none;}
    #replay-overlay.clean .replay-close{display:block;}
    #replay-overlay.clean .replay-bar{transform:translateY(160%);}
    #replay-overlay.clean .replay-show-ctrl{display:block;}
    .replay-show-ctrl{display:none;position:absolute;bottom:16px;left:50%;transform:translateX(-50%);z-index:3020;
      background:rgba(5,6,10,.7);border:1px solid rgba(255,255,255,.18);border-radius:20px;color:#fff;
      padding:6px 14px;font-size:12px;cursor:pointer;}
    .replay-bar{position:absolute;left:50%;bottom:18px;transform:translateX(-50%);z-index:3015;width:min(760px,94vw);
      background:rgba(9,11,17,.86);border:1px solid rgba(255,255,255,.12);border-radius:14px;padding:10px 14px;
      backdrop-filter:blur(8px);transition:transform .35s ease;box-shadow:0 8px 30px rgba(0,0,0,.5);}
    .replay-row{display:flex;align-items:center;gap:10px;}
    .replay-btn{border:none;border-radius:9px;background:#1f2733;color:#e5e7eb;cursor:pointer;font-size:15px;
      width:38px;height:34px;display:flex;align-items:center;justify-content:center;}
    .replay-btn:hover{background:#2b3644;}
    .replay-btn.play{background:#ef4444;color:#fff;width:44px;font-size:16px;}
    .replay-scrub{flex:1;accent-color:#ef4444;height:4px;cursor:pointer;}
    .replay-speeds{display:flex;gap:4px;}
    .replay-sp{border:1px solid rgba(255,255,255,.14);background:transparent;color:#cbd5e1;border-radius:7px;
      padding:4px 8px;font-size:11px;cursor:pointer;font-weight:600;}
    .replay-sp.on{background:#ef4444;color:#fff;border-color:#ef4444;}
    .replay-clean-btn{border:1px solid rgba(255,255,255,.14);background:transparent;color:#cbd5e1;border-radius:7px;
      padding:4px 9px;font-size:11px;cursor:pointer;font-weight:600;}
    .replay-x{border:1px solid rgba(255,255,255,.14);background:transparent;color:#cbd5e1;border-radius:7px;
      padding:4px 9px;font-size:11px;cursor:pointer;}
    .replay-loading{position:absolute;inset:0;z-index:3030;display:flex;flex-direction:column;align-items:center;
      justify-content:center;gap:12px;background:#05060a;color:#cbd5e1;}
    .replay-spin{width:34px;height:34px;border:3px solid rgba(255,255,255,.15);border-top-color:#ef4444;border-radius:50%;
      animation:replay-spin 0.8s linear infinite;}
    @keyframes replay-spin{to{transform:rotate(360deg);}}
    .replay-head{border-radius:50%;border:2px solid #fff;box-shadow:0 0 10px 2px currentColor;}
    .replay-pin{border-radius:50% 50% 50% 0;transform:rotate(-45deg);border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.5);
      animation:replay-drop .45s cubic-bezier(.2,1.4,.5,1);}
    @keyframes replay-drop{0%{transform:rotate(-45deg) translateY(-14px) scale(.4);opacity:0;}100%{transform:rotate(-45deg) translateY(0) scale(1);opacity:1;}}
    `;
    const el = document.createElement('style');
    el.id = 'replay-styles'; el.textContent = css;
    document.head.appendChild(el);
  }

  function headIcon(color) {
    return L.divIcon({
      className: '', iconSize: [16, 16], iconAnchor: [8, 8],
      html: `<div class="replay-head" style="width:16px;height:16px;background:${color};color:${color}"></div>`
    });
  }
  function pinIcon(color) {
    return L.divIcon({
      className: '', iconSize: [16, 16], iconAnchor: [8, 15],
      html: `<div class="replay-pin" style="width:15px;height:15px;background:${color};color:${color}"></div>`
    });
  }

  // ─── controlador principal ─────────────────────────────────
  let _active = null; // instancia abierta (una por vez)

  async function open(opts) {
    if (_active) return; // ya hay uno abierto
    const db = opts.db;
    const bizId = opts.bizId || MERCHANT_FALLBACK;
    const day = opts.dayValue;
    const shift = opts.shift || 'all';
    const cadeteId = opts.cadeteId || 'all';
    const colorFor = opts.colorFor || (() => '#3b82f6');
    const nameFor = opts.nameFor || (() => 'Cadete');
    const center = opts.center || [-35.6571, -63.7573];
    const local = opts.local || center;

    if (!day) { alert('Elegí un DÍA puntual en el Histórico (el replay reproduce un turno de un día).'); return; }

    injectStyles();

    // Overlay
    const ov = document.createElement('div');
    ov.id = 'replay-overlay';
    const shiftLabel = shift === 'mediodia' ? 'mediodía' : shift === 'noche' ? 'noche' : 'todo el día';
    // seguridad (13-dic): el nombre del cadete lo escribe un humano → se escapa antes de ir al innerHTML
    const escHtml = (v) => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const cadeteLabel = cadeteId === 'all' ? 'todos los cadetes' : escHtml(nameFor(cadeteId));
    ov.innerHTML = `
      <div id="replay-map"></div>
      <div class="replay-top">
        <div class="replay-wordmark">Cadete OK<span class="dot"> ●</span></div>
        <div class="replay-sub">Turno ${shiftLabel} · ${cadeteLabel}</div>
      </div>
      <div class="replay-clock"><div class="hh" id="replay-hh">--:--</div><div class="dd" id="replay-dd">${escHtml(artDayLabel(day))}</div></div>
      <div class="replay-count">Entregas <b id="replay-count">0</b></div>
      <button class="replay-close" id="replay-close2" title="Cerrar">✕</button>
      <div class="replay-loading" id="replay-loading"><div class="replay-spin"></div><div>Cargando el turno…</div></div>
      <button class="replay-show-ctrl" id="replay-showctrl">Mostrar controles</button>
      <div class="replay-bar">
        <div class="replay-row" style="margin-bottom:8px;">
          <button class="replay-btn play" id="replay-play" title="Play/Pausa">▶</button>
          <button class="replay-btn" id="replay-restart" title="Reiniciar">⟲</button>
          <input type="range" class="replay-scrub" id="replay-scrub" min="0" max="1000" value="0">
        </div>
        <div class="replay-row">
          <div class="replay-speeds">
            <button class="replay-sp" data-sp="30">30x</button>
            <button class="replay-sp on" data-sp="60">60x</button>
            <button class="replay-sp" data-sp="120">120x</button>
          </div>
          <span style="flex:1"></span>
          <button class="replay-clean-btn" id="replay-clean">🎬 Modo limpio</button>
          <button class="replay-x" id="replay-close">Cerrar</button>
        </div>
      </div>`;
    document.body.appendChild(ov);

    // Mapa propio (base oscura, cinematográfica para "la noche de un viernes")
    const map = L.map('replay-map', { zoomControl: false, attributionControl: false, preferCanvas: true }).setView(center, 14);
    L.control.zoom({ position: 'bottomright' }).addTo(map); // fuera del wordmark; oculto en modo limpio
    L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', { maxZoom: 19 }).addTo(map);
    // Pin del local
    L.marker(local, {
      icon: L.divIcon({ className: '', iconSize: [22, 22], iconAnchor: [11, 11],
        html: `<div style="background:#ef4444;width:22px;height:22px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:11px;border:2px solid #fff;box-shadow:0 0 8px rgba(239,68,68,.8)">🏪</div>` }),
      zIndexOffset: 500, interactive: false
    }).addTo(map);
    setTimeout(() => map.invalidateSize(), 150);

    const state = { ov, map, raf: null, playing: false, speed: 60, tNow: 0, t0: 0, t1: 0, lastFrame: 0, scrubbing: false, tracks: {}, pins: [] };
    _active = state;

    // ── carga de datos (READ-ONLY, born-scoped) ──
    let locRows, orderRows;
    try {
      const [startUtc, endUtc] = shiftWindow(day, shift);
      locRows = await pagedAll(() => {
        let q = db.from('delivery_locations')
          .select('driver_id, latitude, longitude, created_at, accuracy')
          .eq('business_id', bizId)                       // REGLA 6 — born-scoped
          .gte('created_at', startUtc).lte('created_at', endUtc)
          .order('created_at', { ascending: true }).order('id', { ascending: true });
        if (cadeteId !== 'all') q = q.eq('driver_id', cadeteId);
        return q;
      });
      orderRows = await pagedAll(() => {
        let q = db.from('orders')
          .select('id, order_number, driver_id, delivery_lat, delivery_lng, delivered_at, delivery_address, total, payment_method')
          .eq('business_id', bizId)                       // REGLA 6 — born-scoped
          .eq('delivery_type', 'delivery').eq('status', 'delivered')
          .not('driver_id', 'is', null)
          .not('delivery_lat', 'is', null)
          .gte('delivered_at', startUtc).lte('delivered_at', endUtc)
          .order('delivered_at', { ascending: true }).order('id', { ascending: true });
        if (cadeteId !== 'all') q = q.eq('driver_id', cadeteId);
        return q;
      });
    } catch (e) {
      console.error('[replay] carga', e);
      alert('No se pudo cargar el turno: ' + (e.message || e));
      close(); return;
    }

    // ── modelo en memoria ──
    const byDriver = {};
    (locRows || []).forEach(r => { (byDriver[r.driver_id] = byDriver[r.driver_id] || []).push(r); });
    let tMin = Infinity, tMax = -Infinity;
    Object.keys(byDriver).forEach(did => {
      const pts = cleanTrack(byDriver[did]);
      if (pts.length < 2) return;
      const color = colorFor(did);
      state.tracks[did] = {
        color, pts, drawnIdx: 0,
        base: L.polyline([], { color, weight: 2.5, opacity: 0.45, lineJoin: 'round' }).addTo(map),
        tail: L.polyline([], { color, weight: 5, opacity: 0.92, lineJoin: 'round', lineCap: 'round' }).addTo(map),
        head: L.marker(pts[0], { icon: headIcon(color), zIndexOffset: 900, interactive: false })
      };
      tMin = Math.min(tMin, pts[0].t);
      tMax = Math.max(tMax, pts[pts.length - 1].t);
    });
    (orderRows || []).forEach(o => {
      const lat = Number(o.delivery_lat), lng = Number(o.delivery_lng), t = Date.parse(o.delivered_at);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || !Number.isFinite(t)) return;
      const color = colorFor(o.driver_id);
      const marker = L.marker([lat, lng], { icon: pinIcon(color), zIndexOffset: 700, interactive: false });
      state.pins.push({ t, lat, lng, marker, shown: false });
      tMin = Math.min(tMin, t); tMax = Math.max(tMax, t);
    });
    state.pins.sort((a, b) => a.t - b.t);

    document.getElementById('replay-loading').remove();

    if (!Number.isFinite(tMin) || tMax <= tMin) {
      alert('Ese turno no tiene track GPS suficiente para reproducir. Probá otro día/turno/cadete.');
      close(); return;
    }
    state.t0 = tMin; state.t1 = tMax; state.tNow = tMin;

    // Encuadrar el turno
    try {
      const b = L.latLngBounds([]);
      Object.values(state.tracks).forEach(tr => tr.pts.forEach(p => b.extend([p.lat, p.lng])));
      state.pins.forEach(p => b.extend([p.lat, p.lng]));
      if (b.isValid()) map.fitBounds(b, { padding: [70, 70], maxZoom: 16 });
    } catch (_) {}

    // ── render ──
    const $hh = document.getElementById('replay-hh');
    const $count = document.getElementById('replay-count');
    const $scrub = document.getElementById('replay-scrub');

    function render() {
      const tNow = state.tNow;
      $hh.textContent = artHM(tNow);
      Object.values(state.tracks).forEach(tr => {
        const pts = tr.pts, n = pts.length;
        // k = último índice con t <= tNow
        let k = -1;
        // búsqueda lineal desde drawnIdx (rápido en play), o desde 0 si scrub hacia atrás
        if (tNow < pts[0].t) { k = -1; }
        else {
          let i = Math.min(tr.drawnIdx, n - 1);
          if (pts[i].t > tNow) i = 0;
          while (i + 1 < n && pts[i + 1].t <= tNow) i++;
          k = i;
        }
        if (k < 0) {
          if (map.hasLayer(tr.head)) map.removeLayer(tr.head);
          if (tr.drawnIdx > 0) { tr.base.setLatLngs([]); tr.tail.setLatLngs([]); tr.drawnIdx = 0; }
          return;
        }
        if (!map.hasLayer(tr.head)) tr.head.addTo(map);
        // base incremental
        if (k + 1 > tr.drawnIdx) {
          for (; tr.drawnIdx <= k; tr.drawnIdx++) tr.base.addLatLng([pts[tr.drawnIdx].lat, pts[tr.drawnIdx].lng]);
        } else if (k + 1 < tr.drawnIdx) { // scrub hacia atrás → reconstruir
          tr.base.setLatLngs(pts.slice(0, k + 1).map(p => [p.lat, p.lng]));
          tr.drawnIdx = k + 1;
        }
        // cabeza interpolada
        let hp;
        if (k + 1 < n) {
          const a = pts[k], b = pts[k + 1];
          const f = Math.max(0, Math.min(1, (tNow - a.t) / (b.t - a.t)));
          hp = [a.lat + (b.lat - a.lat) * f, a.lng + (b.lng - a.lng) * f];
        } else hp = [pts[n - 1].lat, pts[n - 1].lng];
        tr.head.setLatLng(hp);
        // cola de cometa (últimos TAIL_PTS + cabeza)
        const from = Math.max(0, k - TAIL_PTS + 1);
        const tail = pts.slice(from, k + 1).map(p => [p.lat, p.lng]);
        tail.push(hp);
        tr.tail.setLatLngs(tail);
      });
      // pins de entrega
      let shown = 0;
      for (const p of state.pins) {
        if (p.t <= tNow) {
          if (!p.shown) { p.marker.addTo(map); p.shown = true; }
          shown++;
        } else if (p.shown) { map.removeLayer(p.marker); p.shown = false; }
      }
      $count.textContent = shown;
      if (!state.scrubbing) {
        const frac = (tNow - state.t0) / (state.t1 - state.t0);
        $scrub.value = String(Math.round(frac * 1000));
      }
    }

    function loop(ts) {
      if (state.playing) {
        if (state.lastFrame) state.tNow += (ts - state.lastFrame) * state.speed;
        state.lastFrame = ts;
        if (state.tNow >= state.t1) { state.tNow = state.t1; setPlaying(false); }
        render();
      } else {
        state.lastFrame = ts;
      }
      state.raf = requestAnimationFrame(loop);
    }

    const $play = document.getElementById('replay-play');
    function setPlaying(v) {
      state.playing = v;
      $play.textContent = v ? '⏸' : '▶';
      if (v && state.tNow >= state.t1) state.tNow = state.t0; // reiniciar si terminó
      state.lastFrame = 0;
    }
    $play.onclick = () => setPlaying(!state.playing);
    document.getElementById('replay-restart').onclick = () => { state.tNow = state.t0; render(); };
    ov.querySelectorAll('.replay-sp').forEach(btn => {
      btn.onclick = () => {
        state.speed = parseInt(btn.dataset.sp, 10);
        ov.querySelectorAll('.replay-sp').forEach(b => b.classList.toggle('on', b === btn));
      };
    });
    $scrub.addEventListener('input', () => {
      state.scrubbing = true;
      const frac = parseInt($scrub.value, 10) / 1000;
      state.tNow = state.t0 + frac * (state.t1 - state.t0);
      render();
    });
    $scrub.addEventListener('change', () => { state.scrubbing = false; });
    document.getElementById('replay-clean').onclick = () => ov.classList.add('clean');
    document.getElementById('replay-showctrl').onclick = () => ov.classList.remove('clean');
    document.getElementById('replay-close').onclick = close;
    document.getElementById('replay-close2').onclick = close;
    state._esc = (e) => { if (e.key === 'Escape') { if (ov.classList.contains('clean')) ov.classList.remove('clean'); else close(); } };
    document.addEventListener('keydown', state._esc);

    render();
    state.raf = requestAnimationFrame(loop);
  }

  function close() {
    const s = _active; if (!s) return;
    _active = null;
    if (s.raf) cancelAnimationFrame(s.raf);
    if (s._esc) document.removeEventListener('keydown', s._esc);
    try { s.map.remove(); } catch (_) {}
    try { s.ov.remove(); } catch (_) {}
  }

  window.CadeteReplay = { open, close, _cleanTrack: cleanTrack, _shiftWindow: shiftWindow };
})();
