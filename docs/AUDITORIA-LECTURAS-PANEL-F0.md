# Auditoría de LECTURAS multi-tenant — Panel encargado + App cadete (F0)

> **Generado:** 15-jul-2026 · **Para revisión de:** Nico · **Estado:** read-only, ningún código modificado.
> **Alcance:** `encargado.js` (panel desktop) + `index.html` (app del cadete).

## 1. Qué es esto y qué incidente lo motivó

El **15-jul** apareció el 2º tenant real (**Grupo Pico**, `business_id 5638a931-ce0c-452b-a9fb-2e05cd662376`;
7Tres7 = `d162fbc2-7dfc-4afb-88d0-75c491876ca5`). El panel del encargado (`encargado.js`) **nació
single-tenant**: casi todas sus lecturas a Supabase filtran por `role`, `is_active`, fecha o `delivery_type`,
pero **no por `business_id`**. Con dos tenants conviviendo en la MISMA base (`yfdustfjfmifvgybwinr`),
las **zonas de Grupo Pico leakearon al panel de 7Tres7**. Ya se arregló la query de zonas
(`_loadZones` + carga inicial en `init()`, ambas con `.eq('business_id', _bizId)`).

**La clase de bug:** una lectura que trae filas de TODOS los negocios porque le falta el scope de tenant.
Es la **contracara de LECTURA** de lo que la **Etapa A de F0** ya hizo con las **ESCRITURAS** (triggers
que estampan/scopean `business_id`). Esta auditoría barre el resto de las lecturas de la misma clase.

**Modelo de scope disponible en cada archivo:**
- `encargado.js` → `_bizId` (resuelto en `init()` desde `staff.business_id` del encargado; fallback a 7Tres7).
  Variantes locales ya usadas: `_perfilBizId`, `_cadetesBizId`.
- `index.html` (cadete) → `state.session.business_id` (cargado en login y en restore de sesión;
  helper `_sessionBusinessId()`). Ya viaja como header `x-business-id` en el fetch wrapper, pero **NO**
  se aplica como filtro `.eq()` en las queries PostgREST.

**Columna `business_id` confirmada** (migs 71/72/81/82/83/88/89/94…) en: `orders`, `staff`, `delivery_zones`,
`customers`, `delivery_settlements`, `delivery_locations`, `print_jobs`, `printers`, `device_checks`,
`cadete_plus`, `vespa_corrections`, y la vista `v_pines_sospechosos`. `business_config` se scope-a por su `id`.
Tablas **compartidas a propósito** (caso especial, ver §4): `geocode_cache`, `lucy_addresses`.

---

## 2. Tabla de auditoría

Leyenda veredicto: **LEAK** = traería filas de otro tenant · **INOCUA** = ya acotada por otro medio ·
**DUDOSA** = requiere criterio de Nico.

### 2.1 `encargado.js` (panel — scope = `_bizId`)

| # | Función / feature | Tabla | ¿Filtra por tenant? | Veredicto | Fix propuesto |
|---|---|---|---|---|---|
| 1 | `_updateFleet` — markers de cadetes (L630) | `staff` | No (`role`+`is_active`) | **LEAK** | `.eq('business_id', _bizId)` |
| 2 | `_updateFleet` — pedidos activos (L633) | `orders` | No (`delivery_type`+fecha) | **LEAK** | `.eq('business_id', _bizId)` |
| 3 | `_updateFleet` — pedidos entregados (L639) | `orders` | No | **LEAK** | `.eq('business_id', _bizId)` |
| 4 | `_updateFleet` — geocode (L645) | `geocode_cache` | No (compartida) | **INOCUA** | Caso especial §4 (cache address→coords compartido) |
| 5 | `_updateFleet` — zonas (L646) | `delivery_zones` | **Sí** (`_bizId`) | **INOCUA** | ✅ ya arreglado |
| 6 | `_updateSidebar` — lista cadetes (L2758) | `staff` | No | **LEAK** | `.eq('business_id', _bizId)` |
| 7 | `_updateSidebar` — pedidos de hoy (L2762) | `orders` | No | **LEAK** | `.eq('business_id', _bizId)` |
| 8 | `_updateSidebar` — GPS/tel/status (L2773) | `staff` | No | **LEAK** | `.eq('business_id', _bizId)` |
| 9 | `_updateSidebar` — accuracy reciente (L2791) | `delivery_locations` | No (`limit 120`) | **DUDOSA** | Se consume mapeado a la lista de cadetes (queda acotado si se arregla #6), pero `limit 120` se lo puede comer el otro tenant → agregar `.eq('business_id', _bizId)` |
| 10 | `_updateSidebar` — permisos GPS (L2806) | `gps_debug` | No (`limit 60`) | **DUDOSA** | Igual que #9; scope-ar por `business_id` |
| 11 | `_updateSidebar` — avisos auto-entrega (L2822) | `delivery_events` | No (`event_type`+fecha) | **DUDOSA** | Se cruza contra `active` (ya acotado si #7), pero conviene `.eq('business_id', _bizId)` |
| 12 | `_loadPinesSospechosos` (L466) | `v_pines_sospechosos` | No (`limit 50`) | **LEAK** | La vista expone `business_id` por fila (lo usa `_markPinOk`) → `.eq('business_id', _bizId)` |
| 13 | `_populateIntelFilters` — dropdown cadetes (L1283) | `staff` | No | **LEAK** | `.eq('business_id', _bizId)` |
| 14 | `_loadIntelData` — pedidos BI (L1309) | `orders` | No (`status=delivered`) | **LEAK** | `.eq('business_id', _bizId)` |
| 15 | `_loadIntelData` — cache coords (L1338) | `geocode_cache` | No | **INOCUA** | Caso especial §4 |
| 16 | `_loadHeatmapData` (legacy) — pedidos (L1073) | `orders` | No | **LEAK** | `.eq('business_id', _bizId)` (tab legacy, pero sigue accesible) |
| 17 | `_loadHeatmapData` / `_startBackgroundGeocoding` — cache (L1087/1182) | `geocode_cache` | No | **INOCUA** | Caso especial §4 |
| 18 | `_startBackgroundGeocoding` — direcciones (L1172) | `customers` | No | **LEAK** | Lee direcciones de clientes de TODOS los tenants para geocodear → `.eq('business_id', _bizId)` |
| 19 | `_initHistoricoTab` — dropdown cadetes (L1828) | `staff` | No | **LEAK** | `.eq('business_id', _bizId)` |
| 20 | `_loadHistoricoData` — name lookup cadetes (L1903) | `staff` | No | **LEAK** | `.eq('business_id', _bizId)` |
| 21 | `_loadHistoricoData` — cierres (L1914) | `delivery_settlements` | No (salvo filtro cadete opcional) | **LEAK** 💰 | Cierres/plata de otro tenant → `.eq('business_id', _bizId)` |
| 22 | `_loadHistoricoData` — por pedido (L1933) | `orders` | No | **LEAK** | `.eq('business_id', _bizId)` |
| 23 | `_loadLucyAddressesAndRender` (L1498) | `lucy_addresses` | No | **DUDOSA** | Tabla legacy 7Tres7-específica (§4); leakea si otro tenant la puebla. Scope-ar por `business_id` cuando aplique |
| 24 | `_openCadeteDetail` — info cadete (L3025) | `staff` | **Sí** (`.eq('id', cadeteId)`) | **INOCUA** | fila puntual |
| 25 | `_openCadeteDetail` — pedidos del cadete (L3033) | `orders` | Parcial (`driver_id` OR `assigned_to`=nombre + fecha) | **DUDOSA** | `driver_id` es seguro; el `or(assigned_to.eq.<nombre>)` puede matchear pedido de otro tenant con cadete homónimo → sumar `.eq('business_id', _bizId)` |
| 26 | `_openCadeteDetail` — eventos auto (L3052) | `delivery_events` | **Sí** (`driver_id`=cadete) | **INOCUA** | acotado por cadete |
| 27 | `_adminCloseShift` — dup check (L3340) | `delivery_settlements` | **Sí** (`driver_id`+`date`) | **INOCUA** | acotado por cadete |
| 28 | `_adminEditAddress` — pedido puntual (L3374) | `orders` | **Sí** (`.eq('id', orderId)`) | **INOCUA** | fila puntual |
| 29 | `_loadVespaData` — mandamientos/lecciones/correcciones/preguntas/sugerencias (L3606-3618) | `vespa_*` | No | **DUDOSA** | Vespa hoy sólo la alimenta 7Tres7, pero `vespa_suggestions` joinea `orders(order_number, delivery_address)` → una sugerencia sobre un pedido de Grupo Pico expondría su dirección. Scope-ar Vespa por tenant al volverse multi-tenant |
| 30 | `_answerVespaQuestion` (L3883) | `vespa_questions` | **Sí** (`.eq('id', qId)`) | **INOCUA** | fila puntual (UPDATE) |
| 31 | `_updateVespaBadge` — contadores (L3911-3912) | `vespa_questions` / `vespa_suggestions` | No (`count` global `pending`) | **DUDOSA** | El badge cuenta pendientes de todos los tenants → `.eq('business_id', _bizId)` cuando Vespa sea multi-tenant |
| 32 | `_renderCadetesTab` — resolver biz (L3946) | `staff` | **Sí** (`.eq('id', _session.id)`) | **INOCUA** | fila propia |
| 33 | `_renderCadetesTab` — lista cadetes (L3949) | `staff` | **Sí** (`role`+`_cadetesBizId`) | **INOCUA** | ✅ patrón correcto (usar de referencia) |
| 34 | `_renderDevicesSection` — device_checks (L3986) | `device_checks` | No (`limit 200`) | **DUDOSA** | Se consume contra la lista ya scopeada (#33), pero `limit 200` se lo puede comer el otro tenant → `.eq('business_id', _bizId)` |
| 35 | `_renderDevicesSection` — builds (L3994) | `gps_debug` | No (`limit 300`) | **DUDOSA** | Igual que #34 |
| 36 | `_renderCadetesTab` — soporte WA (L4050) | `business_config` | **Sí** (`.eq('id', _cadetesBizId)`) | **INOCUA** | fila del tenant |
| 37 | `_initPerfilTab` — resolver biz (L273) + perfil (L276) | `staff` / `business_config` | **Sí** (`id`) | **INOCUA** | fila propia / del tenant |
| 38 | `_cadeteSaveNew`/`_cadeteEdit` — dup teléfono / edición (L4160/4171/4193) | `staff` | Parcial (`.eq('phone')` / `.eq('id')`) | **DUDOSA** | La edición por `id` es segura; el **dup-check por teléfono es global** (no scope-a por tenant) → un teléfono repetido entre tenants daría falso "ya existe". Decisión: teléfono ¿único global o por tenant? |

### 2.2 `index.html` (app cadete — scope = `state.session.business_id`)

| # | Función / feature | Tabla | ¿Filtra por tenant? | Veredicto | Fix propuesto |
|---|---|---|---|---|---|
| 39 | `loadZones` (L2786) | `delivery_zones` | **No** (`is_active`) | **LEAK** 🔴 | Gemelo del incidente, del lado del CADETE: ve zonas de todos los tenants → recargos/precios mezclados. `.eq('business_id', _sessionBusinessId())` |
| 40 | `loadCadetes` — reasignar (L2800) | `staff` | No | **LEAK** | Dropdown de reasignación con cadetes de otro tenant (podría cruzar `driver_id` cross-tenant, viola REGLA 1). `.eq('business_id', _sessionBusinessId())` |
| 41 | `loadOrders` — pedidos del cadete (L1916) | `orders` | Parcial (`driver_id` OR `assigned_to`=nombre) | **DUDOSA** | `driver_id.eq.<id propio>` es seguro; el `assigned_to.eq.<nombre>` puede traer pedido de otro tenant con cadete homónimo → sumar `.eq('business_id', ...)` |
| 42 | `loadAllCadetes` — vista encargado, cadetes (L3256) | `staff` | No | **LEAK** | Vista encargado embebida en la app cadete (role-gated, igual leakea). `.eq('business_id', ...)` |
| 43 | `loadAllCadetes` — vista encargado, pedidos (L3264) | `orders` | No | **LEAK** | `.eq('business_id', ...)` |
| 44 | `updateFleetMarkers` — vista encargado (L3354) | `staff` | No | **LEAK** | `.eq('business_id', ...)` |
| 45 | Login por teléfono (L1466) | `staff` | No (`.in('phone', variants)` `.limit(1)`) | **DUDOSA** | Colisión de identidad: dos tenants con el mismo teléfono → login toma la 1ª fila arbitraria. No es leak de datos ajenos pero sí ambigüedad de tenant. Definir unicidad de teléfono (global vs por tenant) |
| 46 | Soporte pre-login (L1271) | `business_config` | No (`.not(cadete_support_whatsapp is null).limit(1)`) | **DUDOSA** | Pre-login no hay tenant → toma el 1º negocio con soporte. Aceptable como fail-soft hoy; resolver por JWT en etapa 2 (ya comentado en el código) |
| 47 | `_renderAutoStrip` — auto-entregados (L2749) | `delivery_events` | **Sí** (`driver_id`=propio) | **INOCUA** | acotado al cadete |
| 48 | Cierre de turno — dup check (L3103) | `delivery_settlements` | **Sí** (`driver_id`=propio) | **INOCUA** | acotado al cadete |
| 49 | `loadMisCierres` (L3159) | `delivery_settlements` | **Sí** (`driver_id`=propio) | **INOCUA** | acotado al cadete |
| 50 | `refreshPlusInfo` (L4307) | `cadete_plus` | **Sí** (`cadete_id`=propio) | **INOCUA** | acotado al cadete |
| 51 | Restore de sesión (L4350) | `staff` | **Sí** (`.eq('id', saved.id)`) | **INOCUA** | fila propia |

---

## 3. Resumen y priorización

**Leaks reales (11):** #1, #2, #3, #6, #7, #8, #12, #13, #14, #16, #18, #19, #20, #21, #22 (panel) +
#39, #40, #42, #43, #44 (cadete). (20 queries LEAK en total; agrupadas por feature abajo.)

Priorización para Nico:

- **🔴 P0 — operativo en vivo / pricing (arreglar primero):**
  - **#39 `loadZones` (cadete)** — el cadete ve zonas/recargos de todos los tenants. Gemelo directo del
    incidente, pero del lado del cliente → afecta plata cobrada. **El más urgente.**
  - **#1–#3 `_updateFleet`** y **#6–#8 `_updateSidebar`** — el mapa Fleet y el sidebar del encargado
    fusionan cadetes y pedidos de Grupo Pico con los de 7Tres7 (marcadores, pines, plata del día).
  - **#40 `loadCadetes`** — reasignar a un cadete de otro tenant cruzaría `driver_id` (rompe REGLA 1).

- **🟠 P1 — analítica y plata histórica (blending silencioso):**
  - **#21 `delivery_settlements` (histórico cierres)** 💰 — cierres/rendiciones de otro tenant en la tabla.
  - **#14/#22 `orders` (Intel + histórico por pedido)**, **#13/#19/#20 `staff` (dropdowns/lookups)**,
    **#16 heatmap legacy**, **#18 `customers` (background geocoding)** — KPIs, rankings y export CSV
    subcuentan/mezclan tenants.
  - **#12 `v_pines_sospechosos`** — detector de pin muestra direcciones sospechosas del otro tenant.
  - **#42–#44** — la vista encargado embebida en la app cadete (misma clase, role-gated).

- **🟡 P2 — DUDOSAS (requieren criterio):**
  - **#25/#41 `assigned_to`=nombre** — colisión por cadete homónimo entre tenants (mitiga sumar `business_id`).
  - **#9–#11, #34–#35** — lecturas con `limit` que se consumen contra listas ya scopeadas: no leakean a la
    vista, pero el `limit` lo puede agotar el otro tenant (data-starvation). Scope-arlas es barato y correcto.
  - **#29/#31 Vespa** — hoy sólo 7Tres7 la alimenta; scope-ar al volverse multi-tenant (ojo el join a `orders`).
  - **#23 `lucy_addresses`** — legacy 7Tres7; scope cuando otro tenant la puebla.
  - **#38/#45 unicidad de teléfono** y **#46 soporte pre-login** — decisiones de diseño (teléfono único
    global vs por tenant; tenant pre-login por JWT en etapa 2).

**Patrón de referencia ya correcto:** `_renderCadetesTab` (#33) y `_initPerfilTab` (#37) resuelven el
`business_id` del encargado y filtran con `.eq('business_id', …)`. Ese es el molde a replicar en los P0/P1.

---

## 4. Casos especiales — tablas compartidas del ecosistema

- **`geocode_cache`** (#4, #15, #17): cache global address→coords, keyed por `address_key`. **Compartida a
  propósito** entre todo el ecosistema 7Tres7 — geocodear una dirección no revela nada de un tenant, y
  compartir el cache es la intención. **No filtrar por tenant.** (Tiene columna `business_id` por migración,
  pero su uso como lookup de coordenadas es tenant-neutral.)
- **`lucy_addresses`** (#23): tabla legacy específica de 7Tres7 (mapa de clientes Lucy, ~924 filas). Hoy
  ningún otro tenant la puebla, así que no leakea *todavía*. Marcada **DUDOSA**: si Grupo Pico u otro tenant
  empieza a escribir ahí, se vuelve LEAK → prever `.eq('business_id', …)` antes de ese momento.
- **`gps_debug` / `delivery_locations` / `delivery_events` / `device_checks`** (#9, #10, #11, #34, #35):
  no son "compartidas a propósito" — tienen (o pueden tener) `business_id`. Hoy se consumen mapeadas contra
  una lista de cadetes; el riesgo real es el `limit` agotado por el otro tenant. Scope-arlas es lo correcto.

---

## 5. Encuadre en F0

Esta auditoría es la **contracara de LECTURA** de la **Etapa A de F0**, que scopeó las **ESCRITURAS**
(triggers que estampan `business_id` en `orders`, zonas por tenant, print por tenant). Aquellas garantizan
que lo que se **escribe** queda atribuido al tenant correcto; ésta ataca que lo que se **lee** no se
desparrame entre tenants. Es una **pieza formal nueva del plan F0** (sugerido: "Etapa A-bis / Lecturas
scopeadas") — el incidente 15-jul demostró que estampar bien en escritura no alcanza si el panel lee sin
filtro. Recomendado cerrar los P0/P1 y dejar los P2 como decisiones explícitas registradas.

---

## 6. REMEDIACIÓN — CERRADA 15-jul-2026 (20/20 LEAKs + cron)

| Lote | Qué | Deploy | Estado |
|---|---|---|---|
| App cadete — `loadZones` (#39, PLATA) | `.eq('business_id', _sessionBusinessId())` | v121 | ✅ |
| App cadete — `loadCadetes`/`loadAllCadetes`×2/`updateFleetMarkers` (#40,42,43,44) | idem | v122 | ✅ |
| **Cron `auto-close-shifts`** (server-side, el que ESCRIBE plata) | `business_id` en selects + guarda defensiva + **estampa `business_id` en el settlement** | edge (CLI) | ✅ (smoke GP: cierre GP estampado GP, ningún order/staff ajeno) |
| Panel `encargado.js` — 18 lecturas (#1,2,3,6,7,8,12,13,14,16,18,19,20,21,22 + dudosas baratas #9,11,34) | `.eq('business_id', _bizId)` | v123 | ✅ (smoke doble: panel solo 7Tres7 + Replay intacto) |

**Total: los 20 LEAKs reales + el cron = CERRADOS.** Patrón único `.eq('business_id', …)`, molde `_renderCadetesTab`/`_initPerfilTab`.

### Pendientes (NO son leaks — registrados)
- **`gps_debug` (#10, #35):** la tabla **NO tiene columna `business_id`** → no se scopea desde el front (daría 400). No leakea a la vista (se consume mapeado contra listas de cadetes ya scopeadas); el único riesgo es data-starvation del `limit`. **Fix futuro: migración que le sume `business_id` + recién ahí scopear.**
- **Dudosas de CRITERIO (decisión de Nico, registradas):** `or(assigned_to.eq.<nombre>)` (colisión por cadete homónimo entre tenants), Vespa (`_loadVespaData`/`_updateVespaBadge`, ojo el join a `orders`), unicidad de teléfono (global vs por tenant), login/soporte pre-login (se resuelven con JWT de memberships en C1).
- **Casos especiales:** `geocode_cache` (compartida a propósito, NO se toca) · `lucy_addresses` (legacy 7Tres7, scopear si otro tenant la puebla).

**→ Paso 2 del GATE DEL PILOTO: ✅. Grupo Pico puede recibir datos reales.**

---

## 7. BARRIDO SINGLE-ROW DEL ECOSISTEMA (16-jul) — clase CERRADA formalmente

**Incidente 15-16-jul:** la sola EXISTENCIA de la fila `business_config` de Grupo Pico rompió toda query
que asumía **1 sola fila** (`.single()` erra con 2 filas; `.select().limit(1)`/`[0]` sin `business_id`
agarra la equivocada). La auditoría §1-6 cubrió solo 737-CADETE y solo lecturas de listas — **MISS: los
otros 3 repos + los edges + el print-server + la clase single-row.** Barrido completo (los 4 repos + todas
las funciones + print-server):

| Ubicación | Query single-row | Veredicto | Fix |
|---|---|---|---|
| **Online** (`7tres7-app`) | `business_config.select('*').single()` → `deliveryFee` default $3000 | LEAK 💰 | ✅ `.eq('slug','7tres7')` (`ff2815a`) |
| **Caja** | `business_config.limit(1)` (fee) + `.limit(1)` (_bid) + `delivery_zones` sin biz | LEAK 💰 | ✅ scoped (`1dc5b48`) |
| **Admin** | `business_config .single()/.limit(1)` ×8 (config/horarios/updates) | LEAK (config rota) | ✅ scoped (`8bf3222`) |
| **Mozo** | `business_config.select('id').limit(1)` | LEAK (tenant) | ✅ scoped (`906db1f`) |
| **Panel + app cadete** (737-CADETE) | 20 lecturas de listas + `loadZones` | LEAK | ✅ v121-123 |
| edge **cotizar-flete** | `.eq('id', businessId).limit(1)` | INOCUA (ya scoped, Etapa A) | — |
| edge **merchant-intake** | scoped por `api_key`→business_id | INOCUA | — |
| edge **auto-close-shifts** | staff/orders/settlement | LEAK 💰 (escribe) | ✅ scoped (batch F0) |
| edges **vespa-resolve/ask/learn** | `loadBusiness().limit(1)` | LEAK (contexto negocio) | ✅ `.eq('slug')` (`d448977`) |
| **print-server** `server.js` | `.limit(1).maybeSingle()` (header shadow) | LEAK cosmético | ✅ scoped (`8002895`, **deploy físico pendiente**) |
| edges MP / geocode / snap / routes / autodeliver / landing-lead | NO leen `business_config` single-row | INOCUA | — |

**Smoke de ecosistema (con GP existente):** query base scopeada → **1 fila = 7Tres7, delivery_fee $3.500**;
los 4 apps sirven el fix en prod; **Online en vivo resolvió `deliveryFee=3500`.** La clase queda cerrada,
no "hasta donde miramos".

**GATE CORREGIDO:** la condición peligrosa NO es "GP con datos reales" — es **la EXISTENCIA de la fila del
2º tenant**. Ver `feedback_segundo_tenant_rompe_single_row`.

*Fin del documento — remediación de listas 15-jul + barrido single-row del ecosistema 16-jul, ambos cerrados.*
