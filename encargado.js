// ============================================================
// encargado.js — Panel desktop para Nico (2302515656)
// ============================================================
// Layout 80/20: mapa grande + sidebar derecha.
// Tabs: Fleet (cadetes vivo) / Heatmap (dónde piden) / Zonas (editor)
// Sidebar: cadetes, pedidos activos, resumen cierre.
// Zonas editables con Leaflet.draw → guardadas en delivery_zones.
// ============================================================

(function (global) {
  'use strict';

  const ENCARGADO_PHONE = '2302515656';
  const GP_CENTER = [-35.6571, -63.7573];

  // Plano municipal georeferenciado (esquinas calibradas con Google Maps)
  // Ajustar si el overlay queda corrido — mover de a 0.001 (~100m)
  const PLANO_BOUNDS = [
    [-35.6895, -63.7905],  // SW corner (bottom-left)
    [-35.6220, -63.7155]   // NE corner (top-right)
  ];
  const PLANO_URL = '/plano-gp.png';

  let _map = null;
  let _currentTab = 'fleet';
  let _db = null;
  let _session = null;
  let _zones = [];
  let _zoneLayers = [];  // { layer, zone } para editar
  let _drawControl = null;
  let _drawnItems = null;
  let _fleetMarkers = {};
  let _fleetInterval = null;
  let _heatLayer = null;
  let _heatMarkerGroup = null;
  let _sidebarInterval = null;
  let _planoOverlay = null;

  // ─── Init ──────────────────────────────────────────────────
  function isEncargado(session) {
    return session && session.phone === ENCARGADO_PHONE;
  }

  async function init(opts) {
    _db = opts.db;
    _session = opts.session;
    if (!isEncargado(_session)) return false;

    // Hide ALL screens, show encargado layout
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    document.getElementById('screen-encargado').classList.add('active');

    await _loadZones();
    _initMap();
    _switchTab('fleet');
    _startSidebarUpdates();
    return true;
  }

  function destroy() {
    if (_fleetInterval) clearInterval(_fleetInterval);
    if (_sidebarInterval) clearInterval(_sidebarInterval);
    if (_map) { _map.remove(); _map = null; }
    _fleetMarkers = {};
    _zoneLayers = [];
  }

  // ─── Map ───────────────────────────────────────────────────
  function _initMap() {
    if (_map) _map.remove();
    _map = L.map('enc-map', {
      zoomControl: true,
      attributionControl: false
    }).setView(GP_CENTER, 14);

    L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
      maxZoom: 19
    }).addTo(_map);

    _drawnItems = new L.FeatureGroup().addTo(_map);
    _heatMarkerGroup = L.layerGroup().addTo(_map);

    setTimeout(() => _map && _map.invalidateSize(), 200);

    // Tab buttons
    document.querySelectorAll('[data-enc-tab]').forEach(btn => {
      btn.addEventListener('click', () => _switchTab(btn.dataset.encTab));
    });
  }

  function _switchTab(tab) {
    _currentTab = tab;
    document.querySelectorAll('[data-enc-tab]').forEach(b => {
      b.classList.toggle('active', b.dataset.encTab === tab);
    });

    // Clean layers
    if (_fleetInterval) { clearInterval(_fleetInterval); _fleetInterval = null; }
    Object.values(_fleetMarkers).forEach(m => _map.removeLayer(m));
    _fleetMarkers = {};
    if (_heatLayer) { _map.removeLayer(_heatLayer); _heatLayer = null; }
    _heatMarkerGroup.clearLayers();
    if (_drawControl) { _map.removeControl(_drawControl); _drawControl = null; }
    _drawnItems.clearLayers();
    _zoneLayers.forEach(zl => _map.removeLayer(zl.layer));
    _zoneLayers = [];

    document.getElementById('enc-zone-editor').classList.add('hidden');
    document.getElementById('enc-heatmap-filters').classList.add('hidden');
    if (_planoOverlay) { try { _map.removeLayer(_planoOverlay); } catch(_){} _planoOverlay = null; }

    if (tab === 'fleet') _initFleetTab();
    else if (tab === 'heatmap') _initHeatmapTab();
    else if (tab === 'zones') _initZonesTab();
  }

  // ─── Fleet tab ─────────────────────────────────────────────
  function _initFleetTab() {
    _renderZonePolygons(0.06);
    _updateFleetMarkers();
    _fleetInterval = setInterval(_updateFleetMarkers, 12000);
  }

  async function _updateFleetMarkers() {
    if (!_map || _currentTab !== 'fleet') return;
    const { data: cadetes } = await _db.from('staff')
      .select('id, name, driver_status, last_location_lat, last_location_lng, last_location_at')
      .in('role', ['cadete', 'Cadete']).eq('is_active', true);
    if (!cadetes) return;

    const seen = new Set();
    cadetes.forEach(c => {
      seen.add(c.id);
      if (!c.last_location_lat || !c.last_location_lng) return;
      const color = c.driver_status === 'online' ? '#22c55e'
        : c.driver_status === 'busy' ? '#f59e0b' : '#64748b';
      const icon = L.divIcon({
        className: '',
        html: `<div style="background:${color};width:36px;height:36px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:16px;font-weight:bold;color:white;border:2px solid rgba(255,255,255,0.3);box-shadow:0 0 14px ${color}80">${(c.name || '?').charAt(0)}</div>`,
        iconSize: [36, 36], iconAnchor: [18, 18]
      });
      const status = c.driver_status === 'online' ? 'Online' : c.driver_status === 'busy' ? 'En entrega' : 'Offline';
      const popup = `<b>${_esc(c.name)}</b><br>${status}`;
      if (_fleetMarkers[c.id]) {
        _fleetMarkers[c.id].setLatLng([c.last_location_lat, c.last_location_lng]).setIcon(icon);
      } else {
        _fleetMarkers[c.id] = L.marker([c.last_location_lat, c.last_location_lng], { icon }).bindPopup(popup).addTo(_map);
      }
    });
    for (const id of Object.keys(_fleetMarkers)) {
      if (!seen.has(id)) { _map.removeLayer(_fleetMarkers[id]); delete _fleetMarkers[id]; }
    }
  }

  // ─── Heatmap tab ───────────────────────────────────────────
  function _initHeatmapTab() {
    _renderZonePolygons(0.04);
    document.getElementById('enc-heatmap-filters').classList.remove('hidden');

    document.querySelectorAll('[data-enc-period]').forEach(btn => {
      btn.onclick = () => {
        document.querySelectorAll('[data-enc-period]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        _loadHeatmapData(btn.dataset.encPeriod);
      };
    });
    _loadHeatmapData('all');
  }

  async function _loadHeatmapData(period) {
    let query = _db.from('orders')
      .select('delivery_address, delivery_lat, delivery_lng, total, created_at')
      .eq('delivery_type', 'delivery')
      .not('delivery_address', 'is', null)
      .order('created_at', { ascending: false });

    const now = new Date();
    if (period === 'today') { const s = new Date(now); s.setHours(0,0,0,0); query = query.gte('created_at', s.toISOString()); }
    else if (period === 'week') { const s = new Date(now); s.setDate(s.getDate()-7); query = query.gte('created_at', s.toISOString()); }
    else if (period === 'month') { const s = new Date(now); s.setMonth(s.getMonth()-1); query = query.gte('created_at', s.toISOString()); }

    const { data: orders } = await query;
    if (!orders) return;

    // Use geocode_cache for addresses without coords
    const needGeo = orders.filter(o => !o.delivery_lat);
    if (needGeo.length) {
      const keys = [...new Set(needGeo.map(o => _normalizeKey(o.delivery_address)))];
      const { data: cached } = await _db.from('geocode_cache')
        .select('address_key, lat, lng, found').in('address_key', keys);
      const cacheMap = {};
      (cached || []).forEach(c => { if (c.found) cacheMap[c.address_key] = c; });
      orders.forEach(o => {
        if (!o.delivery_lat) {
          const c = cacheMap[_normalizeKey(o.delivery_address)];
          if (c) { o.delivery_lat = parseFloat(c.lat); o.delivery_lng = parseFloat(c.lng); }
        }
      });
    }

    const points = orders.filter(o => o.delivery_lat && o.delivery_lng)
      .map(o => [parseFloat(o.delivery_lat), parseFloat(o.delivery_lng), 0.5]);

    if (_heatLayer) _map.removeLayer(_heatLayer);
    _heatMarkerGroup.clearLayers();

    if (points.length && window.L.heatLayer) {
      _heatLayer = L.heatLayer(points, {
        radius: 30, blur: 22, maxZoom: 17, max: 1.0,
        gradient: { 0.2:'#1e40af', 0.4:'#3b82f6', 0.6:'#22c55e', 0.8:'#f59e0b', 1.0:'#ef4444' }
      }).addTo(_map);
    }

    // Small markers
    const byAddr = {};
    orders.filter(o => o.delivery_lat).forEach(o => {
      const k = _normalizeKey(o.delivery_address);
      if (!byAddr[k]) byAddr[k] = { lat: o.delivery_lat, lng: o.delivery_lng, addr: o.delivery_address, count: 0, total: 0 };
      byAddr[k].count++;
      byAddr[k].total += Number(o.total) || 0;
    });
    Object.values(byAddr).forEach(a => {
      const sz = Math.min(8 + a.count * 2, 20);
      const c = a.count >= 5 ? '#ef4444' : a.count >= 3 ? '#f59e0b' : '#3b82f6';
      const icon = L.divIcon({
        className: '', iconSize: [sz, sz], iconAnchor: [sz/2, sz/2],
        html: `<div style="width:${sz}px;height:${sz}px;border-radius:50%;background:${c};opacity:0.7;border:1px solid rgba(255,255,255,0.2);display:flex;align-items:center;justify-content:center;font-size:8px;color:white;font-weight:bold">${a.count > 1 ? a.count : ''}</div>`
      });
      L.marker([a.lat, a.lng], { icon })
        .bindPopup(`<b>${_esc(a.addr)}</b><br>${a.count} pedidos · $${a.total.toLocaleString('es-AR')}`)
        .addTo(_heatMarkerGroup);
    });

    document.getElementById('enc-heatmap-status').textContent =
      `${orders.length} pedidos · ${Object.keys(byAddr).length} direcciones · ${points.length} geocodeadas`;
  }

  // ─── Zones editor tab ─────────────────────────────────────
  function _initZonesTab() {
    document.getElementById('enc-zone-editor').classList.remove('hidden');

    // Plano municipal como overlay
    if (_planoOverlay) { _map.removeLayer(_planoOverlay); _planoOverlay = null; }
    _planoOverlay = L.imageOverlay(PLANO_URL, PLANO_BOUNDS, {
      opacity: 0.35,
      interactive: false
    }).addTo(_map);

    // Slider de opacidad
    const slider = document.getElementById('enc-plano-opacity');
    if (slider) {
      slider.value = 35;
      slider.oninput = () => {
        if (_planoOverlay) _planoOverlay.setOpacity(slider.value / 100);
      };
    }
    // Toggle plano
    const toggle = document.getElementById('enc-plano-toggle');
    if (toggle) {
      toggle.checked = true;
      toggle.onchange = () => {
        if (toggle.checked && !_map.hasLayer(_planoOverlay)) _planoOverlay.addTo(_map);
        else if (!toggle.checked && _map.hasLayer(_planoOverlay)) _map.removeLayer(_planoOverlay);
      };
    }

    _renderZonePolygons(0.2, true);

    if (window.L.Control.Draw) {
      _drawControl = new L.Control.Draw({
        position: 'topleft',
        draw: {
          polygon: { shapeOptions: { color: '#3b82f6', fillOpacity: 0.15, weight: 2 } },
          polyline: false, rectangle: false, circle: false, circlemarker: false, marker: false
        },
        edit: { featureGroup: _drawnItems, remove: true }
      });
      _map.addControl(_drawControl);

      _map.off('draw:created').on('draw:created', async (e) => {
        const layer = e.layer;
        _drawnItems.addLayer(layer);
        const coords = layer.getLatLngs()[0].map(ll => [ll.lat, ll.lng]);
        const name = prompt('Nombre de la zona:');
        if (!name) { _drawnItems.removeLayer(layer); return; }
        const surcharge = parseInt(prompt('Recargo por envío (ej: 500):') || '0', 10);
        const color = prompt('Color (ej: #3b82f6):') || '#3b82f6';

        const { data, error } = await _db.from('delivery_zones').insert({
          name, surcharge, color, polygon: coords, is_active: true, sort_order: _zones.length + 1
        }).select().single();

        if (error) { alert('Error guardando: ' + error.message); _drawnItems.removeLayer(layer); return; }
        await _loadZones();
        _switchTab('zones');
      });
    }

    _renderZoneList();
  }

  function _renderZonePolygons(opacity, editable) {
    _zoneLayers.forEach(zl => _map.removeLayer(zl.layer));
    _zoneLayers = [];

    _zones.filter(z => z.polygon && Array.isArray(z.polygon)).forEach(z => {
      const poly = L.polygon(z.polygon, {
        color: z.color || '#3b82f6',
        weight: editable ? 2.5 : 1.5,
        fillColor: z.color || '#3b82f6',
        fillOpacity: opacity,
        dashArray: editable ? null : '4 4'
      }).addTo(_map);

      poly.bindTooltip(z.name, { permanent: true, direction: 'center', className: 'barrio-label' });
      const fmt = '$' + (z.surcharge || 0).toLocaleString('es-AR');
      poly.bindPopup(`<b>${_esc(z.name)}</b><br>Recargo: ${fmt}`);

      if (editable) {
        _drawnItems.addLayer(poly);
      }
      _zoneLayers.push({ layer: poly, zone: z });
    });
  }

  function _renderZoneList() {
    const el = document.getElementById('enc-zone-list');
    if (!el) return;
    if (!_zones.length) {
      el.innerHTML = '<div class="text-sm text-slate-500 py-4 text-center">Sin zonas — dibujá la primera en el mapa</div>';
      return;
    }
    el.innerHTML = _zones.map(z => {
      const hasPolygon = z.polygon && Array.isArray(z.polygon) && z.polygon.length > 0;
      return `<div class="flex items-center justify-between py-2 px-3 rounded-lg" style="background:${z.color}15;border-left:3px solid ${z.color}">
        <div class="flex items-center gap-2">
          <div class="w-3 h-3 rounded-full" style="background:${z.color}"></div>
          <div>
            <div class="text-sm font-medium text-slate-200">${_esc(z.name)}</div>
            <div class="text-xs text-slate-500">${hasPolygon ? z.polygon.length + ' puntos' : 'Sin polígono'} · +$${(z.surcharge||0).toLocaleString('es-AR')}</div>
          </div>
        </div>
        <div class="flex gap-1">
          <button onclick="EncargadoModule._editZone('${z.id}')" class="text-xs px-2 py-1 rounded bg-white/5 hover:bg-white/10 text-slate-400">Editar</button>
          <button onclick="EncargadoModule._deleteZone('${z.id}')" class="text-xs px-2 py-1 rounded bg-red-500/10 hover:bg-red-500/20 text-red-400">×</button>
        </div>
      </div>`;
    }).join('');
  }

  async function _editZone(zoneId) {
    const z = _zones.find(z => z.id === zoneId);
    if (!z) return;
    const name = prompt('Nombre:', z.name);
    if (name === null) return;
    const surcharge = parseInt(prompt('Recargo:', z.surcharge) || '0', 10);
    const color = prompt('Color:', z.color) || z.color;

    await _db.from('delivery_zones').update({ name, surcharge, color }).eq('id', zoneId);
    await _loadZones();
    _switchTab('zones');
  }

  async function _deleteZone(zoneId) {
    if (!confirm('¿Eliminar esta zona?')) return;
    await _db.from('delivery_zones').delete().eq('id', zoneId);
    await _loadZones();
    _switchTab('zones');
  }

  // ─── Zones DB ──────────────────────────────────────────────
  async function _loadZones() {
    const { data } = await _db.from('delivery_zones')
      .select('*').eq('is_active', true).order('sort_order');
    _zones = data || [];
  }

  // ─── Sidebar ───────────────────────────────────────────────
  function _startSidebarUpdates() {
    _updateSidebar();
    _sidebarInterval = setInterval(_updateSidebar, 15000);
  }

  async function _updateSidebar() {
    // Cadetes
    const { data: cadetes } = await _db.from('staff')
      .select('id, name, driver_status, total_deliveries')
      .in('role', ['cadete', 'Cadete']).eq('is_active', true).order('name');

    const today = new Date(); today.setHours(0,0,0,0);
    const { data: todayOrders } = await _db.from('orders')
      .select('id, order_number, status, delivery_type, total, payment_method, driver_id, assigned_to, delivered_at, delivery_zone_id, customer_notes, delivery_address, created_at')
      .eq('delivery_type', 'delivery')
      .gte('created_at', today.toISOString())
      .order('created_at', { ascending: false });

    const orders = todayOrders || [];
    const active = orders.filter(o => !o.delivered_at);
    const delivered = orders.filter(o => o.delivered_at);

    // Cadete cards
    const cadeteEl = document.getElementById('enc-sidebar-cadetes');
    if (cadeteEl && cadetes) {
      cadeteEl.innerHTML = cadetes.map(c => {
        const dot = c.driver_status === 'online' ? '#22c55e' : c.driver_status === 'busy' ? '#f59e0b' : '#64748b';
        const label = c.driver_status === 'online' ? 'Online' : c.driver_status === 'busy' ? 'Entregando' : 'Off';
        const myDelivered = delivered.filter(o => o.driver_id === c.id || o.assigned_to === c.name).length;
        const myActive = active.filter(o => o.driver_id === c.id || o.assigned_to === c.name).length;
        return `<div class="flex items-center gap-2 py-1.5">
          <div class="w-2 h-2 rounded-full shrink-0" style="background:${dot}"></div>
          <span class="text-sm text-slate-200 flex-1 truncate">${_esc(c.name)}</span>
          ${myActive ? `<span class="text-xs bg-amber-500/20 text-amber-300 px-1.5 py-0.5 rounded">${myActive} activo</span>` : ''}
          <span class="text-xs text-slate-500">${myDelivered} ent.</span>
        </div>`;
      }).join('');
    }

    // Active orders
    const activeEl = document.getElementById('enc-sidebar-active');
    if (activeEl) {
      if (active.length) {
        activeEl.innerHTML = active.map(o => {
          const name = _parseCustomerName(o);
          return `<div class="text-xs py-1.5 border-b border-white/5">
            <div class="flex justify-between"><span class="text-slate-200">#${o.order_number} ${_esc(name)}</span><span class="text-amber-400 font-medium">$${(o.total||0).toLocaleString('es-AR')}</span></div>
            <div class="text-slate-500 truncate">${_esc(o.delivery_address || '')}</div>
          </div>`;
        }).join('');
      } else {
        activeEl.innerHTML = '<div class="text-xs text-slate-600 py-2">Sin pedidos activos</div>';
      }
    }

    // Stats
    const statsEl = document.getElementById('enc-sidebar-stats');
    if (statsEl) {
      const totalRevenue = delivered.reduce((s, o) => s + (Number(o.total) || 0), 0);
      statsEl.innerHTML = `<div class="flex justify-between text-xs"><span class="text-slate-500">Entregados</span><span class="text-slate-200 font-bold">${delivered.length}</span></div>
        <div class="flex justify-between text-xs"><span class="text-slate-500">En curso</span><span class="text-amber-400 font-bold">${active.length}</span></div>
        <div class="flex justify-between text-xs"><span class="text-slate-500">Revenue</span><span class="text-emerald-400 font-bold">$${totalRevenue.toLocaleString('es-AR')}</span></div>`;
    }
  }

  // ─── Utils ─────────────────────────────────────────────────
  function _esc(s) { return String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m])); }
  function _normalizeKey(a) { return String(a||'').trim().toLowerCase().replace(/[.,;:#°\-]+/g,' ').replace(/\s+/g,' ').trim(); }
  function _parseCustomerName(o) {
    if (o.customer_notes) {
      const m = o.customer_notes.match(/Nombre:\s*([^|\n]+)/i);
      if (m) return m[1].trim();
    }
    return o.customer_name || 'Cliente';
  }

  global.EncargadoModule = { init, destroy, isEncargado, _editZone, _deleteZone };
})(window);
