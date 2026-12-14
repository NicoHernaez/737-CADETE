// ============================================================
// encargado.js — Panel desktop para Nico (2302515656)
// ============================================================
// Layout 80/20: mapa grande + sidebar.
// Main tabs: Fleet / Heatmap / Editor
// Editor sub-modes: Mapa (overlay) / Zonas (circles) / Barrios (polygons)
// ============================================================

(function (global) {
  'use strict';

  const ENCARGADO_PHONE = '2302515656';
  const GP_CENTER = [-35.6571, -63.7573];
  const LOCAL_7TRES7 = [-35.6606454, -63.7539181]; // 737 Resto — Calle 18 n 737 entre 15 y 17
  const PLANO_URL = '/plano-gp.png';
  const COLOR_OPTIONS = ['#22c55e','#3b82f6','#f59e0b','#ef4444','#a78bfa','#ec4899','#06b6d4','#84cc16'];
  const PLANO_BOUNDS_KEY = 'enc_plano_bounds_v1';
  const DEFAULT_BOUNDS = [[-35.6895, -63.7905], [-35.6220, -63.7155]];
  // NUDGE/SCALE eliminadas 3-jul junto con el sub-modo Mapa (alineación del plano)

  let _map = null;
  let _db = null;
  let _session = null;
  let _currentTab = 'fleet';
  let _currentEditMode = null;

  // Cadete color palette — distinct, high-contrast
  const CADETE_COLORS = ['#3b82f6','#f59e0b','#ef4444','#a78bfa','#06b6d4','#ec4899','#84cc16','#f97316'];
  let _cadeteColorMap = {}; // id → color

  // Layers
  let _planoOverlay = null;
  let _planoBounds = null;
  let _baseLayers = null;   // bases de tiles del control (zonas2 conmuta a 'Claro' y restaura)
  let _fleetMarkers = {};
  let _fleetDestMarkers = []; // destination markers (orders)
  let _orderMarkers = {};     // orderId → marker (para focus desde detail panel)
  let _selectedCadeteId = null; // si hay uno, filtra mapa a ese cadete
  let _focusedOrderId = null;  // order resaltado actualmente
  let _geocodeAttempted = new Set(); // orderIds que ya intentamos geocodear on-demand
  let _fleetInterval = null;
  let _heatLayer = null;
  let _heatMarkerGroup = null;
  let _sidebarInterval = null;
  // Sprint 4 Vespa state
  let _vespaSubTab = 'mandamientos';
  let _vespaData = { commandments: [], lessons: [], corrections: [], questions: [], suggestions: [] };
  let _vespaPendingCount = 0;
  let _vespaPollInterval = null;
  // Sprint 5 — tracking moto vivo
  let _breadcrumbLayers = {}; // cadeteId → L.polyline del recorrido último 30 min
  let _trailOn = false; // 8-ago: el recorrido histórico NO se dibuja ni al seleccionar — solo con el botón 🧭 Recorrido del detalle
  let _snapCache = new Map(); // cache snap-to-road por cadeteId+timestamp último punto
  // Capa 4 — marker direccional (flecha/beak orientada al rumbo)
  let _cadetePosHistory = {}; // cadeteId → { pts:[{lat,lng}], moving:bool, heading:deg }
  let _markerSig = {};        // cadeteId → firma visual del icono (evita setIcon innecesario)
  const HEADING_HISTORY = 4;  // 4 puntos = 3 deltas para la histéresis del smoothing
  const MOVE_MIN_M = 6;       // desplazamiento mínimo entre samples para contar como "se movió"
  const MOVE_SIMPLE_M = 8;    // umbral simple cuando todavía hay <3 deltas (recién logueado)
  // Capa 5 — ruta proyectada POR CALLES de TODOS los cadetes en recorrido (11-ago, pedido
  // Nico: "siempre por calles, esté seleccionado o no, y en simultáneo" — el conector recto
  // murió). Una polyline por cadete con su color; con un cadete seleccionado, las ajenas se
  // atenúan (espejo del _dimC de los markers). Cache en memoria (NO en DB: ver Deuda
  // registrada — escribir orders cada 60s dispararía create_print_jobs_for_order y
  // trigger_update_customer_stats). Solo Nico ve esta vista.
  let _routeLayers = {};      // cadeteId → L.polyline de su ruta proyectada
  let _routeInFlight = {};    // cadeteId → true mientras espera routes-eta (no solapar)
  let _routeCache = new Map();// cadeteId → { orderKey, computedAt, fromLat, fromLng, fallback }
  const ROUTE_TTL_MS = 60000; // recomputar pasados 60s
  const ROUTE_MOVE_M = 120;   // ...o si el cadete se movió >120m desde el último cómputo

  // Editor state
  let _bizId = null;          // business_id del encargado — SCOPE multi-tenant de TODAS las lecturas.
                              // El panel nació single-tenant; sin este filtro un 2º tenant leakea sus
                              // zonas/pedidos en el panel de 7Tres7 (incidente 15-jul: zonas de Grupo Pico).
  let _zones = [];
  let _barrios = [];
  let _zoneLayers = [];
  let _barrioLayers = [];
  let _drawControl = null;
  let _drawnItems = null;
  let _circlePreview = null;
  let _circleCenter = null;

  // ─── Init ──────────────────────────────────────────────────
  function isEncargado(session) {
    return session && session.phone === ENCARGADO_PHONE;
  }

  async function init(opts) {
    _db = opts.db;
    _session = opts.session;
    if (!isEncargado(_session)) return false;

    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    document.getElementById('screen-encargado').classList.add('active');

    _planoBounds = _loadPlanoBounds();
    // Resolver el business_id del encargado ANTES de cargar zonas/datos (scope multi-tenant).
    // Fallback a 7Tres7 si la resolución falla (el panel hoy es 7Tres7-only por ENCARGADO_PHONE).
    try {
      const { data: _me } = await _db.from('staff').select('business_id').eq('id', _session.id).maybeSingle();
      _bizId = (_me && _me.business_id) || 'd162fbc2-7dfc-4afb-88d0-75c491876ca5';
    } catch (_) { _bizId = 'd162fbc2-7dfc-4afb-88d0-75c491876ca5'; }
    await _loadZones();
    _initMap();
    // v227: el despacho (🧭 Avanzado › ✏️ Zonas avanzado) puede pedir abrir directo en el
    // editor. One-shot y con lista cerrada de pestañas: cualquier otro valor → Fleet como siempre.
    let _tabInicial = 'fleet';
    try {
      const _t = sessionStorage.getItem('cadeteok_enc_tab_v1');
      sessionStorage.removeItem('cadeteok_enc_tab_v1');
      if (_t === 'editor') _tabInicial = 'editor';
    } catch (_) {}
    _switchTab(_tabInicial);
    _startSidebarUpdates();
    return true;
  }

  function destroy() {
    if (_fleetInterval) clearInterval(_fleetInterval);
    if (_sidebarInterval) clearInterval(_sidebarInterval);
    if (_vespaPollInterval) clearInterval(_vespaPollInterval);
    if (_map) { _map.remove(); _map = null; }
    _fleetMarkers = {};
    _markerSig = {};
    _cadetePosHistory = {};
    _routeLayers = {};
    _routeInFlight = {};
    _routeCache = new Map();
    _zoneLayers = [];
    _barrioLayers = [];
  }

  // ─── Map ───────────────────────────────────────────────────
  function _initMap() {
    if (_map) _map.remove();
    _map = L.map('enc-map', { zoomControl: true, attributionControl: false }).setView(GP_CENTER, 14);

    // Google Maps tiles (mapa real interactivo)
    const gmaps = L.tileLayer('https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}', {
      maxZoom: 20, attribution: '© Google Maps'
    });
    const satellite = L.tileLayer('https://mt1.google.com/vt/lyrs=s,h&x={x}&y={y}&z={z}', {
      maxZoom: 20, attribution: '© Google Maps'
    });
    const dark = L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
      maxZoom: 19
    });
    // Claro (CartoDB Voyager): base limpia para el editor v2 — los anillos y precios contrastan
    // fuerte Y se ven las manzanas/nombres de calles (Positron era demasiado pálido, feedback
    // Nico 3-jul). Tema por mapa: Fleet/Intel siguen con su base.
    const positron = L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
      maxZoom: 19
    });
    gmaps.addTo(_map);
    _baseLayers = { 'Google Maps': gmaps, 'Satélite': satellite, 'Oscuro': dark, 'Claro': positron };
    L.control.layers(_baseLayers, null, { position: 'topright' }).addTo(_map);

    // Pin del local 7Tres7
    const localIcon = L.divIcon({
      className: '',
      html: `<div style="background:#ef4444;width:28px;height:28px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:14px;border:3px solid white;box-shadow:0 2px 8px rgba(0,0,0,0.4)">🏪</div>`,
      iconSize: [28, 28], iconAnchor: [14, 14]
    });
    L.marker(LOCAL_7TRES7, { icon: localIcon, zIndexOffset: 1000 })
      .bindPopup('<b>7Tres7</b><br>El local')
      .addTo(_map);

    _drawnItems = new L.FeatureGroup().addTo(_map);
    _heatMarkerGroup = L.layerGroup().addTo(_map);
    setTimeout(() => _map && _map.invalidateSize(), 200);

    document.querySelectorAll('[data-enc-tab]').forEach(btn => {
      btn.addEventListener('click', () => _switchTab(btn.dataset.encTab));
    });
  }

  function _switchTab(tab) {
    _currentTab = tab;
    _currentEditMode = null;
    document.querySelectorAll('[data-enc-tab]').forEach(b => b.classList.toggle('active', b.dataset.encTab === tab));

    // Clean
    if (_fleetInterval) { clearInterval(_fleetInterval); _fleetInterval = null; }
    Object.values(_fleetMarkers).forEach(m => _map.removeLayer(m));
    _fleetMarkers = {};
    _markerSig = {};
    _cadetePosHistory = {};
    Object.values(_routeLayers).forEach(r => { try { _map.removeLayer(r); } catch(_){} });
    _routeLayers = {};
    _routeInFlight = {};
    _routeCache = new Map();
    Object.values(_breadcrumbLayers).forEach(b => { try { _map.removeLayer(b); } catch(_){} });
    _breadcrumbLayers = {};
    _setSnapFallbackBadge(false);
    _clearDestMarkers();
    if (_heatLayer) { _map.removeLayer(_heatLayer); _heatLayer = null; }
    _heatMarkerGroup.clearLayers();
    if (_drawControl) { _map.removeControl(_drawControl); _drawControl = null; }
    _drawnItems.clearLayers();
    _clearEditorLayers();
    _z2ClearLayers();
    // Al salir del tab Editor, restaurar la base de tiles si zonas2 la cambió a Claro
    if (_mapModeCleanup) { _mapModeCleanup(); _mapModeCleanup = null; }
    if (_planoOverlay) { _map.removeLayer(_planoOverlay); _planoOverlay = null; }
    if (_circlePreview) { _map.removeLayer(_circlePreview); _circlePreview = null; }
    _map.off('click');

    // Hide all editor panels
    document.getElementById('enc-editor-panel').classList.add('hidden');
    document.getElementById('enc-heatmap-filters').classList.add('hidden');
    document.getElementById('enc-intel-filters')?.classList.add('hidden');
    document.getElementById('enc-intel-sidebar')?.classList.add('hidden');
    document.getElementById('enc-historico-panel')?.classList.add('hidden');
    document.getElementById('enc-vespa-panel')?.classList.add('hidden');
    document.getElementById('enc-cadetes-panel')?.classList.add('hidden');
    document.getElementById('enc-perfil-panel')?.classList.add('hidden');
    // Sprint 4 Vespa: stop polling badge cuando salimos del tab
    if (_vespaPollInterval) { clearInterval(_vespaPollInterval); _vespaPollInterval = null; }

    // CAD-BL-HF1: ocultar controles de Leaflet (layers, zoom, etc) cuando hay
    // panel overlay encima del mapa (histórico, intel, vespa). Tienen z-index 1000.
    const lcc = document.querySelector('.leaflet-control-container');
    if (lcc) lcc.style.display = (tab === 'historico' || tab === 'intel' || tab === 'vespa' || tab === 'cadetes' || tab === 'perfil') ? 'none' : '';

    // Sidebar lateral fijo (Cadetes / Pedidos activos / Hoy) solo tiene sentido
    // en la tab Fleet. En Intel, Histórico y Vespa se solapa con sus propios paneles.
    const sidebarFijo = document.querySelector('.enc-sidebar');
    if (sidebarFijo) sidebarFijo.style.display = (tab === 'fleet') ? '' : 'none';

    if (tab === 'fleet') _initFleetTab();
    else if (tab === 'heatmap' || tab === 'intel') _initIntelTab();
    else if (tab === 'editor') _initEditorTab();
    else if (tab === 'historico') _initHistoricoTab();
    else if (tab === 'vespa') _initVespaTab();
    else if (tab === 'cadetes') _initCadetesTab();
    else if (tab === 'perfil') _initPerfilTab();
  }

  // ── Tab Perfil del negocio (6.6) ─────────────────────────────────────────
  const _PERFIL_FIELDS = ['business_name','phone','whatsapp','email','address','city','province','cuit','delivery_fee','delivery_min_order','delivery_time_minutes','zone_surcharge_paid_by','plus_approval_mode','cadete_support_whatsapp'];
  let _perfilOrig = {}, _perfilBizId = null;
  function _pfDigits(s){ return (s||'').replace(/[^0-9]/g,''); }
  function _pfGet(f){ return (document.getElementById('pf-'+f)?.value || '').trim(); }
  function _pfValidate(){
    const e = {};
    if(!_pfGet('business_name')) e.business_name='No puede quedar vacío';
    if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(_pfGet('email'))) e.email='Email inválido';
    if(_pfGet('phone') && !/^[0-9]{8,15}$/.test(_pfDigits(_pfGet('phone')))) e.phone='8 a 15 dígitos';
    if(_pfGet('whatsapp') && !/^[0-9]{10,15}$/.test(_pfDigits(_pfGet('whatsapp')))) e.whatsapp='10 a 15 dígitos';
    if(_pfGet('cadete_support_whatsapp') && !/^[0-9]{10,15}$/.test(_pfDigits(_pfGet('cadete_support_whatsapp')))) e.cadete_support_whatsapp='10 a 15 dígitos';
    const fee=_pfGet('delivery_fee'); if(fee!=='' && (isNaN(+fee)||+fee<0)) e.delivery_fee='Número ≥ 0';
    const min=_pfGet('delivery_min_order'); if(min!=='' && (isNaN(+min)||+min<0)) e.delivery_min_order='Número ≥ 0';
    const t=_pfGet('delivery_time_minutes'); if(t!=='' && (isNaN(+t)||+t<=0||+t>240)) e.delivery_time_minutes='1 a 240';
    return e;
  }
  function _pfRefresh(){
    const errs=_pfValidate();
    const dirty=_PERFIL_FIELDS.some(f=>(document.getElementById('pf-'+f)?.value)!==_perfilOrig[f]);
    _PERFIL_FIELDS.forEach(f=>{
      const el=document.getElementById('pf-'+f), msg=document.querySelector('.pf-err[data-for="'+f+'"]');
      if(el) el.style.borderColor = errs[f] ? '#ef4444' : 'rgba(255,255,255,0.12)';
      if(msg) msg.textContent = errs[f]||'';
    });
    const d=document.getElementById('pf-dirty'); if(d) d.style.visibility=dirty?'visible':'hidden';
    const ok=dirty && Object.keys(errs).length===0;
    const btn=document.getElementById('pf-save');
    if(btn){ btn.disabled=!ok; btn.style.opacity=ok?'1':'0.5'; btn.style.cursor=ok?'pointer':'not-allowed'; btn.textContent=dirty?'Guardar cambios':'Sin cambios'; }
  }
  async function _pfSave(){
    const btn=document.getElementById('pf-save'); if(btn.disabled) return;
    const changes={};
    _PERFIL_FIELDS.forEach(f=>{ const v=document.getElementById('pf-'+f).value; if(v!==_perfilOrig[f]) changes[f]=v; });
    btn.disabled=true; btn.textContent='Guardando…';
    const { data, error } = await _db.rpc('set_business_profile', { p_business_id:_perfilBizId, p_changes:changes });
    if(error){ btn.disabled=false; btn.textContent='Error — reintentar'; alert('Error al guardar: '+error.message); return; }
    if(!data || data.ok!==true){
      const errs=(data&&data.errors)||{};
      _PERFIL_FIELDS.forEach(f=>{ const msg=document.querySelector('.pf-err[data-for="'+f+'"]'); const el=document.getElementById('pf-'+f); if(errs[f]){ if(msg) msg.textContent=errs[f]; if(el) el.style.borderColor='#ef4444'; } });
      btn.disabled=false; btn.textContent='Revisá los campos'; return;
    }
    _PERFIL_FIELDS.forEach(f=>_perfilOrig[f]=document.getElementById('pf-'+f).value);
    _pfRefresh();
    const d=document.getElementById('pf-dirty'); if(d){ d.style.color='#34d399'; d.textContent='✓ Guardado'; d.style.visibility='visible'; setTimeout(()=>{ d.style.color='#fbbf24'; d.textContent='● Tenés cambios sin guardar'; d.style.visibility='hidden'; }, 2500); }
  }
  async function _initPerfilTab(){
    const panel=document.getElementById('enc-perfil-panel'); panel.classList.remove('hidden');
    panel.innerHTML='<div style="text-align:center;color:#64748b;padding:2rem">Cargando…</div>';
    const { data: me } = await _db.from('staff').select('business_id').eq('id', _session.id).maybeSingle();
    _perfilBizId = me && me.business_id;
    if(!_perfilBizId){ panel.innerHTML='<div style="color:#f87171;padding:1rem">No se pudo resolver el negocio.</div>'; return; }
    const { data: bc, error } = await _db.from('business_config')
      .select('business_name,phone,whatsapp,email,address,city,province,cuit,delivery_fee,delivery_min_order,delivery_time_minutes,zone_surcharge_paid_by,plus_approval_mode,cadete_support_whatsapp')
      .eq('id', _perfilBizId).maybeSingle();
    if(error||!bc){ panel.innerHTML='<div style="color:#f87171;padding:1rem">Error cargando el perfil.</div>'; return; }
    const val=(f)=> bc[f]==null ? '' : String(bc[f]);
    const inS='background:#13131a;border:1px solid rgba(255,255,255,0.12);border-radius:.5rem;padding:.55rem .65rem;color:#e2e8f0;font-size:.85rem;width:100%;box-sizing:border-box';
    const inp=(f,label,ph)=>`<div style="display:flex;flex-direction:column;gap:4px;margin-bottom:12px"><label style="font-size:.72rem;color:#94a3b8">${label}</label><input id="pf-${f}" value="${val(f).replace(/"/g,'&quot;')}" placeholder="${ph||''}" style="${inS}"><div class="pf-err" data-for="${f}" style="color:#f87171;font-size:.68rem"></div></div>`;
    const two=(a,b)=>`<div style="display:flex;gap:10px"><div style="flex:1">${a}</div><div style="flex:1">${b}</div></div>`;
    const sel=(f,label,opts)=>`<div style="display:flex;flex-direction:column;gap:4px;margin-bottom:12px"><label style="font-size:.72rem;color:#94a3b8">${label}</label><select id="pf-${f}" style="${inS}">${opts}</select><div class="pf-err" data-for="${f}"></div></div>`;
    const card=(title,inner)=>`<div style="background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.1);border-radius:.9rem;padding:1rem;margin-bottom:14px"><p style="font-size:.7rem;text-transform:uppercase;letter-spacing:.05em;color:#94a3b8;margin:0 0 10px;font-weight:700">${title}</p>${inner}</div>`;
    // Precio por zona = FUENTE DE VERDAD ÚNICA (fix 15-jul). Con zonas activas, "Costo de envío" es
    // READ-ONLY (informa "Desde $X") y remite al editor de zonas. Editable solo si el tenant NO tiene zonas.
    const _pfCircleZones = (_zones || []).filter(z => z.is_active !== false && z.polygon && z.polygon.type === 'circle');
    const _pfHasZones = _pfCircleZones.length > 0;
    const _pfMinPrice = (Number(bc.delivery_fee) || 0) + (_pfHasZones ? Math.min(..._pfCircleZones.map(z => Number(z.surcharge) || 0)) : 0);
    const feeField = _pfHasZones
      ? `<div style="display:flex;flex-direction:column;gap:4px;margin-bottom:12px">
           <label style="font-size:.72rem;color:#94a3b8">Costo de envío ($)</label>
           <input id="pf-delivery_fee" value="${val('delivery_fee').replace(/"/g,'&quot;')}" disabled style="${inS};opacity:.55;cursor:not-allowed">
           <div style="font-size:.68rem;color:#94a3b8;line-height:1.45">🔒 Este negocio cobra <b>por zona</b>. Desde <b style="color:#e2e8f0">$${_pfMinPrice.toLocaleString('es-AR')}</b> — se configura en el <a id="pf-goto-zonas" href="#" style="color:#38bdf8;text-decoration:underline">editor de zonas</a>.</div>
           <div class="pf-err" data-for="delivery_fee" style="color:#f87171;font-size:.68rem"></div>
         </div>`
      : inp('delivery_fee','Costo de envío ($)');
    panel.innerHTML=`<div style="max-width:620px;margin:0 auto">
      <h2 style="font-size:1.05rem;margin:0 0 2px">🏢 Perfil del negocio</h2>
      <p style="color:#64748b;font-size:.75rem;margin:0 0 14px">Editá los datos de tu negocio. Se guardan con validación y quedan registrados (quién y cuándo).</p>
      ${card('🪪 Identidad', inp('business_name','Nombre del negocio *')+two(inp('phone','Teléfono'),inp('whatsapp','WhatsApp'))+inp('email','Email *')+inp('address','Dirección')+two(inp('city','Ciudad'),inp('province','Provincia'))+inp('cuit','CUIT','Opcional, solo números'))}
      ${card('🛵 Delivery', two(feeField,inp('delivery_min_order','Pedido mínimo ($)'))+two(inp('delivery_time_minutes','Tiempo estimado (min)'),sel('zone_surcharge_paid_by','¿Quién paga el recargo de zona?','<option value="business">Lo absorbe el local</option><option value="customer">Lo paga el cliente</option>')))}
      ${card('👥 Cadetes', two(sel('plus_approval_mode','Aprobación de extras (plus)','<option value="manual">Manual (el encargado aprueba)</option><option value="auto">Automática</option><option value="cobro_directo">Cobro directo del cadete</option>'),inp('cadete_support_whatsapp','WhatsApp de soporte al cadete')))}
      ${card('🔒 Config que aún requiere SQL (no editable acá)','<p style="font-size:.68rem;color:#64748b;line-height:1.4"><b style="color:#94a3b8">Zonas</b> → editor propio (tab Editor). · <b style="color:#94a3b8">Auto-entregado</b> y <b style="color:#94a3b8">detector de pin</b> (umbrales delicados). · <b style="color:#94a3b8">Horarios</b> (en Admin). · <b style="color:#94a3b8">Integraciones/secrets</b>. · <b style="color:#94a3b8">Plan y comisión</b> (plataforma). · <b style="color:#94a3b8">Idioma/zona horaria</b> (alta).</p>')}
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:4px 0 28px">
        <span id="pf-dirty" style="color:#fbbf24;font-size:.78rem;visibility:hidden">● Tenés cambios sin guardar</span>
        <button id="pf-save" disabled style="background:linear-gradient(135deg,#0ea5e9,#38bdf8);color:#fff;border:none;border-radius:.6rem;padding:.6rem 1.4rem;font-weight:600;font-size:.85rem;opacity:.5;cursor:not-allowed">Sin cambios</button>
      </div></div>`;
    document.getElementById('pf-zone_surcharge_paid_by').value = val('zone_surcharge_paid_by') || 'business';
    document.getElementById('pf-plus_approval_mode').value = val('plus_approval_mode') || 'manual';
    _perfilOrig={}; _PERFIL_FIELDS.forEach(f=>_perfilOrig[f]=document.getElementById('pf-'+f).value);
    _PERFIL_FIELDS.forEach(f=>{ const el=document.getElementById('pf-'+f); el.addEventListener('input',_pfRefresh); el.addEventListener('change',_pfRefresh); });
    document.getElementById('pf-save').addEventListener('click',_pfSave);
    const _pfGz = document.getElementById('pf-goto-zonas'); if(_pfGz) _pfGz.addEventListener('click', (e)=>{ e.preventDefault(); _switchTab('editor'); });
    _pfRefresh();
  }

  function _clearEditorLayers() {
    _zoneLayers.forEach(zl => { try { _map.removeLayer(zl.layer); } catch(_){} });
    _zoneLayers = [];
    _barrioLayers.forEach(bl => { try { _map.removeLayer(bl.layer); } catch(_){} });
    _barrioLayers = [];
  }

  // ─── Fleet tab ─────────────────────────────────────────────
  function _initFleetTab() {
    _renderCircles(0.08, true);
    _updateFleet();
    _fleetInterval = setInterval(_updateFleet, 8000);
  }

  function _getCadeteColor(id) {
    if (!_cadeteColorMap[id]) {
      const idx = Object.keys(_cadeteColorMap).length % CADETE_COLORS.length;
      _cadeteColorMap[id] = CADETE_COLORS[idx];
    }
    return _cadeteColorMap[id];
  }

  function _clearDestMarkers() {
    _fleetDestMarkers.forEach(m => { try { _map.removeLayer(m); } catch(_){} });
    _fleetDestMarkers = [];
    _orderMarkers = {};
  }

  // Unicidad: dueño de un pedido. driver_id gana; si no hay, se usa assigned_to por nombre.
  function _ownerIdOf(o, cadetes) {
    if (o.driver_id) return o.driver_id;
    const c = (cadetes || []).find(c => c.name === o.assigned_to);
    return c ? c.id : null;
  }

  // Foca un pedido: SOLO highlight del marker (sin pan/zoom).
  // CAD-BL-3 (5may): el usuario pidió que no haga zoom — solo cambiar
  // color del icono. El operador maneja el viewport del mapa a mano.
  function _focusOrder(orderId) {
    const m = _orderMarkers[orderId];
    if (!m) {
      _showToast('Sin ubicación todavía — geocodeando en el próximo refresh');
      return;
    }
    _focusedOrderId = orderId;
    try {
      const el = m.getElement ? m.getElement() : null;
      if (el) {
        document.querySelectorAll('.enc-order-focused').forEach(x => x.classList.remove('enc-order-focused'));
        el.classList.add('enc-order-focused');
      }
    } catch(_) {}
  }

  function _timeAgo(isoStr) {
    const sec = Math.floor((Date.now() - new Date(isoStr).getTime()) / 1000);
    if (sec < 60) return 'ahora';
    if (sec < 3600) return `hace ${Math.floor(sec/60)}m`;
    return `hace ${Math.floor(sec/3600)}h`;
  }

  // ── PIN MANUAL: arrastrar el marker de DESTINO → corregir delivery_lat/lng (verdad de campo) ──
  // Solo dispara en 'dragend' (al soltar), NUNCA durante el drag. Confirma con la distancia movida;
  // si cancela, el pin vuelve a su lugar. Al confirmar: RPC correct_delivery_pin (destino + zona por
  // turno + Vespa) y LUEGO edge geocode set_manual (reuse por dirección). Si el RPC falla, no llama al edge.
  function _attachPinDrag(marker, order, onSaved) {
    let orig = marker.getLatLng();
    marker.on('dragstart', () => { orig = marker.getLatLng(); });
    marker.on('dragend', async () => {
      const p = marker.getLatLng();
      const dist = Math.round(_haversineMeters(orig.lat, orig.lng, p.lat, p.lng));
      if (dist < 1) return; // movimiento nulo → no molestar
      const ok = window.confirm(`¿Mover el destino de #${order.order_number} a este punto? (${dist} metros)`);
      if (!ok) { marker.setLatLng(orig); return; } // cancela → el pin vuelve a su lugar
      const saved = await _savePinCorrection(order, p.lat, p.lng);
      if (saved) { orig = p; if (onSaved) { try { onSaved(); } catch(_){} } }
      else { marker.setLatLng(orig); } // si falló, revertir el pin
    });
  }

  async function _savePinCorrection(order, lat, lng) {
    try {
      // 1) RPC: graba destino + zona-por-turno + Vespa. Si falla, NO seguimos al edge.
      const { error: rpcErr } = await _db.rpc('correct_delivery_pin',
        { p_order_id: order.id, p_lat: lat, p_lng: lng });
      if (rpcErr) { _showToast('Error guardando el pin: ' + rpcErr.message); return false; }
      // 2) edge geocode set_manual: override del cache por dirección (reuse futuro). Solo si (1) anduvo.
      //    OJO: functions.invoke NO tira excepción ante error del edge → lo devuelve en { error }.
      //    El try/catch solo atrapa throws de red; hay que chequear AMBOS o el fallo es silencioso.
      //    (Bug histórico 28-jun: 3/3 correcciones quedaron en 'google', 0 'manual_pin' en todo el
      //    cache, y la UI mentía "✅ corregido". El semáforo mentiroso en otra cara.)
      const addr = (order.delivery_address || '').trim();
      let reuseSaved = false;
      if (addr.length > 2) {
        let edgeErr = null;
        try {
          const res = await _db.functions.invoke('geocode', { body: { address: addr, set_manual: { lat, lng } } });
          edgeErr = res?.error || null;
          reuseSaved = !edgeErr && res?.data?.ok === true; // el edge devuelve { ok:true, mode:'set_manual' }
        } catch (e) {
          edgeErr = e;
        }
        if (!reuseSaved) {
          // El pedido YA quedó corregido (RPC OK). Solo falló el REUSE-por-dirección → NO revertimos.
          const detail = edgeErr?.message || edgeErr || 'respuesta inesperada del edge';
          console.error('[pin] set_manual del edge NO persistió (pedido corregido; reuse NO):',
            { order: order.order_number, address: addr, error: detail });
          try { // log persistente para diagnóstico; nunca rompe el flujo de la corrección
            await _db.from('gps_debug').insert({
              driver_id: order.driver_id || null,
              info: { event: 'pin_set_manual_failed', order_number: order.order_number, address: addr, error: String(detail) }
            });
          } catch (_) {}
        }
      }
      // Toast HONESTO: diferencia "pedido + reuse OK" de "pedido OK pero reuse falló" — no un ✅ plano que miente.
      if (reuseSaved || addr.length <= 2) {
        _showToast(`✅ Destino de #${order.order_number} corregido`);
      } else {
        _showToast(`✅ Destino de #${order.order_number} corregido (la dirección no se guardó para reuso — reintentá)`);
      }
      _updateFleet(); // refresca el pin a la posición nueva + ruta/breadcrumb
      return true;
    } catch (e) {
      _showToast('Error: ' + (e?.message || e));
      return false;
    }
  }

  // ── DETECTOR DE PIN SOSPECHOSO (mig 91, spec docs/DETECTOR-PIN-SOSPECHOSO.md) ──
  // Lista read-only desde v_pines_sospechosos (parada real del cadete lejos del pin
  // geocodeado). "Corregir en mapa" → tab Fleet con DOS marcadores: pin actual (ROJO,
  // draggable = flujo v99 existente) y parada real (VERDE, con botón "usar esta posición").
  // Al corregir (RPC correct_delivery_pin + edge set_manual vía _savePinCorrection) la
  // fila desaparece sola de la vista en la próxima carga.
  let _pinFixLayer = [];

  function _clearPinFixLayer() {
    _pinFixLayer.forEach(l => { try { _map.removeLayer(l); } catch(_){} });
    _pinFixLayer = [];
  }

  async function _loadPinesSospechosos() {
    const wrap = document.getElementById('intel-pines');
    const list = document.getElementById('intel-pines-list');
    if (!wrap || !list) return;
    try {
      const { data, error } = await _db.from('v_pines_sospechosos').select('*').eq('business_id', _bizId).limit(50);
      if (error) throw error;
      const rows = data || [];
      if (!rows.length) { wrap.classList.add('hidden'); list.innerHTML = ''; return; }
      wrap.classList.remove('hidden');
      const cnt = document.getElementById('intel-pines-count');
      if (cnt) cnt.textContent = rows.length;
      list.innerHTML = rows.map((r, i) => {
        const fecha = r.last_delivered_at
          ? new Date(r.last_delivered_at).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' })
          : '';
        const badge = r.ya_corregida
          ? '<span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-purple-500/25 text-purple-300" title="Ya se corrigió el pin de esta dirección antes y volvió a dar lejos: puede ser un cliente que recibe en otro lado — no re-corregir a ciegas">ya corregida antes</span>'
          : '';
        const veces = Number(r.veces) || 1;
        const contexto = veces > 1
          ? ` · pasó <b class="text-amber-200/90">${veces} veces</b> en esta dirección`
          : '';
        return `<div class="rounded bg-white/5 px-2 py-1.5">
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="text-xs font-semibold text-white truncate" style="max-width:230px" title="${_esc(r.direccion)}">${_esc(r.direccion)}</span>
            ${badge}
          </div>
          <div class="text-[11px] text-slate-300 leading-snug mt-1">
            La entrega <b>#${r.last_order_number}</b> (${fecha}) terminó a <b class="text-amber-200">${_humanDist(r.last_dist_m)}</b> del pin${contexto}.
          </div>
          <div class="flex items-center gap-1.5 mt-1.5">
            <button data-pin-fix="${i}" class="text-[11px] px-2 py-1 rounded bg-amber-500/20 text-amber-200 hover:bg-amber-500/30 font-semibold whitespace-nowrap">🗺️ Corregir pin</button>
            <button data-pin-ok="${i}" class="text-[11px] px-2 py-1 rounded bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25 font-semibold whitespace-nowrap" title="La dirección está bien aunque el GPS haya quedado lejos (el cliente recibe en la vereda, un pasillo, otro portón). Sale del detector.">✓ Está bien así</button>
          </div>
        </div>`;
      }).join('');
      list.querySelectorAll('[data-pin-fix]').forEach(btn => {
        btn.onclick = () => _openPinFix(rows[parseInt(btn.dataset.pinFix, 10)]);
      });
      list.querySelectorAll('[data-pin-ok]').forEach(btn => {
        btn.onclick = () => _markPinOk(rows[parseInt(btn.dataset.pinOk, 10)], btn);
      });
    } catch (e) {
      console.error('[pines-sospechosos]', e);
      wrap.classList.add('hidden');
    }
  }

  // Distancia en lenguaje humano: 2630 → "2,6 km" · 480 → "480 m"
  function _humanDist(m) {
    const n = Number(m) || 0;
    if (n >= 1000) return (n / 1000).toLocaleString('es-AR', { maximumFractionDigits: 1 }) + ' km';
    return Math.round(n).toLocaleString('es-AR') + ' m';
  }

  // "✓ Está bien así": marca la DIRECCIÓN como revisada-válida (por address_key). Sale del
  // detector y no se re-lista salvo que una entrega futura quede AÚN más lejos. Alimenta a Vespa
  // como señal "distancia con explicación sana" (RPC review_pin_ok → mig 100).
  async function _markPinOk(r, btn) {
    const dist = Math.round(Number(r.peor_dist_m) || Number(r.last_dist_m) || 0);
    const ok = window.confirm(
      `¿Confirmás que "${r.direccion}" está bien así?\n\n` +
      `El pin queda como está y la dirección sale del detector. No se vuelve a listar ` +
      `salvo que una entrega futura quede todavía más lejos (>${_humanDist(dist + 300)}).`
    );
    if (!ok) return;
    if (btn) { btn.disabled = true; btn.textContent = '…'; }
    try {
      const { error } = await _db.rpc('review_pin_ok', {
        p_business_id: r.business_id || null,
        p_address_key: r.address_key,
        p_dist_m: dist,
        p_last_order_id: r.last_order_id || null
      });
      if (error) throw error;
      _showToast('✓ Dirección marcada como correcta');
      _loadPinesSospechosos();
    } catch (e) {
      console.error('[pin-ok]', e);
      _showToast('No se pudo guardar — reintentá');
      if (btn) { btn.disabled = false; btn.textContent = '✓ Está bien así'; }
    }
  }

  function _openPinFix(r) {
    // orderLike con lo que _savePinCorrection/_attachPinDrag necesitan (id, número, dirección, driver)
    const orderLike = {
      id: r.last_order_id,
      order_number: r.last_order_number,
      delivery_address: r.direccion,
      driver_id: r.last_driver_id
    };
    const pin = [parseFloat(r.pin_lat), parseFloat(r.pin_lng)];
    const stop = [parseFloat(r.stop_lat), parseFloat(r.stop_lng)];
    if (!isFinite(pin[0]) || !isFinite(stop[0])) { _showToast('Fila sin coordenadas — recargá la lista'); return; }

    _switchTab('fleet');
    _clearPinFixLayer();

    const onFixed = () => { _clearPinFixLayer(); _loadPinesSospechosos(); };

    // Línea punteada pin actual → parada real (contexto visual de cuánto está corrido)
    const line = L.polyline([pin, stop], { color: '#f59e0b', weight: 2, opacity: 0.7, dashArray: '6,6' }).addTo(_map);
    _pinFixLayer.push(line);

    // Pin ACTUAL (rojo, draggable → mismo flujo v99: confirm + RPC + edge set_manual)
    const redIcon = L.divIcon({
      className: '',
      html: '<div style="display:flex;flex-direction:column;align-items:center"><div style="background:#ef4444;color:white;width:30px;height:30px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:15px;border:2px solid white;box-shadow:0 0 14px #ef444480,0 2px 6px rgba(0,0,0,0.4)">📍</div><div style="width:0;height:0;border-left:6px solid transparent;border-right:6px solid transparent;border-top:8px solid #ef4444;margin-top:-2px"></div></div>',
      iconSize: [30, 40], iconAnchor: [15, 40]
    });
    const red = L.marker(pin, { icon: redIcon, draggable: true, zIndexOffset: 2000 })
      .bindPopup(`<b style="color:#ef4444">Pin actual</b> de #${orderLike.order_number}<br>${_esc(r.direccion)}<br><span style="opacity:0.7">Arrastralo al lugar correcto, o tocá el punto verde.</span>`)
      .addTo(_map);
    _attachPinDrag(red, orderLike, onFixed);
    _pinFixLayer.push(red);

    // Parada REAL del cadete (verde, sugerencia con botón "usar esta posición")
    const greenIcon = L.divIcon({
      className: '',
      html: '<div style="background:#22c55e;color:white;width:30px;height:30px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:15px;border:2px solid white;box-shadow:0 0 14px #22c55e80,0 2px 6px rgba(0,0,0,0.4)">🛵</div>',
      iconSize: [30, 30], iconAnchor: [15, 15]
    });
    const green = L.marker(stop, { icon: greenIcon, zIndexOffset: 1900 })
      .bindPopup(`<b style="color:#22c55e">Parada real del cadete</b> (a ${Number(r.last_dist_m).toLocaleString('es-AR')} m del pin)<br>
        <button id="pinfix-use" style="margin-top:6px;background:#22c55e;color:white;border:none;border-radius:6px;padding:5px 10px;font-weight:600;cursor:pointer">✅ Usar esta posición</button>
        <button id="pinfix-cancel" style="margin-top:6px;margin-left:4px;background:transparent;color:#94a3b8;border:1px solid #334155;border-radius:6px;padding:5px 10px;cursor:pointer">Cancelar</button>`)
      .addTo(_map);
    green.on('popupopen', () => {
      const useBtn = document.getElementById('pinfix-use');
      const cancelBtn = document.getElementById('pinfix-cancel');
      if (useBtn) useBtn.onclick = async () => {
        green.closePopup();
        const ok = window.confirm(`¿Corregir el pin de #${orderLike.order_number} a la parada real del cadete (${Number(r.last_dist_m).toLocaleString('es-AR')} m)?`);
        if (!ok) return;
        const saved = await _savePinCorrection(orderLike, stop[0], stop[1]);
        if (saved) onFixed();
      };
      if (cancelBtn) cancelBtn.onclick = () => { green.closePopup(); _clearPinFixLayer(); };
    });
    _pinFixLayer.push(green);

    try { _map.fitBounds(L.latLngBounds([pin, stop]), { padding: [60, 60], maxZoom: 17 }); } catch(_){}
    setTimeout(() => { try { green.openPopup(); } catch(_){} }, 400);
  }

  // Trae TODAS las filas paginando de a 1000 (PostgREST topa cada request en
  // 1000; un .limit(N>1000) NO lo evita). buildQuery() devuelve una query NUEVA
  // por llamada (filtros + .order() para paginación estable); se le encadena
  // .range(). Acumula hasta agotar el rango o llegar a maxRows (tope seguridad).
  async function _fetchAllPaged(buildQuery, maxRows = 50000) {
    const PAGE = 1000;
    let all = [];
    for (let offset = 0; offset < maxRows; offset += PAGE) {
      const { data, error } = await buildQuery().range(offset, offset + PAGE - 1);
      if (error) throw error;
      if (!data || data.length === 0) break;
      all = all.concat(data);
      if (data.length < PAGE) break; // última hoja
    }
    return all;
  }

  async function _updateFleet() {
    if (!_map || _currentTab !== 'fleet') return;

    const todayIso = _startOfOperationalDayART(); // día operativo ART (6 AM), no medianoche
    const [cadeteRes, activeRes, deliveredRes, cacheRes, zonesRes] = await Promise.all([
      _db.from('staff')
        .select('id, name, driver_status, last_location_lat, last_location_lng, last_location_at')
        .in('role', ['cadete', 'Cadete']).eq('is_active', true).eq('business_id', _bizId),
      _db.from('orders')
        .select('id, order_number, delivery_address, delivery_lat, delivery_lng, customer_notes, items, total, payment_method, driver_id, assigned_to, created_at, status, delivery_order')
        .eq('delivery_type', 'delivery').neq('status', 'cancelled').eq('business_id', _bizId)
        .is('delivered_at', null)
        .gte('created_at', todayIso)
        .order('created_at', { ascending: true }),
      _db.from('orders')
        .select('id, order_number, delivery_address, delivery_lat, delivery_lng, customer_notes, items, total, payment_method, driver_id, assigned_to, delivered_at, delivery_zone_id')
        .eq('delivery_type', 'delivery').neq('status', 'cancelled').eq('business_id', _bizId)
        .not('delivered_at', 'is', null)
        .gte('created_at', todayIso)
        .order('delivered_at', { ascending: true }),
      _fetchAllPaged(() => _db.from('geocode_cache').select('address_key, lat, lng').eq('found', true).order('address_key', { ascending: true })).then(data => ({ data })),
      _db.from('delivery_zones').select('id, name, surcharge, color, polygon').eq('is_active', true).eq('business_id', _bizId)
    ]);

    const cadetes = cadeteRes.data || [];
    const activeOrders = activeRes.data || [];
    const deliveredOrders = deliveredRes.data || [];
    const zones = zonesRes.data || [];
    const geoCache = {};
    (cacheRes.data || []).forEach(c => { geoCache[_normalizeKey(c.address_key)] = c; });
    const zoneMap = {};
    zones.forEach(z => { zoneMap[z.id] = z; });

    cadetes.forEach(c => _getCadeteColor(c.id));

    // Helper: resolve order coords from delivery_lat/lng or geocode cache
    function _resolveCoords(o) {
      let lat = o.delivery_lat ? parseFloat(o.delivery_lat) : null;
      let lng = o.delivery_lng ? parseFloat(o.delivery_lng) : null;
      if (!lat && o.delivery_address) {
        const cached = geoCache[_normalizeKey(o.delivery_address)];
        if (cached) { lat = parseFloat(cached.lat); lng = parseFloat(cached.lng); }
      }
      return (lat && lng) ? { lat, lng } : null;
    }

    // Geocoding on-demand: orders sin coords -> buscar con Nominatim + persistir.
    // Limitado a 3 por tick para no saturar. Se reintenta en siguientes ticks.
    const needGc = [...activeOrders, ...deliveredOrders].filter(o =>
      !_resolveCoords(o) && o.delivery_address && !_geocodeAttempted.has(o.id)
    ).slice(0, 3);
    needGc.forEach(o => _geocodeAttempted.add(o.id));
    if (needGc.length && window.geocodeAddress) {
      (async () => {
        for (const o of needGc) {
          try {
            const c = await window.geocodeAddress(o.delivery_address);
            if (c && c.lat && c.lng) {
              await _db.from('orders').update({ delivery_lat: c.lat, delivery_lng: c.lng }).eq('id', o.id);
            }
          } catch(_){}
        }
      })();
    }

    // ── Cadete position markers ──
    const seen = new Set();
    cadetes.forEach(c => {
      seen.add(c.id);
      if (!c.last_location_lat || !c.last_location_lng) return;
      // C4 (2026-06-03): con un cadete seleccionado, los demás NO se ocultan — se
      // atenúan (opacity baja) para no perder el contexto del mapa.
      const _dim = !!(_selectedCadeteId && c.id !== _selectedCadeteId);
      // Trazado A DEMANDA v2 (Nico 8-ago): seleccionar un cadete YA NO dibuja el
      // recorrido (ensuciaba el mapa). Solo se dibuja con el botón 🧭 Recorrido del
      // panel de detalle (_trailOn), y siempre solo para el cadete seleccionado.
      const _showTrail = (c.id === _selectedCadeteId) && _trailOn;
      if (!_showTrail && _breadcrumbLayers[c.id]) { try { _map.removeLayer(_breadcrumbLayers[c.id]); } catch(_){} delete _breadcrumbLayers[c.id]; _setSnapFallbackBadge(false); }
      const color = _getCadeteColor(c.id);
      const secAgo = c.last_location_at ? Math.floor((Date.now() - new Date(c.last_location_at).getTime()) / 1000) : 99999;
      const isLive = secAgo < 120; // signal within 2 min
      const isRecent = secAgo < 600; // within 10 min
      const signalColor = isLive ? '#22c55e' : isRecent ? '#f59e0b' : '#ef4444';
      const signalLabel = isLive ? 'EN VIVO' : isRecent ? _timeAgo(c.last_location_at) : 'SIN SEÑAL';
      const doPulse = isLive && (c.driver_status === 'online' || c.driver_status === 'busy');
      const pulseRing = doPulse
        ? `<div style="position:absolute;inset:-8px;border-radius:50%;border:3px solid ${color};opacity:0;animation:encPulse 2s infinite"></div>`
        : '';
      const signalDot = `<div style="position:absolute;top:-2px;right:-2px;background:${signalColor};width:12px;height:12px;border-radius:50%;border:2px solid #0a0a0f;z-index:3"></div>`;
      const initial = (c.name || '?').charAt(0);
      // Capa 4 — beak direccional. El disco + letra NO rotan (identidad siempre legible);
      // el beak (triángulo) rota al rumbo, derivado del desplazamiento entre samples (sin
      // migración). Solo se muestra si el cadete está EN VIVO y moviéndose (histéresis en
      // _headingState evita parpadeo en semáforos/jitter del GPS parado).
      const hs = _headingState(c.id, c.last_location_lat, c.last_location_lng);
      const showBeak = hs.moving && isLive;
      const beak = showBeak
        ? `<div class="enc-rot" style="position:absolute;inset:0;transform:rotate(${Math.round(hs.heading)}deg);transition:transform 0.6s linear;z-index:1">
             <div style="position:absolute;top:-3px;left:50%;margin-left:-7px;width:0;height:0;border-left:7px solid transparent;border-right:7px solid transparent;border-bottom:11px solid ${color};filter:drop-shadow(0 0 3px rgba(0,0,0,0.6))"></div>
           </div>`
        : '';
      const icon = L.divIcon({
        className: 'enc-cadete-marker',
        html: `<div style="position:relative;width:44px;height:44px">
          ${pulseRing}
          ${beak}
          <div style="position:absolute;inset:5px;background:${color};border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:16px;font-weight:bold;color:white;border:2.5px solid white;filter:drop-shadow(0 0 7px ${color}) drop-shadow(0 2px 5px rgba(0,0,0,0.55));z-index:2;opacity:${isRecent ? 1 : 0.5}">${initial}</div>
          ${signalDot}
        </div>`,
        iconSize: [44, 44], iconAnchor: [22, 22]
      });
      const ago = c.last_location_at ? _timeAgo(c.last_location_at) : 'sin datos';
      const popupHtml = `<b style="color:${color}">${_esc(c.name)}</b><br>${c.driver_status}<br><span style="color:${signalColor};font-weight:bold">${signalLabel}</span> &middot; ${ago}`;
      // Capa 4: rebuildeamos el icono (setIcon) solo cuando cambia la estructura visual
      // (firma). Así la rotación del beak se actualiza in-place y anima con su transition
      // 0.6s en vez de "saltar" en cada refresh de 8s. También evita rebuilds inútiles.
      const sig = `${color}|${isLive}|${isRecent}|${doPulse}|${initial}|${signalColor}|${showBeak}`;
      if (_fleetMarkers[c.id]) {
        _fleetMarkers[c.id].setLatLng([c.last_location_lat, c.last_location_lng]);
        if (_markerSig[c.id] !== sig) { _fleetMarkers[c.id].setIcon(icon); _markerSig[c.id] = sig; }
        _fleetMarkers[c.id].setPopupContent(popupHtml);
      } else {
        _fleetMarkers[c.id] = L.marker([c.last_location_lat, c.last_location_lng], { icon, zIndexOffset: _dim ? 200 : 1000 })
          .bindPopup(popupHtml).addTo(_map);
        _markerSig[c.id] = sig;
      }
      _fleetMarkers[c.id].setOpacity(_dim ? 0.4 : 1); // C4: atenuar cadetes no seleccionados
      // Capa 4: actualizar la rotación del beak in-place (anima vía transition de .enc-rot)
      if (showBeak) {
        const _el = _fleetMarkers[c.id].getElement();
        const _rot = _el && _el.querySelector('.enc-rot');
        if (_rot) _rot.style.transform = `rotate(${Math.round(hs.heading)}deg)`;
      }
      // Trazado a demanda: dibujar el recorrido de HOY SOLO del cadete seleccionado.
      if (isRecent && _showTrail) _updateBreadcrumb(c, color);
    });
    for (const id of Object.keys(_fleetMarkers)) {
      if (!seen.has(id)) { _map.removeLayer(_fleetMarkers[id]); delete _fleetMarkers[id]; }
    }

    // ── Destination markers ──
    _clearDestMarkers();

    // Active orders: numbered pins with cadete color + route lines
    const activeByCadete = {};
    activeOrders.forEach(o => {
      const cId = _ownerIdOf(o, cadetes);
      if (!cId) return;
      if (!activeByCadete[cId]) activeByCadete[cId] = [];
      activeByCadete[cId].push(o);
    });

    for (const [cId, orders] of Object.entries(activeByCadete)) {
      const color = _getCadeteColor(cId);
      const _dimC = !!(_selectedCadeteId && cId !== _selectedCadeteId); // C4: atenuar
      const cadete = cadetes.find(c => c.id === cId);
      const initial = (cadete?.name || '?').charAt(0);

      // 2026-06-11 FIX: numerar pines + dibujar la ruta por delivery_order (el orden que
      // el operador FIJÓ en Caja), NO por created_at/numero de pedido. activeOrders venía
      // ordenado por created_at → el mapa rotulaba #1/#2/#3 al reves del orden real y la
      // linea de ruta cruzaba. Mismo desempate que _updateProjectedRoute (NULLS → created_at).
      const orderedStops = [...orders].sort((a, b) => {
        const ao = a.delivery_order, bo = b.delivery_order;
        if (ao != null && bo != null) return ao - bo;
        if (ao != null) return -1;
        if (bo != null) return 1;
        return new Date(a.created_at) - new Date(b.created_at);
      });

      orderedStops.forEach((o, idx) => {
        const coords = _resolveCoords(o);
        if (!coords) return;
        // El badge usa delivery_order real (coincide con la lista); fallback a posicion.
        const num = (typeof o.delivery_order === 'number' && o.delivery_order > 0) ? o.delivery_order : idx + 1;
        const custName = _parseCustomerName(o);
        const icon = L.divIcon({
          className: '',
          html: `<div style="display:flex;flex-direction:column;align-items:center">
            <div style="background:${color};color:white;width:30px;height:30px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:14px;font-weight:bold;border:2px solid white;box-shadow:0 0 14px ${color}80,0 2px 6px rgba(0,0,0,0.4)">${num}</div>
            <div style="width:0;height:0;border-left:6px solid transparent;border-right:6px solid transparent;border-top:8px solid ${color};margin-top:-2px"></div>
          </div>`,
          iconSize: [30, 40], iconAnchor: [15, 40]
        });
        const itemsHtml = _formatItems(o.items);
        const popup = `<b style="color:${color}">#${o.order_number}</b> &middot; ${_esc(custName)}<br>
          ${_esc(o.delivery_address || '')}<br>
          ${itemsHtml ? `<div style="margin-top:4px;font-size:11px;max-width:240px">${itemsHtml}</div>` : ''}
          <span style="opacity:0.6">${_esc(initial)} &mdash; entrega ${num}</span>`;
        const m = L.marker([coords.lat, coords.lng], { icon, draggable: true })
          .bindPopup(popup)
          .addTo(_map);
        _attachPinDrag(m, o); // pin manual: arrastrar destino → corrige coords (solo este marker, no el de cadete)
        if (_dimC) m.setOpacity(0.3); // C4: pedidos de cadetes no seleccionados, tenues
        _fleetDestMarkers.push(m);
        _orderMarkers[o.id] = m;
        if (_focusedOrderId === o.id) { try { m.getElement()?.classList.add('enc-order-focused'); } catch(_){} }

        // 11-ago: el conector recto cadete→parada MURIÓ — Capa 5 pinta la ruta real por
        // calles para TODOS los cadetes en recorrido (la recta solo sobrevive como fallback
        // gris de emergencia dentro de _updateProjectedRoute cuando Google no responde).
      });
    }

    // ── Capa 5: ruta proyectada del cadete seleccionado (street-following, multi-stop) ──
    _updateProjectedRoute(cadetes, activeOrders, _resolveCoords);

    // Delivered orders: checkmark pins, faded color, zone + $ info
    const deliveredByCadete = {};
    deliveredOrders.forEach(o => {
      const cId = _ownerIdOf(o, cadetes);
      if (!cId) return;
      if (!deliveredByCadete[cId]) deliveredByCadete[cId] = [];
      deliveredByCadete[cId].push(o);
    });

    for (const [cId, orders] of Object.entries(deliveredByCadete)) {
      const color = _getCadeteColor(cId);
      const _dimC = !!(_selectedCadeteId && cId !== _selectedCadeteId); // C4: atenuar
      const cadete = cadetes.find(c => c.id === cId);
      const cName = cadete?.name || '?';
      let runningTotal = 0;
      let runningPay = 0;

      orders.forEach((o, idx) => {
        const coords = _resolveCoords(o);
        if (!coords) return;
        const zone = o.delivery_zone_id ? zoneMap[o.delivery_zone_id] : null;
        const zoneColor = zone ? zone.color : '#64748b';
        const zoneName = zone ? zone.name : 'Sin zona';
        const surcharge = zone ? zone.surcharge : 0;
        const total = Number(o.total) || 0;
        runningTotal += total;
        runningPay += (Z2_DEFAULTS.base || 4000) + surcharge; // base del tenant (DB) + zone bonus (per-cadete trip_fee se aplica en _openCadeteDetail)

        const icon = L.divIcon({
          className: '',
          html: `<div style="display:flex;flex-direction:column;align-items:center;opacity:0.7">
            <div style="background:${zoneColor};color:white;width:24px;height:24px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:bold;border:2px solid ${color};box-shadow:0 0 8px ${zoneColor}60">✓</div>
            <div style="font-size:9px;font-weight:700;color:${color};text-shadow:0 1px 3px rgba(0,0,0,0.9);white-space:nowrap;margin-top:1px">$${(total/1000).toFixed(0)}k</div>
          </div>`,
          iconSize: [30, 32], iconAnchor: [15, 16]
        });

        const time = o.delivered_at ? new Date(o.delivered_at).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }) : '';
        const custName = _parseCustomerName(o);
        const itemsHtml = _formatItems(o.items);
        const popup = `<b style="color:${color}">#${o.order_number}</b> &middot; ${_esc(custName)}<br>
          ${_esc(o.delivery_address || '')}<br>
          <span style="color:${zoneColor};font-weight:bold">${_esc(zoneName)}</span>${surcharge ? ` (+$${surcharge.toLocaleString('es-AR')})` : ''}<br>
          Total: <b>$${total.toLocaleString('es-AR')}</b> &middot; ${time}<br>
          ${itemsHtml ? `<div style="margin-top:4px;font-size:11px;max-width:240px">${itemsHtml}</div>` : ''}
          <span style="opacity:0.6">${_esc(cName)} &mdash; entrega ${idx+1}/${orders.length}</span>`;
        const m = L.marker([coords.lat, coords.lng], { icon, draggable: true })
          .bindPopup(popup).addTo(_map);
        _attachPinDrag(m, o); // pin manual: arrastrar destino entregado → corrige coords (zona se congela si liquidado)
        if (_dimC) m.setOpacity(0.25); // C4: entregas de cadetes no seleccionados, tenues
        _fleetDestMarkers.push(m);
        _orderMarkers[o.id] = m;
        if (_focusedOrderId === o.id) { try { m.getElement()?.classList.add('enc-order-focused'); } catch(_){} }
      });

      // Summary tooltip on cadete marker
      if (_fleetMarkers[cId] && orders.length) {
        const existing = _fleetMarkers[cId].getPopup()?.getContent() || '';
        _fleetMarkers[cId].setPopupContent(
          existing + `<br><hr style="border-color:rgba(255,255,255,0.1);margin:4px 0">` +
          `<b>${orders.length} entregados</b> &middot; Cobr\u00f3 $${runningTotal.toLocaleString('es-AR')}<br>` +
          `Pago cadete: <b>$${runningPay.toLocaleString('es-AR')}</b>`
        );
      }
    }
  }

  // Downsample uniforme a <=max puntos preservando el primero y el último (arranque del
  // día y posición actual). No es un dibujante nuevo: solo achica el set del día entero
  // para el mismo trazador de siempre + respetar el cap de snap-to-road (100 puntos).
  function _downsampleTrail(arr, max) {
    if (!arr || arr.length <= max) return arr || [];
    const step = (arr.length - 1) / (max - 1);
    const out = [];
    for (let i = 0; i < max; i++) out.push(arr[Math.round(i * step)]);
    return out;
  }

  // FIX 5 (7-ago, regla fail-loud): cuando el breadcrumb queda en puntos crudos
  // (snap-to-road caído O degradado a source:'fallback' — caso impago GCP ago-2026,
  // que pintaba líneas rectas EN SILENCIO), se muestra un badge chico sobre el mapa.
  function _setSnapFallbackBadge(on) {
    try {
      const cont = _map && _map.getContainer ? _map.getContainer() : null;
      if (!cont) return;
      let b = cont.querySelector('#snap-fallback-badge');
      if (on) {
        if (!b) {
          b = document.createElement('div');
          b.id = 'snap-fallback-badge';
          b.textContent = '⚠ Trazado aproximado — sin ajuste a calles';
          b.style.cssText = 'position:absolute;bottom:14px;left:10px;z-index:800;background:rgba(120,53,15,.92);color:#fcd34d;font-size:11px;font-weight:600;padding:4px 10px;border-radius:9999px;border:1px solid rgba(245,158,11,.5);pointer-events:none;';
          cont.appendChild(b);
        }
      } else if (b) {
        b.remove();
      }
    } catch (_) {}
  }

  // ─── Sprint 5: breadcrumb del recorrido del cadete con snap-to-road ──
  // Trazado A DEMANDA (Nico 24-jul): solo se llama para el cadete seleccionado, y muestra
  // el recorrido DE HOY (día operativo 6 AM ART), no los últimos 30 min. El histórico de
  // otros días/turnos es otra cosa (replay GPS, docs/GPS-REPLAY-SPEC.md) — acá no.
  // 2c (6-oct, rama feat/despacho-excepciones-y-trazado) — FIN DEL TOPE DE 1000: antes se leía
  // `created_at ASC LIMIT 1000` y con ~1.600-2.200 fixes por cadete y día (Fernando 3-oct: 1.589,
  // cortaba 19:55 ART; 4-oct: 1.876, cortaba 21:31) la cola del turno noche quedaba afuera y la clave
  // del cache del snap se congelaba en el fix #1000. Ahora: páginas de 1000 (tope max-rows de
  // PostgREST) por keyset sobre created_at hasta agotar + cache INCREMENTAL por cadete (cada tick del
  // fleet pide solo los puntos nuevos, no el día entero). Tope duro 20 páginas con aviso ruidoso.
  const _TRAIL_PAGE = 1000, _TRAIL_MAX_PAGES = 20;
  const _trailRaw = new Map(); // cadeteId → { since, rows, lastTs }
  function _loadTrailRows(cadeteId) {
    // un solo fetch en vuelo por cadete: dos ticks solapados pedirían el mismo tramo y lo duplicarían
    const since = _startOfOperationalDayART();
    let c = _trailRaw.get(cadeteId);
    if (!c || c.since !== since) { c = { since, rows: [], lastTs: null, inflight: null }; _trailRaw.set(cadeteId, c); }
    if (!c.inflight) c.inflight = _fetchTrailPages(c, cadeteId).finally(() => { c.inflight = null; });
    return c.inflight;
  }
  async function _fetchTrailPages(c, cadeteId) {
    const since = c.since;
    for (let page = 0; page < _TRAIL_MAX_PAGES; page++) {
      let q = _db.from('delivery_locations').select('latitude, longitude, created_at').eq('driver_id', cadeteId);
      q = c.lastTs ? q.gt('created_at', c.lastTs) : q.gte('created_at', since);
      const { data, error } = await q.order('created_at', { ascending: true }).limit(_TRAIL_PAGE);
      if (error) throw error;
      const rows = data || [];
      if (rows.length) { c.rows = c.rows.concat(rows); c.lastTs = rows[rows.length - 1].created_at; }
      if (rows.length < _TRAIL_PAGE) return c.rows;
    }
    console.warn(`[breadcrumb] tope de ${_TRAIL_MAX_PAGES} páginas para ${cadeteId} — se dibuja hasta ${c.lastTs}`);
    return c.rows;
  }

  async function _updateBreadcrumb(cadete, color) {
    if (_currentTab !== 'fleet') return;
    try {
      const locsRaw = await _loadTrailRows(cadete.id);
      const locs = _downsampleTrail(locsRaw, 100);

      if (!locs || locs.length < 2) {
        if (_breadcrumbLayers[cadete.id]) {
          try { _map.removeLayer(_breadcrumbLayers[cadete.id]); } catch(_){}
          delete _breadcrumbLayers[cadete.id];
        }
        _setSnapFallbackBadge(false);
        return;
      }

      // Cache: si el último timestamp no cambió, reusar snap previo (no llamar Roads API)
      // FIX 5: la entry del cache ahora es { pts, approx } — approx=true cuando quedó
      // en puntos crudos (invoke falló, respuesta malformada, o la edge degradó a
      // source:'fallback'). El badge se gobierna con ese flag.
      const lastTs = locs[locs.length - 1].created_at;
      const cacheKey = `${cadete.id}|${lastTs}|${locs.length}`;
      let snapEntry = _snapCache.get(cacheKey);

      if (!snapEntry || !Array.isArray(snapEntry.pts)) {
        const points = locs
          .map(l => [Number(l.latitude), Number(l.longitude)])
          .filter(p => !Number.isNaN(p[0]) && !Number.isNaN(p[1]));
        if (points.length < 2) return;
        let snappedPts, approx;
        try {
          const { data: snapResp } = await _db.functions.invoke('snap-to-road', { body: { points } });
          const ok = snapResp && Array.isArray(snapResp.snapped) && snapResp.snapped.length === points.length;
          snappedPts = ok ? snapResp.snapped : points;
          approx = !ok || snapResp.source === 'fallback';
        } catch (e) {
          snappedPts = points;
          approx = true;
        }
        snapEntry = { pts: snappedPts, approx };
        _snapCache.set(cacheKey, snapEntry);
        // Limpiar cache vieja (mantener máx 20 entries)
        if (_snapCache.size > 20) {
          const firstKey = _snapCache.keys().next().value;
          _snapCache.delete(firstKey);
        }
      }
      const snappedPoints = snapEntry.pts;
      _setSnapFallbackBadge(snapEntry.approx === true);

      // Reemplazar rastro previo
      if (_breadcrumbLayers[cadete.id]) {
        try { _map.removeLayer(_breadcrumbLayers[cadete.id]); } catch(_){}
      }
      // Rastro con estela que se desvanece (cola de cometa): cada tramo se dibuja por separado
      // con opacidad/grosor crecientes hacia el punto MÁS NUEVO. snappedPoints viene ordenado
      // viejo→nuevo (query created_at ASC), así que el último tramo es el más reciente. El tramo
      // viejo queda tenue y fino; el reciente, nítido. n puntos → n-1 tramos (máx 29, liviano).
      const _trail = L.layerGroup();
      const _n = snappedPoints.length;
      for (let i = 0; i < _n - 1; i++) {
        const t = _n > 2 ? (i + 1) / (_n - 1) : 1; // 0 (viejo) → 1 (nuevo)
        L.polyline([snappedPoints[i], snappedPoints[i + 1]], {
          color,
          weight: 1.5 + 1.8 * t,        // 1.5 (fino, viejo) → 3.3 (nuevo) — más afinado que el 4 previo
          opacity: 0.3 + 0.45 * t,      // 0.3 (día temprano, VISIBLE) → 0.75 (ahora) — el día entero se lee
          lineCap: 'round', lineJoin: 'round', smoothFactor: 1.5
        }).addTo(_trail);
      }
      _trail.addTo(_map);
      _breadcrumbLayers[cadete.id] = _trail;
    } catch (e) {
      console.warn('[breadcrumb]', e?.message);
    }
  }

  // ─── Capa 5: ruta proyectada del cadete seleccionado ──────
  // Decoder estándar del encoded polyline de Google → [[lat,lng],...]
  function _decodePolyline(str) {
    let index = 0, lat = 0, lng = 0;
    const coords = [];
    while (index < str.length) {
      let b, shift = 0, result = 0;
      do { b = str.charCodeAt(index++) - 63; result |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
      lat += (result & 1) ? ~(result >> 1) : (result >> 1);
      shift = 0; result = 0;
      do { b = str.charCodeAt(index++) - 63; result |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
      lng += (result & 1) ? ~(result >> 1) : (result >> 1);
      coords.push([lat / 1e5, lng / 1e5]);
    }
    return coords;
  }

  // Dibuja/actualiza la ruta proyectada multi-stop de TODOS los cadetes con pedidos en
  // 'delivering' (11-ago: antes solo el seleccionado), ordenados por delivery_order
  // (NULLS last → created_at). optimize=false → respeta el orden manual del encargado
  // (consistente con C3). El cache en memoria evita recomputar por cadete: solo recalcula
  // si pasaron >60s, se movió >120m, o cambió su set de pedidos. Con un cadete
  // seleccionado, las rutas ajenas se atenúan (espejo del _dimC de los markers).
  // resolveCoords se inyecta (es closure de _updateFleet).
  async function _updateProjectedRoute(cadetes, activeOrders, resolveCoords) {
    const removeRoute = (cId) => {
      if (_routeLayers[cId]) { try { _map.removeLayer(_routeLayers[cId]); } catch(_){} delete _routeLayers[cId]; }
    };

    // Paradas en curso agrupadas por cadete
    const stopsByCadete = {};
    activeOrders.forEach(o => {
      if (o.status !== 'delivering') return;
      const cId = _ownerIdOf(o, cadetes);
      if (!cId) return;
      const coords = resolveCoords(o);
      if (!coords) return;
      (stopsByCadete[cId] = stopsByCadete[cId] || []).push({ o, coords });
    });
    Object.values(stopsByCadete).forEach(stops => stops.sort((a, b) => {
      const ao = a.o.delivery_order, bo = b.o.delivery_order;
      if (ao != null && bo != null) return ao - bo;
      if (ao != null) return -1;
      if (bo != null) return 1;
      return new Date(a.o.created_at) - new Date(b.o.created_at);
    }));

    // Rutas huérfanas (cadete sin paradas en curso o sin posición) → fuera del mapa
    Object.keys(_routeLayers).forEach(cId => {
      const cadete = cadetes.find(c => c.id === cId);
      if (!stopsByCadete[cId] || !cadete?.last_location_lat) removeRoute(cId);
    });

    await Promise.all(Object.entries(stopsByCadete).map(async ([cId, stops]) => {
      const cadete = cadetes.find(c => c.id === cId);
      if (!cadete || !cadete.last_location_lat || !cadete.last_location_lng) return;
      const dim = !!(_selectedCadeteId && cId !== _selectedCadeteId); // espejo C4
      const styleOf = (fallback) => ({
        color: fallback ? '#9ca3af' : _getCadeteColor(cId), // gris = recta de emergencia
        weight: fallback ? 2.5 : (dim ? 3 : 4),
        opacity: dim ? 0.2 : (fallback ? 0.55 : 0.6),
        dashArray: fallback ? '3,9' : '10,10', // punteado finito y espaciado avisa "ruta aproximada"
        smoothFactor: 1.3
      });

      const fromLat = Number(cadete.last_location_lat), fromLng = Number(cadete.last_location_lng);
      const orderKey = stops.map(s => s.o.id).join(',');
      const now = Date.now();
      const cached = _routeCache.get(cId);
      const fresh = cached
        && cached.orderKey === orderKey
        && (now - cached.computedAt) <= ROUTE_TTL_MS
        && _haversineMeters(fromLat, fromLng, cached.fromLat, cached.fromLng) <= ROUTE_MOVE_M;
      if (fresh && _routeLayers[cId]) {
        // Ruta vigente: solo refrescar estilo (la selección/atenuado pudo cambiar)
        try { _routeLayers[cId].setStyle(styleOf(cached.fallback)); } catch (_) {}
        return;
      }
      if (_routeInFlight[cId]) return; // cómputo ya en vuelo para este cadete
      _routeInFlight[cId] = true;
      try {
        let coords = null;
        let usedFallback = false;
        try {
          const { data, error } = await _db.functions.invoke('routes-eta', {
            body: { origin: [fromLat, fromLng], destinations: stops.map(s => [s.coords.lat, s.coords.lng]), optimize: false }
          });
          if (error) throw error;
          if (data && data.polyline) coords = _decodePolyline(data.polyline);
        } catch (e) {
          console.warn('[capa5 route]', cadete.name, e?.message);
        }
        // Fallback (sin Google / sin polyline): línea recta origin → paradas en orden. Se
        // marca VISUALMENTE distinta (gris, más fina, punteado espaciado) + tooltip, para que
        // el encargado sepa que NO es la ruta real por calles (Google no respondió).
        if (!coords || coords.length < 2) {
          coords = [[fromLat, fromLng], ...stops.map(s => [s.coords.lat, s.coords.lng])];
          usedFallback = true;
        }
        _routeCache.set(cId, { orderKey, computedAt: now, fromLat, fromLng, fallback: usedFallback });
        removeRoute(cId);
        _routeLayers[cId] = L.polyline(coords, styleOf(usedFallback)).addTo(_map);
        if (usedFallback) {
          _routeLayers[cId].bindTooltip('⚠️ Ruta aproximada (línea recta) — Google no respondió', {
            sticky: true, direction: 'top', opacity: 0.9
          });
        }
      } finally {
        _routeInFlight[cId] = false;
      }
    }));
  }

  // ─── Heatmap tab (deprecated — reemplazado por Intel) ──────
  let _geocodingInProgress = false;

  async function _loadHeatmapData(period) {
    document.getElementById('enc-heatmap-status').textContent = 'Cargando...';

    // 1) Pedidos con filtro de período (paginado — 'all' puede pasar 1000)
    const orders = await _fetchAllPaged(() => {
      let query = _db.from('orders')
        .select('delivery_address, delivery_lat, delivery_lng, total, created_at')
        .eq('delivery_type', 'delivery').not('delivery_address', 'is', null)
        .eq('business_id', _bizId)
        .order('created_at', { ascending: false }).order('id', { ascending: true });
      const now = new Date();
      if (period === 'week') { const s = new Date(now); s.setDate(s.getDate()-7); query = query.gte('created_at', s.toISOString()); }
      else if (period === 'month') { const s = new Date(now); s.setMonth(s.getMonth()-1); query = query.gte('created_at', s.toISOString()); }
      else if (period === '6months') { const s = new Date(now); s.setMonth(s.getMonth()-6); query = query.gte('created_at', s.toISOString()); }
      else if (period === 'year') { const s = new Date(now); s.setFullYear(s.getFullYear()-1); query = query.gte('created_at', s.toISOString()); }
      // 'all' → sin filtro
      return query;
    });

    // 2) Traer todo el geocode_cache (paginado — >1000 puntos geocodeados)
    const allCache = await _fetchAllPaged(() => _db.from('geocode_cache')
      .select('address_key, original_address, lat, lng, found')
      .eq('found', true)
      .order('address_key', { ascending: true }));
    const cacheMap = {};
    (allCache || []).forEach(c => { cacheMap[c.address_key] = c; });

    // 4) Mapear pedidos a coordenadas
    const orderPoints = [];
    (orders || []).forEach(o => {
      let lat = o.delivery_lat, lng = o.delivery_lng;
      if (!lat) {
        const c = cacheMap[_normalizeKey(o.delivery_address)];
        if (c) { lat = parseFloat(c.lat); lng = parseFloat(c.lng); }
      }
      if (lat && lng) orderPoints.push({ lat, lng, addr: o.delivery_address, total: Number(o.total) || 0 });
    });

    // 5) Empezar con TODOS los puntos geocodeados (339+) como base gris
    const byAddr = {};
    (allCache || []).forEach(c => {
      byAddr[c.address_key] = {
        lat: parseFloat(c.lat), lng: parseFloat(c.lng),
        addr: c.original_address || c.address_key,
        count: 0, total: 0, source: 'cache'
      };
    });

    // 6) Sumar pedidos del período encima de los puntos
    orderPoints.forEach(p => {
      const k = _normalizeKey(p.addr);
      if (byAddr[k]) {
        byAddr[k].count++;
        byAddr[k].total += p.total;
        byAddr[k].source = 'order';
      } else {
        byAddr[k] = { lat: p.lat, lng: p.lng, addr: p.addr, count: 1, total: p.total, source: 'order' };
      }
    });

    // 7) Render
    if (_heatLayer) _map.removeLayer(_heatLayer);
    _heatMarkerGroup.clearLayers();

    const heatPoints = Object.values(byAddr).filter(a => a.count > 0)
      .map(a => [a.lat, a.lng, Math.min(a.count * 0.3, 1)]);

    if (heatPoints.length && window.L.heatLayer) {
      _heatLayer = L.heatLayer(heatPoints, {
        radius: 28, blur: 20, maxZoom: 17, max: 1.0,
        gradient: { 0.2:'#1e40af', 0.4:'#3b82f6', 0.6:'#22c55e', 0.8:'#f59e0b', 1.0:'#ef4444' }
      }).addTo(_map);
    }

    // 8) Markers con (cantidad) al lado
    const sorted = Object.values(byAddr).sort((a, b) => b.count - a.count);
    sorted.forEach(a => {
      const hasOrders = a.count > 0;
      const sz = hasOrders ? Math.min(10 + a.count * 2.5, 26) : 6;
      const color = !hasOrders ? '#475569' : a.count >= 5 ? '#ef4444' : a.count >= 3 ? '#f59e0b' : '#3b82f6';
      const label = hasOrders ? `(${a.count})` : '';
      const icon = L.divIcon({
        className: '', iconSize: [sz + (label ? 30 : 0), sz], iconAnchor: [sz/2, sz/2],
        html: `<div style="display:flex;align-items:center;gap:3px">
          <div style="width:${sz}px;height:${sz}px;border-radius:50%;background:${color};opacity:${hasOrders ? 0.85 : 0.35};border:1px solid rgba(255,255,255,${hasOrders ? 0.3 : 0.1})"></div>
          ${label ? `<span style="font-size:10px;font-weight:bold;color:${color};text-shadow:0 1px 3px rgba(0,0,0,0.8)">${label}</span>` : ''}
        </div>`
      });
      const totalFmt = a.total > 0 ? ` · $${a.total.toLocaleString('es-AR')}` : '';
      const popup = hasOrders
        ? `<b>${_esc(a.addr)}</b><br><b>${a.count} pedido${a.count>1?'s':''}</b>${totalFmt}`
        : `<b>${_esc(a.addr)}</b><br><i style="color:#999">Cliente sin pedidos en este período</i>`;
      L.marker([a.lat, a.lng], { icon }).bindPopup(popup).addTo(_heatMarkerGroup);
    });

    const withOrders = sorted.filter(a => a.count > 0).length;
    const totalPoints = sorted.length;
    document.getElementById('enc-heatmap-status').textContent =
      `${(orders||[]).length} pedidos · ${withOrders} con pedidos · ${totalPoints} puntos en mapa`;
  }

  // ─── Background geocoding (procesa direcciones de clientes sin cache)
  async function _startBackgroundGeocoding() {
    if (_geocodingInProgress) return;

    const customers = await _fetchAllPaged(() => _db.from('customers')
      .select('address').not('address', 'is', null).neq('address', '')
      .eq('business_id', _bizId)
      .order('address', { ascending: true }));
    if (!customers?.length) return;

    const uniqueAddrs = [...new Set(customers.map(c => c.address).filter(a => a && a.trim().length > 3))];
    const keys = uniqueAddrs.map(a => ({ addr: a, key: _normalizeKey(a) }));

    // Keys ya cacheadas (paginado; el .in con >1000 keys además reventaría el
    // largo de la URL). Set para saber cuáles faltan geocodear.
    const cachedRows = await _fetchAllPaged(() => _db.from('geocode_cache')
      .select('address_key').order('address_key', { ascending: true }));
    const cachedSet = new Set((cachedRows || []).map(c => c.address_key));
    const toDo = keys.filter(k => !cachedSet.has(k.key));

    if (!toDo.length) return;

    _geocodingInProgress = true;
    const statusEl = document.getElementById('enc-heatmap-status');
    let done = 0;

    for (const item of toDo) {
      if (_currentTab !== 'heatmap') break; // stop if user switched tabs

      done++;
      if (done % 5 === 0 && statusEl) {
        statusEl.textContent = `Geocodeando ${done}/${toDo.length}...`;
      }

      await new Promise(r => setTimeout(r, 1100)); // Nominatim rate limit

      try {
        // Structured query: funciona mucho mejor para calles numeradas de GP
        let cleaned = item.addr.replace(/,\s*General Pico.*/i, '').replace(/,\s*La Pampa.*/i, '');
        cleaned = cleaned.replace(/\s*entre\s+\d+\s*(bis)?\s*y\s*\d+\s*(bis)?/gi, '');
        cleaned = cleaned.replace(/\s*(depto|dpto|dto|piso|casa|pb|pa)\s*.*/gi, '');
        cleaned = cleaned.replace(/\s*n[°º]\s*/gi, ' ').replace(/\s*nro\s*/gi, ' ').replace(/\s+/g, ' ').trim();
        if (/^\d/.test(cleaned) && !/^calle/i.test(cleaned)) cleaned = 'Calle ' + cleaned;
        const res = await fetch(`https://nominatim.openstreetmap.org/search?street=${encodeURIComponent(cleaned)}&city=General+Pico&state=La+Pampa&country=Argentina&format=json&limit=1`);
        if (!res.ok) continue;
        const data = await res.json();

        if (data?.length) {
          const lat = parseFloat(data[0].lat), lng = parseFloat(data[0].lon);
          if (!isNaN(lat) && !isNaN(lng)) {
            await _db.from('geocode_cache').upsert({
              address_key: item.key, original_address: item.addr, lat, lng, found: true
            }, { onConflict: 'address_key' });
            continue;
          }
        }
        await _db.from('geocode_cache').upsert({
          address_key: item.key, original_address: item.addr, lat: null, lng: null, found: false
        }, { onConflict: 'address_key' });
      } catch (_) {}
    }

    _geocodingInProgress = false;
    if (_currentTab === 'intel') _loadIntelData();
  }

  // ═════════════════════════════════════════════════════════════
  // INTEL TAB — Panel BI: dónde piden + cuándo + quién + cuánto
  // ═════════════════════════════════════════════════════════════
  let _intelLastData = { pedidos: [], cache: [] };

  async function _initIntelTab() {
    document.getElementById('enc-intel-filters').classList.remove('hidden');
    document.getElementById('enc-intel-sidebar').classList.remove('hidden');
    _renderBarrios(0.10, true);

    // Filtros
    ['intel-period','intel-day','intel-zone','intel-barrio','intel-cadete','intel-payment','intel-mapmode']
      .forEach(id => { const el = document.getElementById(id); if (el) el.onchange = _loadIntelData; });
    document.getElementById('intel-export').onclick = _exportIntelCSV;

    // Tabs ranking
    document.querySelectorAll('[data-intel-rank]').forEach(btn => {
      btn.onclick = () => {
        document.querySelectorAll('[data-intel-rank]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        _renderIntelRanking(_intelLastData, btn.dataset.intelRank);
      };
    });

    await _populateIntelFilters();
    await _loadIntelData();
    _loadPinesSospechosos(); // detector de pin sospechoso (fire-and-forget, no bloquea el tab)
    _startBackgroundGeocoding();
  }

  async function _populateIntelFilters() {
    const zSel = document.getElementById('intel-zone');
    const bSel = document.getElementById('intel-barrio');
    const cSel = document.getElementById('intel-cadete');

    while (zSel.options.length > 1) zSel.remove(1);
    (_zones || []).filter(z => !z.description || z.description !== 'barrio').forEach(z => {
      const opt = document.createElement('option');
      opt.value = z.id; opt.textContent = z.name;
      zSel.appendChild(opt);
    });

    while (bSel.options.length > 1) bSel.remove(1);
    (_zones || []).filter(z => z.description === 'barrio').forEach(b => {
      const opt = document.createElement('option');
      opt.value = b.id; opt.textContent = b.name;
      bSel.appendChild(opt);
    });

    while (cSel.options.length > 1) cSel.remove(1);
    const { data: cadetes } = await _db.from('staff')
      .select('id, name')
      .in('role', ['cadete','Cadete'])
      .eq('is_active', true)
      .eq('business_id', _bizId)
      .order('name');
    (cadetes || []).forEach(c => {
      const opt = document.createElement('option');
      opt.value = c.id; opt.textContent = c.name;
      cSel.appendChild(opt);
    });
  }

  async function _loadIntelData() {
    const period = document.getElementById('intel-period').value;
    const day = document.getElementById('intel-day').value;
    const zone = document.getElementById('intel-zone').value;
    const barrio = document.getElementById('intel-barrio').value;
    const cadete = document.getElementById('intel-cadete').value;
    const payment = document.getElementById('intel-payment').value;
    const mapMode = document.getElementById('intel-mapmode').value;

    // Paginado (antes .limit(5000) que NO evita el cap de 1000): con período
    // 'all'/'year'/'6meses' hay >1000 entregados → KPIs y rankings subcontaban.
    let pedidos;
    try {
      pedidos = await _fetchAllPaged(() => {
        let q = _db.from('orders')
          .select('id, order_number, customer_id, customers(name), driver_id, delivery_address, delivery_lat, delivery_lng, delivery_zone_id, total, payment_method, delivered_at')
          .eq('delivery_type', 'delivery')
          .eq('status', 'delivered')
          .eq('business_id', _bizId);
        if (day) {
          const startUtc = new Date(`${day}T00:00:00-03:00`).toISOString();
          const endUtc = new Date(`${day}T23:59:59-03:00`).toISOString();
          q = q.gte('delivered_at', startUtc).lte('delivered_at', endUtc);
        } else if (period !== 'all') {
          const now = new Date();
          const s = new Date(now);
          if (period === 'week') s.setDate(s.getDate()-7);
          else if (period === 'month') s.setMonth(s.getMonth()-1);
          else if (period === '6months') s.setMonth(s.getMonth()-6);
          else if (period === 'year') s.setFullYear(s.getFullYear()-1);
          q = q.gte('delivered_at', s.toISOString());
        }
        if (zone !== 'all') q = q.eq('delivery_zone_id', zone);
        if (cadete !== 'all') q = q.eq('driver_id', cadete);
        if (payment !== 'all') {
          if (payment === 'cash') q = q.in('payment_method', ['cash','efectivo']);
          else if (payment === 'mp') q = q.in('payment_method', ['mercadopago','qr']);
          else if (payment === 'transfer') q = q.in('payment_method', ['transfer','transferencia']);
        }
        return q.order('id', { ascending: true });
      });
    } catch (error) { console.error('[intel]', error); return; }

    // Suplir lat/lng faltantes desde geocode_cache (paginado, >1000 puntos)
    const cache = await _fetchAllPaged(() => _db.from('geocode_cache')
      .select('address_key, original_address, lat, lng, found')
      .eq('found', true)
      .order('address_key', { ascending: true }));
    const cacheMap = {};
    (cache || []).forEach(c => { cacheMap[c.address_key] = c; });
    pedidos.forEach(o => {
      if (!o.delivery_lat && o.delivery_address) {
        const c = cacheMap[_normalizeKey(o.delivery_address)];
        if (c) { o.delivery_lat = parseFloat(c.lat); o.delivery_lng = parseFloat(c.lng); }
      }
    });

    // Filtro post-query: barrio (point-in-polygon)
    if (barrio !== 'all') {
      const b = (_zones || []).find(z => z.id === barrio);
      if (b && b.polygon) {
        pedidos = pedidos.filter(o => o.delivery_lat && _pointInBarrio([o.delivery_lat, o.delivery_lng], b));
      }
    }

    _intelLastData = { pedidos, cache: cache || [], filters: { period, day, zone, barrio, cadete, payment, mapMode } };
    _renderIntelKPIs(pedidos);
    _renderIntelMap(_intelLastData, mapMode);
    const activeRank = document.querySelector('[data-intel-rank].active')?.dataset.intelRank || 'barrios';
    _renderIntelRanking(_intelLastData, activeRank);
  }

  function _renderIntelKPIs(pedidos) {
    const el = document.getElementById('intel-kpis');
    const total = pedidos.length;
    const revenue = pedidos.reduce((s,o) => s + (Number(o.total)||0), 0);
    const ticket = total ? Math.round(revenue / total) : 0;
    const customers = new Set(pedidos.map(o => o.customer_id).filter(Boolean)).size;
    const fmtMoney = (n) => n >= 1000000 ? '$' + (n/1000000).toFixed(1) + 'M' : n >= 1000 ? '$' + Math.round(n/1000) + 'k' : '$' + n;
    const cards = [
      { label: 'Pedidos', value: total.toLocaleString('es-AR'), color: '#3b82f6' },
      { label: 'Revenue', value: fmtMoney(revenue), color: '#22c55e' },
      { label: 'Ticket prom', value: '$' + ticket.toLocaleString('es-AR'), color: '#f59e0b' },
      { label: 'Clientes', value: customers, color: '#a78bfa' },
    ];
    el.innerHTML = cards.map(c => `
      <div class="p-2 rounded-lg" style="background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.08)">
        <div class="text-xs uppercase tracking-wider" style="color:#64748b">${c.label}</div>
        <div class="text-base font-bold mt-0.5" style="color:${c.color}">${c.value}</div>
      </div>
    `).join('');
  }

  function _renderIntelMap(data, mode) {
    const { pedidos, cache } = data;
    if (_heatLayer) { _map.removeLayer(_heatLayer); _heatLayer = null; }
    _heatMarkerGroup.clearLayers();
    // Reset opacity de barrios (los repinta por barrio si modo es 'barrio')
    _barrioLayers.forEach(bl => { try { bl.layer.setStyle({ fillOpacity: 0.10 }); } catch(_){} });

    if (mode === 'heatmap') {
      // Agrupar pedidos por dirección (lat/lng redondeado) para tener markers
      // proporcionales al volumen — y NO mostrar puntos grises del cache que
      // contaminan la vista cuando hay filtros (caso Cami: 54 reales vs 339 del cache).
      const byPoint = new Map();
      pedidos.forEach(o => {
        if (!o.delivery_lat) return;
        const k = `${o.delivery_lat.toFixed(5)}|${o.delivery_lng.toFixed(5)}`;
        if (!byPoint.has(k)) byPoint.set(k, { lat: o.delivery_lat, lng: o.delivery_lng, count: 0, revenue: 0, addr: o.delivery_address });
        const p = byPoint.get(k);
        p.count++; p.revenue += Number(o.total) || 0;
      });
      const points = [...byPoint.values()];

      // Heat layer
      if (points.length && window.L.heatLayer) {
        const heatData = points.map(p => [p.lat, p.lng, Math.min(p.count * 0.3, 1)]);
        _heatLayer = L.heatLayer(heatData, {
          radius: 28, blur: 20, maxZoom: 17, max: 1.0,
          gradient: { 0.2:'#1e40af', 0.4:'#3b82f6', 0.6:'#22c55e', 0.8:'#f59e0b', 1.0:'#ef4444' }
        }).addTo(_map);
      }

      // Markers individuales con (count) — solo de los pedidos filtrados
      points.forEach(p => {
        const sz = Math.min(8 + p.count * 2.5, 24);
        const color = p.count >= 5 ? '#ef4444' : p.count >= 3 ? '#f59e0b' : '#3b82f6';
        const label = p.count > 1 ? `(${p.count})` : '';
        const icon = L.divIcon({
          className: '', iconSize: [sz + (label ? 28 : 0), sz], iconAnchor: [sz/2, sz/2],
          html: `<div style="display:flex;align-items:center;gap:3px">
            <div style="width:${sz}px;height:${sz}px;border-radius:50%;background:${color};opacity:0.85;border:1px solid rgba(255,255,255,0.3)"></div>
            ${label ? `<span style="font-size:10px;font-weight:bold;color:${color};text-shadow:0 1px 3px rgba(0,0,0,0.8)">${label}</span>` : ''}
          </div>`
        });
        const popup = `<b>${_esc(p.addr || '—')}</b><br><b>${p.count} pedido${p.count>1?'s':''}</b> · $${Math.round(p.revenue).toLocaleString('es-AR')}`;
        L.marker([p.lat, p.lng], { icon }).bindPopup(popup).addTo(_heatMarkerGroup);
      });
    } else if (mode === 'barrio') {
      // Contar pedidos por barrio
      const barrios = (_zones || []).filter(z => z.description === 'barrio');
      const counts = new Map();
      barrios.forEach(b => counts.set(b.id, 0));
      pedidos.forEach(o => {
        if (!o.delivery_lat) return;
        for (const b of barrios) {
          if (_pointInBarrio([o.delivery_lat, o.delivery_lng], b)) {
            counts.set(b.id, (counts.get(b.id) || 0) + 1); break;
          }
        }
      });
      const max = Math.max(1, ...counts.values());
      _barrioLayers.forEach(bl => {
        const c = counts.get(bl.barrio.id) || 0;
        const intensity = c / max;
        try {
          bl.layer.setStyle({
            fillColor: _heatColor(intensity),
            fillOpacity: 0.15 + intensity * 0.55,
          });
          bl.layer.bindTooltip(`<b>${bl.barrio.name}</b><br>${c} pedido${c===1?'':'s'}`, { sticky: true });
        } catch(_){}
      });
    } else if (mode === 'zona') {
      const zonas = (_zones || []).filter(z => !z.description || z.description !== 'barrio');
      const counts = {};
      pedidos.forEach(o => { if (o.delivery_zone_id) counts[o.delivery_zone_id] = (counts[o.delivery_zone_id] || 0) + 1; });
      const max = Math.max(1, ...Object.values(counts));
      zonas.forEach(z => {
        if (z.polygon?.type !== 'circle') return;
        const c = counts[z.id] || 0;
        const intensity = c / max;
        const center = z.polygon.center;
        const radius = Number(z.polygon.radius);
        L.circle(center, {
          radius, color: _heatColor(intensity), weight: 2,
          fillColor: _heatColor(intensity),
          fillOpacity: 0.05 + intensity * 0.35,
        }).bindTooltip(`<b>${z.name}</b><br>${c} pedido${c===1?'':'s'}`).addTo(_heatMarkerGroup);
      });
    } else if (mode === 'hora') {
      // Color por hora del día (rampa azul→naranja→rojo)
      pedidos.forEach(o => {
        if (!o.delivery_lat) return;
        const h = new Date(o.delivered_at).getHours();
        const color = h >= 19 || h < 2 ? '#ef4444' : h >= 12 && h < 16 ? '#f59e0b' : h >= 16 && h < 19 ? '#a78bfa' : '#3b82f6';
        L.circleMarker([o.delivery_lat, o.delivery_lng], {
          radius: 5, color, weight: 1, fillColor: color, fillOpacity: 0.7
        }).bindPopup(`#${o.order_number}<br>${o.delivered_at?.slice(11,16) || ''}<br>$${(Number(o.total)||0).toLocaleString('es-AR')}`).addTo(_heatMarkerGroup);
      });
    } else if (mode === 'clientes') {
      // Mapa de los 1.134 clientes con direccion conocida (de Lucy + facturas).
      // Color por retention_status: active verde, at_risk amarillo, churned rojo,
      // new violeta, sin link a customer azul.
      _loadLucyAddressesAndRender();
    }
  }

  let _lucyAddrCache = null;
  async function _loadLucyAddressesAndRender() {
    if (!_lucyAddrCache) {
      // Paginado (antes .limit(2000) que no evita el cap de 1000).
      try {
        _lucyAddrCache = await _fetchAllPaged(() => _db
          .from('lucy_addresses')
          .select('id, phone, nombre, address_raw, address_geocoded, lat, lng, zone_id, distance_m, customer_id, customers(retention_status, total_orders, total_spent, average_ticket, last_order_at)')
          .eq('geocode_found', true)
          .eq('in_gp_bbox', true)
          .order('id', { ascending: true }));
      } catch (error) { console.warn('[lucy_addresses]', error); return; }
    }

    // Agrupar por (lat,lng) round 5 para markers proporcionales
    const byPoint = new Map();
    _lucyAddrCache.forEach(a => {
      if (a.lat == null || a.lng == null) return;
      const k = `${(+a.lat).toFixed(5)}|${(+a.lng).toFixed(5)}`;
      if (!byPoint.has(k)) byPoint.set(k, { lat: +a.lat, lng: +a.lng, items: [] });
      byPoint.get(k).items.push(a);
    });

    const RETENTION_COLOR = {
      active:    '#22c55e',
      new:       '#a78bfa',
      at_risk:   '#f59e0b',
      churned:   '#ef4444',
      recovered: '#06b6d4',
    };
    const NO_LINK_COLOR = '#3b82f6';

    // Heat layer base (densidad cruda)
    if (window.L.heatLayer) {
      const heat = [..._lucyAddrCache]
        .filter(a => a.lat != null && a.lng != null)
        .map(a => [+a.lat, +a.lng, 0.5]);
      if (heat.length) {
        _heatLayer = L.heatLayer(heat, {
          radius: 22, blur: 18, maxZoom: 16, max: 1.0,
          gradient: { 0.2:'#1e3a8a', 0.4:'#3b82f6', 0.6:'#22c55e', 0.8:'#f59e0b', 1.0:'#ef4444' },
        }).addTo(_map);
      }
    }

    // Markers por cluster — el dominante define color
    let total = 0, conLink = 0;
    byPoint.forEach(p => {
      total += p.items.length;
      const linked = p.items.filter(i => i.customer_id);
      conLink += linked.length;

      // dominante: primero busca status conocidos, fallback no_link
      let dominantStatus = null;
      if (linked.length) {
        const counts = {};
        linked.forEach(i => {
          const s = i.customers?.retention_status || 'unknown';
          counts[s] = (counts[s] || 0) + 1;
        });
        dominantStatus = Object.entries(counts).sort((a,b) => b[1]-a[1])[0][0];
      }
      const color = dominantStatus
        ? (RETENTION_COLOR[dominantStatus] || NO_LINK_COLOR)
        : NO_LINK_COLOR;

      const sz = Math.min(7 + p.items.length * 2, 20);
      const icon = L.divIcon({
        className: '', iconSize: [sz, sz], iconAnchor: [sz/2, sz/2],
        html: `<div style="width:${sz}px;height:${sz}px;border-radius:50%;background:${color};opacity:0.85;border:1.5px solid rgba(255,255,255,0.4)"></div>`,
      });

      const sample = p.items[0];
      const nombres = [...new Set(p.items.map(i => i.nombre).filter(Boolean))].slice(0, 3).join(', ');
      const ordenes = linked.reduce((s, i) => s + (i.customers?.total_orders || 0), 0);
      const gasto = linked.reduce((s, i) => s + Number(i.customers?.total_spent || 0), 0);
      const popup = `
        <div style="min-width:220px">
          <b>${_esc(sample.address_geocoded || sample.address_raw)}</b><br>
          ${nombres ? `<i>${_esc(nombres)}${p.items.length > 3 ? '...' : ''}</i><br>` : ''}
          ${p.items.length} cliente${p.items.length === 1 ? '' : 's'} ·
          ${linked.length}/${p.items.length} con activity<br>
          ${dominantStatus ? `Estado dominante: <b style="color:${color}">${dominantStatus}</b><br>` : ''}
          ${ordenes > 0 ? `Pedidos totales: ${ordenes}<br>` : ''}
          ${gasto > 0 ? `Gasto: $${Math.round(gasto).toLocaleString('es-AR')}<br>` : ''}
          ${sample.zone_id ? `Zona ${sample.zone_id} · ${sample.distance_m}m` : ''}
        </div>`;
      L.marker([p.lat, p.lng], { icon }).bindPopup(popup).addTo(_heatMarkerGroup);
    });

    // Update KPIs en sidebar
    const kpiEl = document.getElementById('intel-kpis');
    if (kpiEl) {
      const fmtMoney = (n) => n >= 1000000 ? '$' + (n/1000000).toFixed(1) + 'M' : n >= 1000 ? '$' + Math.round(n/1000) + 'k' : '$' + n;
      const totalGasto = _lucyAddrCache.reduce((s,a) => s + Number(a.customers?.total_spent || 0), 0);
      kpiEl.innerHTML = [
        { label: 'Direcciones', value: total.toLocaleString('es-AR'), color: '#3b82f6' },
        { label: 'Con activity', value: conLink.toLocaleString('es-AR'), color: '#22c55e' },
        { label: 'Sin activity', value: (total - conLink).toLocaleString('es-AR'), color: '#a78bfa' },
        { label: 'Gasto total', value: fmtMoney(totalGasto), color: '#f59e0b' },
      ].map(c => `
        <div class="p-2 rounded-lg" style="background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.08)">
          <div class="text-xs uppercase tracking-wider" style="color:#64748b">${c.label}</div>
          <div class="text-base font-bold mt-0.5" style="color:${c.color}">${c.value}</div>
        </div>`).join('');
    }
  }

  function _heatColor(t) {
    // 0=azul, 0.5=verde/amarillo, 1=rojo
    if (t < 0.25) return '#1e40af';
    if (t < 0.5) return '#3b82f6';
    if (t < 0.7) return '#22c55e';
    if (t < 0.9) return '#f59e0b';
    return '#ef4444';
  }

  function _pointInBarrio(latlng, barrio) {
    if (!barrio.polygon) return false;
    if (barrio.polygon.type === 'rectangle' && barrio.polygon.bounds) {
      const [[s, w], [n, e]] = barrio.polygon.bounds;
      return latlng[0] >= Math.min(s,n) && latlng[0] <= Math.max(s,n) && latlng[1] >= Math.min(w,e) && latlng[1] <= Math.max(w,e);
    }
    if (Array.isArray(barrio.polygon)) {
      return _pointInPolygon(latlng, barrio.polygon);
    }
    return false;
  }

  function _pointInPolygon(point, vs) {
    const x = point[0], y = point[1];
    let inside = false;
    for (let i = 0, j = vs.length - 1; i < vs.length; j = i++) {
      const xi = vs[i][0], yi = vs[i][1];
      const xj = vs[j][0], yj = vs[j][1];
      const intersect = ((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  function _renderIntelRanking(data, mode) {
    const el = document.getElementById('intel-rank-content');
    const { pedidos } = data;
    if (!pedidos.length) {
      el.innerHTML = '<div class="text-xs text-slate-500 p-3 text-center">Sin pedidos en el filtro</div>';
      return;
    }
    if (mode === 'barrios') return el.innerHTML = _rankBarrios(pedidos);
    if (mode === 'zonas') return el.innerHTML = _rankZonas(pedidos);
    if (mode === 'horas') return el.innerHTML = _rankHoras(pedidos);
    if (mode === 'dias') return el.innerHTML = _rankDias(pedidos);
    if (mode === 'cadetes') return el.innerHTML = _rankCadetes(pedidos);
    if (mode === 'clientes') return el.innerHTML = _rankClientes(pedidos);
    if (mode === 'pagos') return el.innerHTML = _rankPagos(pedidos);
  }

  // Helper: tabla de ranking genérica
  function _rankTable(rows, headers) {
    const head = headers.map(h => `<th class="text-xs text-slate-500 font-semibold px-2 py-1.5" style="text-align:${h.a||'left'}">${h.t}</th>`).join('');
    const body = rows.map(r => `<tr class="border-t border-white/5 hover:bg-white/5">${r.map((cell, i) => `<td class="text-xs text-slate-300 px-2 py-1.5" style="text-align:${headers[i]?.a||'left'}">${cell}</td>`).join('')}</tr>`).join('');
    return `<table style="width:100%;border-collapse:collapse"><thead style="background:rgba(255,255,255,0.04)"><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
  }

  function _rankBarrios(pedidos) {
    const barrios = (_zones || []).filter(z => z.description === 'barrio');
    const stats = {};
    barrios.forEach(b => stats[b.id] = { name: b.name, count: 0, revenue: 0 });
    let sin = 0;
    pedidos.forEach(o => {
      if (!o.delivery_lat) { sin++; return; }
      let matched = false;
      for (const b of barrios) {
        if (_pointInBarrio([o.delivery_lat, o.delivery_lng], b)) {
          stats[b.id].count++; stats[b.id].revenue += Number(o.total) || 0; matched = true; break;
        }
      }
      if (!matched) sin++;
    });
    const arr = Object.values(stats).filter(s => s.count > 0).sort((a,b) => b.count - a.count);
    if (sin > 0) arr.push({ name: '(fuera de barrios)', count: sin, revenue: 0 });
    return _rankTable(
      arr.map(s => [s.name, s.count, '$' + Math.round(s.revenue).toLocaleString('es-AR')]),
      [{t:'Barrio'},{t:'Pedidos',a:'right'},{t:'Revenue',a:'right'}]
    );
  }

  function _rankZonas(pedidos) {
    const zonas = (_zones || []).filter(z => !z.description || z.description !== 'barrio');
    const map = new Map(zonas.map(z => [z.id, { name: z.name, surcharge: z.surcharge, count: 0, revenue: 0 }]));
    let sin = 0;
    pedidos.forEach(o => {
      if (!o.delivery_zone_id || !map.has(o.delivery_zone_id)) { sin++; return; }
      const s = map.get(o.delivery_zone_id);
      s.count++; s.revenue += Number(o.total) || 0;
    });
    const arr = [...map.values()].filter(s => s.count > 0).sort((a,b) => b.count - a.count);
    if (sin > 0) arr.push({ name: '(sin zona)', count: sin, revenue: 0 });
    return _rankTable(
      arr.map(s => [s.name, s.count, '$' + Math.round(s.revenue).toLocaleString('es-AR')]),
      [{t:'Zona'},{t:'Pedidos',a:'right'},{t:'Revenue',a:'right'}]
    );
  }

  function _rankHoras(pedidos) {
    const stats = {};
    pedidos.forEach(o => {
      if (!o.delivered_at) return;
      const h = new Date(o.delivered_at).getHours();
      if (!stats[h]) stats[h] = { count: 0, revenue: 0 };
      stats[h].count++; stats[h].revenue += Number(o.total) || 0;
    });
    const arr = Object.entries(stats).map(([h, v]) => ({ hour: parseInt(h, 10), ...v })).sort((a,b) => b.count - a.count);
    return _rankTable(
      arr.map(s => [`${String(s.hour).padStart(2,'0')}:00–${String((s.hour+1)%24).padStart(2,'0')}:00`, s.count, '$' + Math.round(s.revenue).toLocaleString('es-AR')]),
      [{t:'Franja horaria'},{t:'Pedidos',a:'right'},{t:'Revenue',a:'right'}]
    );
  }

  function _rankDias(pedidos) {
    const dias = ['Domingo','Lunes','Martes','Miércoles','Jueves','Viernes','Sábado'];
    const stats = dias.map(d => ({ name: d, count: 0, revenue: 0 }));
    pedidos.forEach(o => {
      if (!o.delivered_at) return;
      const d = new Date(o.delivered_at).getDay();
      stats[d].count++; stats[d].revenue += Number(o.total) || 0;
    });
    const arr = stats.filter(s => s.count > 0).sort((a,b) => b.count - a.count);
    return _rankTable(
      arr.map(s => [s.name, s.count, '$' + Math.round(s.revenue).toLocaleString('es-AR')]),
      [{t:'Día'},{t:'Pedidos',a:'right'},{t:'Revenue',a:'right'}]
    );
  }

  function _rankCadetes(pedidos) {
    const stats = {};
    pedidos.forEach(o => {
      if (!o.driver_id) return;
      if (!stats[o.driver_id]) stats[o.driver_id] = { count: 0, revenue: 0 };
      stats[o.driver_id].count++; stats[o.driver_id].revenue += Number(o.total) || 0;
    });
    // Resolver nombres: usamos _zones... no, _zones es zonas. Necesitamos el dropdown de cadetes.
    const cadeteNames = {};
    document.querySelectorAll('#intel-cadete option').forEach(opt => { if (opt.value !== 'all') cadeteNames[opt.value] = opt.textContent; });
    const arr = Object.entries(stats).map(([id, v]) => ({ name: cadeteNames[id] || id.slice(0,8), ...v })).sort((a,b) => b.count - a.count);
    return _rankTable(
      arr.map(s => [s.name, s.count, '$' + Math.round(s.revenue).toLocaleString('es-AR')]),
      [{t:'Cadete'},{t:'Entregas',a:'right'},{t:'Revenue',a:'right'}]
    );
  }

  function _rankClientes(pedidos) {
    const stats = {};
    pedidos.forEach(o => {
      if (!o.customer_id) return;
      if (!stats[o.customer_id]) stats[o.customer_id] = { name: o.customers?.name || '—', count: 0, revenue: 0 };
      stats[o.customer_id].count++; stats[o.customer_id].revenue += Number(o.total) || 0;
    });
    const arr = Object.values(stats).sort((a,b) => b.revenue - a.revenue).slice(0, 25);
    return _rankTable(
      arr.map(s => [s.name, s.count, '$' + Math.round(s.revenue).toLocaleString('es-AR')]),
      [{t:'Cliente'},{t:'Pedidos',a:'right'},{t:'Revenue',a:'right'}]
    );
  }

  function _rankPagos(pedidos) {
    const buckets = { 'Efectivo': 0, 'MercadoPago': 0, 'Transferencia': 0, 'Otro': 0 };
    const rev = { 'Efectivo': 0, 'MercadoPago': 0, 'Transferencia': 0, 'Otro': 0 };
    pedidos.forEach(o => {
      const m = (o.payment_method || '').toLowerCase();
      let k = 'Otro';
      if (['cash','efectivo'].includes(m)) k = 'Efectivo';
      else if (['mercadopago','qr'].includes(m)) k = 'MercadoPago';
      else if (['transfer','transferencia'].includes(m)) k = 'Transferencia';
      buckets[k]++; rev[k] += Number(o.total) || 0;
    });
    const total = pedidos.length || 1;
    const arr = Object.keys(buckets).filter(k => buckets[k] > 0)
      .map(k => ({ name: k, count: buckets[k], revenue: rev[k], pct: Math.round(buckets[k] * 100 / total) }))
      .sort((a,b) => b.count - a.count);
    return _rankTable(
      arr.map(s => [s.name, `${s.count} (${s.pct}%)`, '$' + Math.round(s.revenue).toLocaleString('es-AR')]),
      [{t:'Método'},{t:'Pedidos',a:'right'},{t:'Revenue',a:'right'}]
    );
  }

  function _exportIntelCSV() {
    const { pedidos } = _intelLastData;
    if (!pedidos.length) return;
    const headers = ['fecha','hora','order','cadete_id','cliente','direccion','lat','lng','zone_id','total','metodo'];
    const cadeteNames = {};
    document.querySelectorAll('#intel-cadete option').forEach(opt => { if (opt.value !== 'all') cadeteNames[opt.value] = opt.textContent; });
    const lines = [headers.join(',')];
    for (const o of pedidos) {
      const dt = o.delivered_at ? new Date(o.delivered_at) : null;
      const fecha = dt ? dt.toISOString().slice(0,10) : '';
      const hora = dt ? dt.toTimeString().slice(0,5) : '';
      lines.push([
        fecha, hora, o.order_number,
        `"${(cadeteNames[o.driver_id] || '').replace(/"/g,'""')}"`,
        `"${(o.customers?.name || '').replace(/"/g,'""')}"`,
        `"${(o.delivery_address || '').replace(/"/g,'""')}"`,
        o.delivery_lat || '', o.delivery_lng || '',
        o.delivery_zone_id || '',
        o.total, o.payment_method || ''
      ].join(','));
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `intel_${new Date().toISOString().slice(0,10)}.csv`;
    a.click(); URL.revokeObjectURL(url);
  }

  // ═════════════════════════════════════════════════════════════
  // ═════════════════════════════════════════════════════════════
  // HISTÓRICO TAB — Cierres de cadetes (item 4 backlog 5may)
  // ═════════════════════════════════════════════════════════════
  let _histLastData = []; // cache para export CSV
  let _replayLoadPromise = null; // carga on-demand de replay.js (GPS Replay v0)

  async function _initHistoricoTab() {
    document.getElementById('enc-historico-panel').classList.remove('hidden');

    // Histórico UNIFICADO (v179, dale Nico 13-ago): los filtros aplican SOLOS al
    // cambiar (como siempre); el período es UNO ("Un día…" revela el calendario);
    // el Replay GPS vive DENTRO de cada fila expandida — el botón global murió.
    const ids = ['hist-day','hist-shift','hist-cadete'];
    ids.forEach(id => { document.getElementById(id).onchange = _loadHistoricoData; });
    document.getElementById('hist-export').onclick = _exportHistoricoCSV;
    const periodSel = document.getElementById('hist-period');
    periodSel.onchange = () => {
      const esDia = periodSel.value === 'dia';
      const dayEl = document.getElementById('hist-day');
      dayEl.classList.toggle('hidden', !esDia);
      if (!esDia) dayEl.value = '';
      else if (!dayEl.value) dayEl.value = new Date().toLocaleDateString('en-CA');
      _loadHistoricoData();
    };

    // Popular dropdown cadetes — vaciar siempre (sin "if length<=1")
    // Sin esto, si una sesión vieja ya populó con duplicados, quedaban en cache.
    const cadeteSel = document.getElementById('hist-cadete');
    const cadeteSelected = cadeteSel.value;
    while (cadeteSel.options.length > 1) cadeteSel.remove(1);
    const { data: activos } = await _db.from('staff')
      .select('id, name')
      .in('role', ['cadete', 'Cadete'])
      .eq('is_active', true)
      .eq('business_id', _bizId)
      .order('name', { ascending: true });
    (activos || []).forEach(c => {
      const opt = document.createElement('option');
      opt.value = c.id;
      opt.textContent = c.name;
      cadeteSel.appendChild(opt);
    });
    // Restaurar selección si sigue siendo válida
    if (cadeteSelected && [...cadeteSel.options].some(o => o.value === cadeteSelected)) {
      cadeteSel.value = cadeteSelected;
    }

    // (v179: el dropdown de zonas murió con la vista "Por pedido" — la zona se ve
    // en la fila expandida de cada cierre.)
    _loadHistoricoData();
  }

  // ── GPS Replay v0 (read-only) ──────────────────────────────
  // v179: el botón global "▶ Ver el turno" MURIÓ — el replay se abre desde la
  // fila expandida de cada cierre, que ya trae día+turno+cadete exactos.
  // El módulo vive en replay.js (window.CadeteReplay), cargado on-demand.

  function _ensureReplayLoaded() {
    if (window.CadeteReplay) return Promise.resolve();
    if (!_replayLoadPromise) {
      _replayLoadPromise = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = 'replay.js'; s.async = true;
        s.onload = () => resolve();
        s.onerror = () => reject(new Error('No se pudo cargar replay.js'));
        document.head.appendChild(s);
      });
    }
    return _replayLoadPromise;
  }

  async function _openReplayFor(dayValue, shift, cadeteId) {
    if (!dayValue) { _showToast('Este cierre no tiene fecha — no se puede reproducir'); return; }
    // Nombres de cadetes desde el propio dropdown del Histórico
    const nameMap = {};
    [...document.getElementById('hist-cadete').options].forEach(o => { if (o.value !== 'all') nameMap[o.value] = o.textContent; });
    try {
      await _ensureReplayLoaded();
    } catch (e) { _showToast('No se pudo cargar el reproductor'); return; }
    window.CadeteReplay.open({
      db: _db,                 // cliente global (solo SELECTs — no requiere header de audit)
      bizId: _bizId,           // scope multi-tenant (REGLA 6)
      dayValue, shift, cadeteId,
      colorFor: _getCadeteColor,
      nameFor: (id) => nameMap[id] || 'Cadete',
      center: GP_CENTER,
      local: LOCAL_7TRES7,
    });
  }

  // Filtro de fecha: maneja DATE (delivery_settlements.date) vs TIMESTAMPTZ (orders.delivered_at)
  // Para DATE: comparación exacta (.eq).
  // Para TIMESTAMPTZ: rango del día en zona Argentina (UTC-3) para no perder pedidos
  // entregados en la madrugada del día siguiente UTC.
  function _histDateFilter(query, dayValue, range, dateField) {
    if (dayValue) {
      if (dateField === 'date') {
        // Columna DATE → comparación exacta del día YYYY-MM-DD
        query = query.eq(dateField, dayValue);
      } else {
        // Columna TIMESTAMPTZ → rango de 24h en ART
        const startUtc = new Date(`${dayValue}T00:00:00-03:00`).toISOString();
        const endUtc = new Date(`${dayValue}T23:59:59-03:00`).toISOString();
        query = query.gte(dateField, startUtc).lte(dateField, endUtc);
      }
    } else if (range !== 'all') {
      const days = parseInt(range, 10);
      const since = new Date();
      since.setDate(since.getDate() - days);
      since.setHours(0, 0, 0, 0);
      query = query.gte(dateField, since.toISOString().slice(0, 10));
    }
    return query;
  }

  // v179 — Histórico UNIFICADO: una sola consulta (cierres) y el detalle de
  // pedidos se carga LAZY al expandir cada fila (via settlement.order_ids).
  async function _loadHistoricoData() {
    const period = document.getElementById('hist-period').value;
    const dayValue = period === 'dia' ? document.getElementById('hist-day').value : '';
    const range = period === 'dia' ? '30' : period;   // con día puntual el rango no juega
    const shiftFilter = document.getElementById('hist-shift').value;
    const cadeteFilter = document.getElementById('hist-cadete').value;

    // Cadetes activos para name lookup
    const { data: cadetes } = await _db.from('staff')
      .select('id, name')
      .in('role', ['cadete', 'Cadete'])
      .eq('is_active', true)
      .eq('business_id', _bizId);
    _histNameMap = new Map((cadetes || []).map(c => [c.id, c.name]));

    let rows;
    try {
      rows = await _fetchAllPaged(() => {
        let q = _db.from('delivery_settlements')
          .select('id, driver_id, date, shift, total_deliveries, cash_collected, transfer_collected, mp_collected, other_collected, base_pay, zone_bonuses, balance, notes, order_ids, created_at')
          .eq('business_id', _bizId)
          .order('date', { ascending: false }).order('created_at', { ascending: false }).order('id', { ascending: true });
        q = _histDateFilter(q, dayValue, range, 'date');
        if (shiftFilter !== 'all') q = q.eq('shift', shiftFilter);
        if (cadeteFilter !== 'all') q = q.eq('driver_id', cadeteFilter);
        return q;
      });
    } catch (error) { console.error('[hist]', error); return; }
    const enriched = (rows || []).map(r => ({ ...r, cadete_name: _histNameMap.get(r.driver_id) || 'Desconocido' }));
    _histLastData = enriched;
    _histExpanded = null;
    _histOrdersCache = {};
    _renderCierresSummary(enriched);
    _renderHistUnified(enriched);
  }
  let _histNameMap = new Map();
  let _histExpanded = null;      // id del cierre expandido (uno por vez)
  let _histOrdersCache = {};     // pedidos por settlement id (fetch lazy al expandir)

  function _renderCierresSummary(rows) {
    const el = document.getElementById('hist-summary');
    const totalCierres = rows.length;
    const totalEntregas = rows.reduce((s, r) => s + (r.total_deliveries || 0), 0);
    const totalCash = rows.reduce((s, r) => s + (r.cash_collected || 0), 0);
    const totalPagado = rows.reduce((s, r) => s + (r.base_pay || 0) + (r.zone_bonuses || 0), 0);
    const cards = [
      { label: 'Cierres', value: totalCierres, color: '#a78bfa' },
      { label: 'Entregas', value: totalEntregas, color: '#3b82f6' },
      { label: 'Pagado a cadetes', value: '$' + totalPagado.toLocaleString('es-AR'), color: '#22c55e' },
      { label: 'Cash recolectado', value: '$' + totalCash.toLocaleString('es-AR'), color: '#f59e0b' },
    ];
    el.innerHTML = cards.map(c => `
      <div class="p-2.5 rounded-lg bg-white/5 border border-white/10">
        <div class="text-xs text-slate-500 uppercase tracking-wider">${c.label}</div>
        <div class="text-lg font-bold mt-0.5" style="color:${c.color}">${c.value}</div>
      </div>
    `).join('');
  }

  // ── Vista UNIFICADA (v179, dale Nico 13-ago): filas de cierres, click en la
  // fila → expande sus pedidos (dirección, zona, método, total) + pie de
  // rendición + ▶ Replay GPS. Una expandida por vez. Este molde ES el diseño
  // del Historial del despacho (que nace calcado, sin Replay en v1).
  function _renderHistUnified(rows) {
    const el = document.getElementById('hist-table-wrap');
    if (!rows.length) {
      el.innerHTML = '<div class="p-6 text-center text-sm text-slate-500">Sin cierres en el período seleccionado</div>';
      return;
    }
    el.innerHTML = rows.map(r => {
      const shift = r.shift === 'mediodia' ? '☀️ Mediodía' : r.shift === 'noche' ? '🌙 Noche' : '✋ Manual';
      const cobrado = (r.cash_collected||0) + (r.transfer_collected||0) + (r.mp_collected||0) + (r.other_collected||0);
      const open = _histExpanded === r.id;
      return `
      <div class="border-t border-white/5" style="background:#0f0f15">
        <div class="flex items-center gap-3 px-3 py-2.5 cursor-pointer hover:bg-white/5 ${open ? 'bg-white/5' : ''}" data-hist-row="${r.id}">
          <span class="text-sm text-slate-300 whitespace-nowrap" style="width:90px">${r.date}</span>
          <span class="text-xs whitespace-nowrap" style="width:104px">${shift}</span>
          <span class="text-sm text-white font-medium flex-1 truncate">${_esc(r.cadete_name)}</span>
          <span class="text-sm text-slate-300 whitespace-nowrap">${r.total_deliveries} entrega${r.total_deliveries === 1 ? '' : 's'}</span>
          <span class="text-sm font-semibold text-slate-200 whitespace-nowrap" style="width:110px;text-align:right">$${cobrado.toLocaleString('es-AR')}</span>
          <span class="text-slate-500">${open ? '▾' : '▸'}</span>
        </div>
        ${open ? `<div id="hist-det-${r.id}" class="px-3 pb-3 text-xs text-slate-400">Cargando pedidos…</div>` : ''}
      </div>`;
    }).join('');
    el.querySelectorAll('[data-hist-row]').forEach(row => {
      row.addEventListener('click', () => _histToggleRow(row.dataset.histRow));
    });
    if (_histExpanded) _histFillDetail(_histExpanded);
  }

  function _histToggleRow(id) {
    _histExpanded = _histExpanded === id ? null : id;
    _renderHistUnified(_histLastData);
  }

  async function _histFillDetail(id) {
    const r = _histLastData.find(x => x.id === id);
    const det = document.getElementById('hist-det-' + id);
    if (!r || !det) return;
    let orders = _histOrdersCache[id];
    if (!orders) {
      const ids = (r.order_ids || []).filter(Boolean);
      if (ids.length) {
        try {
          const { data, error } = await _db.from('orders')
            .select('id, order_number, delivery_address, delivery_zone_id, payment_method, total, delivered_at')
            .in('id', ids).order('delivered_at', { ascending: true });
          if (error) throw error;
          orders = data || [];
        } catch (e) {
          det.innerHTML = `<div class="text-red-400">⚠ No se pudieron cargar los pedidos: ${_esc(e?.message || String(e))}</div>`;
          return;
        }
      } else orders = [];
      _histOrdersCache[id] = orders;
    }
    const zoneNameMap = new Map((_zones || []).map(z => [z.id, z]));
    const lines = orders.map(o => {
      const z = zoneNameMap.get(o.delivery_zone_id);
      const zBadge = z ? `<span class="px-1.5 py-0.5 rounded" style="background:${z.color}22;color:${z.color}">${_esc(z.name)}</span>` : '<span class="text-slate-600">—</span>';
      const pCat = _payCategory(o.payment_method);
      const pLabel = pCat === 'efectivo' ? '💵 Efectivo' : pCat === 'mercadopago' ? '📱 MP' : '💳 Transfer';
      return `<div class="flex items-center gap-2 py-1 border-t border-white/5">
        <span class="text-slate-500" style="width:52px">#${o.order_number}</span>
        <span class="text-slate-300 flex-1 truncate">${_esc(o.delivery_address || '—')}</span>
        <span style="width:96px">${zBadge}</span>
        <span class="text-slate-400" style="width:90px">${pLabel}</span>
        <span class="text-slate-200 font-semibold" style="width:84px;text-align:right">$${(Number(o.total)||0).toLocaleString('es-AR')}</span>
      </div>`;
    }).join('');
    const balCol = r.balance > 0 ? '#22c55e' : r.balance < 0 ? '#ef4444' : '#94a3b8';
    const pie = `<div class="flex items-center justify-between gap-2 pt-2 mt-1 border-t border-white/10 flex-wrap">
      <span>base $${(r.base_pay||0).toLocaleString('es-AR')} · zonas ${r.zone_bonuses >= 0 ? '+' : ''}$${(r.zone_bonuses||0).toLocaleString('es-AR')} · balance <b style="color:${balCol}">$${(r.balance||0).toLocaleString('es-AR')}</b>${r.notes ? ' · ' + _esc(r.notes) : ''}</span>
      <button class="text-xs px-3 py-1 rounded bg-red-500/20 text-red-300 hover:bg-red-500/30 font-semibold" data-hist-replay="${r.id}">▶ Replay GPS</button>
    </div>`;
    det.innerHTML = (lines || '<div class="text-slate-600 py-1">Sin pedidos vinculados a este cierre</div>') + pie;
    const rb = det.querySelector('[data-hist-replay]');
    if (rb) rb.addEventListener('click', (ev) => {
      ev.stopPropagation();
      _openReplayFor(r.date, r.shift || 'all', r.driver_id || 'all');
    });
  }

  // (v179: _renderPedidosSummary y _renderPedidosTable MURIERON con la vista
  // "Por pedido" — el detalle vive en la fila expandida del cierre.)

  // ── CSV ÚNICO (v179): cierres + pedidos anidados, columnas fijas ──
  async function _exportHistoricoCSV() {
    if (!_histLastData.length) return;
    const headers = ['tipo','fecha','turno','cadete','pedido','direccion','zona','metodo','total','entregas','base','bonus','cash','transfer','mp','balance'];
    const esc = v => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
    const zoneNameMap = new Map((_zones || []).map(z => [z.id, z.name]));
    const out = [headers.join(',')];
    for (const r of _histLastData) {
      out.push(['cierre', r.date, r.shift || 'manual', esc(r.cadete_name), '', '', '', '', '',
        r.total_deliveries, r.base_pay, r.zone_bonuses, r.cash_collected, r.transfer_collected, r.mp_collected, r.balance].join(','));
      const ids = (r.order_ids || []).filter(Boolean);
      if (!ids.length) continue;
      let orders = _histOrdersCache[r.id];
      if (!orders) {
        try {
          const { data } = await _db.from('orders')
            .select('id, order_number, delivery_address, delivery_zone_id, payment_method, total, delivered_at')
            .in('id', ids).order('delivered_at', { ascending: true });
          orders = data || [];
          _histOrdersCache[r.id] = orders;
        } catch (_e) { orders = []; }
      }
      for (const o of orders) {
        out.push(['pedido', r.date, r.shift || 'manual', esc(r.cadete_name), o.order_number,
          esc(o.delivery_address), esc(zoneNameMap.get(o.delivery_zone_id) || ''), o.payment_method || '',
          Number(o.total) || 0, '', '', '', '', '', '', ''].join(','));
      }
    }
    const blob = new Blob([out.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `historico_${new Date().toISOString().slice(0,10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // ═════════════════════════════════════════════════════════════
  // EDITOR TAB — 3 sub-modes: Mapa / Zonas / Barrios
  // ═════════════════════════════════════════════════════════════
  function _initEditorTab() {
    document.getElementById('enc-editor-panel').classList.remove('hidden');
    // OJO: acá NO se agrega el plano (el add huérfano del tab era la capa que el v2
    // "heredaba" — bug 3-jul). Cada sub-modo agrega lo suyo en su init.

    document.querySelectorAll('[data-edit-mode]').forEach(btn => {
      btn.onclick = () => _switchEditMode(btn.dataset.editMode);
    });

    _switchEditMode('zonas2'); // default: el editor nuevo (el sub-modo Mapa se eliminó 3-jul)
  }

  function _switchEditMode(mode) {
    // Cleanup previous mode
    if (_mapModeCleanup) { _mapModeCleanup(); _mapModeCleanup = null; }

    _currentEditMode = mode;
    document.querySelectorAll('[data-edit-mode]').forEach(b => b.classList.toggle('active', b.dataset.editMode === mode));

    document.getElementById('enc-mode-barrios').classList.add('hidden');
    document.getElementById('enc-mode-zonas2')?.classList.add('hidden');

    if (_drawControl) { _map.removeControl(_drawControl); _drawControl = null; }
    _drawnItems.clearLayers();
    _clearEditorLayers();
    _z2ClearLayers();
    // El plano se remueve SIEMPRE al cambiar de sub-modo: cada modo que lo necesita lo
    // re-agrega en su init (Mapa 0.5 / Zonas 0.15 / Barrios 0.25). Sin esto, un modo sin
    // plano (Zonas V2) hereda el overlay del modo anterior — la clase de bug del 3-jul.
    if (_planoOverlay) { _map.removeLayer(_planoOverlay); _planoOverlay = null; }
    if (_circlePreview) { _map.removeLayer(_circlePreview); _circlePreview = null; }
    _map.off('click');

    document.getElementById('enc-mode-' + mode).classList.remove('hidden');

    if (mode === 'barrios') _initBarriosMode();
    else if (mode === 'zonas2') _initZonas2Mode();
  }

  // ─── Plano histórico de Pico (plano-gp.png) ─────────────────
  // Decisión Nico 3-jul: el sub-modo "Mapa" (que existía SOLO para alinear el plano) se
  // ELIMINÓ con toda su infraestructura (drag/scale/save de bounds) — capa muerta que vive
  // en el código es la que reaparece en el próximo refactor. El plano queda ÚNICAMENTE como
  // guía de dibujo en Barrios, con los bounds que hayan quedado guardados (o los default).
  // Además el plano está CORRIDO respecto de los tiles reales (evidencia: dos rotondas
  // desplazadas) → NO usarlo nunca como referencia de posición, solo como guía difusa.
  let _mapModeCleanup = null; // usado por Zonas V2 para restaurar la base de tiles al salir

  function _showPlano(opacity) {
    if (_planoOverlay) { _map.removeLayer(_planoOverlay); }
    _planoOverlay = L.imageOverlay(PLANO_URL, _planoBounds, {
      opacity: opacity || 0.35, interactive: false
    }).addTo(_map);

    const slider = document.getElementById('enc-plano-opacity');
    if (slider) {
      slider.value = (opacity || 0.35) * 100;
      slider.oninput = () => { if (_planoOverlay) _planoOverlay.setOpacity(slider.value / 100); };
    }
  }

  function _loadPlanoBounds() {
    try {
      const saved = JSON.parse(localStorage.getItem(PLANO_BOUNDS_KEY));
      if (saved && saved[0] && saved[1]) return saved;
    } catch(_) {}
    return [DEFAULT_BOUNDS[0].slice(), DEFAULT_BOUNDS[1].slice()];
  }
  // ─── Zonas v1: RETIRADO 3-jul (gate del primer guardado real del v2 en VERDE) ───
  // Se eliminaron (no ocultaron): _initZonasMode, _renderZoneRings, _renderZoneList,
  // _editZoneRadius, _editZonePrice, _saveZone, _ringPreview, y _renderZoneCircles (que ya
  // estaba muerto sin llamadores). _editZone y _deleteZone QUEDAN: los usa Barrios.
  // El editor de anillos es Zonas V2 (abajo).

  async function _editZone(id) {
    const z = _zones.find(z => z.id === id);
    if (!z) return;
    const name = prompt('Nombre:', z.name);
    if (name === null) return;
    const color = prompt('Color:', z.color) || z.color;
    await _db.from('delivery_zones').update({ name, color }).eq('id', id);
    await _loadZones();
    if (_currentEditMode === 'barrios') _switchEditMode('barrios');
  }

  async function _deleteZone(id) {
    if (!confirm('¿Eliminar?')) return;
    await _db.from('delivery_zones').delete().eq('id', id);
    await _loadZones();
    if (_currentEditMode) _switchEditMode(_currentEditMode);
  }

  // ─── Mode 4: ZONAS V2 (la FÓRMULA genera los anillos) ──────
  // Spec: docs/SPEC-EDITOR-ZONAS-V2.md · branch f0/editor-zonas-v2 (NO mergear sin dale).
  // 4 números → 4-5 anillos en vivo. Editar un anillo suelto rompe la fórmula → manual
  // (la config actual de 7Tres7, Zona 0 con ajuste negativo, carga tal cual en manual).
  // Guarda sobre delivery_zones existente (update/insert; sobrantes se DESACTIVAN, no se
  // borran). El precio por anillo = base + surcharge; la fórmula se recuerda en localStorage.
  const Z2_LS_KEY = 'cadete_z2_formula_v1';
  // base 4000 = fallback; la fuente real es business_config.delivery_base_fee
  // (window.getTenantBaseFee del index, fix 30-jul $3500/$4000). Se resuelve
  // async y pisa el default apenas llega — los usos leen Z2_DEFAULTS.base tarde.
  const Z2_DEFAULTS = { base: 4000, reach: 1000, step: 500, inc: 500, count: 5 };
  try { window.getTenantBaseFee && window.getTenantBaseFee().then(v => { if (v > 0) Z2_DEFAULTS.base = v; }); } catch (_) {}
  let _z2 = null;          // { base, reach, step, inc, count, mode:'formula'|'manual', rings:[{name,radius,price,color,id?}], dirty }
  let _z2Layers = [];      // circles + price labels propios (se limpian en cada redraw / switch)
  let _z2ByIdx = {};       // ringIdx → {circle,label,handle} para el preview en vivo de los inputs

  function _z2LoadFormulaLS() {
    try {
      const s = JSON.parse(localStorage.getItem(Z2_LS_KEY));
      // Migración 30-jul: 3500 era el DEFAULT viejo horneado en localStorage antes
      // de la suba a $4000 — se descarta para que caiga al default actual (DB).
      // Un 3500 elegido a propósito en el editor post-30-jul se re-guarda y persiste
      // (esta poda solo corre sobre lo ya guardado con el default viejo una vez,
      // porque al guardar de nuevo el valor vuelve a escribirse explícito).
      if (s && s.base === 3500) delete s.base;
      if (s && (s.base == null || s.base > 0)) return s;
    } catch (_) {}
    return null;
  }

  // Fit: ¿las zonas existentes SON una fórmula? (paso de radio constante, incremento de
  // precio constante y primer recargo 0). Si no → modo manual con los anillos tal cual.
  function _z2FitFormula(circles) {
    if (circles.length < 2) return null;
    const dr = circles[1].polygon.radius - circles[0].polygon.radius;
    const di = (circles[1].surcharge || 0) - (circles[0].surcharge || 0);
    if ((circles[0].surcharge || 0) !== 0 || dr <= 0) return null;
    for (let i = 1; i < circles.length; i++) {
      if (circles[i].polygon.radius - circles[i - 1].polygon.radius !== dr) return null;
      if (((circles[i].surcharge || 0) - (circles[i - 1].surcharge || 0)) !== di) return null;
    }
    return { reach: circles[0].polygon.radius, step: dr, inc: di, count: circles.length };
  }

  function _initZonas2Mode() {
    // SIN plano-gp.png acá (decisión 3-jul): la capa histórica de Pico es decorativa (cero
    // referencias funcionales) y ensucia la lectura de los anillos. Vive en Mapa/Zonas/Barrios.
    // REMOCIÓN DEFENSIVA además de la del _switchEditMode: garantiza v2 100% limpio de
    // overlays fijos por CUALQUIER camino de entrada (ej. el re-init post-guardado).
    if (_planoOverlay) { _map.removeLayer(_planoOverlay); _planoOverlay = null; }
    // Transición ATÓMICA (fix 15-jul): limpiar SIEMPRE las capas propias (v2) + las de otros sub-modos/tabs
    // antes de dibujar. Reentrar al editor (o venir de Perfil/Fleet) nunca debe apilar anillos.
    _z2ClearLayers();
    _clearEditorLayers();
    // Base CLARA (Voyager) mientras dure el sub-modo; al salir se restaura la anterior.
    if (_baseLayers) {
      const claro = _baseLayers['Claro'];
      const prev = Object.values(_baseLayers).find(l => l !== claro && _map.hasLayer(l)) || null;
      if (prev) _map.removeLayer(prev);
      if (!_map.hasLayer(claro)) claro.addTo(_map);
      _mapModeCleanup = () => {
        if (prev && _map.hasLayer(claro)) { _map.removeLayer(claro); prev.addTo(_map); }
      };
    }
    const ls = _z2LoadFormulaLS();
    const base = ls?.base ?? Z2_DEFAULTS.base;
    const circles = _zones.filter(z => z.polygon?.type === 'circle')
      .sort((a, b) => (a.polygon.radius || 0) - (b.polygon.radius || 0));

    if (!circles.length) {
      _z2 = { ...Z2_DEFAULTS, ...(ls || {}), mode: 'formula', rings: [], dirty: false };
      _z2GenRings();
    } else {
      const fit = _z2FitFormula(circles);
      if (fit) {
        _z2 = { base, ...fit, mode: 'formula', rings: [], dirty: false };
        _z2GenRings(circles); // conserva nombres/colores/ids existentes por índice
      } else {
        // Caso 7Tres7 actual: no es fórmula → manual, carga TAL CUAL (nada se rompe)
        _z2 = {
          base, reach: Z2_DEFAULTS.reach, step: Z2_DEFAULTS.step, inc: Z2_DEFAULTS.inc,
          count: circles.length, mode: 'manual', dirty: false,
          rings: circles.map(z => ({ name: z.name, radius: z.polygon.radius, price: base + (z.surcharge || 0), color: z.color || '#3b82f6', id: z.id })),
        };
      }
    }
    _z2BindUI();
    _z2Redraw();
    _z2RenderList();
    _z2SyncUI();

    // Encuadre: en desktop el panel es sidebar izquierda (380px, CSS @media) → los anillos se
    // centran en el área visible a la derecha (paddingTopLeft compensa la columna). Mobile: normal.
    try {
      const maxR = Math.max(..._z2.rings.map(r => r.radius), 500);
      const dLat = maxR / 111320;
      const dLng = maxR / (111320 * Math.cos(LOCAL_7TRES7[0] * Math.PI / 180));
      const bounds = L.latLngBounds(
        [LOCAL_7TRES7[0] - dLat, LOCAL_7TRES7[1] - dLng],
        [LOCAL_7TRES7[0] + dLat, LOCAL_7TRES7[1] + dLng]);
      const desktop = window.innerWidth >= 768;
      _map.fitBounds(bounds, { paddingTopLeft: desktop ? [400, 20] : [20, 20], paddingBottomRight: [20, 20] });
      setTimeout(() => _map && _map.invalidateSize(), 150);
    } catch (_) {}
  }

  function _z2GenRings(existing) {
    const ex = existing || _zones.filter(z => z.polygon?.type === 'circle')
      .sort((a, b) => (a.polygon.radius || 0) - (b.polygon.radius || 0));
    _z2.rings = [];
    for (let i = 0; i < _z2.count; i++) {
      _z2.rings.push({
        name: ex[i]?.name || (i === 0 ? 'Base' : 'Zona ' + i),
        radius: _z2.reach + i * _z2.step,
        price: _z2.base + i * _z2.inc,
        color: ex[i]?.color || COLOR_OPTIONS[Math.min(i, COLOR_OPTIONS.length - 1)],
        id: ex[i]?.id,
      });
    }
  }

  function _z2BindUI() {
    const bind = (id, key, min) => {
      const el = document.getElementById(id);
      el.value = _z2[key];
      el.oninput = () => {
        const v = parseInt(el.value, 10);
        if (!Number.isFinite(v) || v < min) return;
        _z2[key] = v;
        if (_z2.mode === 'formula') _z2GenRings();
        // manual: el base no toca los precios absolutos de los anillos — solo re-referencia el recargo al guardar
        _z2SetDirty();
        _z2Redraw(); _z2RenderList();
      };
    };
    bind('z2-base', 'base', 0);
    bind('z2-reach', 'reach', 200);
    bind('z2-step', 'step', 100);
    bind('z2-inc', 'inc', 0);

    document.getElementById('z2-add-ring').onclick = () => {
      if (_z2.mode === 'formula') { _z2.count++; _z2GenRings(); }
      else {
        const last = _z2.rings[_z2.rings.length - 1];
        _z2.rings.push({
          name: 'Zona ' + _z2.rings.length,
          radius: (last?.radius || _z2.reach) + _z2.step,
          price: (last?.price || _z2.base) + _z2.inc,
          color: COLOR_OPTIONS[Math.min(_z2.rings.length, COLOR_OPTIONS.length - 1)],
        });
      }
      _z2SetDirty(); _z2Redraw(); _z2RenderList();
    };

    document.getElementById('z2-back-to-formula').onclick = () => {
      if (!confirm('Volver a fórmula regenera TODOS los anillos con los 4 números de arriba. ¿Seguimos?')) return;
      _z2.mode = 'formula';
      _z2GenRings();
      _z2SetDirty(); _z2Redraw(); _z2RenderList(); _z2SyncUI();
    };

    document.getElementById('z2-save').onclick = _z2Save;
  }

  function _z2SyncUI() {
    const badge = document.getElementById('z2-mode-badge');
    const back = document.getElementById('z2-back-to-formula');
    const formula = _z2.mode === 'formula';
    badge.textContent = formula ? 'ƒ Fórmula' : '✋ Manual';
    badge.className = 'text-xs px-2 py-0.5 rounded-full font-semibold ' +
      (formula ? 'bg-blue-500/20 text-blue-300' : 'bg-amber-500/20 text-amber-300');
    back.classList.toggle('hidden', formula);
    // En manual los 3 campos geométricos de la fórmula quedan apagados (el base sigue vivo:
    // es la referencia del recargo al guardar y del precio mostrado). El tooltip explica POR QUÉ
    // están apagados — a Nico le costó descubrirlo (3-jul), al cliente futuro le costaría más.
    ['z2-reach', 'z2-step', 'z2-inc'].forEach(id => {
      const el = document.getElementById(id);
      el.disabled = !formula;
      const lbl = el.closest('label');
      lbl.style.opacity = formula ? '' : '0.35';
      lbl.title = formula ? '' : 'Estás en Manual — ↺ Volver a fórmula para usar estos campos';
    });
    document.getElementById('z2-save').disabled = !_z2.dirty;
  }

  function _z2SetDirty() {
    _z2.dirty = true;
    document.getElementById('z2-save').disabled = false;
  }

  // Editar un anillo suelto (número O drag del borde) pasa a manual AUTOMÁTICO con aviso
  // visual (badge ✋ + toast) — sin confirm: "↺ Volver a fórmula" es la vuelta atrás.
  function _z2ToManual() {
    if (_z2.mode === 'manual') return true;
    _z2.mode = 'manual';
    _z2SyncUI();
    _showToast('✋ Modo manual — la fórmula quedó rota (↺ Volver a fórmula la regenera)');
    return true;
  }

  // REGLA DE SANIDAD: los anillos no se cruzan. Límites del anillo i contra sus vecinos
  // por orden actual (paso mínimo 50 m entre bordes).
  function _z2RadiusBounds(i) {
    const prev = _z2.rings[i - 1];
    const next = _z2.rings[i + 1];
    return {
      min: prev ? prev.radius + 50 : 100,
      max: next ? next.radius - 50 : 20000,
    };
  }

  function _z2ClearLayers() {
    _z2Layers.forEach(l => { try { _map.removeLayer(l); } catch (_) {} });
    _z2Layers = [];
    _z2ByIdx = {};
  }

  function _z2Redraw() {
    _z2ClearLayers();
    // Grandes atrás, chicos adelante. Precio flotando en el borde norte de cada anillo.
    // fillOpacity bajo (0.02): con 5 anillos apilados, 0.07 acumulaba en el centro y tapaba
    // las cuadras del mapa claro. El color lo llevan el trazo, el precio y el handle.
    const sorted = _z2.rings.slice().sort((a, b) => b.radius - a.radius);
    sorted.forEach(r => {
      const circle = L.circle(LOCAL_7TRES7, {
        radius: r.radius, color: r.color, weight: 2.5, fillColor: r.color, fillOpacity: 0.02,
      }).addTo(_map);
      _z2Layers.push(circle);
      const labelLat = LOCAL_7TRES7[0] + (r.radius / 111320);
      const label = L.marker([labelLat, LOCAL_7TRES7[1]], {
        interactive: false,
        icon: L.divIcon({
          className: '',
          html: `<div style="transform:translate(-50%,-50%);background:${r.color}e6;color:#fff;font:700 11px/1 system-ui;padding:3px 8px;border-radius:999px;white-space:nowrap;box-shadow:0 1px 4px rgba(0,0,0,.5)">$${r.price.toLocaleString('es-AR')}</div>`,
          iconSize: null,
        }),
      }).addTo(_map);
      _z2Layers.push(label);

      // Handle arrastrable en el borde este — AGRANDA/ACHICA el anillo (el centro queda
      // clavado en el local, nunca se pide). Bidireccional: el drag actualiza el número de
      // la lista EN VIVO y editar el número redibuja el círculo. Reglas: paso de 50 m ·
      // clamp anti-cruce contra los anillos vecinos (feedback visual al tocar el tope:
      // borde punteado + handle rojo) · soltar = edición individual → manual automático.
      // Hit area 34px (uso con dedo desde el celular), punto visible 16px.
      const mPerDegLng = 111320 * Math.cos(LOCAL_7TRES7[0] * Math.PI / 180);
      const ringIdx = _z2.rings.indexOf(r);
      const handle = L.marker([LOCAL_7TRES7[0], LOCAL_7TRES7[1] + r.radius / mPerDegLng], {
        draggable: true,
        icon: L.divIcon({
          className: '',
          html: `<div style="transform:translate(-50%,-50%);width:34px;height:34px;display:flex;align-items:center;justify-content:center;cursor:ew-resize" title="Arrastrá para agrandar/achicar ${_esc(r.name)}"><div data-z2dot="${ringIdx}" style="width:16px;height:16px;border-radius:50%;background:#fff;border:3px solid ${r.color};box-shadow:0 1px 4px rgba(0,0,0,.6)"></div></div>`,
          iconSize: null,
        }),
      }).addTo(_map);
      handle.on('drag', () => {
        const p = handle.getLatLng();
        const raw = Math.round(_map.distance(L.latLng(LOCAL_7TRES7[0], LOCAL_7TRES7[1]), p) / 50) * 50;
        const b = _z2RadiusBounds(ringIdx);
        const radius = Math.min(b.max, Math.max(b.min, raw));
        const clamped = raw !== radius;
        handle._z2LiveRadius = radius;
        circle.setRadius(radius);
        circle.setStyle({ dashArray: clamped ? '4 6' : null, weight: clamped ? 3.5 : 2.5 });
        const dot = document.querySelector(`[data-z2dot="${ringIdx}"]`);
        if (dot) dot.style.borderColor = clamped ? '#ef4444' : r.color;
        label.setLatLng([LOCAL_7TRES7[0] + radius / 111320, LOCAL_7TRES7[1]]);
        // Sync en vivo con el input numérico de la fila (bidireccional de verdad)
        const field = document.querySelector(`input[data-z2r="${ringIdx}"]`);
        if (field) field.value = radius;
      });
      handle.on('dragend', () => {
        const radius = handle._z2LiveRadius;
        if (!radius || radius === r.radius) { _z2Redraw(); _z2RenderList(); return; }
        _z2ToManual(); // edición individual → manual automático (aviso visual, sin confirm)
        r.radius = radius;
        _z2SetDirty(); _z2Redraw(); _z2RenderList();
      });
      _z2Layers.push(handle);
      _z2ByIdx[ringIdx] = { circle, label, handle };
    });
  }

  // Filas con INPUTS NUMÉRICOS de verdad (no prompt(): el PWA/celular los bloquea — reporte
  // de Nico 3-jul "no puedo modificar"). Tipeás y el círculo se redibuja al instante con las
  // mismas reglas del drag: anti-cruce contra vecinos + paso de 50 m. Editar acá en modo
  // fórmula pasa a manual automático (misma regla que el drag).
  function _z2RenderList() {
    const el = document.getElementById('z2-ring-list');
    if (!el) return;
    const inputCls = 'input-dark rounded px-1.5 py-0.5 text-sm font-semibold text-right';
    el.innerHTML = _z2.rings.map((r, i) => `
      <div class="flex items-center justify-between py-1 px-2 rounded gap-2" style="background:${r.color}12;border-left:3px solid ${r.color}">
        <div class="flex items-center gap-2 min-w-0">
          <div class="w-3 h-3 rounded-full shrink-0" style="background:${r.color}"></div>
          <span class="text-sm text-slate-200 truncate">${_esc(r.name)}</span>
        </div>
        <div class="flex items-center gap-1.5 shrink-0">
          <span class="text-[10px] text-slate-500">hasta</span>
          <input type="number" inputmode="numeric" data-z2r="${i}" value="${r.radius}" min="100" max="20000" step="50"
            oninput="EncargadoModule._z2InputPreview(${i},'radius',this)" onchange="EncargadoModule._z2InputCommit(${i},'radius',this)"
            class="${inputCls} w-[4.5rem]" title="Metros desde el local (Enter para aplicar; pasa a manual)">
          <span class="text-[10px] text-slate-500">m ·</span>
          <span class="text-sm" style="color:${r.color}">$</span>
          <input type="number" inputmode="numeric" data-z2p="${i}" value="${r.price}" min="0" step="100"
            oninput="EncargadoModule._z2InputPreview(${i},'price',this)" onchange="EncargadoModule._z2InputCommit(${i},'price',this)"
            class="${inputCls} w-[4.5rem]" style="color:${r.color}" title="Precio de envío en esta zona (Enter para aplicar; pasa a manual)">
          <button onclick="EncargadoModule._z2DeleteRing(${i})" class="text-xs px-2 py-0.5 rounded text-red-400 hover:bg-red-500/10" title="Quitar anillo">×</button>
        </div>
      </div>`).join('');
  }

  // Preview EN VIVO mientras tipeás: mueve el círculo/etiqueta sin commitear ni re-renderizar
  // la lista (para no perder el foco del input). Radio fuera de límites → borde rojo (anti-cruce).
  function _z2InputPreview(i, field, el) {
    const r = _z2.rings[i]; const ly = _z2ByIdx[i];
    const v = parseInt(el.value, 10);
    if (!r || !ly || !Number.isFinite(v)) return;
    if (field === 'radius') {
      const b = _z2RadiusBounds(i);
      const clamped = v < b.min || v > b.max;
      el.style.borderColor = clamped ? '#ef4444' : '';
      el.title = clamped ? `Anti-cruce: entre ${b.min} y ${b.max} m` : '';
      const shown = Math.min(b.max, Math.max(b.min, v));
      ly.circle.setRadius(shown);
      ly.circle.setStyle({ dashArray: clamped ? '4 6' : null });
      ly.label.setLatLng([LOCAL_7TRES7[0] + shown / 111320, LOCAL_7TRES7[1]]);
      const mPerDegLng = 111320 * Math.cos(LOCAL_7TRES7[0] * Math.PI / 180);
      ly.handle.setLatLng([LOCAL_7TRES7[0], LOCAL_7TRES7[1] + shown / mPerDegLng]);
    } else {
      if (v < 0) return;
      ly.label.setIcon(L.divIcon({
        className: '',
        html: `<div style="transform:translate(-50%,-50%);background:${r.color}e6;color:#fff;font:700 11px/1 system-ui;padding:3px 8px;border-radius:999px;white-space:nowrap;box-shadow:0 1px 4px rgba(0,0,0,.5)">$${v.toLocaleString('es-AR')}</div>`,
        iconSize: null,
      }));
    }
  }

  // Commit al confirmar (Enter/blur): redondeo a 50 m + clamp anti-cruce + manual automático.
  function _z2InputCommit(i, field, el) {
    const r = _z2.rings[i];
    if (!r) return;
    let v = parseInt(el.value, 10);
    if (field === 'radius') {
      if (!Number.isFinite(v)) { el.value = r.radius; _z2Redraw(); return; }
      const b = _z2RadiusBounds(i);
      v = Math.min(b.max, Math.max(b.min, Math.round(v / 50) * 50));
      el.value = v;
      if (v === r.radius) { _z2Redraw(); return; }
      _z2ToManual();
      r.radius = v;
    } else {
      if (!Number.isFinite(v) || v < 0) { el.value = r.price; _z2Redraw(); return; }
      if (v === r.price) return;
      _z2ToManual();
      r.price = v;
    }
    _z2SetDirty(); _z2Redraw(); _z2RenderList();
  }

  function _z2DeleteRing(i) {
    const r = _z2.rings[i];
    if (!r) return;
    if (_z2.mode === 'formula') {
      if (i !== _z2.rings.length - 1) { if (!_z2ToManual()) return; }
      else if (_z2.count > 1) { _z2.count--; _z2GenRings(); _z2SetDirty(); _z2Redraw(); _z2RenderList(); return; }
      else return; // no dejar el editor sin anillos
    }
    _z2.rings.splice(i, 1);
    _z2SetDirty(); _z2Redraw(); _z2RenderList();
  }

  // F0 fix multi-tenant (16-jul): centro de los anillos = el del TENANT logueado, no 7Tres7.
  // 1) centro de sus anillos existentes (insert_merchant siempre crea zonas centradas en el
  //    local del alta → todo tenant onboardeado tiene esto); 2) fallback: centro actual del
  //    mapa (tenant sin zonas, caso raro); 3) último recurso: LOCAL_7TRES7 (solo aplica si
  //    el mapa no está — en la práctica solo el tenant 7Tres7 llega acá).
  function _z2Center() {
    const withCenter = _zones.find(z => z.polygon?.type === 'circle' && Array.isArray(z.polygon.center));
    if (withCenter) return withCenter.polygon.center;
    try { const c = _map.getCenter(); return [c.lat, c.lng]; } catch (_) { return LOCAL_7TRES7; }
  }

  async function _z2Save() {
    if (!_z2?.dirty) return;
    const rings = _z2.rings.slice().sort((a, b) => a.radius - b.radius);
    if (!rings.length) { alert('No podés guardar sin anillos.'); return; }
    const existing = _zones.filter(z => z.polygon?.type === 'circle')
      .sort((a, b) => (a.polygon.radius || 0) - (b.polygon.radius || 0));
    const toDeactivate = existing.length - rings.length;
    const resumen = rings.map(r => `· ${r.name}: hasta ${r.radius}m → $${r.price.toLocaleString('es-AR')} (recargo ${r.price - _z2.base >= 0 ? '+' : ''}$${(r.price - _z2.base).toLocaleString('es-AR')})`).join('\n');
    if (!confirm(`Guardar ${rings.length} anillos sobre delivery_zones:\n${resumen}\n${toDeactivate > 0 ? `\n⚠️ ${toDeactivate} zona(s) sobrante(s) se DESACTIVAN (no se borran).` : ''}\n¿Confirmás?`)) return;

    const ops = [];
    rings.forEach((r, i) => {
      const surcharge = r.price - _z2.base;
      if (existing[i]) {
        ops.push(_db.from('delivery_zones').update({
          name: r.name, surcharge, color: r.color,
          polygon: { ...existing[i].polygon, radius: r.radius }, is_active: true, sort_order: i + 1,
        }).eq('id', existing[i].id));
      } else {
        // F0 fix multi-tenant (16-jul): estampar business_id (sin esto la zona nueva nace
        // NULL → invisible para el propio tenant y rechazada post-RLS-enforcing) + centro
        // del tenant (era LOCAL_7TRES7 hardcodeado → corrompía los anillos de otro negocio).
        ops.push(_db.from('delivery_zones').insert({
          name: r.name, surcharge, color: r.color, business_id: _bizId,
          polygon: { type: 'circle', center: _z2Center(), radius: r.radius }, is_active: true, sort_order: i + 1,
        }));
      }
    });
    for (let i = rings.length; i < existing.length; i++) {
      ops.push(_db.from('delivery_zones').update({ is_active: false }).eq('id', existing[i].id));
    }
    const results = await Promise.all(ops);
    const bad = results.find(r => r.error);
    if (bad) { alert('Error guardando: ' + bad.error.message); return; }
    try { localStorage.setItem(Z2_LS_KEY, JSON.stringify({ base: _z2.base, reach: _z2.reach, step: _z2.step, inc: _z2.inc, count: _z2.count, mode: _z2.mode })); } catch (_) {}
    await _loadZones();
    _showToast('✅ Zonas guardadas (' + rings.length + ' anillos)');
    _z2ClearLayers();
    _initZonas2Mode(); // recarga fresco desde DB → dirty=false, botón apagado
  }

  // ─── Mode 3: BARRIOS (polygons/rectangles) ─────────────────
  function _initBarriosMode() {
    _showPlano(0.25);
    _renderCircles(0.02, false);  // Círculos muy suaves, sin labels
    _renderBarrioPolygons();
    _renderBarrioList();

    if (window.L.Control.Draw) {
      _drawControl = new L.Control.Draw({
        position: 'topleft',
        draw: {
          polygon: { shapeOptions: { color: '#a78bfa', fillOpacity: 0.1, weight: 2 } },
          rectangle: { shapeOptions: { color: '#a78bfa', fillOpacity: 0.1, weight: 2 } },
          polyline: false, circle: false, circlemarker: false, marker: false
        },
        edit: { featureGroup: _drawnItems, remove: true }
      });
      _map.addControl(_drawControl);

      _map.off('draw:created').on('draw:created', async (e) => {
        const layer = e.layer;
        _drawnItems.addLayer(layer);
        let coords;
        if (layer instanceof L.Rectangle) {
          const b = layer.getBounds();
          coords = { type: 'rectangle', bounds: [[b.getSouth(), b.getWest()], [b.getNorth(), b.getEast()]] };
        } else {
          coords = layer.getLatLngs()[0].map(ll => [ll.lat, ll.lng]);
        }
        const name = prompt('Nombre del barrio:');
        if (!name) { _drawnItems.removeLayer(layer); return; }
        const color = prompt('Color (#hex):', '#a78bfa') || '#a78bfa';

        await _db.from('delivery_zones').insert({
          name, surcharge: 0, color, polygon: coords, is_active: true,
          sort_order: _zones.length + 1, description: 'barrio'
        });
        await _loadZones();
        _switchEditMode('barrios');
      });
    }
  }

  function _renderBarrioPolygons() {
    _zones.filter(z => z.description === 'barrio' && z.polygon).forEach(z => {
      let layer;
      if (z.polygon.type === 'rectangle' && z.polygon.bounds) {
        layer = L.rectangle(z.polygon.bounds, {
          color: z.color, weight: 2, fillColor: z.color, fillOpacity: 0.1
        });
      } else if (Array.isArray(z.polygon)) {
        layer = L.polygon(z.polygon, {
          color: z.color, weight: 2, fillColor: z.color, fillOpacity: 0.1
        });
      } else return;

      layer.addTo(_map);
      layer.bindTooltip(z.name, { permanent: true, direction: 'center', className: 'barrio-label' });
      _barrioLayers.push({ layer, barrio: z });
    });
  }

  function _renderBarrioList() {
    const el = document.getElementById('enc-barrio-list');
    if (!el) return;
    const barrios = _zones.filter(z => z.description === 'barrio');
    if (!barrios.length) {
      el.innerHTML = '<div class="text-xs text-slate-500 py-2 text-center">Sin barrios — dibujá el primero</div>';
      return;
    }
    el.innerHTML = barrios.map(z => {
      return `<div class="flex items-center justify-between py-1.5 px-2 rounded" style="background:${z.color}12;border-left:3px solid ${z.color}">
        <span class="text-sm text-slate-200">${_esc(z.name)}</span>
        <div class="flex gap-1">
          <button onclick="EncargadoModule._editZone('${z.id}')" class="text-xs px-1.5 py-0.5 rounded bg-white/5 text-slate-400 hover:bg-white/10">Editar</button>
          <button onclick="EncargadoModule._deleteZone('${z.id}')" class="text-xs px-1.5 py-0.5 rounded bg-red-500/10 text-red-400 hover:bg-red-500/20">×</button>
        </div>
      </div>`;
    }).join('');
  }

  // ─── Render all zones + barrios (for fleet/heatmap view) ───
  // Render solo círculos (zonas de precio)
  function _renderCircles(opacity, showLabels) {
    const rings = _zones.filter(z => z.polygon?.type === 'circle')
      .sort((a, b) => (b.polygon.radius || 0) - (a.polygon.radius || 0));
    rings.forEach(z => {
      const layer = L.circle(LOCAL_7TRES7, {
        radius: z.polygon.radius, color: z.color, weight: 2,
        fillColor: z.color, fillOpacity: opacity
      }).addTo(_map);
      if (showLabels) layer.bindTooltip(z.name, { permanent: true, direction: 'center', className: 'barrio-label' });
      layer.bindPopup(`<b>${_esc(z.name)}</b><br>+$${(z.surcharge||0).toLocaleString('es-AR')}`);
      _zoneLayers.push({ layer, zone: z });
    });
  }

  // Render solo barrios (polígonos/rectángulos)
  function _renderBarrios(opacity, showLabels) {
    _zones.filter(z => z.description === 'barrio' && z.polygon).forEach(z => {
      let layer;
      if (z.polygon.type === 'rectangle' && z.polygon.bounds) {
        layer = L.rectangle(z.polygon.bounds, {
          color: z.color, weight: 2, fillColor: z.color, fillOpacity: opacity
        });
      } else if (Array.isArray(z.polygon)) {
        layer = L.polygon(z.polygon, {
          color: z.color, weight: 2, fillColor: z.color, fillOpacity: opacity
        });
      }
      if (layer) {
        layer.addTo(_map);
        if (showLabels) layer.bindTooltip(z.name, { permanent: true, direction: 'center', className: 'barrio-label' });
        _barrioLayers.push({ layer, barrio: z });
      }
    });
  }

  // ─── Zones DB ──────────────────────────────────────────────
  async function _loadZones() {
    const { data } = await _db.from('delivery_zones').select('*').eq('is_active', true).eq('business_id', _bizId).order('sort_order');
    _zones = data || [];
  }

  // ─── Sidebar ───────────────────────────────────────────────
  function _startSidebarUpdates() {
    _updateSidebar();
    _sidebarInterval = setInterval(_updateSidebar, 15000);
  }

  async function _updateSidebar() {
    const { data: cadetes } = await _db.from('staff')
      .select('id, name, driver_status, total_deliveries')
      .in('role', ['cadete', 'Cadete']).eq('is_active', true).eq('business_id', _bizId).order('name');
    const todayIso = _startOfOperationalDayART(); // día operativo ART (6 AM), no medianoche
    const { data: todayOrders } = await _db.from('orders')
      .select('id, order_number, status, total, payment_method, driver_id, assigned_to, delivered_at, delivery_address, customer_notes, customer_id, customers(name, phone), created_at')
      .eq('delivery_type', 'delivery').eq('business_id', _bizId).gte('created_at', todayIso)
      .order('created_at', { ascending: false });
    const orders = todayOrders || [];
    const active = orders.filter(o => !o.delivered_at);
    const delivered = orders.filter(o => o.delivered_at);

    const cadeteEl = document.getElementById('enc-sidebar-cadetes');
    if (cadeteEl && cadetes) {
      // Fetch GPS freshness + phone + driver_status from staff
      const { data: staffGps } = await _db.from('staff')
        .select('id, last_location_at, phone, driver_status')
        .in('role', ['cadete', 'Cadete']).eq('is_active', true).eq('business_id', _bizId);
      const gpsMap = {};
      const phoneMap = {};
      const statusMap = {};
      (staffGps || []).forEach(s => {
        gpsMap[s.id] = s.last_location_at;
        phoneMap[s.id] = s.phone;
        statusMap[s.id] = s.driver_status;
      });

      // Accuracy del ultimo fix por cadete: detecta "ubicacion aproximada"
      // (permiso COARSE de Android 12+ en vez de PRECISE). Con accuracy de cientos/
      // miles de m el geofence nunca confirma y el pin no se mueve — el cadete reporta
      // pero la posicion es inutil. Distinto de "GPS frio" (no reporta hace rato).
      const accuracyMap = {};
      try {
        const { data: recentLocs } = await _db.from('delivery_locations')
          .select('driver_id, accuracy, created_at')
          .eq('business_id', _bizId)
          .order('created_at', { ascending: false })
          .limit(120);
        (recentLocs || []).forEach(l => {
          if (accuracyMap[l.driver_id] === undefined) accuracyMap[l.driver_id] = l.accuracy;
        });
      } catch (_) {}
      const COARSE_M = 150;

      // Semáforo de permisos GPS: último 'permissions_status' que reportó el wizard de cada cadete.
      // 🛡️ = los 3 permisos OK · ⚠️ = le falta config (y cuál). Así Nico ve quién necesita el wizard
      // SIN tocar teléfonos. (camino A)
      const permMap = {};
      try {
        const { data: perms } = await _db.from('gps_debug')
          .select('driver_id, info')
          .eq('info->>ev', 'permissions_status')
          .order('created_at', { ascending: false }).limit(60);
        (perms || []).forEach(p => {
          if (p.driver_id && permMap[p.driver_id] === undefined && p.info) {
            permMap[p.driver_id] = { loc: !!p.info.loc, bat: !!p.info.bat, pm: !!p.info.pm, pmBlocked: !!p.info.pm_blocked,
              pmState: p.info.pm_state || (p.info.pm_blocked ? 'na' : (p.info.pm ? 'seen' : 'pending')), model: p.info.model || null };
          }
        });
      } catch (_) {}

      // FASE 3: avisos de auto-entregado que NO se pudo confirmar (GPS mudo → wait, o dudoso) → Nico
      // los VE y marca a mano. Cubre el caso Manuel (GPS muere en ruta → el pedido queda sin auto-marca).
      let avisoHtml = '';
      try {
        const { data: avisos } = await _db.from('delivery_events')
          .select('order_id, event_type')
          .in('event_type', ['aviso_sin_confirmar', 'dudoso'])
          .eq('business_id', _bizId)
          .gte('created_at', todayIso);
        const seen = new Set();
        const avisoOrders = (avisos || [])
          .filter(e => { if (seen.has(e.order_id)) return false; seen.add(e.order_id); return true; })
          .map(e => active.find(o => o.id === e.order_id))   // solo los que siguen SIN entregar
          .filter(Boolean);
        if (avisoOrders.length) {
          avisoHtml = `<div style="margin-bottom:8px;padding:8px;background:rgba(239,68,68,0.12);border-left:3px solid #ef4444;border-radius:6px">
            <div style="font-size:11px;font-weight:700;color:#f87171;margin-bottom:4px">⚠️ No se pudo auto-confirmar (revisá / marcá a mano)</div>
            ${avisoOrders.map(o => `<div style="font-size:11px;color:#e5e5e5;padding:2px 0">#${o.order_number} &middot; ${_esc((o.customers && o.customers.name) || o.assigned_to || '')}</div>`).join('')}
          </div>`;
        }
      } catch (_) {}

      // Warning: cadetes online/busy con GPS frio >5min (probable WebView dormido)
      const _gpsSecAgo = c => {
        const at = gpsMap[c.id];
        return at ? Math.floor((Date.now() - new Date(at).getTime()) / 1000) : 99999999;
      };
      const staleAll = cadetes.filter(c => {
        const st = statusMap[c.id];
        if (st !== 'online' && st !== 'busy') return false;
        return _gpsSecAgo(c) > 300;
      });
      // Split honesto (v107): >24h sin señal NO es un incidente de GPS de hoy — es un
      // "online fantasma" (driver_status pegado en localStorage; ej. Cami figuraba online
      // desde mayo). Dejarlo en el banner ámbar todos los días = banner blindness.
      // El fantasma va aparte, en gris, con la data honesta de hace cuánto no reporta.
      const stale = staleAll.filter(c => _gpsSecAgo(c) <= 86400);
      const ghosts = staleAll.filter(c => _gpsSecAgo(c) > 86400);

      // Warning: cadetes que SI reportan reciente pero con ubicacion imprecisa
      const coarse = cadetes.filter(c => {
        const st = statusMap[c.id];
        if (st !== 'online' && st !== 'busy') return false;
        if (staleAll.includes(c)) return false; // ya cubierto por GPS frio / fantasma
        const acc = accuracyMap[c.id];
        return acc != null && acc > COARSE_M;
      });
      const staleHtml = stale.length ? `
        <div style="margin-bottom:8px;padding:8px;background:rgba(245,158,11,0.12);border-left:3px solid #f59e0b;border-radius:6px">
          <div style="font-size:11px;font-weight:700;color:#fbbf24;margin-bottom:4px">⚠️ GPS frío (online pero no reportan)</div>
          ${stale.map(c => {
            const phone = phoneMap[c.id];
            const waTxt = encodeURIComponent('Hola ' + (c.name||'') + ', tu GPS no está reportando a la app. Cerrá y volvé a abrir Cadete OK, y si seguís sin actualizar dejá la pantalla del cel prendida 🙏');
            const wa = phone ? 'https://wa.me/549' + String(phone).replace(/\D/g,'') + '?text=' + waTxt : null;
            return `<div style="display:flex;align-items:center;gap:6px;padding:3px 0">
              <span style="font-size:11px;color:#e5e5e5;flex:1">${_esc(c.name)}</span>
              ${wa ? `<a href="${wa}" target="_blank" rel="noopener" style="background:#25D366;color:white;font-size:10px;font-weight:600;padding:3px 8px;border-radius:4px;text-decoration:none">WhatsApp</a>` : '<span style="font-size:10px;color:#94a3b8">sin tel</span>'}
            </div>`;
          }).join('')}
        </div>` : '';

      const coarseHtml = coarse.length ? `
        <div style="margin-bottom:8px;padding:8px;background:rgba(249,115,22,0.12);border-left:3px solid #f97316;border-radius:6px">
          <div style="font-size:11px;font-weight:700;color:#fb923c;margin-bottom:4px">📡 GPS impreciso (ubicación aproximada)</div>
          ${coarse.map(c => {
            const phone = phoneMap[c.id];
            const acc = Math.round(accuracyMap[c.id]);
            const waTxt = encodeURIComponent('Hola ' + (c.name||'') + ', tu ubicación está en modo APROXIMADO (' + acc + 'm) y así no anda el auto-entregado ni la moto en vivo. Andá a Ajustes → Apps → 7Tres7 Cadete → Permisos → Ubicación y activá "Usar ubicación precisa" 🙏');
            const wa = phone ? 'https://wa.me/549' + String(phone).replace(/\D/g,'') + '?text=' + waTxt : null;
            return `<div style="display:flex;align-items:center;gap:6px;padding:3px 0">
              <span style="font-size:11px;color:#e5e5e5;flex:1">${_esc(c.name)} <span style="color:#fb923c">~${acc}m</span></span>
              ${wa ? `<a href="${wa}" target="_blank" rel="noopener" style="background:#25D366;color:white;font-size:10px;font-weight:600;padding:3px 8px;border-radius:4px;text-decoration:none">WhatsApp</a>` : '<span style="font-size:10px;color:#94a3b8">sin tel</span>'}
            </div>`;
          }).join('')}
        </div>` : '';

      // "Online fantasma": informativo gris, sin CTA urgente (no es un incidente de hoy).
      const ghostHtml = ghosts.length ? `
        <div style="margin-bottom:8px;padding:6px 8px;background:rgba(148,163,184,0.08);border-left:3px solid #475569;border-radius:6px">
          <div style="font-size:10px;font-weight:700;color:#94a3b8;margin-bottom:2px">🔘 Online fantasma (estado viejo, no está repartiendo)</div>
          ${ghosts.map(c => {
            const d = Math.floor(_gpsSecAgo(c) / 86400);
            const hace = _gpsSecAgo(c) >= 99999999 ? 'nunca reportó GPS' : `sin señal hace ${d} día${d === 1 ? '' : 's'}`;
            return `<div style="font-size:10px;color:#cbd5e1;padding:1px 0">${_esc(c.name)} · ${hace} — se corrige solo cuando reabra la app</div>`;
          }).join('')}
        </div>` : '';

      cadeteEl.innerHTML = avisoHtml + staleHtml + coarseHtml + ghostHtml + cadetes.map(c => {
        const color = _getCadeteColor(c.id);
        const mine = o => o.driver_id ? o.driver_id === c.id : o.assigned_to === c.name;
        const myActive = active.filter(mine).length;
        const myDone = delivered.filter(mine);
        const myTotal = myDone.reduce((s, o) => s + (Number(o.total) || 0), 0);

        // GPS signal indicator
        const lastAt = gpsMap[c.id];
        const secAgo = lastAt ? Math.floor((Date.now() - new Date(lastAt).getTime()) / 1000) : 99999;
        const gpsIcon = secAgo < 120 ? '\uD83D\uDFE2' : secAgo < 600 ? '\uD83D\uDFE1' : '\uD83D\uDD34';
        // Sem\u00E1foro HONESTO tri-estado: \uD83D\uDEE1\uFE0F verde = loc+bat REALES OK \u00B7 \uD83D\uDD27 \u00E1mbar = equipo limitado
        // (loc+bat OK pero pm 'na' = no mapeado tipo TCL, deep-sleep a mano) \u00B7 \u26A0\uFE0F rojo = falta config real (loc/bat).
        // pm queda FUERA del verde (no verificable por API). loc/bat son getters reales del plugin.
        const _pm = permMap[c.id];
        let permIcon = '';
        if (_pm) {
          if (!_pm.loc || !_pm.bat) {
            const t = `Falta config GPS:${_pm.loc?'':' ubicaci\u00F3n'}${_pm.bat?'':' bater\u00EDa'}`;
            permIcon = `<span title="${t}" style="font-size:10px;cursor:help">\u26A0\uFE0F</span>`;
          } else if (_pm.pmState === 'na') {
            const t = `Equipo ${_pm.model || '?'}: no soporta por software el ajuste de suspensi\u00F3n \u2014 confirmar a mano (Ajustes\u2192Apps\u2192Cadete OK\u2192Bater\u00EDa). Ubicaci\u00F3n+bater\u00EDa OK.`;
            permIcon = `<span title="${t}" style="font-size:10px;cursor:help">\uD83D\uDD27</span>`;
          } else {
            const t = `Permisos GPS OK (ubicaci\u00F3n+bater\u00EDa reales)` + (_pm.pmState === 'seen' ? ' \u00B7 suspensi\u00F3n: vista' : ' \u00B7 suspensi\u00F3n: pendiente');
            permIcon = `<span title="${t}" style="font-size:10px">\uD83D\uDEE1\uFE0F</span>`;
          }
        }

        return `<div class="flex items-center gap-2 py-1.5 cursor-pointer hover:bg-white/5 rounded px-1 -mx-1" data-cadete-id="${c.id}" data-cadete-name="${_esc(c.name)}">
          <div class="w-3 h-3 rounded-full shrink-0" style="background:${color};box-shadow:0 0 8px ${color}80"></div>
          <div class="flex-1 min-w-0">
            <div class="flex items-center gap-1">
              <span class="text-sm truncate" style="color:${color};font-weight:600">${_esc(c.name)}</span>
              <span style="font-size:8px">${gpsIcon}</span>${permIcon}
            </div>
            ${myDone.length ? `<div class="text-xs text-slate-400">${myDone.length} ent. &middot; $${myTotal.toLocaleString('es-AR')}</div>` : ''}
          </div>
          ${myActive ? `<span class="text-xs px-1.5 py-0.5 rounded" style="background:${color}22;color:${color}">${myActive}</span>` : ''}
        </div>`;
      }).join('');
      // Click handler: abre el detalle del cadete (= dibuja su recorrido de hoy).
      // Toggle: tocar el cadete YA seleccionado lo deselecciona y borra su recorrido.
      cadeteEl.querySelectorAll('[data-cadete-id]').forEach(el => {
        el.addEventListener('click', () => {
          const id = el.dataset.cadeteId;
          if (_selectedCadeteId === id) _deselectCadete();
          else _openCadeteDetail(id);
        });
      });
    }

    const activeEl = document.getElementById('enc-sidebar-active');
    if (activeEl) {
      activeEl.innerHTML = active.length ? active.map(o => {
        const name = _parseCustomerName(o);
        return `<div class="text-xs py-1.5 border-b border-white/5">
          <div class="flex justify-between"><span class="text-slate-200">#${o.order_number} ${_esc(name)}</span><span class="text-amber-400 font-medium">$${(o.total||0).toLocaleString('es-AR')}</span></div>
          <div class="text-slate-500 truncate">${_esc(o.delivery_address || '')}</div>
        </div>`;
      }).join('') : '<div class="text-xs text-slate-600 py-2">Sin pedidos activos</div>';
    }

    const statsEl = document.getElementById('enc-sidebar-stats');
    if (statsEl) {
      const rev = delivered.reduce((s, o) => s + (Number(o.total) || 0), 0);
      statsEl.innerHTML = `
        <div class="flex justify-between text-xs"><span class="text-slate-500">Entregados</span><span class="text-slate-200 font-bold">${delivered.length}</span></div>
        <div class="flex justify-between text-xs"><span class="text-slate-500">En curso</span><span class="text-amber-400 font-bold">${active.length}</span></div>
        <div class="flex justify-between text-xs"><span class="text-slate-500">Revenue</span><span class="text-emerald-400 font-bold">$${rev.toLocaleString('es-AR')}</span></div>`;
    }
  }

  // ─── Utils ─────────────────────────────────────────────────
  function _esc(s) { return String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m])); }
  function _normalizeKey(a) { return String(a||'').trim().toLowerCase().replace(/[.,;:#°\-]+/g,' ').replace(/\s+/g,' ').trim(); }
  function _parseCustomerName(o) {
    if (o.customer_notes) { const m = o.customer_notes.match(/Nombre:\s*([^|\n]+)/i); if (m) return m[1].trim(); }
    return o.customers?.name || 'Cliente';
  }
  function _formatItems(items) {
    let arr = items;
    if (typeof items === 'string') { try { arr = JSON.parse(items); } catch(_) { return _esc(items); } }
    if (!Array.isArray(arr) || !arr.length) return '';
    const lines = arr.slice(0, 8).map(it => {
      const q = it.quantity || it.qty || 1;
      const name = it.name || it.product_name || it.title || 'Item';
      return `${q}× ${_esc(String(name))}`;
    });
    const more = arr.length > 8 ? `<br>&hellip; +${arr.length - 8} más` : '';
    return lines.join('<br>') + more;
  }
  function _showToast(msg) {
    const old = document.querySelector('.toast');
    if (old) old.remove();
    const t = document.createElement('div');
    t.className = 'toast toast-success';
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => { t.style.opacity = '0'; setTimeout(() => t.remove(), 250); }, 2000);
  }

  // ─── Cadete Detail Panel (cierre de caja) ──────────────────
  // Fallback si el cadete no tiene staff.trip_fee cargado en DB.
  // Hasta el 2026-05-02 esta constante era $3000 hardcoded y la rendición
  // del encargado no reflejaba el aumento a $3500 que sí mostraba la vista
  // mobile del cadete (que sí leía staff.trip_fee). Caso real Cami 2 may.
  const BASE_PAY_FALLBACK = 4000; // 28-jul-2026: base $3.500 → $4.000 (pedido de Nico; DB trip_fee actualizado a la par)

  // CAD-BL-5: el filtro de turno se mantiene entre re-aperturas del panel.
  let _cadeteDetailShift = null; // null = todavía no se eligió, _openCadeteDetail usa _currentShift()

  async function _openCadeteDetail(cadeteId, shiftOverride) {
    const panel = document.getElementById('enc-cadete-detail');
    const body = document.getElementById('enc-det-body');
    if (!panel || !body) return;

    // Determinar shift activo: explícito > anterior > current shift por hora
    const shiftFilter = shiftOverride !== undefined
      ? shiftOverride
      : (_cadeteDetailShift !== null ? _cadeteDetailShift : _currentShift());
    _cadeteDetailShift = shiftFilter;

    const color = _getCadeteColor(cadeteId);

    // Fetch cadete info first (need name for order query)
    const { data: cadete } = await _db.from('staff')
      .select('id, name, phone, driver_status, last_location_at, trip_fee, business_id')
      .eq('id', cadeteId).single();
    if (!cadete) return;
    const cadeteTripFee = parseFloat(cadete.trip_fee ?? BASE_PAY_FALLBACK);

    // Then fetch orders using cadete name
    const todayIso = _startOfOperationalDayART(); // día operativo ART (6 AM), no medianoche
    const { data: allOrders } = await _db.from('orders')
      .select('id, order_number, delivery_address, customer_notes, items, total, payment_method, payment_details, driver_id, assigned_to, delivered_at, delivering_at, delivery_zone_id, delivery_problem_type, created_at')
      .eq('delivery_type', 'delivery').neq('status', 'cancelled')
      .gte('created_at', todayIso)
      .or(`driver_id.eq.${cadeteId},assigned_to.eq.${encodeURIComponent(cadete.name)}`)
      .order('created_at', { ascending: true });
    // Filtro de unicidad: si tiene driver_id, debe ser exactamente este cadete.
    // Si no tiene driver_id, confiamos en assigned_to === cadete.name.
    const ordersAll = (allOrders || []).filter(o => o.driver_id ? o.driver_id === cadeteId : o.assigned_to === cadete.name);
    // Filtro de turno: si shift='all' no filtra; si 'mediodia'/'noche' filtra por _shiftForOrder
    const orders = (shiftFilter === 'all')
      ? ordersAll
      : ordersAll.filter(o => _shiftForOrder(o) === shiftFilter);
    const delivered = orders.filter(o => o.delivered_at);
    const active = orders.filter(o => !o.delivered_at);

    // FASE 3: marcar cuáles entregas fueron AUTO (delivery_events) — visibilidad para Nico.
    let autoIds = new Set();
    try {
      const { data: ev } = await _db.from('delivery_events')
        .select('order_id').eq('event_type', 'auto_delivered').eq('driver_id', cadeteId).gte('created_at', todayIso);
      (ev || []).forEach(e => autoIds.add(e.order_id));
    } catch (_) {}
    const autoDelivered = delivered.filter(o => autoIds.has(o.id));

    // Filtrar el mapa a este cadete. Si cambió el cadete, el toggle de recorrido
    // arranca apagado (mapa limpio por defecto — 8-ago).
    if (_selectedCadeteId !== cadeteId) _trailOn = false;
    _selectedCadeteId = cadeteId;
    _updateFleet();

    // Header
    document.getElementById('enc-det-avatar').style.background = color;
    document.getElementById('enc-det-avatar').textContent = (cadete.name || '?').charAt(0);
    document.getElementById('enc-det-name').textContent = cadete.name;
    document.getElementById('enc-det-name').style.color = color;
    const secAgo = cadete.last_location_at ? Math.floor((Date.now() - new Date(cadete.last_location_at).getTime()) / 1000) : 99999;
    const signalTxt = secAgo < 120 ? 'GPS EN VIVO' : secAgo < 600 ? 'GPS hace ' + Math.floor(secAgo/60) + 'min' : 'SIN SEÑAL GPS';
    const signalCol = secAgo < 120 ? '#22c55e' : secAgo < 600 ? '#f59e0b' : '#ef4444';
    document.getElementById('enc-det-status').innerHTML = `${cadete.driver_status} &middot; <span style="color:${signalCol};font-weight:600">${signalTxt}</span>`;

    // Payment categories (cta_cte/otros propias — nunca dentro de efectivo, fix 18-ago)
    const totals = { efectivo: 0, mercadopago: 0, transferencia: 0, cta_cte: 0, otros: 0 };
    const counts = { efectivo: 0, mercadopago: 0, transferencia: 0, cta_cte: 0, otros: 0 };
    delivered.forEach(o => {
      _payParts(o).forEach(p => { totals[p.cat] += p.amount; counts[p.cat]++; });
    });

    // Zone bonuses/penalties (incluye surcharges negativos como Zona 0 = -$500)
    let zoneBonuses = 0;
    const zoneDetails = [];
    delivered.forEach(o => {
      if (o.delivery_zone_id) {
        const z = _zones.find(z => z.id === o.delivery_zone_id);
        if (z && z.surcharge !== 0) {
          zoneBonuses += z.surcharge;
          zoneDetails.push({ order: o.order_number, zone: z.name, surcharge: z.surcharge, color: z.color });
        }
      }
    });

    const basePay = delivered.length * cadeteTripFee;
    const cashTotal = totals.efectivo;
    const balance = cashTotal - basePay - zoneBonuses;

    // Build HTML
    let html = '';

    // Active orders (con botón ✏️ para editar dirección — item 2b)
    if (active.length) {
      html += `<div class="mb-3 p-2.5 rounded-lg" style="background:rgba(245,158,11,0.08);border:1px solid rgba(245,158,11,0.2)">
        <div class="text-xs text-amber-400 font-semibold mb-1">En curso (${active.length})</div>
        ${active.map(o => `<div class="flex items-center gap-2 py-0.5 px-1 rounded hover:bg-white/5">
          <div class="flex-1 min-w-0 text-xs text-slate-300 cursor-pointer truncate" data-order-id="${o.id}">#${o.order_number} &middot; ${_esc(_parseCustomerName(o))} &middot; ${_esc(o.delivery_address || '(sin dirección)')}</div>
          <button data-edit-addr="${o.id}" title="Editar dirección" class="text-xs px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 hover:bg-amber-500/30 shrink-0">✏️</button>
        </div>`).join('')}
      </div>`;
    }

    // CAD-BL-5: pills de turno (mediodía / noche / todo)
    const shiftPills = [
      { key: 'mediodia', label: 'Mediodía' },
      { key: 'noche', label: 'Noche' },
      { key: 'all', label: 'Todo el día' }
    ];
    html += `<div class="flex gap-1 mb-2 items-center">${shiftPills.map(s => `
      <button data-shift-pill="${s.key}" class="text-xs px-2 py-1 rounded font-semibold transition ${shiftFilter === s.key ? 'bg-blue-500 text-white' : 'bg-white/5 text-slate-400 hover:bg-white/10'}">${s.label}</button>
    `).join('')}
      <button data-trail-toggle title="Mostrar/ocultar el recorrido de hoy en el mapa" class="text-xs px-2 py-1 rounded font-semibold transition ml-auto ${_trailOn ? 'bg-emerald-500 text-white' : 'bg-white/5 text-slate-400 hover:bg-white/10'}">🧭 Recorrido</button>
    </div>`;

    // Delivered summary
    const turnoLabel = shiftFilter === 'mediodia' ? 'mediodía' : shiftFilter === 'noche' ? 'noche' : 'todo el día';
    html += `<div class="text-xs text-slate-500 uppercase tracking-wider mb-2 font-semibold">Entregas (${turnoLabel}): ${delivered.length}</div>`;
    if (autoDelivered.length) {
      html += `<div class="text-[11px] mb-2 px-2 py-1 rounded" style="background:rgba(16,185,129,.1);color:#6ee7b7;border:1px solid rgba(16,185,129,.25)">✅ Auto-entregados (${autoDelivered.length}): ${autoDelivered.map(o => '#' + o.order_number).join(' ')}</div>`;
    }

    // Payment breakdown (cta_cte/otros solo si tienen movimiento)
    const payCats = [
      { key: 'efectivo', label: 'Efectivo', icon: '\uD83D\uDCB5', color: '#22c55e' },
      { key: 'mercadopago', label: 'MercadoPago', icon: '\uD83D\uDD35', color: '#38bdf8' },
      { key: 'transferencia', label: 'Transferencia', icon: '\uD83D\uDFE3', color: '#a78bfa' },
      { key: 'cta_cte', label: 'Cta. Corriente', icon: '\uD83D\uDCD2', color: '#f59e0b', hideIfZero: true },
      { key: 'otros', label: 'Otros', icon: '\u2754', color: '#9ca3af', hideIfZero: true }
    ];
    html += `<div class="space-y-1 mb-3">`;
    payCats.forEach(p => {
      const t = totals[p.key], c = counts[p.key];
      if (p.hideIfZero && !c) return;
      html += `<div class="flex justify-between text-sm" style="color:${c ? p.color : '#475569'}">
        <span>${p.icon} ${p.label} <span style="opacity:0.5">(${c})</span></span>
        <span class="font-semibold">$${t.toLocaleString('es-AR')}</span>
      </div>`;
    });
    html += `</div>`;

    // Settlement calc
    html += `<div class="p-3 rounded-lg" style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08)">
      <div class="text-xs text-slate-500 uppercase tracking-wider mb-2 font-semibold">Rendicion</div>
      <div class="flex justify-between text-sm text-slate-300 mb-1">
        <span>Efectivo cobrado</span><span class="font-semibold">$${cashTotal.toLocaleString('es-AR')}</span>
      </div>
      <div class="flex justify-between text-sm text-red-400 mb-1">
        <span>Base ${delivered.length} entregas x $${cadeteTripFee.toLocaleString('es-AR')}</span><span>-$${basePay.toLocaleString('es-AR')}</span>
      </div>`;
    // Mostrar bloque si hay al menos un pedido con surcharge ≠ 0, independiente del neto.
    // Antes usabamos `zoneBonuses !== 0` y cuando positivos y negativos se compensaban exactamente (neto=0),
    // el desglose entero desaparecia aunque hubiera agregados reales por pedido.
    if (zoneDetails.length > 0) {
      const zonaLabel = zoneBonuses > 0 ? 'Extras por zona'
                       : zoneBonuses < 0 ? 'Descuento por zona'
                       : 'Extras/descuentos por zona';
      const zonaColor = zoneBonuses > 0 ? 'text-red-400'
                       : zoneBonuses < 0 ? 'text-emerald-400'
                       : 'text-slate-300';
      const zonaSign = zoneBonuses > 0 ? '-' : zoneBonuses < 0 ? '+' : '';
      html += `<div class="flex justify-between text-sm ${zonaColor} mb-1">
        <span>${zonaLabel}</span><span>${zonaSign}$${Math.abs(zoneBonuses).toLocaleString('es-AR')}</span>
      </div>`;
      // Zone detail siempre presente cuando hay surcharges, da trazabilidad al operador
      html += `<div class="ml-3 mb-1">`;
      zoneDetails.forEach(zd => {
        const zdSign = zd.surcharge >= 0 ? '+' : '';
        html += `<div class="flex justify-between text-xs" style="color:${zd.color}">
          <span>#${zd.order} &middot; ${_esc(zd.zone)}</span><span>${zdSign}$${zd.surcharge.toLocaleString('es-AR')}</span>
        </div>`;
      });
      html += `</div>`;
    }
    const balColor = balance > 0 ? '#22c55e' : balance < 0 ? '#ef4444' : '#94a3b8';
    const balLabel = balance > 0 ? 'Cadete rinde al local' : balance < 0 ? 'Local le debe al cadete' : 'A mano';
    html += `<div class="flex justify-between text-lg font-bold mt-2 pt-2" style="border-top:1px solid rgba(255,255,255,0.1);color:${balColor}">
        <span>Balance</span><span>${balance >= 0 ? '' : '-'}$${Math.abs(balance).toLocaleString('es-AR')}</span>
      </div>
      <div class="text-xs mt-1" style="color:${balColor}">${balLabel}</div>`;

    // CAD-BL-2a: botón cerrar turno (solo si turno específico + hay entregas)
    if (delivered.length && shiftFilter !== 'all') {
      html += `<button data-close-shift="1" class="w-full mt-3 py-2 rounded-lg font-bold text-sm bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30 border border-emerald-500/30 transition">
        🔒 Cerrar turno ${turnoLabel} de ${_esc(cadete.name)}
      </button>`;
    }
    // Pieza B (dale Nico 24-jul): imprimir el cierre en la impresora del local vía
    // print_jobs _raw_text (mismo camino que el ticket de cierre de Caja). Es LECTURA:
    // no cierra el turno, se puede tirar cuantas veces haga falta y en cualquier turno
    // (incluido "todo el día"). Requiere que el negocio tenga impresora configurada.
    if (delivered.length) {
      html += `<button data-print-cierre="1" class="w-full mt-2 py-2 rounded-lg font-bold text-sm bg-sky-500/20 text-sky-300 hover:bg-sky-500/30 border border-sky-500/30 transition">
        🖨️ Imprimir cierre ${turnoLabel} de ${_esc(cadete.name)}
      </button>`;
    }
    html += `</div>`;

    // Order history
    if (delivered.length) {
      html += `<div class="mt-3"><div class="text-xs text-slate-500 uppercase tracking-wider mb-1 font-semibold">Detalle entregas</div>`;
      delivered.forEach((o, idx) => {
        const zone = o.delivery_zone_id ? _zones.find(z => z.id === o.delivery_zone_id) : null;
        // CAD-BL-2c: si no tiene zona, badge clickeable para asignarla manualmente
        // Zona siempre clickeable (tanto para asignar como para cambiar)
        const zBadge = zone
          ? `<button data-set-zone="${o.id}" title="Cambiar zona" class="text-xs px-2 py-0.5 rounded font-semibold" style="background:${zone.color}22;color:${zone.color}">${_esc(zone.name)}${zone.surcharge ? ' +$' + zone.surcharge.toLocaleString('es-AR') : ''} ✏️</button>`
          : `<button data-set-zone="${o.id}" title="Asignar zona" class="text-xs px-2 py-0.5 rounded bg-blue-500/20 text-blue-300 hover:bg-blue-500/30 font-semibold">📍 Set zona</button>`;
        const problem = o.delivery_problem_type ? ' <span class="text-amber-400">⚠</span>' : '';
        const time = o.delivered_at ? new Date(o.delivered_at).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }) : '';
        const pCat = _payCategory(o.payment_method);
        const pColor = _isMixed(o) ? '#fb923c' : pCat === 'efectivo' ? '#22c55e' : pCat === 'mercadopago' ? '#38bdf8' : pCat === 'transferencia' ? '#a78bfa' : pCat === 'cta_cte' ? '#f59e0b' : '#9ca3af';
        html += `<div class="flex items-center justify-between py-1.5 text-sm hover:bg-white/5 rounded px-1" style="border-bottom:1px solid rgba(255,255,255,0.04)">
          <div class="flex items-center gap-2 flex-1 min-w-0 cursor-pointer" data-order-id="${o.id}">
            <span class="text-slate-500 text-xs w-10 shrink-0">${time}</span>
            <span class="text-slate-300 truncate">#${o.order_number} ${_esc(_parseCustomerName(o))}${problem}</span>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <button data-vespa-zone="${o.id}" title="Vespa sugiere zona" class="text-xs px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 hover:bg-amber-500/30">🐝</button>
            ${zBadge}
            <span class="font-semibold" style="color:${pColor}">${_isMixed(o) ? '<span class="text-xs opacity-70">' + _payParts(o).map(p => (p.cat === 'efectivo' ? 'Efec' : p.cat === 'mercadopago' ? 'MP' : p.cat === 'transferencia' ? 'Trans' : p.cat === 'cta_cte' ? 'CtaC' : 'Otro') + ' $' + p.amount.toLocaleString('es-AR')).join(' + ') + '</span> ' : ''}$${(Number(o.total)||0).toLocaleString('es-AR')}</span>
          </div>
        </div>`;
      });
      html += `</div>`;
    }

    body.innerHTML = html;
    panel.classList.remove('hidden');

    // Ancho ajustable persistente: el operador arrastra el borde derecho del panel
    // (resize:horizontal en el CSS) y recordamos el ancho elegido entre sesiones.
    try {
      const savedW = localStorage.getItem('enc_detail_width');
      if (savedW) panel.style.width = savedW;
      if (!panel._wBound) {
        panel._wBound = true;
        panel.addEventListener('mouseup', () => {
          try { if (panel.style.width) localStorage.setItem('enc_detail_width', panel.style.width); } catch (_) {}
        });
      }
    } catch (_) {}

    // Click en cualquier pedido (activo o delivered) del panel → focus en mapa
    body.querySelectorAll('[data-order-id]').forEach(el => {
      el.addEventListener('click', () => _focusOrder(el.dataset.orderId));
    });

    // CAD-BL-5: click en pill de turno → re-render con shift seleccionado
    body.querySelectorAll('[data-shift-pill]').forEach(el => {
      el.addEventListener('click', () => _openCadeteDetail(cadeteId, el.dataset.shiftPill));
    });

    // 🧭 Recorrido a demanda (8-ago): toggle del breadcrumb del cadete seleccionado.
    body.querySelector('[data-trail-toggle]')?.addEventListener('click', (ev) => {
      _trailOn = !_trailOn;
      const btn = ev.currentTarget;
      btn.classList.toggle('bg-emerald-500', _trailOn);
      btn.classList.toggle('text-white', _trailOn);
      btn.classList.toggle('bg-white/5', !_trailOn);
      btn.classList.toggle('text-slate-400', !_trailOn);
      _updateFleet();
    });

    // CAD-BL-2a: cerrar turno
    body.querySelector('[data-close-shift]')?.addEventListener('click', async () => {
      await _adminCloseShift(cadete, shiftFilter, delivered, totals, basePay, zoneBonuses, balance);
    });

    // Pieza B: imprimir cierre (todos los datos de rendición ya calculados están en el closure)
    body.querySelector('[data-print-cierre]')?.addEventListener('click', async () => {
      await _imprimirCierre(cadete, delivered, totals, counts, cadeteTripFee, basePay, zoneBonuses, zoneDetails, balance, shiftFilter);
    });

    // CAD-BL-2b: editar dirección de pedido activo
    body.querySelectorAll('[data-edit-addr]').forEach(el => {
      el.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        await _adminEditAddress(el.dataset.editAddr);
        _openCadeteDetail(cadeteId, shiftFilter); // reload
      });
    });

    // CAD-BL-2c: setear zona manualmente
    body.querySelectorAll('[data-set-zone]').forEach(el => {
      el.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        await _adminSetZone(el.dataset.setZone);
        _openCadeteDetail(cadeteId, shiftFilter); // reload
      });
    });

    // Sprint 5 (Vespa actúa): sugerir zona con IA
    body.querySelectorAll('[data-vespa-zone]').forEach(el => {
      el.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        await _vespaSuggestZone(el.dataset.vespaZone);
        _openCadeteDetail(cadeteId, shiftFilter); // reload
      });
    });
  }

  // ─── Imprimir cierre (Pieza B — dale Nico 24-jul) ────────────
  // Arma el ticket de rendición en TEXTO PLANO (32 columnas, ASCII — el print server
  // imprime raw_data._raw_text tal cual desde v3.7.0, sin pasar por buildFullTicket) y
  // lo encola como print_job a la impresora del negocio. Espejo del formato estándar
  // §6-ter (por contraparte no aplica acá: el panel es del local, todo rinde al local).
  function _cierreTicketText(c, delivered, totals, counts, fee, basePay, zoneBonuses, zoneDetails, balance, shift) {
    const W = 32;
    const m = (n) => '$' + Math.round(Number(n) || 0).toLocaleString('es-AR');
    const row = (l, r) => { l = String(l); r = String(r); const sp = Math.max(1, W - l.length - r.length); return l + ' '.repeat(sp) + r; };
    const sep = '-'.repeat(W), dbl = '='.repeat(W);
    const fecha = new Date().toLocaleDateString('es-AR', { weekday: 'short', day: '2-digit', month: '2-digit' });
    const turno = shift === 'mediodia' ? 'mediodia' : shift === 'noche' ? 'noche' : 'dia completo';
    const cobrado = (totals.efectivo || 0) + (totals.mercadopago || 0) + (totals.transferencia || 0) + (totals.cta_cte || 0) + (totals.otros || 0);
    const ganado = basePay + zoneBonuses;
    let t = '';
    t += dbl + '\n';
    t += '      CIERRE DE TURNO\n';
    t += '         Cadete OK\n';
    t += dbl + '\n';
    t += 'Cadete: ' + (c.name || '-') + '\n';
    t += 'Fecha:  ' + fecha + ' - ' + turno + '\n';
    t += 'Entregas: ' + delivered.length + '\n';
    t += sep + '\n';
    t += 'COBRADO POR SUS PEDIDOS:\n';
    if (counts.efectivo) t += row('  Efectivo (' + counts.efectivo + ')', m(totals.efectivo)) + '\n';
    if (counts.mercadopago) t += row('  MercadoPago (' + counts.mercadopago + ')', m(totals.mercadopago)) + '\n';
    if (counts.transferencia) t += row('  Transfer. (' + counts.transferencia + ')', m(totals.transferencia)) + '\n';
    if (counts.cta_cte) t += row('  Cta.Corriente (' + counts.cta_cte + ')', m(totals.cta_cte)) + '\n';
    if (counts.otros) t += row('  Otros (' + counts.otros + ')', m(totals.otros)) + '\n';
    t += row('  TOTAL COBRADO:', m(cobrado)) + '\n';
    t += sep + '\n';
    t += 'RENDICION (solo efectivo):\n';
    t += row('  Viajes ' + delivered.length + ' x ' + m(fee), m(basePay)) + '\n';
    if (zoneDetails.length) t += row('  Extras por zona', (zoneBonuses >= 0 ? '+' : '-') + m(Math.abs(zoneBonuses))) + '\n';
    t += row('  Total ganado', m(ganado)) + '\n';
    t += row('  Efectivo cobrado', m(totals.efectivo)) + '\n';
    t += dbl + '\n';
    // REGLA (Nico 22-jul): el cadete SOLO rinde efectivo - lo suyo (MP/transf. no pasan por el).
    if (balance > 0) { t += row('  TE RINDE AL LOCAL:', m(balance)) + '\n'; t += '  (MP/transf. no pasan por el)\n'; }
    else if (balance < 0) { t += row('  EL LOCAL LE DEBE:', m(-balance)) + '\n'; }
    else { t += '  CUADRADO (efectivo = lo suyo)\n'; }
    t += dbl + '\n';
    t += 'DETALLE ENTREGAS:\n';
    delivered.forEach(o => {
      const hora = o.delivered_at ? new Date(o.delivered_at).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }) : '--:--';
      const short = c => c === 'efectivo' ? 'Efec' : c === 'mercadopago' ? 'MP' : c === 'transferencia' ? 'Trans' : c === 'cta_cte' ? 'CtaC' : 'Otro';
      const catShort = _isMixed(o) ? _payParts(o).map(p => short(p.cat) + ' ' + m(p.amount)).join('+') : short(_payCategory(o.payment_method));
      t += row('  ' + hora + ' #' + o.order_number + ' ' + catShort, m(o.total)) + '\n';
    });
    t += dbl + '\n';
    t += '  Cadete OK - panel encargado\n';
    return t;
  }

  async function _imprimirCierre(cadete, delivered, totals, counts, fee, basePay, zoneBonuses, zoneDetails, balance, shift) {
    if (!delivered.length) { _showToast('Sin entregas para imprimir'); return; }
    // Impresora del negocio del cadete: la default activa (BARRA en 7Tres7). El print server
    // corre por Realtime/polling, así que encolar desde el panel (aun del celu de Nico) dispara
    // la impresión en el local.
    let printerId = null;
    try {
      const { data: prs } = await _db.from('printers')
        .select('id, is_default')
        .eq('business_id', cadete.business_id).eq('is_active', true)
        .order('is_default', { ascending: false }).limit(1);
      printerId = prs && prs[0] ? prs[0].id : null;
    } catch (_) {}
    if (!printerId) { _showToast('Este negocio no tiene impresora configurada'); return; }
    const t = _cierreTicketText(cadete, delivered, totals, counts, fee, basePay, zoneBonuses, zoneDetails, balance, shift);
    try {
      const { error } = await _db.from('print_jobs').insert([{
        printer_id: printerId, order_id: null, ticket_type: 'full_ticket',
        raw_data: { _raw_text: t, _manual_print: true, _cierre_ticket: true, order_number: 'CIERRE' },
        status: 'pending', attempts: 0, business_id: cadete.business_id,
      }]);
      if (error) throw error;
      _showToast('🖨️ Cierre enviado a imprimir');
    } catch (e) { _showToast('Error al imprimir: ' + (e.message || e)); }
  }

  // ─── Admin actions (item 2 backlog 5may) ────────────────────

  // Fecha del DÍA OPERATIVO en ART (arranca 6 AM). Espejo de _operationalDateART()
  // de index.html. BUG histórico ("el turno cierra a las 00"): este path usaba
  // new Date().toISOString() (UTC) → un cierre nocturno a las 21:00–23:59 ART
  // (00:00–02:59 UTC del día siguiente) quedaba datado el día siguiente, partiendo
  // la noche en dos fechas. Los 5 fixes previos sólo tocaron el self-close del
  // cadete (index.html); este cierre forzado del encargado quedó con el bug vivo.
  function _operationalDateART() {
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Argentina/Buenos_Aires',
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false
    });
    const parts = Object.fromEntries(fmt.formatToParts(new Date()).map(p => [p.type, p.value]));
    let y = parseInt(parts.year, 10), m = parseInt(parts.month, 10), d = parseInt(parts.day, 10);
    const h = parseInt(parts.hour, 10) % 24; // Intl puede devolver '24' a medianoche
    if (h < 6) {
      const dt = new Date(Date.UTC(y, m - 1, d));
      dt.setUTCDate(dt.getUTCDate() - 1);
      y = dt.getUTCFullYear(); m = dt.getUTCMonth() + 1; d = dt.getUTCDate();
    }
    return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }

  // Inicio del DÍA OPERATIVO en ART (6 AM) como ISO/UTC. Espejo de
  // startOfOperationalDayART() de index.html. BUG "a las 00 se cierran las cuentas
  // de los cadetes en el panel del encargado": _updateFleet/_updateSidebar/
  // _openCadeteDetail filtraban created_at >= medianoche calendario local, así a las
  // 00:00 ART los pedidos de la noche (19:00–23:59 de ayer) quedaban afuera y la
  // rendición/lista del cadete se vaciaba. El día operativo arranca 6 AM: si ahora es
  // antes de las 6 AM, arrancó AYER a las 6 AM.
  function _startOfOperationalDayART() {
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Argentina/Buenos_Aires',
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false
    });
    const parts = Object.fromEntries(fmt.formatToParts(new Date()).map(p => [p.type, p.value]));
    const y = parseInt(parts.year, 10), m = parseInt(parts.month, 10), d = parseInt(parts.day, 10);
    const h = parseInt(parts.hour, 10) % 24;
    let base = new Date(Date.UTC(y, m - 1, d));
    if (h < 6) base = new Date(base.getTime() - 24 * 3600 * 1000);
    const yy = base.getUTCFullYear();
    const mm = String(base.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(base.getUTCDate()).padStart(2, '0');
    return new Date(`${yy}-${mm}-${dd}T06:00:00-03:00`).toISOString();
  }

  // 2a: cierre forzado de turno desde el admin (solo el encargado).
  // Idempotente: si ya hay settlement (driver_id, date, shift), avisa y no duplica.
  async function _adminCloseShift(cadete, shift, delivered, totals, basePay, zoneBonuses, balance) {
    if (!delivered.length) return;
    if (shift === 'all') {
      _showToast('Elegí un turno específico (mediodía/noche) antes de cerrar');
      return;
    }
    const today = _operationalDateART();
    if (!confirm(`¿Cerrar turno ${shift} de ${cadete.name} con ${delivered.length} entregas?\n\nBalance: ${balance >= 0 ? '+' : '-'}$${Math.abs(balance).toLocaleString('es-AR')}`)) return;

    // Verificar duplicado
    const { data: existing } = await _db.from('delivery_settlements')
      .select('id, shift')
      .eq('driver_id', cadete.id)
      .eq('date', today);
    if ((existing || []).some(s => s.shift === shift)) {
      _showToast(`Ya hay un cierre de turno ${shift} para ${cadete.name} hoy. Editá manualmente si querés cambiarlo.`);
      return;
    }

    const { error } = await _db.from('delivery_settlements').insert({
      driver_id: cadete.id,
      settled_by: _session.id,
      date: today,
      shift,
      total_deliveries: delivered.length,
      cash_collected: Math.round(totals.efectivo || 0),
      transfer_collected: Math.round(totals.transferencia || 0),
      mp_collected: Math.round(totals.mercadopago || 0),
      // cta corriente + métodos no reconocidos: NO es efectivo, va aparte (fix 18-ago #5889)
      other_collected: Math.round((totals.cta_cte || 0) + (totals.otros || 0)),
      base_pay: Math.round(basePay),
      zone_bonuses: Math.round(zoneBonuses),
      balance: Math.round(balance),
      order_ids: delivered.map(o => o.id),
      notes: `Cierre forzado por admin ${_session.name || _session.phone}`,
    });
    if (error) {
      _showToast('Error: ' + error.message);
      return;
    }
    _showToast(`✅ Turno ${shift} cerrado para ${cadete.name}`);
  }

  // 2b: editar dirección de un pedido. Re-geocodea + reasigna zona automático.
  async function _adminEditAddress(orderId) {
    const { data: order } = await _db.from('orders')
      .select('id, order_number, delivery_address')
      .eq('id', orderId).single();
    if (!order) return;
    const newAddr = prompt(`Editar dirección del pedido #${order.order_number}:\n\nDirección actual:\n${order.delivery_address || '(vacía)'}`, order.delivery_address || '');
    if (newAddr === null) return; // cancel
    const trimmed = newAddr.trim();
    if (trimmed === (order.delivery_address || '').trim()) return; // sin cambio

    // Geocodear via edge function (Google + cache + Nominatim)
    let lat = null, lng = null, zoneId = null;
    if (trimmed.length >= 3) {
      try {
        const { data: geo } = await _db.functions.invoke('geocode', { body: { address: trimmed } });
        if (geo && geo.found) {
          lat = geo.lat; lng = geo.lng;
          zoneId = _detectZoneFromCoords(lat, lng);
        }
      } catch (e) {
        console.warn('[admin-edit-addr] geocode fail:', e?.message);
      }
    }

    const update = { delivery_address: trimmed, delivery_lat: lat, delivery_lng: lng, delivery_zone_id: zoneId };
    const { error } = await _db.from('orders').update(update).eq('id', orderId);
    if (error) { _showToast('Error: ' + error.message); return; }
    _showToast(`Dirección actualizada${zoneId ? ' + zona detectada' : ''}`);
  }

  // 2c: asignar zona manualmente a un pedido (cuando el geocoder no lo cubrió).
  async function _adminSetZone(orderId) {
    const zonesMenu = (_zones || [])
      .filter(z => z.is_active !== false)
      .map((z, i) => `${i + 1}. ${z.name} (${z.surcharge >= 0 ? '+' : ''}$${z.surcharge})`)
      .join('\n');
    const choice = prompt(`Elegí zona para el pedido:\n\n${zonesMenu}\n\nIngresá el número (1-${_zones.length}) o vacío para cancelar:`);
    if (!choice) return;
    const idx = parseInt(choice, 10) - 1;
    if (isNaN(idx) || idx < 0 || idx >= _zones.length) return;
    const zone = _zones[idx];
    const { error } = await _db.from('orders').update({ delivery_zone_id: zone.id }).eq('id', orderId);
    if (error) { _showToast('Error: ' + error.message); return; }
    _showToast(`Zona ${zone.name} asignada (${zone.surcharge >= 0 ? '+' : ''}$${zone.surcharge})`);
  }

  // Sprint 5 — Vespa "actúa": sugiere zona usando sus lecciones + historial del
  // cliente (edge function vespa-resolve). El encargado aprueba con 1 toque.
  // - apply_zone: Vespa propone una zona concreta → confirmar → set zona.
  // - retry_geocode: Vespa reformatea la dirección → confirmar → update address
  //   (el trigger C6 re-geocodifica solo).
  // - ask_customer / baja confianza: solo informa, el encargado decide.
  async function _vespaSuggestZone(orderId) {
    // v3 corre en Opus con thinking: la respuesta puede tardar 30-60s
    _showToast('🐝 Vespa analizando… (puede tardar hasta 1 minuto)');
    let data;
    try {
      const resp = await _db.functions.invoke('vespa-resolve', { body: { order_id: orderId } });
      if (resp.error) throw resp.error;
      data = resp.data;
    } catch (e) {
      _showToast('🐝 Vespa: error — ' + (e?.message || e));
      return;
    }
    const s = data && data.suggestion;
    const suggId = data && data.suggestion_id;
    if (!s) { _showToast('🐝 Vespa no pudo sugerir'); return; }
    const conf = Math.round((Number(s.confidence) || 0) * 100);
    // Vespa v3: observación de recorrido/prioridad (ingeniera de tránsito)
    const prio = s.priority_note ? `\n\n🛵 Recorrido: ${s.priority_note}` : '';

    try {
    if (s.recommended_action === 'apply_zone' && s.suggested_zone_id) {
      const ok = confirm(`🐝 Vespa sugiere zona: ${s.zone_name || '?'} (confianza ${conf}%)\n\n"${s.reasoning}"${prio}\n\n¿Aplicar esta zona? (Vespa aprende de tu respuesta)`);
      // v2 feedback: el RPC aplica la zona Y confirma las lecciones que Vespa usó.
      if (suggId) await _rpcResolveSuggestion(suggId, ok, ok ? s.suggested_zone_id : null);
      else if (ok) {
        const { error } = await _db.from('orders').update({ delivery_zone_id: s.suggested_zone_id }).eq('id', orderId);
        if (error) throw error;
      }
      _showToast(ok ? `Zona ${s.zone_name} aplicada — Vespa aprendió 👍` : 'Descartada — Vespa lo tendrá en cuenta');
    } else if (s.recommended_action === 'retry_geocode' && s.reformatted_address) {
      const ok = confirm(`🐝 Vespa (confianza ${conf}%): "${s.reasoning}"${prio}\n\nReformatear la dirección a:\n"${s.reformatted_address}"\ny reintentar la ubicación automática?`);
      if (!ok) { if (suggId) await _rpcResolveSuggestion(suggId, false, null); _showToast('Descartada'); return; }
      const { error } = await _db.from('orders').update({ delivery_address: s.reformatted_address }).eq('id', orderId);
      if (error) { _showToast('Error: ' + error.message); return; }
      if (suggId) await _rpcResolveSuggestion(suggId, true, null); // confirma lecciones, sin zona
      _showToast('Dirección reformateada — recalculando zona…');
    } else {
      // ask_customer o baja confianza: informar, no tocar (queda pendiente para revisar)
      alert(`🐝 Vespa (confianza ${conf}%):\n\n"${s.reasoning}"${prio}${s.reformatted_address ? `\n\nSugerencia de dirección: "${s.reformatted_address}"` : ''}\n\nNo hay seguridad para asignar zona sola — conviene que lo revises o le preguntes la altura al cliente.`);
    }
    } catch (e) {
      _showToast('🐝 Error: ' + (e?.message || e));
    }
  }

  // Helper local: zona desde coords (mismo algoritmo que Caja-09)
  function _detectZoneFromCoords(lat, lng) {
    if (lat == null || lng == null) return null;
    const dist = _haversineMeters(lat, lng, LOCAL_7TRES7[0], LOCAL_7TRES7[1]);
    const eligible = (_zones || [])
      .filter(z => z.is_active !== false && z.polygon?.type === 'circle' && dist <= Number(z.polygon.radius || 0))
      .sort((a, b) => Number(a.polygon.radius) - Number(b.polygon.radius));
    return eligible[0]?.id || null;
  }

  function _haversineMeters(lat1, lng1, lat2, lng2) {
    const R = 6371000;
    const toRad = d => d * Math.PI / 180;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  // Capa 4 — rumbo (bearing) inicial de A→B en grados [0,360), 0 = norte, 90 = este.
  function _bearingDeg(lat1, lng1, lat2, lng2) {
    const toRad = d => d * Math.PI / 180, toDeg = r => r * 180 / Math.PI;
    const dLng = toRad(lng2 - lng1);
    const y = Math.sin(dLng) * Math.cos(toRad(lat2));
    const x = Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
              Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(dLng);
    return (toDeg(Math.atan2(y, x)) + 360) % 360;
  }

  // Capa 4 — estado de movimiento + rumbo del cadete con smoothing (Ajuste 1, histéresis).
  // Mantiene un buffer de los últimos HEADING_HISTORY puntos (=3 deltas) por cadete:
  //  • beak  si ≥2 de los 3 deltas se movieron ≥MOVE_MIN_M (6m)
  //  • círculo si 0 de los 3 deltas se movió ≥6m
  //  • zona intermedia (exactamente 1) → mantiene el estado previo (anti-parpadeo)
  // Con <3 deltas (cadete recién logueado) usa el umbral simple MOVE_SIMPLE_M (8m).
  // El rumbo es el bearing del delta significativo más reciente.
  function _headingState(id, lat, lng) {
    let h = _cadetePosHistory[id];
    if (!h) { h = _cadetePosHistory[id] = { pts: [], moving: false, heading: 0 }; }
    const pts = h.pts;
    const last = pts[pts.length - 1];
    // Solo agregamos lecturas nuevas (coords distintas a la última); si el cadete está
    // parado, staff devuelve las mismas coords cada 8s y no tiene sentido duplicarlas.
    if (!last || last.lat !== lat || last.lng !== lng) {
      pts.push({ lat, lng });
      if (pts.length > HEADING_HISTORY) pts.shift();
    }
    if (pts.length < 2) { h.moving = false; return h; }
    const deltas = [];
    for (let i = 1; i < pts.length; i++) {
      deltas.push({
        d: _haversineMeters(pts[i - 1].lat, pts[i - 1].lng, pts[i].lat, pts[i].lng),
        brg: _bearingDeg(pts[i - 1].lat, pts[i - 1].lng, pts[i].lat, pts[i].lng)
      });
    }
    // Rumbo = bearing del delta significativo más reciente
    for (let i = deltas.length - 1; i >= 0; i--) {
      if (deltas[i].d >= MOVE_MIN_M) { h.heading = deltas[i].brg; break; }
    }
    if (deltas.length < 3) { // lógica simple, todavía sin histéresis completa
      h.moving = deltas[deltas.length - 1].d >= MOVE_SIMPLE_M;
      return h;
    }
    const moved = deltas.filter(x => x.d >= MOVE_MIN_M).length;
    if (moved >= 2) h.moving = true;
    else if (moved === 0) h.moving = false;
    // moved === 1 → mantener h.moving previo (smoothing)
    return h;
  }

  function _payCategory(method) {
    if (method === 'cash' || method === 'efectivo' || method === 'contado') return 'efectivo';
    // Regla histórica EXPLÍCITA (ya no fallback): plástico rinde como cash.
    if (['debito', 'credito', 'prepaga', 'debit_card', 'credit_card', 'prepaid_card'].includes(method)) return 'efectivo';
    if (method === 'mercadopago' || method === 'qr') return 'mercadopago';
    if (method === 'transfer' || method === 'transferencia') return 'transferencia';
    if (['cuenta_corriente', 'cta_cte', 'cta_corriente', 'current_account'].includes(method)) return 'cta_cte';
    // Falla RUIDOSA (fix 18-ago, bug #5889): un método NO reconocido jamás cae a
    // efectivo en silencio — inflaba "Efectivo cobrado" y el balance del cierre.
    console.warn('[pay] método de pago NO reconocido:', method, '→ categoría "otros" (no suma a efectivo)');
    return 'otros';
  }

  // Pago mixto: Caja guarda payment_details = {mixed:true, breakdown:[{method,amount}]}. Devuelve [{cat, amount}];
  // si lo cobrado supera el total (vuelto) se descuenta del efectivo.
  // v214 (12-dic-2026, dale Nico — caso #11183): un AGREGADO cobrado aparte queda en
  // payment_details.extra_charges [{amount, method, at}] (Caja «Cobrar diferencia»). Antes no se leía:
  // el pedido rendía todo por el método original (#11183: MP $17.600, cuando MP fue $15.200 y los
  // $2.400 en efectivo los traía Manuel). Regla: el extra cobrado DESPUÉS de salir (at ≥ delivering_at)
  // lo tiene el cadete y entra en sus partes; el cobrado ANTES quedó en la caja y no es del cadete.
  function _payExtras(o) {
    const pd = o.payment_details && typeof o.payment_details === 'object' ? o.payment_details : {};
    return Array.isArray(pd.extra_charges) ? pd.extra_charges.filter(e => e && Number(e.amount) > 0) : [];
  }
  function _payParts(o) {
    const extras = _payExtras(o);
    const extrasSum = extras.reduce((s, e) => s + Number(e.amount), 0);
    const total = Math.max(0, (Number(o.total) || 0) - extrasSum);
    const bd = o.payment_details && o.payment_details.mixed && Array.isArray(o.payment_details.breakdown) ? o.payment_details.breakdown : null;
    let parts;
    if (!bd || !bd.length) parts = [{ cat: _payCategory(o.payment_method), amount: total }];
    else {
      parts = bd.map(b => ({ cat: _payCategory(b.method), amount: Number(b.amount) || 0 }));
      let excess = parts.reduce((s, p) => s + p.amount, 0) - total;
      if (excess > 0) parts.filter(p => p.cat === 'efectivo').forEach(p => { const d = Math.min(p.amount, excess); p.amount -= d; excess -= d; });
    }
    if (extras.length) {
      const salio = o.delivering_at ? Date.parse(o.delivering_at) : NaN;
      extras.forEach(e => {
        const at = e.at ? Date.parse(e.at) : NaN;
        if (!(at >= salio)) { console.info('[pay] #' + o.order_number + ': agregado $' + e.amount + ' (' + e.method + ') cobrado en el local antes de salir — no es del cadete'); return; }
        parts.push({ cat: _payCategory(e.method || 'cash'), amount: Number(e.amount) });
      });
    }
    return parts.filter(p => p.amount > 0 || parts.length === 1);
  }
  function _isMixed(o) { return _payParts(o).length > 1; }

  // ─── Turnos (CAD-BL-5: dividir admin cadete por turno) ──────
  // Misma lógica que index.html del cadete:
  // mediodía 10-16, noche 18-02, gap 16-18 y 02-10 quedan en 'noche' por convención.
  function _shiftForDate(d) {
    if (!d) return null;
    const dt = (d instanceof Date) ? d : new Date(d);
    const h = dt.getHours();
    if (h >= 10 && h < 16) return 'mediodia';
    if (h >= 18 || h < 2) return 'noche';
    return null;
  }
  function _shiftForOrder(o) {
    return o.delivered_at ? _shiftForDate(o.delivered_at) : _shiftForDate(o.created_at);
  }
  function _currentShift() {
    const h = new Date().getHours();
    if (h >= 16 && h < 18) return 'noche';
    if (h >= 2 && h < 10) return 'noche';
    return _shiftForDate(new Date()) || 'mediodia';
  }

  // Deselección: cierra el panel y limpia el filtro + el recorrido del mapa. Reusada por el
  // botón ✕ y por el toggle del sidebar (tocar de nuevo el cadete seleccionado → se borra).
  function _deselectCadete() {
    document.getElementById('enc-cadete-detail')?.classList.add('hidden');
    _selectedCadeteId = null;
    _focusedOrderId = null;
    _trailOn = false; // el recorrido muere con la selección (8-ago)
    _updateFleet();
  }
  document.getElementById('enc-det-close')?.addEventListener('click', _deselectCadete);

  // ═══════════════════════════════════════════════════════════════════════
  // VESPA TAB (Sprint 4 MVP)
  // Skill 1 activo: zones/addresses.
  // 4 sub-secciones: Mandamientos / Lecciones / Correcciones / Preguntas.
  // ═══════════════════════════════════════════════════════════════════════

  async function _initVespaTab() {
    document.getElementById('enc-vespa-panel').classList.remove('hidden');

    if (!document.querySelector('[data-vespa-tab].wired')) {
      document.querySelectorAll('[data-vespa-tab]').forEach(btn => {
        btn.classList.add('wired');
        btn.addEventListener('click', () => _switchVespaSubTab(btn.dataset.vespaTab));
      });
      document.getElementById('vespa-refresh')?.addEventListener('click', async () => {
        await _loadVespaData();
        _switchVespaSubTab(_vespaSubTab);
      });
    }

    await _loadVespaData();
    _switchVespaSubTab(_vespaSubTab);
    _updateVespaBadge();

    if (_vespaPollInterval) clearInterval(_vespaPollInterval);
    _vespaPollInterval = setInterval(_updateVespaBadge, 30000);
  }

  async function _loadVespaData() {
    const [cmds, lessons, corrections, questions, suggestions] = await Promise.all([
      _db.from('vespa_commandments').select('*')
        .eq('is_active', true).order('priority', { ascending: false }),
      _db.from('vespa_lessons').select('*')
        .eq('is_active', true).order('confidence', { ascending: false }),
      _db.from('vespa_corrections').select('id,skill_type,entity_type,entity_id,field_name,corrected_by,corrected_at,context,processed,triage_action,triage_reasoning,staff:corrected_by(name)')
        .order('corrected_at', { ascending: false }).limit(50),
      _db.from('vespa_questions').select('*')
        .eq('status', 'pending').order('created_at'),
      // Item 1 (mig 102): el gating vive en el EDGE (umbral dinámico por tipo). El panel solo
      // carga la bandeja ya filtrada (status='pending'); lo suprimido queda en la tabla
      // (status='suppressed' + surface_threshold + suppressed_reason) para auditar y aprender.
      _db.from('vespa_suggestions').select('*, orders(order_number, delivery_address)')
        .eq('status', 'pending').order('created_at', { ascending: false }).limit(50)
    ]);
    _vespaData.commandments = cmds.data || [];
    _vespaData.lessons = lessons.data || [];
    _vespaData.corrections = corrections.data || [];
    _vespaData.questions = questions.data || [];
    _vespaData.suggestions = suggestions.data || [];
    _updateVespaSubTabLabels();
  }

  function _updateVespaSubTabLabels() {
    const set = (sub, label, n) => {
      const btn = document.querySelector(`[data-vespa-tab="${sub}"]`);
      if (btn) btn.textContent = `${label} (${n})`;
    };
    set('mandamientos', '⚡ Mandamientos', _vespaData.commandments.length);
    set('lecciones',    '📚 Lecciones',    _vespaData.lessons.length);
    set('correcciones', '🔧 Correcciones', _vespaData.corrections.length);
    set('preguntas',    '❓ Preguntas',    _vespaData.questions.length);
    set('sugerencias',  '🐝 Sugerencias',  _vespaData.suggestions.length);
  }

  function _switchVespaSubTab(sub) {
    _vespaSubTab = sub;
    document.querySelectorAll('[data-vespa-tab]').forEach(b =>
      b.classList.toggle('active', b.dataset.vespaTab === sub));
    ['mandamientos','lecciones','correcciones','preguntas','sugerencias'].forEach(s => {
      const el = document.getElementById(`vespa-${s}-content`);
      if (el) el.classList.toggle('hidden', s !== sub);
    });
    if (sub === 'mandamientos') _renderVespaCommandments();
    else if (sub === 'lecciones') _renderVespaLessons();
    else if (sub === 'correcciones') _renderVespaCorrections();
    else if (sub === 'preguntas') _renderVespaQuestions();
    else if (sub === 'sugerencias') _renderVespaSuggestions();
  }

  // Sprint 5 v2: sugerencias de Vespa (del pipeline automático o del botón) pendientes
  // de revisar. Aceptar/Rechazar pasa por el RPC vespa_resolve_suggestion (aplica zona/
  // reformateo + ajusta la confianza de las lecciones que Vespa usó → se afina sola).
  function _renderVespaSuggestions() {
    const container = document.getElementById('vespa-sugerencias-content');
    if (!container) return;
    const list = _vespaData.suggestions || [];
    if (!list.length) {
      container.innerHTML = '<div class="text-slate-400 text-sm p-4">Sin sugerencias pendientes. Vespa propone solo cuando una dirección falla la ubicación automática (o desde el botón 🐝 en un pedido).</div>';
      return;
    }
    container.innerHTML = list.map(s => {
      const conf = Math.round((Number(s.confidence) || 0) * 100);
      const ord = s.orders || {};
      const actLabel = s.recommended_action === 'apply_zone' ? `Aplicar zona: <b>${_vespaEsc(s.zone_name || '?')}</b>`
                     : s.recommended_action === 'retry_geocode' ? `Reformatear a: <b>${_vespaEsc(s.reformatted_address || '?')}</b>`
                     : 'Revisar / preguntar al cliente';
      const srcBadge = s.source === 'auto' ? '<span class="text-[10px] px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-300">auto</span>' : '<span class="text-[10px] px-1.5 py-0.5 rounded bg-slate-600/40 text-slate-300">manual</span>';
      return `
        <div class="p-3 rounded-lg bg-white/5 border border-white/10 mb-2">
          <div class="flex items-center gap-2 mb-1">
            <span class="text-sm font-semibold text-slate-200">#${ord.order_number || '?'}</span>
            ${srcBadge}
            <span class="text-[10px] text-slate-500">confianza ${conf}%</span>
          </div>
          <div class="text-xs text-slate-400 mb-1">📍 ${_vespaEsc(ord.delivery_address || '(sin dirección)')}</div>
          <div class="text-sm text-amber-200 mb-1">🐝 ${actLabel}</div>
          <div class="text-xs text-slate-300 italic mb-2">"${_vespaEsc(s.reasoning || '')}"</div>
          ${s.priority_note ? `<div class="text-xs text-cyan-300 mb-2">🛵 ${_vespaEsc(s.priority_note)}</div>` : ''}
          <div class="flex gap-2">
            <button data-sugg-ok="${s.id}" class="text-xs px-3 py-1 rounded bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30 font-semibold">✓ Aceptar</button>
            <button data-sugg-no="${s.id}" class="text-xs px-3 py-1 rounded bg-red-500/20 text-red-300 hover:bg-red-500/30 font-semibold">✗ Rechazar</button>
          </div>
        </div>`;
    }).join('');
    container.querySelectorAll('[data-sugg-ok]').forEach(el =>
      el.addEventListener('click', () => _resolvePendingSugg(el.dataset.suggOk, true)));
    container.querySelectorAll('[data-sugg-no]').forEach(el =>
      el.addEventListener('click', () => _resolvePendingSugg(el.dataset.suggNo, false)));
  }

  // El RPC devuelve jsonb: {ok:true} o {error:'not_found'|'already_resolved'}.
  // Esos errores "blandos" llegan como HTTP 200 — si no se inspecciona data,
  // un fallo se disfraza de éxito (fail-open) y el botón parece muerto.
  async function _rpcResolveSuggestion(suggId, accept, zoneId) {
    const { data, error } = await _db.rpc('vespa_resolve_suggestion',
      { p_suggestion_id: suggId, p_accept: accept, p_zone_id: zoneId, p_resolved_by: _session?.id || null });
    if (error) throw error;
    if (data && data.error === 'already_resolved') throw new Error('Esa sugerencia ya estaba resuelta — actualizo la lista');
    if (data && data.error) throw new Error('Vespa: ' + data.error);
    return data;
  }

  async function _resolvePendingSugg(suggId, accept) {
    const sg = (_vespaData.suggestions || []).find(x => x.id === suggId);
    if (!sg) return;
    // feedback inmediato: botones deshabilitados mientras la llamada está en vuelo
    const btns = document.querySelectorAll(`[data-sugg-ok="${suggId}"],[data-sugg-no="${suggId}"]`);
    btns.forEach(b => { b.disabled = true; b.classList.add('opacity-50'); });
    const clicked = document.querySelector(`[data-sugg-${accept ? 'ok' : 'no'}="${suggId}"]`);
    if (clicked) clicked.textContent = accept ? '⏳ Aplicando…' : '⏳ Rechazando…';
    try {
      if (accept && sg.recommended_action === 'retry_geocode' && sg.reformatted_address) {
        // reformatear la dirección (dispara el trigger C6 que re-geocodifica) + confirmar lecciones
        const { error } = await _db.from('orders').update({ delivery_address: sg.reformatted_address }).eq('id', sg.order_id);
        if (error) throw error;
        await _rpcResolveSuggestion(suggId, true, null);
      } else {
        await _rpcResolveSuggestion(suggId, accept, accept ? sg.suggested_zone_id : null);
      }
      _showToast(accept ? 'Aplicado — Vespa aprendió 👍' : 'Rechazado — Vespa lo tendrá en cuenta');
    } catch (e) {
      _showToast('Error: ' + (e?.message || e));
      btns.forEach(b => { b.disabled = false; b.classList.remove('opacity-50'); });
    }
    // refrescar siempre: si estaba already_resolved, la card desaparece acá
    await _loadVespaData();
    _switchVespaSubTab('sugerencias');
    _updateVespaBadge();
  }

  function _renderVespaCommandments() {
    const container = document.getElementById('vespa-mandamientos-content');
    if (!container) return;
    if (!_vespaData.commandments.length) {
      container.innerHTML = '<div class="text-slate-400 text-sm p-4">Sin mandamientos activos.</div>';
      return;
    }
    container.innerHTML = _vespaData.commandments.map(c => {
      const typeColor = c.directive_type === 'commandment' ? 'background:rgba(239,68,68,0.15);color:#fca5a5;border-color:rgba(239,68,68,0.3)'
                      : c.directive_type === 'tip'         ? 'background:rgba(245,158,11,0.15);color:#fcd34d;border-color:rgba(245,158,11,0.3)'
                      :                                      'background:rgba(148,163,184,0.15);color:#cbd5e1;border-color:rgba(148,163,184,0.3)';
      const typeLabel = c.directive_type === 'commandment' ? '⚡ Mandamiento'
                      : c.directive_type === 'tip'         ? '💡 Tip'
                      :                                      '📝 Nota';
      return `
        <div class="p-3 rounded-lg bg-white/5 border border-white/10 mb-2 flex gap-3">
          <div class="shrink-0 flex flex-col items-center gap-1 w-14">
            <span class="text-2xl font-bold text-blue-300">${c.priority}</span>
            <span class="text-[9px] text-slate-500 uppercase tracking-wide">priority</span>
          </div>
          <div class="flex-1 min-w-0">
            <div class="inline-block text-[10px] px-2 py-0.5 rounded border mb-1" style="${typeColor}">${typeLabel}</div>
            <div class="text-sm text-slate-200 leading-relaxed">${_vespaEsc(c.statement)}</div>
          </div>
        </div>`;
    }).join('');
  }

  function _renderVespaLessons() {
    const container = document.getElementById('vespa-lecciones-content');
    if (!container) return;
    if (!_vespaData.lessons.length) {
      container.innerHTML = '<div class="text-slate-400 text-sm p-4">Sin lecciones aprendidas todavía.</div>';
      return;
    }
    container.innerHTML = _vespaData.lessons.map(l => {
      const conf = parseFloat(l.confidence);
      const confPct = Math.round(conf * 100);
      const confColor = conf >= 0.7 ? 'text-emerald-300' : conf >= 0.4 ? 'text-amber-300' : 'text-red-300';
      return `
        <div class="p-3 rounded-lg bg-white/5 border border-white/10 mb-2 flex gap-3">
          <div class="shrink-0 flex flex-col items-center gap-1 w-14">
            <span class="text-2xl font-bold ${confColor}">${confPct}%</span>
            <span class="text-[9px] text-slate-500 uppercase tracking-wide">conf</span>
          </div>
          <div class="flex-1 min-w-0">
            <div class="inline-block text-[10px] px-2 py-0.5 rounded bg-blue-500/20 text-blue-300 border border-blue-500/30 mb-1">${_vespaEsc(l.skill_type)}</div>
            <div class="text-sm text-slate-200 leading-relaxed">${_vespaEsc(l.summary)}</div>
            <div class="text-[11px] text-slate-500 mt-1">
              ✓ ${l.times_confirmed} confirmaciones · ✗ ${l.times_contradicted} contradicciones
            </div>
          </div>
        </div>`;
    }).join('');
  }

  // Vespa v3: etiqueta legible de la decisión del triage de cada corrección
  function _vespaTriageLabel(action) {
    return {
      'ASK': '❓ preguntó',
      'SILENT_CONFIRM': '🤫 confirmó solo',
      'SILENT_LEARN': '💡 aprendió solo',
      'SKIP': '— sin valor',
      'ASK_SUPPRESSED': '🔕 pregunta contenida'
    }[action] || action;
  }

  function _renderVespaCorrections() {
    const container = document.getElementById('vespa-correcciones-content');
    if (!container) return;
    if (!_vespaData.corrections.length) {
      container.innerHTML = '<div class="text-slate-400 text-sm p-4">Sin correcciones registradas todavía. Cuando se hagan cambios manuales de zona o coordenadas, aparecen acá.</div>';
      return;
    }
    container.innerHTML = _vespaData.corrections.map(c => {
      const date = new Date(c.corrected_at);
      const dateStr = date.toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' });
      const byName = c.corrected_by ? (c.staff?.name || 'Encargado') : '🤖 Automático';
      const ctx = c.context || {};
      const ordNum = ctx.order_number ? `#${ctx.order_number}` : (c.entity_id || '').slice(0, 8);
      const addr = ctx.delivery_address || '(sin dirección)';
      return `
        <div class="p-3 rounded-lg bg-white/5 border border-white/10 mb-2 text-xs">
          <div class="flex items-center justify-between mb-1">
            <span class="font-semibold text-slate-200">Pedido ${_vespaEsc(ordNum)}</span>
            <span class="text-slate-500">${dateStr}</span>
          </div>
          <div class="text-slate-400">
            Campo <span class="text-amber-300">${_vespaEsc(c.field_name)}</span> ·
            por <span class="text-blue-300">${_vespaEsc(byName)}</span> ·
            ${c.processed ? '<span class="text-emerald-400">✓ procesado</span>' : '<span class="text-slate-500">⏳ pendiente</span>'}
            ${c.triage_action ? ` · <span class="${c.triage_action === 'ASK' ? 'text-amber-300' : 'text-cyan-300'}" title="${_vespaEsc(c.triage_reasoning || '')}">${_vespaEsc(_vespaTriageLabel(c.triage_action))}</span>` : ''}
          </div>
          <div class="text-slate-500 mt-1 truncate" title="${_vespaEsc(addr)}">${_vespaEsc(addr)}</div>
        </div>`;
    }).join('');
  }

  // ── BANDEJA CON EXPEDIENTE (v178, mig 136 — pieza 2 Vespa, dale 13-ago) ──
  // Nunca más pregunta pelada: cada card lleva pedido, dirección original, qué
  // intentó Vespa, mapita pin-actual vs pin-propuesto y estado VIVO del pedido.
  const _vqMaps = {};   // mapitas Leaflet ya inicializados, por question id

  function _vqPins(ctx, o) {
    // pin actual (🔴) y propuesto (🟢) según skill: pin_learn trae
    // cluster/pin_viejo estructurados; zones/geocode traen old/new del capture.
    const num = v => (v == null || isNaN(Number(v))) ? null : Number(v);
    let actual = null, prop = null;
    if (ctx.pin_viejo && num(ctx.pin_viejo.lat) != null) actual = { lat: num(ctx.pin_viejo.lat), lng: num(ctx.pin_viejo.lng) };
    if (ctx.cluster && num(ctx.cluster.lat) != null) prop = { lat: num(ctx.cluster.lat), lng: num(ctx.cluster.lng) };
    if (!actual && num(ctx.delivery_lat_old) != null) actual = { lat: num(ctx.delivery_lat_old), lng: num(ctx.delivery_lng_old) };
    if (!prop && num(ctx.delivery_lat_new) != null) prop = { lat: num(ctx.delivery_lat_new), lng: num(ctx.delivery_lng_new) };
    if (!actual && o && num(o.delivery_lat) != null) actual = { lat: num(o.delivery_lat), lng: num(o.delivery_lng) };
    return { actual, prop };
  }

  function _vqEstado(q, o) {
    if (!o) return q.order_id ? '<span class="text-slate-500">pedido eliminado</span>' : '<span class="text-slate-600">—</span>';
    const hora = ts => ts ? new Date(ts).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }) : '';
    if (o.status === 'delivered') return `<span class="text-emerald-400">✅ entregado ${hora(o.delivered_at)}</span>${o.assigned_to ? ` <span class="text-slate-500">· ${_vespaEsc(o.assigned_to)}</span>` : ''}`;
    if (o.status === 'delivering') return `<span class="text-blue-300">🛵 en camino${o.assigned_to ? ' · ' + _vespaEsc(o.assigned_to) : ''}</span>`;
    if (o.status === 'cancelled') return '<span class="text-red-400">✕ cancelado</span>';
    return `<span class="text-slate-300">${_vespaEsc(o.status || '?')}</span>`;
  }

  function _vqInitMap(qId) {
    if (_vqMaps[qId]) { setTimeout(() => _vqMaps[qId].invalidateSize(), 60); return; }
    const el = document.getElementById('vq-map-' + qId);
    if (!el || typeof L === 'undefined') return;
    const q = _vespaData.questions.find(x => x.id === qId);
    if (!q) return;
    const { actual, prop } = _vqPins(q.context || {}, q._order || null);
    if (!actual && !prop) return;
    const map = L.map(el, { zoomControl: false, attributionControl: false });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 }).addTo(map);
    const pts = [];
    if (actual) { pts.push([actual.lat, actual.lng]); L.circleMarker([actual.lat, actual.lng], { radius: 8, color: '#ef4444', fillColor: '#ef4444', fillOpacity: 0.85 }).addTo(map).bindTooltip('pin actual'); }
    if (prop) { pts.push([prop.lat, prop.lng]); L.circleMarker([prop.lat, prop.lng], { radius: 8, color: '#22c55e', fillColor: '#22c55e', fillOpacity: 0.85 }).addTo(map).bindTooltip('propuesto'); }
    if (pts.length === 2) L.polyline(pts, { color: '#94a3b8', weight: 2, dashArray: '4 4' }).addTo(map);
    if (pts.length === 1) map.setView(pts[0], 16); else map.fitBounds(pts, { padding: [30, 30] });
    _vqMaps[qId] = map;
    setTimeout(() => map.invalidateSize(), 60);
  }

  async function _renderVespaQuestions() {
    const container = document.getElementById('vespa-preguntas-content');
    if (!container) return;
    // El re-render pisa el DOM: matar mapitas viejos para no acumular instancias
    Object.keys(_vqMaps).forEach(k => { try { _vqMaps[k].remove(); } catch (_e) {} delete _vqMaps[k]; });
    if (!_vespaData.questions.length) {
      container.innerHTML = '<div class="text-slate-400 text-sm p-4">Sin preguntas pendientes. Vespa v3 solo pregunta cuando algo no cierra: una zona que no se tomó, algo que contradice lo que aprendió, o una excepción genuina. El resto lo aprende sola (mirá la tab Correcciones).</div>';
      return;
    }

    // Estado final del pedido: se lee VIVO al render (mejor que guardarlo).
    const qOrderIds = _vespaData.questions.map(q => q.order_id).filter(Boolean);
    if (qOrderIds.length) {
      try {
        const { data: qOrders, error } = await _db.from('orders')
          .select('id, order_number, status, delivered_at, assigned_to, delivery_address, delivery_lat, delivery_lng')
          .in('id', qOrderIds);
        if (error) throw error;
        const byId = {};
        (qOrders || []).forEach(o => { byId[o.id] = o; });
        _vespaData.questions.forEach(q => { q._order = q.order_id ? (byId[q.order_id] || null) : null; });
      } catch (e) { console.warn('[vespa] expediente orders:', e?.message || e); }
    }

    const SKILL_CHIP = { pin_learn: '📍 PIN', geocode: '📍 PIN', zones: '🗺 ZONA', routes: '🛵 RUTA', address_format: '✍ DIR' };
    container.innerHTML = _vespaData.questions.map(q => {
      const ctx = q.context || {};
      const o = q._order || null;
      const ordNum = ctx.order_number || o?.order_number || '';
      const addr = ctx.delivery_address || o?.delivery_address || '';
      const { actual, prop } = _vqPins(ctx, o);
      const hasMap = !!(actual || prop);
      const dist = ctx.dist_pin_m != null ? `${ctx.dist_pin_m} m entre pin y parada` : '';
      const intento = ctx.why ? _vespaEsc(ctx.why)
        : (ctx.fields_changed ? `cambió ${_vespaEsc([].concat(ctx.fields_changed).join(', '))}${ctx.origin ? ` (origen ${_vespaEsc(ctx.origin)})` : ''}` : '');
      const dateStr = q.created_at ? new Date(q.created_at).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
      return `
      <div class="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 mb-3" data-q-id="${q.id}">
        <div class="flex items-center justify-between mb-1 text-[11px]">
          <span class="text-amber-300 font-bold">${SKILL_CHIP[q.skill_type] || _vespaEsc(q.skill_type)}${ordNum ? ` <span class="text-slate-200">· #${_vespaEsc(String(ordNum))}</span>` : ''} <span class="text-slate-500 font-normal">· ${dateStr}</span></span>
          <span>${_vqEstado(q, o)}</span>
        </div>
        <div class="text-sm text-slate-200 mb-2">${_vespaEsc(q.question_text)}</div>
        <details data-q-det="${q.id}" class="mb-2">
          <summary class="text-xs text-cyan-300 cursor-pointer select-none">📂 Expediente</summary>
          <div class="mt-2 text-xs text-slate-400 space-y-1">
            <div>DIRECCIÓN: <span class="text-slate-200">${_vespaEsc(addr || '—')}</span></div>
            ${intento ? `<div>QUÉ PASÓ / QUÉ INTENTÓ VESPA: <span class="text-slate-300">${intento}</span></div>` : ''}
            ${dist ? `<div class="text-amber-300">${_vespaEsc(dist)}</div>` : ''}
            ${hasMap
              ? `<div id="vq-map-${q.id}" style="height:180px;border-radius:0.5rem;overflow:hidden;background:#0d0d12" class="mt-1"></div>
                 <div class="text-[10px] text-slate-500">🔴 pin actual · 🟢 propuesto</div>`
              : '<div class="text-slate-600">(sin coordenadas para el mapita)</div>'}
          </div>
        </details>
        <textarea data-q-answer="${q.id}" rows="2" placeholder="Tu respuesta... (Enter envía)" class="input-dark w-full px-3 py-2 rounded text-sm mb-2"></textarea>
        <div class="flex gap-2 justify-end">
          <button data-q-action="dismiss" data-q-id="${q.id}" class="text-xs px-3 py-1 rounded bg-white/5 text-slate-400 hover:bg-white/10">Descartar</button>
          <button data-q-action="answer" data-q-id="${q.id}" class="text-xs px-3 py-1 rounded bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30 font-semibold">Responder</button>
        </div>
      </div>`;
    }).join('');
    container.querySelectorAll('[data-q-action]').forEach(btn => {
      btn.addEventListener('click', () => _handleVespaQuestionAction(btn.dataset.qId, btn.dataset.qAction));
    });
    // Mapita lazy: recién al abrir el expediente (cero costo si no se abre)
    container.querySelectorAll('[data-q-det]').forEach(det => {
      det.addEventListener('toggle', () => { if (det.open) _vqInitMap(det.dataset.qDet); });
    });
    // "la tecla de responder": Enter envía (Shift+Enter hace salto de línea)
    container.querySelectorAll('[data-q-answer]').forEach(ta => {
      ta.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' && !ev.shiftKey) {
          ev.preventDefault();
          _handleVespaQuestionAction(ta.dataset.qAnswer, 'answer');
        }
      });
    });
  }

  async function _handleVespaQuestionAction(qId, action) {
    const textarea = document.querySelector(`[data-q-answer="${qId}"]`);
    const answer = (textarea?.value || '').trim();
    if (action === 'answer' && !answer) {
      _showToast('Escribí una respuesta antes de enviar.');
      textarea?.focus();
      return;
    }
    // feedback inmediato: deshabilitar mientras la llamada está en vuelo
    const btns = document.querySelectorAll(`[data-q-action][data-q-id="${qId}"]`);
    btns.forEach(b => { b.disabled = true; b.classList.add('opacity-50'); });
    const clicked = document.querySelector(`[data-q-action="${action}"][data-q-id="${qId}"]`);
    if (clicked) clicked.textContent = '⏳ Enviando…';
    const update = action === 'dismiss'
      ? { status: 'dismissed', answered_at: new Date().toISOString(), answered_by: _session?.id || null }
      : { status: 'answered', answer_text: answer, answered_at: new Date().toISOString(), answered_by: _session?.id || null };
    // .select() para saber si REALMENTE se actualizó una fila: con RLS o pregunta
    // ya resuelta, el UPDATE matchea 0 filas SIN error — sin esto se mostraba
    // "Respuesta enviada" sin haber guardado nada (fail-open).
    const { data, error } = await _db.from('vespa_questions')
      .update(update).eq('id', qId).eq('status', 'pending').select('id');
    if (error) {
      _showToast('Error al responder: ' + error.message);
      btns.forEach(b => { b.disabled = false; b.classList.remove('opacity-50'); });
      if (clicked) clicked.textContent = action === 'answer' ? 'Responder' : 'Descartar';
      return;
    }
    // Sprint 4.1 — feedback UX: confirmar acción ANTES de refrescar la lista.
    // Razón: en el primer smoke real, Nico apretó "Responder", UPDATE falló por
    // RLS (Migration 49 fix), pero la pregunta desapareció visualmente del array
    // post-_loadVespaData (porque seguía pending, no respondida... bug confuso).
    // Toast explícito elimina la ambigüedad.
    if (!data || !data.length) {
      _showToast('No se guardó: la pregunta ya no estaba pendiente. Actualizo la lista.');
    } else if (action === 'answer') {
      _showToast('Respuesta enviada · Vespa está aprendiendo...');
    } else {
      _showToast('Pregunta descartada');
    }
    await _loadVespaData();
    _renderVespaQuestions();
    _updateVespaBadge();
  }

  async function _updateVespaBadge() {
    try {
      const [{ count: q }, { count: sg }] = await Promise.all([
        _db.from('vespa_questions').select('*', { count: 'exact', head: true }).eq('status', 'pending'),
        _db.from('vespa_suggestions').select('*', { count: 'exact', head: true }).eq('status', 'pending')
      ]);
      _vespaPendingCount = (q || 0) + (sg || 0);
      const badge = document.getElementById('vespa-badge');
      if (badge) {
        if (_vespaPendingCount > 0) {
          badge.textContent = _vespaPendingCount;
          badge.classList.remove('hidden');
        } else {
          badge.classList.add('hidden');
        }
      }
    } catch (_) { /* silent — badge no es crítico */ }
  }

  function _vespaEsc(s) {
    if (s == null) return '';
    return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }

  // ─── Sprint 6.1: Panel "Mis cadetes" (gestión de la flota del merchant) ─────
  let _cadetesBizId = null;
  const _cadInputCss = 'width:100%;box-sizing:border-box;background:#0f0f16;border:1px solid #2d2d3d;border-radius:.5rem;padding:.55rem .7rem;color:#e5e7eb;font-size:.9rem;margin-bottom:.5rem';

  async function _initCadetesTab() {
    document.getElementById('enc-cadetes-panel')?.classList.remove('hidden');
    await _renderCadetesTab();
  }

  // ── Roster del día + FIJOS (30-jul, migs 130-133 — tablas compartidas con Caja y
  // el despacho SaaS): la plantilla semanal (`roster_template`, chips 📌 L-D) dice
  // quién trabaja "siempre o casi siempre" (Manuel todos los días, Fernando los
  // findes); el roster diario es el OVERRIDE de excepción (flags nulleables:
  // NULL = vale la plantilla, true/false = hoy sí/no explícito, POR FLAG).
  // La SELECCIÓN filtrada vive en Caja (modal Enviar, dropdown, batch).
  let _rosterCache = {}; // daily: staff_id → {mediodia, noche} (null = sin override)
  let _rosterTpl = {};   // plantilla: staff_id → { dow: {mediodia, noche} }
  function _rosterDay() {
    return new Date(Date.now() - 9 * 3600 * 1000).toISOString().slice(0, 10); // día operativo (ART − 6h)
  }
  function _rosterDow() { return new Date(_rosterDay() + 'T12:00:00Z').getUTCDay(); } // 0=dom
  async function _loadRoster() {
    try {
      const [daily, tpl] = await Promise.all([
        _db.from('daily_roster').select('staff_id, mediodia, noche')
          .eq('business_id', _cadetesBizId).eq('roster_date', _rosterDay()),
        _db.from('roster_template').select('staff_id, dow, mediodia, noche')
          .eq('business_id', _cadetesBizId)
      ]);
      if (daily.error) throw daily.error;
      if (tpl.error) throw tpl.error;
      _rosterCache = {};
      (daily.data || []).forEach(r => { _rosterCache[r.staff_id] = { mediodia: r.mediodia, noche: r.noche }; });
      _rosterTpl = {};
      (tpl.data || []).forEach(t => { (_rosterTpl[t.staff_id] = _rosterTpl[t.staff_id] || {})[t.dow] = { mediodia: t.mediodia, noche: t.noche }; });
    } catch (e) { console.warn('[roster]', e); _rosterCache = {}; _rosterTpl = {}; }
  }
  // Efectivo POR FLAG: override del día si es true/false; NULL/sin fila → plantilla del dow.
  function _rosterEff(staffId, shift) {
    const d = _rosterCache[staffId];
    const v = d ? d[shift] : null;
    if (v === true || v === false) return v;
    const t = _rosterTpl[staffId];
    const day = t && t[_rosterDow()];
    return !!(day && day[shift]);
  }
  function _rosterWorksToday(staffId) { return _rosterEff(staffId, 'mediodia') || _rosterEff(staffId, 'noche'); }
  function _rosterEsFijoHoy(staffId) {
    const t = _rosterTpl[staffId]; const day = t && t[_rosterDow()];
    return !!(day && (day.mediodia || day.noche));
  }
  // Lo que dice el FIJO para hoy (sin overrides) y si hay excepción activa en un turno.
  function _tplHoy(staffId, shift) {
    const t = _rosterTpl[staffId]; const day = t && t[_rosterDow()];
    return !!(day && day[shift]);
  }
  function _esExcepcionHoy(staffId, shift) {
    const d = _rosterCache[staffId]; const v = d ? d[shift] : null;
    return (v === true || v === false) && v !== _tplHoy(staffId, shift);
  }
  // AUTO-LIMPIEZA (fix 30-jul, 2º tropiezo de Nico): si el valor deseado COINCIDE
  // con el fijo, se guarda NULL (sin excepción) en vez de un true/false pegajoso.
  // Así re-tildar "vuelve a lo de siempre" y no quedan overrides viejos invisibles.
  function _ovrValue(staffId, shift, desired) {
    return desired === _tplHoy(staffId, shift) ? null : desired;
  }
  async function _rosterToggle(staffId, which, ev) {
    if (ev) ev.stopPropagation(); // la fila abre el editor del cadete; el toggle no
    // Upsert de SOLO los flags tocados (no-se-pisan). El valor nuevo se calcula
    // contra lo EFECTIVO: destildar a un fijo = excepción "hoy no"; volver a
    // tildarlo = NULL (manda el fijo de nuevo).
    let patch;
    if (which === 'dia') {
      const desired = !_rosterWorksToday(staffId);
      patch = { mediodia: _ovrValue(staffId, 'mediodia', desired), noche: _ovrValue(staffId, 'noche', desired) };
    }
    else if (which === 'mediodia') patch = { mediodia: _ovrValue(staffId, 'mediodia', !_rosterEff(staffId, 'mediodia')) };
    else patch = { noche: _ovrValue(staffId, 'noche', !_rosterEff(staffId, 'noche')) };
    // Guardar PRIMERO y re-renderizar después (el re-render re-lee de la DB, autoridad).
    try {
      const { error } = await _db.from('daily_roster').upsert({
        business_id: _cadetesBizId, staff_id: staffId,
        roster_date: _rosterDay(), ...patch
      }, { onConflict: 'business_id,staff_id,roster_date' });
      if (error) throw error;
    } catch (e) {
      console.error('[roster] save', e);
      alert('No se pudo guardar quién trabaja hoy. Reintentá.');
    }
    _renderCadetesTab();
  }
  // Chips 📌 L-D: el fijo semanal. Tocar un día lo prende/apaga (ambos turnos).
  // REGLA (fix 30-jul, caso Manuel): si el día tocado es HOY, el override diario de
  // hoy se RESETEA a NULL — "tocaste el fijo → hoy manda el fijo". Sin esto, un
  // "hoy no" viejo (de pruebas o de ayer a la tarde) bloqueaba al fijo en silencio
  // y el usuario no tenía forma de ver por qué no aparecía.
  async function _tplToggle(staffId, dow, ev) {
    if (ev) ev.stopPropagation();
    const t = _rosterTpl[staffId]; const day = t && t[dow];
    const works = !!(day && (day.mediodia || day.noche));
    try {
      const { error } = await _db.from('roster_template').upsert({
        business_id: _cadetesBizId, staff_id: staffId, dow: dow,
        mediodia: !works, noche: !works
      }, { onConflict: 'business_id,staff_id,dow' });
      if (error) throw error;
      if (dow === _rosterDow()) {
        const r2 = await _db.from('daily_roster').upsert({
          business_id: _cadetesBizId, staff_id: staffId,
          roster_date: _rosterDay(), mediodia: null, noche: null
        }, { onConflict: 'business_id,staff_id,roster_date' });
        if (r2.error) throw r2.error;
      }
    } catch (e) {
      console.error('[roster] tpl', e);
      alert('No se pudo guardar el fijo. Reintentá.');
    }
    _renderCadetesTab();
  }

  async function _renderCadetesTab() {
    const panel = document.getElementById('enc-cadetes-panel');
    if (!panel) return;
    panel.innerHTML = '<div style="color:#9ca3af;padding:1rem">Cargando cadetes…</div>';
    if (!_cadetesBizId) {
      const { data: me } = await _db.from('staff').select('business_id').eq('id', _session.id).maybeSingle();
      _cadetesBizId = me?.business_id || null;
    }
    let q = _db.from('staff').select('id, name, phone, role, is_active, pin_hash_configurado, business_id').eq('role', 'cadete'); // v191 (mig 00093): pin_hash ya no es legible; solo el flag
    if (_cadetesBizId) q = q.eq('business_id', _cadetesBizId);
    const { data: cadetes, error } = await q.order('name');
    if (error) { panel.innerHTML = `<div style="color:#ef4444;padding:1rem">Error: ${_esc(error.message)}</div>`; return; }
    await _loadRoster(); // fail-soft: sin roster, todo queda como antes
    const activos = (cadetes || []).filter(c => c.is_active !== false);
    const inactivos = (cadetes || []).filter(c => c.is_active === false);
    const hoy = activos.filter(c => _rosterWorksToday(c.id)).length;
    const tBase = 'border-radius:.5rem;padding:2px 8px;font-size:.85rem;cursor:pointer;border:1px solid ';
    const DOWS = [['L', 1], ['M', 2], ['X', 3], ['J', 4], ['V', 5], ['S', 6], ['D', 0]];
    // UNA sola lista (pedido Nico 30-jul): el estado del equipo y el QR viven EN la
    // fila de cada cadete — murió la sección Dispositivos con los nombres repetidos.
    const dev = await _loadDeviceData();
    const row = c => {
      const effM = _rosterEff(c.id, 'mediodia'), effN = _rosterEff(c.id, 'noche');
      const works = effM || effN;
      const fijoHoy = _rosterEsFijoHoy(c.id);
      const tplChips = DOWS.map(([lbl, dw]) => {
        const day = (_rosterTpl[c.id] || {})[dw];
        const on = !!(day && (day.mediodia || day.noche));
        return `<button title="Fijo los días ${lbl}" onclick="EncargadoModule._tplToggle('${c.id}',${dw},event)" style="font-size:.6rem;line-height:1;padding:3px 6px;border-radius:.35rem;cursor:pointer;border:1px solid ${on ? '#0ea5e9;background:#0c4a6e;color:#7dd3fc' : '#2d2d3d;background:#0f0f16;color:#6b7280'}">${lbl}</button>`;
      }).join('');
      return `<div style="display:flex;align-items:center;gap:.6rem;padding:.6rem .75rem;border:1px solid #262633;border-radius:.6rem;margin-bottom:.5rem;cursor:pointer" onclick="EncargadoModule._cadeteEdit('${c.id}')">
        <div style="width:34px;height:34px;border-radius:50%;background:${_getCadeteColor(c.id)};display:flex;align-items:center;justify-content:center;font-weight:700;color:#fff">${_esc((c.name || '?').charAt(0))}</div>
        <div style="flex:1;min-width:0">
          <div style="font-weight:600">${_esc(c.name)}${works ? ` <span style="color:#4ade80;font-size:.65rem;font-weight:700">· hoy${fijoHoy ? ' 📌' : ''}</span>` : ''}</div>
          <div style="font-size:.72rem;color:#9ca3af">${_esc(c.phone || 'sin teléfono')} ${_devChipHtml(c.id, dev)}</div>
          <div style="display:flex;align-items:center;gap:.22rem;margin-top:4px"><span style="font-size:.58rem;color:#6b7280;margin-right:2px">📌 fijo</span>${tplChips}</div>
        </div>
        <span style="font-size:.58rem;color:#6b7280">hoy</span>
        <button title="${_esExcepcionHoy(c.id, 'mediodia') ? 'EXCEPCIÓN DE HOY (difiere del fijo) — tocá para volver a lo de siempre' : 'Trabaja HOY al mediodía' + (fijoHoy ? ' (viene del fijo)' : '')}" onclick="EncargadoModule._rosterToggle('${c.id}','mediodia',event)" style="${tBase}${effM ? '#059669;background:#064e3b;opacity:1' : '#2d2d3d;background:#0f0f16;opacity:.35'}${_esExcepcionHoy(c.id, 'mediodia') ? ';border-color:#dc2626;opacity:1' : ''}">☀️</button>
        <button title="${_esExcepcionHoy(c.id, 'noche') ? 'EXCEPCIÓN DE HOY (difiere del fijo) — tocá para volver a lo de siempre' : 'Trabaja HOY a la noche' + (fijoHoy ? ' (viene del fijo)' : '')}" onclick="EncargadoModule._rosterToggle('${c.id}','noche',event)" style="${tBase}${effN ? '#059669;background:#064e3b;opacity:1' : '#2d2d3d;background:#0f0f16;opacity:.35'}${_esExcepcionHoy(c.id, 'noche') ? ';border-color:#dc2626;opacity:1' : ''}">🌙</button>
        <span style="font-size:.62rem;padding:2px 7px;border-radius:9999px;${c.pin_hash_configurado ? 'background:#f59e0b22;color:#fbbf24' : 'background:#22c55e22;color:#4ade80'}">${c.pin_hash_configurado ? '🔒 con PIN' : 'sin PIN'}</span>
        <button title="Editar / desactivar cadete" onclick="EncargadoModule._cadeteEdit('${c.id}');event.stopPropagation()" style="border:1px solid #2d2d3d;background:#0f0f16;border-radius:.5rem;padding:2px 7px;font-size:.8rem;cursor:pointer">✏️</button>
        <button title="QR de alta de teléfono para ${_esc(c.name)}" onclick="EncargadoModule._deviceQr('${c.id}','${_esc(c.name)}','${_esc(c.phone || '')}');event.stopPropagation()" style="border:none;background:#1f2937;color:#e5e7eb;border-radius:.5rem;padding:3px 9px;font-size:.72rem;cursor:pointer">QR</button>
      </div>`;
    };
    // UNA lista, una columna (pedido Nico 30-jul): todo lo del cadete vive en SU fila
    // (fijo, hoy, PIN, ✏️, estado de equipo y QR). "QR de alta" general en el header;
    // WhatsApp de soporte abajo. La sección Dispositivos aparte MURIÓ.
    const supportHtml = await _supportWaHtml();
    panel.innerHTML = `<div style="max-width:720px;margin:0 auto">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:.6rem;margin-bottom:.4rem">
          <h2 style="font-size:1.1rem;font-weight:700">👥 Mis cadetes</h2>
          <div style="display:flex;align-items:center;gap:.6rem">
            <span style="font-size:.8rem;color:#9ca3af">${hoy ? `${hoy} hoy · ${activos.length} en el equipo` : `${activos.length} activo${activos.length === 1 ? '' : 's'}`}</span>
            <button onclick="EncargadoModule._deviceQr(null,null,null)" style="font-size:.72rem;padding:5px 10px;border:none;border-radius:.5rem;background:#dc2626;color:#fff;font-weight:600;cursor:pointer">QR de alta</button>
          </div>
        </div>
        <p style="font-size:.72rem;color:#6b7280;margin:0 0 .8rem">📌 <b>Fijo</b> = los días que trabaja siempre. ☀️/🌙 = <b>hoy</b> (pisa al fijo solo por hoy; borde rojo = excepción activa). El chip del equipo muestra el último chequeo del wizard — <b>QR</b> le genera el link de alta a ese cadete.</p>
        ${activos.map(row).join('') || '<div style="color:#9ca3af">No hay cadetes activos.</div>'}
        <button onclick="EncargadoModule._cadeteAdd()" style="width:100%;margin-top:.5rem;padding:.7rem;border:none;border-radius:.7rem;background:#dc2626;color:#fff;font-weight:600;cursor:pointer">+ Agregar cadete</button>
        ${supportHtml}
        ${inactivos.length ? `<div style="margin-top:1.25rem"><div onclick="this.nextElementSibling.classList.toggle('hidden')" style="cursor:pointer;color:#9ca3af;font-size:.85rem;border-top:1px solid #262633;padding-top:.75rem">▸ Cadetes desactivados (${inactivos.length})</div>
          <div class="hidden" style="margin-top:.5rem">${inactivos.map(c => `<div style="display:flex;align-items:center;gap:.6rem;padding:.5rem .75rem;border:1px dashed #262633;border-radius:.6rem;margin-bottom:.4rem;opacity:.7"><div style="flex:1"><div>${_esc(c.name)}</div><div style="font-size:.7rem;color:#6b7280">${_esc(c.phone || '')}</div></div><button onclick="EncargadoModule._cadeteReactivate('${c.id}')" style="font-size:.72rem;padding:4px 10px;border:none;border-radius:.5rem;background:#1f2937;color:#60a5fa;cursor:pointer">Reactivar</button></div>`).join('')}</div></div>` : ''}
      </div>`;
  }

  // ─── Estado de equipo por cadete (ex sección "Dispositivos", fusionada 30-jul) ──
  // El último chequeo del wizard (onboard.html?equipo=1) + la versión de app viva
  // (gps_debug) se muestran como UN chip en la fila del cadete; el detalle completo
  // (equipo, Android/WebView, fecha) va en el tooltip. Solo lectura.
  const _WEBVIEW_MIN = 90;
  async function _loadDeviceData() {
    // Último device_check por cadete (tabla chica, 200 alcanza para "el último de cada uno")
    const checkMap = {};
    try {
      const { data } = await _db.from('device_checks')
        .select('staff_id, model, platform, os_version, webview_major, webview_old, is_native, gps_ok, gps_accuracy_m, gps_fixes, result, created_at')
        .eq('business_id', _bizId)
        .order('created_at', { ascending: false }).limit(200);
      (data || []).forEach(c => { if (c.staff_id && !checkMap[c.staff_id]) checkMap[c.staff_id] = c; });
    } catch (_) {}
    // "Versión de app viva": último evento de gps_debug con info.build por cadete
    const buildMap = {};
    try {
      const { data } = await _db.from('gps_debug')
        .select('driver_id, info, created_at')
        .order('created_at', { ascending: false }).limit(300);
      (data || []).forEach(g => {
        if (g.driver_id && !buildMap[g.driver_id] && g.info && g.info.build) {
          buildMap[g.driver_id] = { build: g.info.build, at: g.created_at };
        }
      });
    } catch (_) {}
    return { checkMap, buildMap };
  }
  function _devChipHtml(staffId, dev) {
    const ck = dev.checkMap[staffId];
    const bl = dev.buildMap[staffId];
    const fmt = iso => {
      const d = new Date(iso);
      return d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' }) + ' ' +
             d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
    };
    const chip = (txt, kind, title) => {
      const s = kind === 'ok' ? 'background:#22c55e22;color:#4ade80' :
                kind === 'warn' ? 'background:#f59e0b22;color:#fbbf24' :
                kind === 'bad' ? 'background:#ef444422;color:#f87171' : 'background:#33415522;color:#94a3b8';
      return `<span title="${_esc(title || '')}" style="font-size:.62rem;padding:2px 7px;border-radius:9999px;white-space:nowrap;cursor:help;${s}">${txt}</span>`;
    };
    const appTag = bl ? ` · app ${bl.build}` : '';
    if (!ck) return chip('📵 sin chequeo', 'na', 'Nunca corrió el wizard — mandale el QR de la derecha' + appTag);
    const wvOld = ck.webview_old || (ck.webview_major != null && ck.webview_major < _WEBVIEW_MIN);
    const so = ck.platform === 'ios' ? (ck.os_version || 'iOS') + ' (web, GPS solo en 1er plano)'
      : `${ck.os_version || ''}${ck.webview_major ? ' · WV ' + ck.webview_major : ''}`;
    const detail = `${ck.model || (ck.platform === 'ios' ? 'iPhone' : 'equipo ?')} · ${so}` +
      (wvOld ? ' · ⚠️ WebView viejo' : '') + (ck.is_native ? ' · APK' : '') + appTag + ` · ${fmt(ck.created_at)}`;
    if (ck.result === 'ok') return chip(`✅ GPS ${Math.round(ck.gps_accuracy_m)}m`, 'ok', detail);
    if (ck.result === 'aprox') return chip(`⚠️ ~${Math.round(ck.gps_accuracy_m)}m`, 'warn', detail);
    if (ck.result === 'fail') return chip('❌ sin GPS', 'bad', detail);
    return chip('GPS sin probar', 'na', detail);
  }
  // WhatsApp de soporte del negocio (adenda 4-jul): lo ve el cadete en el wizard.
  // Editable vía RPC set_cadete_support_whatsapp (security definer).
  async function _supportWaHtml() {
    if (!_cadetesBizId) return '';
    let supportVal = '';
    try {
      const { data } = await _db.from('business_config').select('cadete_support_whatsapp').eq('id', _cadetesBizId).maybeSingle();
      supportVal = (data && data.cadete_support_whatsapp) || '';
    } catch (_) {}
    return `<div style="margin-top:.85rem;padding:.6rem .75rem;border:1px dashed #262633;border-radius:.6rem">
        <label style="font-size:.68rem;color:#9ca3af;display:block;margin-bottom:.3rem">WhatsApp de soporte — lo ve el cadete en el wizard si algo falla (vacío = "avisale al encargado")</label>
        <div style="display:flex;gap:.4rem">
          <input id="enc-support-wa" value="${_esc(supportVal)}" placeholder="+549..." inputmode="tel"
            style="flex:1;box-sizing:border-box;background:#0f0f16;border:1px solid #2d2d3d;border-radius:.5rem;padding:.45rem .6rem;color:#e5e7eb;font-size:.82rem">
          <button onclick="EncargadoModule._saveSupportWa()" style="flex:0 0 auto;font-size:.75rem;padding:.45rem .8rem;border:none;border-radius:.5rem;background:#1f2937;color:#e5e7eb;cursor:pointer">Guardar</button>
        </div>
      </div>`;
  }

  async function _saveSupportWa() {
    const inp = document.getElementById('enc-support-wa');
    if (!inp || !_cadetesBizId) return;
    const { data, error } = await _db.rpc('set_cadete_support_whatsapp', { p_business_id: _cadetesBizId, p_whatsapp: inp.value });
    if (error || !data || data.ok !== true) {
      const why = (error && error.message) || (data && data.error === 'formato_invalido' ? 'formato inválido (10-15 dígitos)' : (data && data.error)) || '?';
      window.showToast?.('No se pudo guardar: ' + why, 'error');
      return;
    }
    inp.value = data.value || '';
    window.showToast?.(data.value ? 'WhatsApp de soporte guardado' : 'WhatsApp de soporte borrado', 'success');
  }

  // QR client-side con lib embebida (lib/qrcode.js, vendored qrcode-generator MIT — sin CDN,
  // sin API externa). Se carga on-demand la primera vez que se pide un QR.
  let _qrLibPromise = null;
  function _loadQrLib() {
    if (window.qrcode) return Promise.resolve();
    if (!_qrLibPromise) {
      _qrLibPromise = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = '/lib/qrcode.js';
        s.onload = resolve;
        s.onerror = () => { _qrLibPromise = null; reject(new Error('lib QR no disponible')); };
        document.head.appendChild(s);
      });
    }
    return _qrLibPromise;
  }

  async function _deviceQr(staffId, name, phone) {
    try { await _loadQrLib(); } catch (_) { window.showToast?.('No se pudo cargar el generador de QR', 'error'); return; }
    // Sin ".html": vercel.json tiene cleanUrls → /onboard.html 308-redirige a /onboard.
    // El QR apunta directo al destino final (cero hops para WebViews viejos).
    // &biz= (21-jul): scope del tenant para la lista del wizard (RPC wizard_equipo_staff,
    // mig 110) — el QR general lista SOLO los cadetes de este negocio post-flip de staff.
    const url = location.origin + '/onboard?equipo=1' + (staffId ? '&staff_id=' + staffId : '') + (_bizId ? '&biz=' + _bizId : '');
    let qr;
    try {
      qr = window.qrcode(0, 'M'); qr.addData(url); qr.make();
    } catch (e) { window.showToast?.('Error generando el QR: ' + e.message, 'error'); return; }
    const n = qr.getModuleCount(), quiet = 4;
    const scale = Math.max(3, Math.floor(300 / (n + quiet * 2)));
    const size = (n + quiet * 2) * scale;
    const waTxt = encodeURIComponent(`Hola${name ? ' ' + name : ''}! Configurá tu teléfono para Cadete OK acá (te lleva 3 minutos): ${url}`);
    const wa = phone ? 'https://wa.me/549' + String(phone).replace(/\D/g, '') + '?text=' + waTxt : null;
    _cadeteModal(`<h3 style="font-weight:700;margin-bottom:.35rem">📲 Alta de teléfono${name ? ' — ' + _esc(name) : ''}</h3>
      <p style="font-size:.78rem;color:#9ca3af;margin-bottom:.75rem">El cadete escanea este QR con la cámara de SU teléfono y sigue el wizard (~3 min): chequeo del equipo, permisos y prueba de GPS.</p>
      <canvas id="enc-device-qr" width="${size}" height="${size}" style="width:min(300px,100%);height:auto;background:#fff;border-radius:12px;display:block;margin:0 auto .75rem"></canvas>
      <div style="font-size:.68rem;color:#6b7280;word-break:break-all;margin-bottom:.75rem">${_esc(url)}</div>
      <div style="display:flex;flex-direction:column;gap:.4rem">
        <button onclick="navigator.clipboard.writeText('${url}').then(()=>window.showToast?.('Link copiado','success'))" style="padding:.55rem;border:none;border-radius:.6rem;background:#1f1f2b;color:#cbd5e1;cursor:pointer">📋 Copiar link</button>
        ${wa ? `<a href="${wa}" target="_blank" rel="noopener" style="display:block;text-align:center;padding:.55rem;border-radius:.6rem;background:#25D366;color:#fff;font-weight:600;text-decoration:none">💬 Mandar por WhatsApp</a>` : ''}
        <button onclick="EncargadoModule._cadeteCloseModal()" style="padding:.55rem;border:none;border-radius:.6rem;background:transparent;color:#9ca3af;cursor:pointer">Cerrar</button>
      </div>`);
    const canvas = document.getElementById('enc-device-qr');
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = '#000';
    for (let r = 0; r < n; r++) for (let col = 0; col < n; col++) {
      if (qr.isDark(r, col)) ctx.fillRect((col + quiet) * scale, (r + quiet) * scale, scale, scale);
    }
  }

  function _cadeteModal(innerHtml) {
    let m = document.getElementById('enc-cadete-modal');
    if (!m) { m = document.createElement('div'); m.id = 'enc-cadete-modal'; m.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.8);z-index:2000;display:flex;align-items:center;justify-content:center;padding:1rem'; m.addEventListener('click', e => { if (e.target === m) m.remove(); }); document.body.appendChild(m); }
    m.innerHTML = `<div style="background:#16161e;border:1px solid #262633;border-radius:1rem;padding:1.25rem;max-width:380px;width:100%">${innerHtml}</div>`;
  }
  function _cadeteCloseModal() { document.getElementById('enc-cadete-modal')?.remove(); }

  function _cadeteAdd() {
    _cadeteModal(`<h3 style="font-weight:700;margin-bottom:.75rem">Agregar cadete</h3>
      <label style="font-size:.75rem;color:#9ca3af">Nombre *</label><input id="cad-add-name" style="${_cadInputCss}" placeholder="Ej: Genesis">
      <label style="font-size:.75rem;color:#9ca3af">Teléfono *</label><input id="cad-add-phone" inputmode="numeric" style="${_cadInputCss}" placeholder="2302...">
      <label style="display:flex;align-items:center;gap:.5rem;margin:.5rem 0;font-size:.85rem"><input type="checkbox" id="cad-add-haspin" onchange="document.getElementById('cad-add-pinwrap').style.display=this.checked?'block':'none'"> ¿Requiere PIN para entrar?</label>
      <div id="cad-add-pinwrap" style="display:none"><label style="font-size:.75rem;color:#9ca3af">PIN (4 dígitos)</label><input id="cad-add-pin" inputmode="numeric" maxlength="4" style="${_cadInputCss}" placeholder="••••"></div>
      <div id="cad-add-err" style="color:#ef4444;font-size:.78rem;min-height:1rem"></div>
      <div style="display:flex;gap:.5rem;margin-top:.25rem"><button onclick="EncargadoModule._cadeteCloseModal()" style="flex:1;padding:.6rem;border:none;border-radius:.6rem;background:#1f1f2b;color:#cbd5e1;cursor:pointer">Cancelar</button><button onclick="EncargadoModule._cadeteSaveNew()" style="flex:1;padding:.6rem;border:none;border-radius:.6rem;background:#dc2626;color:#fff;font-weight:600;cursor:pointer">Guardar</button></div>`);
  }

  async function _cadeteSaveNew() {
    const name = (document.getElementById('cad-add-name').value || '').trim();
    const phone = (document.getElementById('cad-add-phone').value || '').replace(/\D/g, '');
    const hasPin = document.getElementById('cad-add-haspin').checked;
    const pin = (document.getElementById('cad-add-pin')?.value || '').trim();
    const err = document.getElementById('cad-add-err');
    if (!name) { err.textContent = 'Falta el nombre.'; return; }
    if (phone.length < 8) { err.textContent = 'Teléfono inválido (8+ dígitos).'; return; }
    if (hasPin && !/^\d{4}$/.test(pin)) { err.textContent = 'El PIN debe ser de 4 dígitos.'; return; }
    const { data: dup } = await _db.from('staff').select('id').eq('phone', phone).maybeSingle();
    if (dup) { err.textContent = 'Ya existe un staff con ese teléfono.'; return; }
    const pin_hash = hasPin ? await window.__hashPin(pin) : null;
    const payload = { name, phone, role: 'cadete', is_active: true, pin_hash };
    if (_cadetesBizId) payload.business_id = _cadetesBizId;
    const { error } = await _db.from('staff').insert(payload);
    if (error) { err.textContent = 'Error: ' + error.message; return; }
    _cadeteCloseModal(); window.showToast?.('Cadete agregado', 'success'); await _renderCadetesTab();
  }

  async function _cadeteEdit(id) {
    const { data: c } = await _db.from('staff').select('id, name, phone, pin_hash_configurado, is_active').eq('id', id).maybeSingle(); // v191: flag, no el hash
    if (!c) return;
    _cadeteModal(`<h3 style="font-weight:700;margin-bottom:.75rem">Editar — ${_esc(c.name)}</h3>
      <label style="font-size:.75rem;color:#9ca3af">Nombre</label><input id="cad-ed-name" style="${_cadInputCss}" value="${_esc(c.name || '')}">
      <label style="font-size:.75rem;color:#9ca3af">Teléfono</label><input id="cad-ed-phone" inputmode="numeric" style="${_cadInputCss}" value="${_esc(c.phone || '')}">
      <div style="font-size:.78rem;color:#9ca3af;margin:.4rem 0">PIN: <b style="color:${c.pin_hash_configurado ? '#fbbf24' : '#4ade80'}">${c.pin_hash_configurado ? 'activado 🔒' : 'sin PIN'}</b></div>
      <div id="cad-ed-err" style="color:#ef4444;font-size:.78rem;min-height:1rem"></div>
      <div style="display:flex;flex-direction:column;gap:.4rem">
        <button onclick="EncargadoModule._cadeteSaveEdit('${id}')" style="padding:.55rem;border:none;border-radius:.6rem;background:#dc2626;color:#fff;font-weight:600;cursor:pointer">Guardar cambios</button>
        <button onclick="EncargadoModule._cadeteResetPin('${id}')" style="padding:.55rem;border:none;border-radius:.6rem;background:#1f1f2b;color:#cbd5e1;cursor:pointer">🔑 ${c.pin_hash_configurado ? 'Resetear' : 'Asignar'} PIN</button>
        ${c.pin_hash_configurado ? `<button onclick="EncargadoModule._cadeteRemovePin('${id}')" style="padding:.55rem;border:none;border-radius:.6rem;background:#1f1f2b;color:#cbd5e1;cursor:pointer">Quitar PIN</button>` : ''}
        <button onclick="EncargadoModule._cadeteDeactivate('${id}')" style="padding:.55rem;border:none;border-radius:.6rem;background:#7f1d1d;color:#fff;cursor:pointer">Desactivar cadete</button>
        <button onclick="EncargadoModule._cadeteCloseModal()" style="padding:.55rem;border:none;border-radius:.6rem;background:transparent;color:#9ca3af;cursor:pointer">Cerrar</button>
      </div>`);
  }

  async function _cadeteSaveEdit(id) {
    const name = (document.getElementById('cad-ed-name').value || '').trim();
    const phone = (document.getElementById('cad-ed-phone').value || '').replace(/\D/g, '');
    const err = document.getElementById('cad-ed-err');
    if (!name) { err.textContent = 'Falta el nombre.'; return; }
    if (phone.length < 8) { err.textContent = 'Teléfono inválido.'; return; }
    const { data: dup } = await _db.from('staff').select('id').eq('phone', phone).neq('id', id).maybeSingle();
    if (dup) { err.textContent = 'Otro staff ya tiene ese teléfono.'; return; }
    const { error } = await _db.from('staff').update({ name, phone }).eq('id', id);
    if (error) { err.textContent = 'Error: ' + error.message; return; }
    _cadeteCloseModal(); window.showToast?.('Cadete actualizado', 'success'); await _renderCadetesTab();
  }

  async function _cadeteResetPin(id) {
    const pin = (window.prompt('Nuevo PIN de 4 dígitos para el cadete:') || '').trim();
    if (!pin) return;
    if (!/^\d{4}$/.test(pin)) { window.showToast?.('El PIN debe ser de 4 dígitos', 'error'); return; }
    const pin_hash = await window.__hashPin(pin);
    const { error } = await _db.from('staff').update({ pin_hash }).eq('id', id);
    if (error) { window.showToast?.('Error: ' + error.message, 'error'); return; }
    window.showToast?.('PIN actualizado', 'success'); _cadeteCloseModal(); await _renderCadetesTab();
  }

  async function _cadeteRemovePin(id) {
    if (!window.confirm('¿Quitar el PIN de este cadete? Va a entrar solo con el teléfono.')) return;
    const { error } = await _db.from('staff').update({ pin_hash: null }).eq('id', id);
    if (error) { window.showToast?.('Error: ' + error.message, 'error'); return; }
    window.showToast?.('PIN quitado', 'success'); _cadeteCloseModal(); await _renderCadetesTab();
  }

  async function _cadeteDeactivate(id) {
    if (!window.confirm('¿Desactivar este cadete? No va a poder entrar (no se borra).')) return;
    const { error } = await _db.from('staff').update({ is_active: false }).eq('id', id);
    if (error) { window.showToast?.('Error: ' + error.message, 'error'); return; }
    window.showToast?.('Cadete desactivado', 'info'); _cadeteCloseModal(); await _renderCadetesTab();
  }

  async function _cadeteReactivate(id) {
    const { error } = await _db.from('staff').update({ is_active: true }).eq('id', id);
    if (error) { window.showToast?.('Error: ' + error.message, 'error'); return; }
    window.showToast?.('Cadete reactivado', 'success'); await _renderCadetesTab();
  }

  global.EncargadoModule = { init, destroy, isEncargado, _editZone, _deleteZone,
    _z2InputPreview, _z2InputCommit, _z2DeleteRing,
    _cadeteAdd, _cadeteSaveNew, _cadeteEdit, _cadeteSaveEdit, _cadeteResetPin, _cadeteRemovePin, _cadeteDeactivate, _cadeteReactivate, _cadeteCloseModal, _rosterToggle, _tplToggle,
    _deviceQr, _saveSupportWa };
})(window);
