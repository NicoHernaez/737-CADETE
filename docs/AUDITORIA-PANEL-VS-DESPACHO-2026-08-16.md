# AUDITORÍA "LO QUE TENÍAMOS vs LO QUE TENEMOS" — Panel encargado vs Despacho v82 (16-ago-2026)

> Origen: Nico intentó corregir el pin del #5748 en servicio y no pudo; después cambió la zona
> desde Caja y Plata tampoco la tomó. Pidió auditoría completa de qué quedó en el camino de la
> migración panel → despacho. Este doc es el resultado + la forense del #5748.

**Fuentes:** `encargado.js` (4.649 líneas, panel viejo) · `index.html` (markup panel, 1047-1290) ·
`despacho.html` (4.052 líneas, v82) · `docs/ESTADO-REAL.md` · `docs/REDISENO-DESPACHO-V2.md` · DB prod.

**Contexto:** el despacho NO pretende reemplazar todo — la card "🧭 Panel avanzado" (despacho.html:579-583)
declara que Inteligencia/Histórico/Editor/Vespa siguen en el panel viejo. El problema real: varias
**acciones operativas de servicio** también quedaron solo allá.

---

## 0. FORENSE #5748 — por qué no pudiste corregir nada (línea de tiempo, todo verificado en DB)

Horas en ART. Pedido de "pariila el sultan" → después corregido a "RUTA PROVINCIAL 1 82, ESQ RUTA 102".

| Hora | Qué pasó | Evidencia |
|---|---|---|
| 11:58 | Nace el pedido, dirección "pariila el sultan" | orders.created_at |
| 12:31 | Cola geocodifica (nominatim) → coords a ~375 m → **Zona 1** ($0). Correcto para ESAS coords | geocode_queue fila 1 + vespa_corrections |
| **15:30:02** | **Cron `auto-close-mediodia` (existe y está activo, 18:30 UTC) cierra el turno de Manuel — settlement `5d47daff` con 7 deliveries INCLUYE al #5748, que todavía estaba EN CALLE** | delivery_settlements + cron.job |
| 15:32 | Nico edita la dirección en Caja → trigger invalida coords (lat/lng → NULL) | vespa_corrections (corrected_by = Nico) |
| 15:33 | Cola re-geocodifica (google) → coords a ~1.35 km → sigue Zona 1, coherente | geocode_queue fila 2 |
| 15:34 | Nico edita la dirección de nuevo (agrega "ESQUINA RUTA 102") → coords invalidadas | vespa_corrections |
| 15:35 | Cola re-geocodifica (google) → coords a ~1.85 km → **calcula Zona 2 (+$500)** y la escribe… pero el trigger `fn_enforce_zone_turno_rule` (mig 77, "regla de plata por turno") ve que YA EXISTE un settlement que cubre el pedido → **CONGELA la zona en Zona 1, EN SILENCIO** | geocode_queue fila 3 (result_zone = Zona 2) vs orders (Zona 1); trigger vivo verificado |
| 15:36 | Entregado | orders.delivered_at |

**Conclusiones:**

1. **El cambio de zona desde Caja no fue "falta de sincronización" con Plata**: la regla de plata
   (mig 77) revierte por trigger CUALQUIER cambio de `delivery_zone_id` de un pedido ya liquidado
   — el de la cola Y el tuyo manual. Caja te dijo "guardado", la DB lo deshizo callada, y Plata
   mostró la verdad de la DB (Zona 1). **La regla funciona como se diseñó, pero viola
   fallas-RUIDOSAS: nadie te avisó que tu corrección se congeló.**
2. **La raíz operativa es que el cierre de mediodía (15:30) incluyó un pedido todavía en calle**
   (entregado 15:36). Si el auto-close no liquidara pedidos in-flight, la ventana de corrección
   habría seguido abierta.
3. **Plata quedó $500 abajo para Manuel** en el cierre mediodía 16-ago (settlement `5d47daff`,
   zone_bonuses $1.000): el #5748 real está a ~1,85 km = Zona 2 (+$500), liquidado como Zona 1 ($0).
   ⚖️ Decisión de Nico: ajustar settlement + zona por SQL, o saldar a mano.
4. **Hallazgo colateral (multi-tenant):** el overload viejo `match_zone_by_coords(lat, lng)` de
   2 args (el que referencia la mig 77 del repo) **matchea zonas de TODOS los tenants** — para el
   punto del #5748 devuelve la Zona 2 de `cadete-ana` (¡recargo $1.000 ajeno!). El trigger vivo ya
   usa `fn_detect_zone_for_business` (scopeado, OK), pero el overload sigue existiendo y ejecutable:
   barrer llamadores y droppearlo o scopearlo (clase `feedback_segundo_tenant_rompe_single_row`).
5. El contexto viejo decía "auto-close-mediodia NO existe (decisión Sprint 2.1)". **Existe y corre
   15:30 ART** — la decisión documentada quedó desactualizada o se revirtió sin acta.

---

## (a) Capabilities clasificadas

### Mapa / Fleet

| Capability | Estado | Panel viejo | Despacho |
|---|---|---|---|
| Cadetes en vivo (color, pulso, semáforo señal, beak direccional) | ✅ | encargado.js:699-769 | flRenderCadMarkers :2868 (beak simplificado — cosmético) |
| Pines numerados de pedidos activos por `delivery_order` | ✅ | :786-836 | flRenderOrderMarkers :2954 |
| **Arrastrar pin para corregir destino (activos Y entregados)** | ❌ | `_attachPinDrag` :393 + `_savePinCorrection` :408; attach en :826 y :889 | Markers NO draggable (:2975, :2996). Declarada Fase 2 (ESTADO-REAL:14) — **Nico la necesitó en servicio 16-ago** |
| **Detector de pines sospechosos** (`v_pines_sospechosos`, "Corregir pin", "✓ Está bien así" → RPC `review_pin_ok`) | ❌ | :457-615 | No existe |
| Entregados ✓ con zona/hora/$ (toggle) | ✅ | :841-905 | flRenderDoneMarkers :2988 |
| Ruta proyectada por calles de TODOS los cadetes | ✅ | `_updateProjectedRoute` :1050-1137 | flRenderRoutes :3010-3055 |
| 🧭 Recorrido a demanda + snap-to-road + badge fail-loud | ✅ | :945-1024 | flToggleTrail :3384-3436 |
| Zonas overlay en mapa | ✅ | :2790 | flApplyZones :3075 |
| Barrios en mapa | ⚠️ | Polígonos reales de DB :2805 | Solo etiquetas hardcodeadas de GP (`FL_BARRIOS_GP` :3099) |
| Geocode on-demand de pedidos sin coords | ✅ | :680-697 | flGeocodePending :3059 (edge, mejor) |
| Warning GPS frío + online fantasma + WA prellenado | ✅ | :2921-2984 | flWarnsHtml :3170-3181 |
| **Warning GPS IMPRECISO** (accuracy COARSE >150 m) | ❌ | :2865-2973 | No existe (el semáforo APK no cubre "APK activo con permiso aproximado") |
| Semáforo permisos GPS 🛡️/🔧/⚠️ tri-estado | ⚠️ | :2882-3013 | Parcial (chips equipo/APK, sin tri-estado de permisos) |
| **Aviso "no se pudo auto-confirmar / dudoso"** (delivery_events) | ❌ | :2899-2919 (banner rojo) | No existe |

### Detalle de cadete / rendición

| Capability | Estado | Panel viejo | Despacho |
|---|---|---|---|
| Detalle con pills ☀️/🌙/todo + desglose + rendición + balance | ✅ | `_openCadeteDetail` :3098-3395 | flDetailNumbers :3290-3374 |
| Cierre forzado de turno | ✅ | `_adminCloseShift` :3524 | flCloseShift :3439 (y estampa business_id, mejor) |
| Imprimir cierre (print_jobs `_raw_text`) | ✅ | :3449 | flPrintCierre :3466 |
| Compartir cierre por WhatsApp | ✅➕ | no existía | :3895-3925 |
| ✏️ Editar dirección con re-geocodeo | ⚠️ | `_adminEditAddress` :3567 | **Portada MEJOR** como resolutor 📍 (:2403-2600, con pin draggable EN el modal) — PERO no está para ENTREGADOS y **no enseña el cache** (ver prioridades 2 y 3) |
| **Set zona manual de un pedido ENTREGADO** | ❌ | `_adminSetZone` :3598, badges :3300-3302 | Resolutor solo en cards NO entregadas (renderOrder :2064) |
| **🐝 Vespa sugiere zona por pedido** (vespa-resolve) | ❌ | :3619-3662 | Fase 2 declarada |
| Marcas "auto" de auto-entregados | ✅ | :3136-3143 | Recuperada v82 (Plata, chips "auto") |

### Pedidos — el despacho SUMA (sin regresión)

Asignación por chips + roster, aceptar/rechazar con wa.me, semáforo del día, pactada, intake
embebido, KPIs — nada de esto existía en el panel (asignar vivía en Caja).

### Inteligencia / Histórico

| Capability | Estado | Nota |
|---|---|---|
| Intel BI completo (KPIs, heatmap, modos, Lucy, 7 rankings, filtros) | ❌ por diseño | Vive en Panel avanzado |
| Export CSV (Intel + Histórico) | ❌ | encargado.js:1856 / :2151 |
| Histórico de cierres con filtros + fila expandible | ✅ | Portado como Historial del Pozo :3516-3863 |
| Resumen agregado de cierres (pagado a cadetes del período) | ⚠️ | Despacho solo muestra balance total (:3752) |
| ▶ Replay GPS por cierre (replay.js) | ❌ | Previsto así ("sin Replay en v1") |
| Background geocoding de customers | ❌ | Solo corre en el panel :1244-1307 |

### Editor / Negocio

| Capability | Estado | Nota |
|---|---|---|
| Editor de zonas | ⚠️ | Despacho initPrecios :2085-2183: drag de radio + surcharge, **SIN anti-cruce entre anillos** (el Z2 del panel lo clampa, `_z2RadiusBounds` :2484), sin fórmula, sin agregar/quitar anillos, sin input numérico |
| Editor de BARRIOS (polígonos leaflet-draw) | ❌ | :2708-2786 |
| Tarifa base por viaje | ✅➕ | Despacho vía RPC auditado |
| Perfil del negocio | ⚠️ | Faltan: email, provincia, CUIT, pedido mínimo, tiempo estimado, plus_approval_mode, **WhatsApp de soporte al cadete** (`_saveSupportWa` :4468-4496 — lo ve el cadete en el wizard) |
| ⭐ Mis lugares (place_aliases) | ✅➕ | Solo despacho :2242-2343 |

### Equipo / Cadetes

| Capability | Estado | Nota |
|---|---|---|
| ABM cadetes (alta/editar/PIN/baja soft) | ✅➕ | Despacho además edita trip_fee |
| **Reactivar cadete desactivado** | ❌ | `_cadeteReactivate` :4639 — despacho solo lista is_active=true (loadCadetes :989) |
| Roster día + fijos + excepciones | ✅ | + "⟳ Repetir los de ayer" (plus) |
| QR de alta + chips dispositivo + semáforo APK | ✅➕ | Semáforo APK no existía en el panel |

### Vespa

| Capability | Estado | Nota |
|---|---|---|
| Tab Vespa completo (Preguntas con expediente, sugerencias, badge 30 s) | ❌ por diseño (Fase 2) | El operador del despacho no ve NI el badge de pendientes |

---

## (b) Prioridad servicio nocturno (lo que muerde de noche)

1. 🔴 **Corrección de pin arrastrando** (activos Y entregados) — la que faltó el 16-ago.
2. 🔴 **Cambiar/asignar zona de un pedido ENTREGADO** — la rendición de ESA noche depende de esto.
3. 🔴 **El resolutor 📍 no ENSEÑA**: `resolverConfirmD` (:2558-2594) escribe orders pero no llama
   `geocode set_manual` → el cache por dirección no aprende y la misma casa vuelve a caer mal.
   Ídem: sin `x-encargado-id`, `vespa_corrections.corrected_by` queda NULL (REGLA 2).
4. 🔴 **Regla de plata muda** (hallazgo #5748): cuando el trigger congela una zona por turno
   cerrado, NADIE se entera. Mínimo: toast/aviso en Caja y despacho cuando el guardado de zona
   no toma por settlement existente.
5. 🟡 Aviso "no se pudo auto-confirmar / dudoso" en despacho.
6. 🟡 Vespa invisible desde el despacho (ni badge).
7. 🟡 Warning GPS impreciso (COARSE) — el caso que mata auto-entregado con todo "verde".
8. 🟡 Detector de pines sospechosos (mitigado en parte por vespa-pin-learn 06:20).
9. 🟠 Anillos sin anti-cruce en Negocio→Precios.
10. 🟠 Reactivar cadete.
11. ⚪ Replay, CSV, Intel, barrios, Lucy: analítica/config — razonable en Panel avanzado.

---

## (c) Cómo portar la corrección de pin (detalle técnico)

- **`_attachPinDrag(marker, order, onSaved)`** — encargado.js:393-406: dragend → haversine → si
  ≥1 m, `confirm("¿Mover el destino de #NNN…?")` → `_savePinCorrection`; cancelar/fallo revierte pin.
  Se ata en activos (:823-826) y entregados (:887-889).
- **`_savePinCorrection(order, lat, lng)`** — :408-455, DOS pasos:
  1. RPC **`correct_delivery_pin`** (graba destino + zona-por-turno + captura Vespa). Si falla, corta.
  2. Edge **`geocode` con `set_manual`** (override del cache por dirección, source `manual_pin`
     protegido). ⚠️ `functions.invoke` no tira: chequear `res.error` Y `res.data.ok === true`
     (bug 28-jun: 3/3 "✅" mentirosos). Si falla el edge NO se revierte; se loguea en gps_debug
     y el toast es honesto.
- **Headers/CORS (REGLA 2+4):** el panel usa `dbEncargado` con `x-encargado-id`; el despacho usa
  otro cliente (despacho.html:674-685) sin ese header. Si se agrega, viaja en TODOS los
  functions.invoke → ampliar allow-list CORS de los 4 edges que invoca el despacho (`geocode`,
  `routes-eta`, `snap-to-road`, `places-lookup` — este último verificar, es posterior al fix 3-jul)
  EN EL MISMO COMMIT y validar desde browser real (curl no valida preflight).
- Piezas reutilizables ya en despacho: `flDistM` :2646, `FLEET.orderMarkers` :2954, `doneMarkers` :2988.
- **Regla Nico:** mockup + dale ANTES del código (es obra de UI).

---

## Qué NO estaba registrado en PENDIENTES antes de hoy (hallazgos nuevos)

Set zona en entregados · aviso auto-confirm fallido · warning GPS impreciso · set_manual ausente
en el resolutor · anti-cruce de anillos · reactivar cadete · WhatsApp de soporte editable ·
**regla de plata muda** · **overload match_zone_by_coords 2-args cross-tenant** ·
**auto-close-mediodia liquida pedidos en calle** · ajuste $500 Manuel (#5748).
Todos barridos a la sección PENDIENTES de ESTADO-REAL con [qué|quién|gatillo].
