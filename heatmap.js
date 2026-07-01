// ============================================================
// heatmap.js — Mapa de calor de pedidos para Encargado
// ============================================================
// Usa geocode_cache en Supabase + Nominatim (gradual, 1 req/seg).
// Leaflet.heat para visualizar densidad.
// Filtros: hoy, semana, mes, todo.
// ============================================================

(function (global) {
  'use strict';

  const GP_CENTER = [-35.6566, -63.7568];
  const CITY_CONTEXT = 'General Pico, La Pampa, Argentina';
  const NOMINATIM_DELAY_MS = 1100;
  const BATCH_SIZE = 5; // geocodear de a 5, mostrar progreso

  let _map = null;
  let _heatLayer = null;
  let _markerGroup = null;
  let _db = null;
  let _geocoding = false;
  let _abortGeocoding = false;
  let _allOrderPoints = [];   // [{lat,lng,address,count,total,dates}]
  let _currentPeriod = 'all';
  let _onProgress = null;

  // Trae TODAS las filas paginando de a 1000 (PostgREST topa cada request en
  // 1000; .limit(N>1000) no lo evita). buildQuery() devuelve una query nueva
  // (con .order()) por llamada; se le encadena .range().
  async function _fetchAllPaged(buildQuery, maxRows = 50000) {
    const PAGE = 1000;
    let all = [];
    for (let offset = 0; offset < maxRows; offset += PAGE) {
      const { data, error } = await buildQuery().range(offset, offset + PAGE - 1);
      if (error) throw error;
      if (!data || data.length === 0) break;
      all = all.concat(data);
      if (data.length < PAGE) break;
    }
    return all;
  }

  function normalizeKey(addr) {
    return String(addr || '').trim().toLowerCase()
      .replace(/[.,;:#°\-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/^(calle|av|avenida|bv|boulevard)\s+/i, '')
      .trim();
  }

  // ─── Init ──────────────────────────────────────────────────
  function init(opts) {
    _db = opts.db;
    _onProgress = opts.onProgress || (() => {});

    if (_map) { _map.remove(); _map = null; }
    const container = document.getElementById('heatmap-container');
    if (!container || !window.L) return;

    _map = L.map('heatmap-container', {
      zoomControl: true,
      attributionControl: false
    }).setView(GP_CENTER, 14);

    L.tileLayer('https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}', {
      maxZoom: 19
    }).addTo(_map);

    _markerGroup = L.layerGroup().addTo(_map);

    if (window.BarriosModule) BarriosModule.addBarriosToMap(_map, { opacity: 0.10, showLabels: true });

    setTimeout(() => _map && _map.invalidateSize(), 300);
  }

  // ─── Load orders + geocode ─────────────────────────────────
  async function loadAndRender(period) {
    _currentPeriod = period || 'all';
    if (!_db) return;

    _onProgress({ phase: 'loading', text: 'Cargando pedidos...' });

    // 1) Traer todos los pedidos delivery con dirección (paginado — 'all' >1000)
    let orders;
    try {
      orders = await _fetchAllPaged(() => {
        let query = _db.from('orders')
          .select('id, delivery_address, delivery_lat, delivery_lng, total, payment_method, created_at')
          .eq('delivery_type', 'delivery')
          .not('delivery_address', 'is', null)
          .order('created_at', { ascending: false }).order('id', { ascending: true });
        const now = new Date();
        if (period === 'today') {
          const start = new Date(now); start.setHours(0,0,0,0);
          query = query.gte('created_at', start.toISOString());
        } else if (period === 'week') {
          const start = new Date(now); start.setDate(start.getDate() - 7);
          query = query.gte('created_at', start.toISOString());
        } else if (period === 'month') {
          const start = new Date(now); start.setMonth(start.getMonth() - 1);
          query = query.gte('created_at', start.toISOString());
        }
        return query;
      });
    } catch (e) {
      _onProgress({ phase: 'error', text: 'Error cargando pedidos' });
      return;
    }

    _onProgress({ phase: 'loaded', text: `${orders.length} pedidos encontrados` });

    // 2) Agrupar por dirección normalizada
    const byAddr = {};
    orders.forEach(o => {
      const key = normalizeKey(o.delivery_address);
      if (!key || key.length < 3) return;
      if (!byAddr[key]) byAddr[key] = {
        key, original: o.delivery_address,
        lat: o.delivery_lat, lng: o.delivery_lng,
        count: 0, total: 0, orders: []
      };
      byAddr[key].count++;
      byAddr[key].total += Number(o.total) || 0;
      byAddr[key].orders.push(o);
      if (o.delivery_lat && !byAddr[key].lat) {
        byAddr[key].lat = o.delivery_lat;
        byAddr[key].lng = o.delivery_lng;
      }
    });

    const addresses = Object.values(byAddr);

    // 3) Buscar en geocode_cache las que no tienen coords
    const needGeocode = addresses.filter(a => !a.lat || !a.lng);
    if (needGeocode.length) {
      const keys = needGeocode.map(a => a.key);
      const { data: cached } = await _db.from('geocode_cache')
        .select('address_key, lat, lng, found')
        .in('address_key', keys);

      const cacheMap = {};
      (cached || []).forEach(c => { cacheMap[c.address_key] = c; });

      needGeocode.forEach(a => {
        const c = cacheMap[a.key];
        if (c && c.found) {
          a.lat = parseFloat(c.lat);
          a.lng = parseFloat(c.lng);
        }
      });
    }

    // 4) Geocodear las que siguen sin coords (gradual)
    const stillNeed = addresses.filter(a => !a.lat || !a.lng);
    if (stillNeed.length && !_geocoding) {
      _geocoding = true;
      _abortGeocoding = false;
      let done = 0;
      const total = stillNeed.length;
      _onProgress({ phase: 'geocoding', text: `Geocodeando ${total} direcciones...`, done: 0, total });

      for (let i = 0; i < stillNeed.length; i++) {
        if (_abortGeocoding) break;
        const a = stillNeed[i];
        const coords = await _geocodeOne(a.original, a.key);
        if (coords) {
          a.lat = coords.lat;
          a.lng = coords.lng;
          // Guardar en orders que matchean (best effort)
          const orderIds = a.orders.map(o => o.id);
          _db.from('orders')
            .update({ delivery_lat: coords.lat, delivery_lng: coords.lng })
            .in('id', orderIds)
            .then(() => {}, () => {});
        }
        done++;
        if (done % BATCH_SIZE === 0 || done === total) {
          _onProgress({ phase: 'geocoding', text: `Geocodeando... ${done}/${total}`, done, total });
          _renderHeat(addresses);
        }
      }
      _geocoding = false;
    }

    _allOrderPoints = addresses;
    _renderHeat(addresses);
    _renderTopZones(addresses);
    _renderBarrioStats(addresses);
    _onProgress({ phase: 'done', text: `${orders.length} pedidos · ${addresses.filter(a => a.lat).length} ubicaciones` });
  }

  async function _geocodeOne(address, key) {
    // Check cache first
    const { data: existing } = await _db.from('geocode_cache')
      .select('lat, lng, found')
      .eq('address_key', key)
      .limit(1);

    if (existing && existing.length) {
      if (existing[0].found) return { lat: parseFloat(existing[0].lat), lng: parseFloat(existing[0].lng) };
      return null; // already tried, not found
    }

    // Rate limit
    await new Promise(r => setTimeout(r, NOMINATIM_DELAY_MS));

    const q = `${address}, ${CITY_CONTEXT}`;
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=json&limit=1`,
        { headers: { 'Accept': 'application/json' } }
      );
      if (!res.ok) return null;
      const data = await res.json();

      if (data && data.length) {
        const lat = parseFloat(data[0].lat);
        const lng = parseFloat(data[0].lon);
        if (!isNaN(lat) && !isNaN(lng)) {
          await _db.from('geocode_cache').upsert({
            address_key: key, original_address: address,
            lat, lng, found: true
          }, { onConflict: 'address_key' });
          return { lat, lng };
        }
      }
      // Not found — cache the miss
      await _db.from('geocode_cache').upsert({
        address_key: key, original_address: address,
        lat: null, lng: null, found: false
      }, { onConflict: 'address_key' });
      return null;
    } catch (e) {
      return null;
    }
  }

  // ─── Render heatmap ────────────────────────────────────────
  function _renderHeat(addresses) {
    if (!_map) return;
    const points = addresses
      .filter(a => a.lat && a.lng)
      .map(a => [parseFloat(a.lat), parseFloat(a.lng), Math.min(a.count * 0.3, 1)]); // intensity by count

    if (_heatLayer) _map.removeLayer(_heatLayer);

    if (points.length && window.L.heatLayer) {
      _heatLayer = L.heatLayer(points, {
        radius: 28,
        blur: 20,
        maxZoom: 17,
        max: 1.0,
        gradient: {
          0.2: '#1e40af',
          0.4: '#3b82f6',
          0.6: '#22c55e',
          0.8: '#f59e0b',
          1.0: '#ef4444'
        }
      }).addTo(_map);
    }

    // Markers con popup
    if (_markerGroup) _markerGroup.clearLayers();
    addresses.filter(a => a.lat && a.lng).forEach(a => {
      const size = Math.min(8 + a.count * 3, 24);
      const color = a.count >= 5 ? '#ef4444' : a.count >= 3 ? '#f59e0b' : '#3b82f6';
      const icon = L.divIcon({
        className: '',
        html: `<div style="
          width:${size}px;height:${size}px;border-radius:50%;
          background:${color};opacity:0.7;
          border:1px solid rgba(255,255,255,0.3);
          display:flex;align-items:center;justify-content:center;
          font-size:9px;color:white;font-weight:bold;
        ">${a.count > 1 ? a.count : ''}</div>`,
        iconSize: [size, size],
        iconAnchor: [size/2, size/2]
      });

      const totalFmt = '$' + a.total.toLocaleString('es-AR', { maximumFractionDigits: 0 });
      const popup = `<div style="color:#111;font-size:12px;max-width:200px">
        <b>${_escHtml(a.original)}</b><br>
        ${a.count} pedido${a.count > 1 ? 's' : ''} · ${totalFmt}
      </div>`;

      L.marker([parseFloat(a.lat), parseFloat(a.lng)], { icon })
        .bindPopup(popup)
        .addTo(_markerGroup);
    });
  }

  function _escHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
  }

  // ─── Top zonas ─────────────────────────────────────────────
  function _renderTopZones(addresses) {
    const el = document.getElementById('heatmap-top-zones');
    if (!el) return;

    const sorted = addresses.filter(a => a.lat && a.lng)
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);

    if (!sorted.length) {
      el.innerHTML = '<div class="text-sm text-slate-500 text-center py-2">Sin datos geocodeados todavía</div>';
      return;
    }

    const maxCount = sorted[0].count;
    el.innerHTML = sorted.map((a, i) => {
      const pct = Math.round((a.count / maxCount) * 100);
      const totalFmt = '$' + a.total.toLocaleString('es-AR', { maximumFractionDigits: 0 });
      const barColor = a.count >= 5 ? '#ef4444' : a.count >= 3 ? '#f59e0b' : '#3b82f6';
      return `<div class="flex items-center gap-2 text-sm">
        <span class="text-xs text-slate-500 w-5 text-right">${i + 1}</span>
        <div class="flex-1 min-w-0">
          <div class="truncate text-slate-200" title="${_escHtml(a.original)}">${_escHtml(a.original)}</div>
          <div class="h-1.5 rounded-full mt-0.5" style="width:${pct}%;background:${barColor};opacity:0.7"></div>
        </div>
        <div class="text-right shrink-0">
          <div class="font-semibold text-slate-200">${a.count}</div>
          <div class="text-xs text-slate-500">${totalFmt}</div>
        </div>
      </div>`;
    }).join('');
  }

  // ─── Stats por barrio ───────────────────────────────────────
  function _renderBarrioStats(addresses) {
    const el = document.getElementById('heatmap-barrio-stats');
    if (!el || !window.BarriosModule) return;

    const byBarrio = {};
    addresses.filter(a => a.lat && a.lng).forEach(a => {
      const b = BarriosModule.getBarrioForPoint(parseFloat(a.lat), parseFloat(a.lng));
      const name = b ? b.name : 'Fuera de zona';
      const zone = b ? b.zone : '—';
      const color = b ? b.color : '#64748b';
      if (!byBarrio[name]) byBarrio[name] = { name, zone, color, count: 0, total: 0, addresses: 0 };
      byBarrio[name].count += a.count;
      byBarrio[name].total += a.total;
      byBarrio[name].addresses++;
    });

    const sorted = Object.values(byBarrio).sort((a, b) => b.count - a.count);
    if (!sorted.length) {
      el.innerHTML = '<div class="text-sm text-slate-500 text-center py-2">Sin datos</div>';
      return;
    }
    const maxCount = sorted[0].count;
    el.innerHTML = sorted.map(b => {
      const pct = Math.round((b.count / maxCount) * 100);
      const totalFmt = '$' + b.total.toLocaleString('es-AR', { maximumFractionDigits: 0 });
      const avg = b.count > 0 ? '$' + Math.round(b.total / b.count).toLocaleString('es-AR') : '$0';
      return `<div class="flex items-center gap-2 text-sm">
        <div class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${b.color}"></div>
        <div class="flex-1 min-w-0">
          <div class="flex justify-between">
            <span class="text-slate-200 font-medium">${_escHtml(b.name)}</span>
            <span class="text-xs text-slate-500">${b.zone}</span>
          </div>
          <div class="h-1.5 rounded-full mt-0.5" style="width:${pct}%;background:${b.color};opacity:0.6"></div>
          <div class="flex justify-between text-xs text-slate-500 mt-0.5">
            <span>${b.count} pedidos · ${b.addresses} direcciones</span>
            <span>${totalFmt} · prom ${avg}</span>
          </div>
        </div>
      </div>`;
    }).join('');
  }

  // ─── Stats adicionales ─────────────────────────────────────
  function getStats() {
    const withCoords = _allOrderPoints.filter(a => a.lat && a.lng);
    const totalOrders = _allOrderPoints.reduce((s, a) => s + a.count, 0);
    const totalRevenue = _allOrderPoints.reduce((s, a) => s + a.total, 0);
    const uniqueAddresses = _allOrderPoints.length;
    const geocoded = withCoords.length;
    const repeatCustomers = _allOrderPoints.filter(a => a.count >= 2).length;
    return { totalOrders, totalRevenue, uniqueAddresses, geocoded, repeatCustomers };
  }

  function destroy() {
    _abortGeocoding = true;
    if (_heatLayer) { try { _map.removeLayer(_heatLayer); } catch(_){} _heatLayer = null; }
    if (_markerGroup) { try { _markerGroup.clearLayers(); } catch(_){} }
    if (_map) { try { _map.remove(); } catch(_){} _map = null; }
    _allOrderPoints = [];
  }

  global.HeatmapModule = { init, loadAndRender, getStats, destroy };
})(window);
