# Cierre de sesión — 2026-07-01 (Cadete OK)

> Regla: lo que REALMENTE pasó, honesto. Separado: aplicado/verificado · diseñado/no construido ·
> pendiente-en-el-aire. Si un doc pinta todo listo, nos traiciona. **A no confiarse.**

## ⏩ SI EMPEZÁS ACÁ, LEÉ ESTO PRIMERO (3 líneas)
1. **Estado:** auto-entregado en `notify_only` ON (loguea, NO marca) · roadmap SaaS escrito (6 fases) · PoC intake validado en UX (maqueta, no productivo) · **Fase 0 multi-tenant SIN arrancar**.
2. **Primer paso concreto de la próxima:** NO es código — es que **Nico DECIDA el modelo de resolución de tenant** (ver §4, opciones con trade-offs abajo). Sin eso, F0 no arranca bien.
3. **Ojo:** hay cosas aplicadas que NO se verificaron end-to-end (el pin real post-fix, el día 7 de telemetría). Ver §3 antes de asumir que algo está "listo".

---

## 1. LO APLICADO Y VERIFICADO (está en producción, Supabase `yfdustfjfmifvgybwinr`)

- **Fix del front pin** (`_savePinCorrection` en `encargado.js` — captura el error del edge, toast honesto diferenciado, log a `gps_debug`, no revierte) — **commit `eb0fe34`** (build v97).
  - VERIFICADO: el **mecanismo** del edge (mode `set_manual`) persiste `manual_pin` — probado con dirección descartable (throwaway) + limpieza.
  - 🔴 **NO verificado end-to-end desde la UI:** falta que en el **próximo pin real que mueva Nico**, `geocode_cache` quede en `source='manual_pin'`. **Nunca se confirmó con un drag real post-fix.** Hasta que pase, "está arreglado" es hipótesis fuerte, no hecho.
- **Backfill de #3485/#3483 en cache** — **SÍ se hizo.** Verificado HOY al cierre: `geocode_cache` tiene **2 filas `manual_pin`** (`calle 6 455 (bis)` y `calle 26 335 (bis)`), coords corregidas. Persisten (el guard del edge no las pisa).
- **Migración 79 — Vespa `address_format`** (captura del par texto viejo→nuevo + `context.origin` human/auto) — **commit `86bb3e5`**, aplicada. Smoke 7 casos con rollback OK.
- **Migración 80 — `coords_effect` 3 estados** (repositioned/invalidated/unchanged en address_format) — **commit `e730c69`**, aplicada. Smoke 3 casos con rollback OK.
  - ⚠️ Honesto: la 79/80 está viva pero **0 filas `address_format` reales** al cierre — nadie editó texto de dirección vía el cliente-con-header desde el deploy. La feature captura bien en smoke; **falta la primera captura real en producción** para verla end-to-end.
- **`notify_only` del auto-entregado SIGUE ON** — verificado al cierre: `business_config.autodeliver` = `enabled:true, notify_only:true`. **El auto-entregado NO marca entregas, solo loguea** `would_deliver`/`dudoso`/`aviso`.

## 2. LO DISEÑADO PERO NO CONSTRUIDO (roadmap, CERO código en prod)

- **Mapa de producto 6 fases** — `docs/PRODUCTO-ROADMAP.md` (commits `58038c2` / `21a1b3a`). Es el norte.
- **Diseño `business_wa_identities` (BSUID-ready)** — `docs/FASE2-MODELO-ASOCIACION.md`. **Papel, NO aplicado.** Ninguna tabla nueva existe.
- **Intake app-first completo (Fase 3, diseño-objetivo)** — 6 puntos: formulario 2 entradas (app + WhatsApp bot→link, misma pieza; la WA API la monta la plataforma 1 vez, número central) · cobro 3 estados · asignación = el negocio elige cadete (`cadete_business_terms`) · tandas (reusa ruteo multi-pedido) · borradores pendientes con confirmación · panel de lista del negocio. **Diseño, nada construido.**
- **PoC `poc-intake.html`** (URL: `737-cadete.vercel.app/poc-intake`) — **VALIDADO por Nico en UX**, pero es **STANDALONE: NO toca DB/app/canal, NO crea pedidos.** Es una **maqueta que funciona**, no una feature. Commits `58038c2`→`7b49424`.
- **QR-OAuth Mercado Pago** — feature de Fase 3+ (negocio conecta SU cuenta MP, cobra a su nombre, cliente→negocio directo, sin split). Anotado, NO construido. **Marketplace/split/comisión = FUERA de scope** (idea futura, explícita).

## 3. PENDIENTES DE VERIFICAR / EN EL AIRE (lo más importante — a no confiarse)

- 🔴 **Pin real post-fix:** ¿el cache queda `manual_pin` de verdad desde la UI cuando Nico mueve un pin? **Nunca se confirmó con un pin real.** Es la validación end-to-end que falta del fix `eb0fe34`.
- 🔴 **Día 7 de telemetría del auto-entregado (~1-jul):** **NO se leyó esta sesión.** Falta correr Q2 (outliers/misfires) + Q5 (falsos negativos por buffering) de `docs/AUTODELIVER-TELEMETRIA.sql` contra el criterio de graduación (1 semana + 0 outliers graves). La tabla `autodeliver_telemetry_daily` (cron nightly) tiene un guard de fecha que la vuelve inerte tras **2026-07-01 07:00 UTC** → leerla YA con Q7 antes de que deje de escribir. **Pendiente, ventana cerrándose.**
- ✅ **CERRADO (confirmado por Nico 2026-07-02):** TCL deslogueado, **Manuel logueado fijo en el J7**. La cuenta "suplente" (`86c56c1a`) calló el 30-jun 23:08 UTC porque quedó sin uso. Regla "una cuenta por equipo" cumplida en hardware. Consistente con la DB: últimos puntos mismo-segundo-distancia-imposible en la cuenta de Manuel = 1-jul 14:31 UTC, cero desde entonces; J7 (SM-G610M) posteando sano con motor Transistorsoft (first_fix ~11m, POSTs 201).
- 🟠 **Migración de limpieza (mig 87, escrita y RE-VALIDADA 2-jul noche, NO aplicada):** los conteos cambiaron — origin NULL **850** (era ~838; 288→human, 562→auto) · ruido zones coords→null **96/859** (era 90/844; +6 del 1-jul, misma mecánica). Ortogonal a backfill 83 y estampado 84; interacción con shadow 85 mitigada (setea claim en la sesión → cero hits). Con backup table + rollback documentado en `database/87_vespa_limpieza_origin_y_ruido_zones.sql`. **Aplicación: ventana 3-jul 09-11 ART con dale de Nico.**
- 🟠 **Segment-eval (palanca #2 de cobertura auto-entregado):** speceado, **shadow pendiente** (corte de rutas multi-pedido <100m, 0 falsos positivos antes de aplicar). No arrancado.
- 🟠 **Licencia Transistorsoft ($399):** ✅ **applicationId DECIDIDO (Nico, 3-jul): `com.cadeteok.app`** (dominio cadeteok.com ya suyo, 3 años). El rename se ejecuta en la **próxima redistribución natural del APK** (no urgente, coordinado con aviso a los cadetes: reinstalar + re-login + re-permisos). **El gate queda: la licencia se compra post-rename, cuando Nico decida — sin fecha.** Detalle en `PRODUCTO-ROADMAP.md` §F1. (Nota previa que baja urgencia: en Bs As usan el celu en soporte con pantalla abierta → OEM-kill pega menos.)

## 4. CÓMO ARRANCAMOS LA PRÓXIMA — Fase 0 (multi-tenant), bloquea todo lo vendible

**El primer paso NO es código: es una DECISIÓN de arquitectura de Nico — el modelo de resolución de tenant** ("¿cómo sabe el sistema de qué negocio es esta sesión?"). Opciones con trade-offs:

| Opción | Cómo | Pros | Contras / riesgo real |
|---|---|---|---|
| **A. Claim `business_id` por sesión (single DB, row-level)** | La identidad autenticada trae `business_id`; RLS filtra por ese claim. Reusa `staff.business_id` (ya existe) y el patrón header `x-...-id` ya probado (REGLA 2/3). | Cambio mínimo, un solo dominio, sirve a apps **y** al bot (bot resuelve business_id y usa el mismo key). Escala, marketplace posible. | **Crux de seguridad:** un header/claim client-asserted NO es frontera si el login no está autenticado. Caja usa Supabase Auth; **Cadete/Online son phone-login SIN auth real** → el claim sería asertado por el cliente = aislamiento débil. **Requiere subir la auth.** |
| **B. Subdominio por comercio** | `merchant.cadeteok.app`, tenant desde el hostname. | Separación limpia, branding white-label, config por tenant. | El subdominio es routing/branding, **no** frontera de seguridad por sí solo — igual necesitás RLS debajo. Provisioning DNS/cert (wildcard ayuda). Más infra. |
| **C. Proyecto Supabase por tenant** | Una DB por comercio. | Aislamiento absoluto, sin riesgo RLS. | **No escala:** migraciones ×N, costo ×N, y **mata la visión cadete-céntrica** (un cadete sirviendo a varios negocios necesita a todos en UNA db). No recomendado. |
| **D. JWT autenticado + memberships (el "SaaS estándar")** | Supabase Auth emite JWT con `business_id` (o membership); RLS usa `auth.jwt()`. Para el cadete que sirve a N negocios, el claim resuelve a un **set** vía `cadete_business_terms`. | Aislamiento real, escala, un solo DB, patrón estándar. | **Lift grande:** migrar Cadete/Online de phone-login a auth real. Es la versión "bien hecha" de A. |

**Recomendación para teed-up (no decidida):** apuntar a **single-DB row-level (A→D)**, con el **crux honesto = subir la autenticación** (phone-login → identidad autenticada), porque sin eso el aislamiento RLS es teatro. `cadete_business_terms` YA es la tabla de membership que D necesita.

**Después de esa decisión, los pasos concretos de Fase 0:**
1. `business_id` en las tablas que faltan: `delivery_settlements`, `delivery_locations`, `vespa_corrections`, `print_jobs`, `dining_tables` + **backfill**.
2. Reemplazar el **puente singleton** (`fn_singleton_business_id`) por **estampado real** del merchant en el INSERT de Caja/Online/Mozo.
3. **RLS de aislamiento por `business_id`** (hoy 0 políticas) — atado al claim del modelo elegido.
4. **Apps merchant-aware** (hoy hardcodeadas a 7Tres7: LOCAL_LAT/LNG, un `business_config`, anon key).

**Las 5 decisiones de arquitectura del roadmap que siguen PENDIENTES:**
1. Resolución de tenant (F0) — **la que desbloquea el arranque.**
2. APK multi-tenant vs white-label (F1) — impacta licencia Transistorsoft.
3. Proveedor de canal WhatsApp + número central + costo de conversaciones (F3).
4. Camino de impresión (F5) — térmica directa vs posnet MP.
5. Verificación del alta bidireccional (F2).

---
*Sesión: pin fix + Vespa vía 2 (mig 79/80) + auditoría escalabilidad + roadmap producto + PoC intake. Todo commiteado y pusheado a `NicoHernaez/737-CADETE` main. Nada roto, nada a medias — pero varias cosas sin verificar end-to-end (§3).*

---

# ADDENDUM 2026-07-02 — FASE 0 ETAPA 1 EJECUTADA

## Decisión + tandas (todas aplicadas y verificadas en Supabase)

- **Decisión de tenant (Nico): A→D POR ETAPAS** con gate explícito entre etapas. Registrada en `docs/PRODUCTO-ROADMAP.md` §Fase 0 (commit `699bff3`). Etapas: (1) business_id + backfill + RLS SHADOW · (2) doble-login Cadete/Online · (3) RLS enforcing.
- **TANDA 1 ✅** — migs **81** (business_id en settlements/dining_tables/**dining_sections/printers**), **82** (delivery_locations/print_jobs) y **83** (backfill → `d162fbc2` + los 557 NULL de `vespa_corrections.merchant_id`). Verificado: **0 NULLs** en las 7 tablas.
- **TANDA 2 ✅** — mig **84** estampado fail-soft: settlements/locations derivan de `staff.business_id` del driver · print_jobs de `orders.business_id` · layout (tables/sections/printers) singleton+WARNING · vespa de la entidad con fallback singleton. **8 smokes OK** (DO-block + rollback = cero residuo, sin side effects en print-server/Vespa/panel), camino degradado probado sin bloqueo. Trigger verificado EN VIVO: 13 puntos GPS nuevos entraron ya estampados.
- **TANDA 3 ✅** — mig **85 v2** RLS shadow con señales separadas por volumen: `sin_claim` → UPSERT contador en `rls_shadow_daily_counts` (sin fila cruda) · `mismatch` → forense completo en `rls_shadow_violations`. Smoke doble ruta OK. `v_rls_shadow_daily` une ambas y **ya mide tráfico real** (GPS de Manuel + sync staff, `(sin header x-app)`/`sin_claim` — exactamente lo esperado en etapa 1). Cleanup 30d en pg_cron (`rls-shadow-cleanup`).

## Cron mediodía (diagnóstico 2-jul + acción pendiente)

- El job viejo (jobid 1, 12:00 ART) corrió 5→10-may y **nunca creó un cierre**: su ventana `[06:00→12:00 ART]` terminaba ANTES del almuerzo. Borrado ~10-11 may (sin registro de quién). Los 11 cierres mediodía existentes son todos manuales (Manuel/Nico, ~14:45 ART).
- ~~Impacto 35 días: 37 entregas diurnas sin cierre = $998.100 ($572.000 efectivo — todo Manuel, 19 días). Detalle día por día entregado a Nico 2-jul.~~ **✅ CERRADO (Nico, 2-jul noche): la conciliación del efectivo con Manuel quedó RESUELTA en el mundo real. Sin backfill de settlements históricos — sale de pendientes.**
- **Dry-run real programado: RUTINA CLOUD** `trig_01UvADB6dnWdkWPAG6PfiKX4`, dispara **3-jul 18:33 UTC (15:33 ART)** independiente de la sesión local (la tarea local `49a7a494` se canceló — era session-only). La rutina: curl dry-run a la edge + esperado vía PostgREST anon + **commitea `docs/DRYRUN-MEDIODIA-2026-07-03.md`** (esperado vs real, veredicto, diff). **La rutina NO ejecuta el cron.schedule**: lo aplica la próxima sesión local al leer el reporte — `cron.schedule('auto-close-mediodia','30 18 * * *')` queda **PRE-AUTORIZADO por Nico si el dry-run da limpio, sin otro dale**. Caso "día sin entregas diurnas" = coincide pero validación débil → re-correr otro día.
- **✅ Dry-run ejecutado 3-jul 18:33 UTC (rutina cloud) — VEREDICTO: COINCIDE.** 1 pedido en la ventana (Manuel, $23.500 cash, entregado 12:47 ART — 47 min después del corte viejo de las 12:00, confirmando que el fix captura lo que el diseño borrado perdía). Los 12 campos comparados (ventana, cadete, montos, `order_ids`, `skipped`) coinciden 100% entre el cálculo independiente vía PostgREST y la respuesta real de la edge. Muestra chica (1 pedido, 1 cadete, sin zona, sin idempotencia real probada) — ver detalle y caveat completo en `docs/DRYRUN-MEDIODIA-2026-07-03.md`. `cron.schedule` queda pre-autorizado para la próxima sesión local.

## Pendientes que siguen abiertos

- ✅ **PIN CERRADO 3-jul ~12:20 ART** — fix CORS deployado (geocode v11 / routes-eta v7 / snap-to-road v7 / vespa-resolve v4, commit `f85bba6`) + **recupero**: las 4 direcciones de anoche empujadas al cache vía set_manual con sus coords finales → `geocode_cache` con **6 filas `manual_pin`** (4 nuevas + 2 backfill) · **protección verificada** (force_refresh geocodea en la respuesta pero NO pisa el cache; lookup posterior devuelve el pin) · **validación browser-real** desde `737-cadete.vercel.app` con los 3 headers custom: geocode 200 manual_pin cached (¡variante de escritura colapsada por la capa GP a la misma clave!) · set_manual 200 ok (la llamada que falló 6/6 anoche) · routes-eta 200 google · snap-to-road 200 google (breadcrumb snapea por 1ª vez desde mayo) · vespa-resolve 400 legible sin gastar Claude. Cadena pin 4/4: RPC ✅ (anoche) + Vespa/merchant_id ✅ (anoche) + cache manual_pin ✅ + camino browser ✅. El toast "✅ Destino corregido" es determinístico sobre `ok:true` del edge → queda confirmado de facto con el próximo drag real de Nico. Historial de la validación parcial de anoche debajo. ↓
  - (histórico 3-jul mañana) **VALIDACIÓN CORRIDA 3-jul (pines reales de Nico, noche 2/3-jul): PARCIAL.** Nico movió pines en 4 pedidos (#3574, #3586 ×2, #3587 ×2, #3591 = 6 drags). Resultado por pata de la cadena:
  - ✅ RPC `correct_delivery_pin`: 6/6 — coords (y zona en #3586) corregidas en `orders`. El pin de #3586 rindió al instante: entrega confirmada 6 min después con `would_deliver` a **6,8 m** del pin nuevo.
  - ✅ Vespa: 6/6 filas `skill_type='geocode'` en `vespa_corrections`, `origin=human`, `manual_pin=true`, `corrected_by`=Nico y **`merchant_id` estampado (mig 84 validada en vivo)**.
  - ✅ Toast honesto + log: 6/6 eventos `pin_set_manual_failed` en `gps_debug` — el fix `eb0fe34` hizo exactamente lo diseñado: mostró el fallo en vez de mentir ✅.
  - ❌ **Cache reuse: 0/6.** El edge `geocode` con `set_manual` falló las 6 veces con "Failed to send a request to the Edge Function". `geocode_cache` sigue con solo las 2 filas backfill del 29-jun; **jamás hubo un `manual_pin` exitoso desde la UI** (esto explica también el bug "silencioso" del 28-jun).
  - **CAUSA RAÍZ (confirmada por código, NO tocada — read-only pre-ventana):** CORS. `dbEncargado` manda headers custom (`x-encargado-id` desde mayo + `x-app`/`x-business-id` desde v99) y el edge `geocode` solo permite `authorization, x-client-info, apikey, content-type` en `Access-Control-Allow-Headers` → el preflight del browser rechaza → el fetch nunca sale. **Fix de 1 línea** (sumar los 3 headers custom al allow-list del edge y redeployar). ⚠️ Revisar lo mismo en `routes-eta`/`snap-to-road` (mismo allow-list fijo) para cualquier invoke desde clientes con headers custom. Aplicar POST-ventana 3-jul con dale.
- ✅ J7/cuenta única: CERRADO 2-jul (ver §3 arriba).
- Telemetría auto-entregado día 7: leída 2-jul. Criterio literal ("0 outliers graves Q2") no se cumplía — PERO la auditoría de los 3 casos probó que **la métrica v1 de exit_dist estaba ROTA** (sampleaba la posición al momento del sweep, no al exit): #3403 entregado a 6m del pin (track), #3387 gap de GPS, #3485 pin ya corregido. **Cero misfires genuinos del motor.** → **Mig 86 (2-jul): métrica Q2 v2** (exit_dist = primer fix post-exit_at, cap 10 min, NULL honesto; v1 conservada como `exit_dist_event_m_v1`; Q2/Q3/Q5 filtradas a la ventana limpia). **🎯 GATE: semana de telemetría limpia 3-jul → 10-jul** (v2 + J7 + headers); cron re-armado hasta 10-jul 07:00 UTC; **lectura el 10-jul re-abre la graduación del notify_only**. Hasta entonces notify_only ON.

## PRÓXIMO PASO ETAPA 1 — header `x-app` + claim en frontends (DISEÑO, cero código aún)

Objetivo: que `v_rls_shadow_daily` pase de `(sin header x-app)`/`sin_claim` a apps identificadas con claim sano. **Gate a etapa 2 = contadores `sin_claim` en cero (o explicados) durante 1 semana.**

1. **Qué agrega cada cliente** al `createClient` (2 headers, cambio de ~3 líneas por app):
   ```js
   global: { headers: { 'x-app': '<nombre>', 'x-business-id': BUSINESS_ID } }
   ```
   En etapa 1 `BUSINESS_ID` es constante (`d162fbc2…`, único tenant). En etapa 2 sale del login (JWT claim y el header muere).
2. **Inventario de puntos de cambio** (del mapa de escritores auditado 2-jul):
   - Caja `index.html`: cliente `db` global + `dbAdmin` (`x-app: caja`).
   - Online (`7tres7-app`): cliente global (`x-app: online`).
   - Mozo `index.html`: cliente global (`x-app: mozo`).
   - Admin `index.html`: cliente global (`x-app: admin`).
   - Cadete `index.html` + `geofence.js` (recibe db) (`x-app: cadete`) · `encargado.js` `db`+`dbEncargado` (`x-app: encargado`).
   - print-server `server.js` + print-app `supabase-listener.js` (`x-app: print-server`) — deploy físico pendrive, va con la próxima versión del print-server.
   - Edge functions que escriben (`ingest-location`, `auto-close-shifts`, `vespa-ask`): setean los headers en su `createClient` service-role (`x-app: edge:<nombre>`).
3. **Orden sugerido:** Cadete+encargado primero (repo más ágil, mata el grueso del volumen `delivery_locations`) → Caja/Mozo/Admin → Online → print-server (pendrive) → edges.
4. **Regla:** el header es **observabilidad**, no seguridad (client-asserted). La frontera real llega con el JWT de etapa 2/3. No confundir las dos cosas.

## ⚠️ VENTANA 3-JUL: LA CADENA NO CORRIÓ (verificado 11:10 ART)

La sesión del 2-jul con las tareas agendadas murió; 0 de 3 piezas ejecutadas a las 11:10.
Se re-ejecutó TODO el 3-jul por la tarde, partido por riesgo, con dales de Nico (abajo).

---

# ADDENDUM 2026-07-03 TARDE — RUNBOOK EJECUTADO COMPLETO

- ✅ **MIG 87 aplicada ~12:45 ART** — gate re-corrido VERDE (delete set 97, solo zones, 0
  coords_effect, 4 address_format intactas, origin NULL 850 exacto). Verificación: sin_origin 0 ·
  backup 97 · total 894→797 · shadow 0 hits. Backup `_mig87_zones_noise_backup` vivo para rollback.
- ✅ **Fix CORS 4 edges deployado ~12:20 ART** (geocode v11 / routes-eta v7 / snap-to-road v7 /
  vespa-resolve v4, commit `f85bba6`) → **PIN CERRADO** (cadena 4/4: RPC+Vespa/merchant_id de los
  6 drags reales de la noche 2/3-jul + recupero de las 4 direcciones al cache = 6 filas
  `manual_pin` + protección force_refresh verificada + validación browser-real 5/5 desde el
  origen de la app). Restaurados de paso: geocoding L2 del cadete (caía a Nominatim desde v99),
  Ordenar viajes, breadcrumb del panel (roto desde mayo), botón Resolver ahora de Vespa (nunca
  había podido pasar un preflight). REGLA 4 nueva en CLAUDE.md.
- ✅ **DRY-RUN mediodía: COINCIDE 14/14** (`docs/DRYRUN-MEDIODIA-2026-07-03.md`) → **cron
  `auto-close-mediodia` APLICADO** (jobid 10, `30 18 * * *` UTC = 15:30 ART). Primer disparo
  real: 4-jul (hoy las 15:30 ya habían pasado al crearlo — el cierre de hoy va manual). Caveat
  del reporte: muestra chica (1 pedido cash sin zona) — mirar los primeros cierres reales con
  zonas/pagos mixtos antes de confiar ciegamente.
- ✅ **INGEST-LOCATION v3** (merge `2b56548` + deploy): claim `x-app`/`x-business-id` +
  `business_id` explícito por fila, agrupado por tenant, fail-open intacto. Smoke: 400 ✅ · 403
  driver inexistente ✅ · accept con estampado ✅ (2 puntos de prueba borrados). **Tráfico real
  verificado:** Manuel posteando por v3, filas estampadas, contador `sin_claim` de
  delivery_locations **PLANCHADO** (1886, cero incrementos con puntos fluyendo). Hallazgo
  colateral: la cuenta "suplente" sigue `is_active=true` en staff (calló por desuso, nunca se
  desactivó) — decidir si desactivarla.
- ✅ **CAJA mergeada y deployada** (`2472e40` en 7Tres7-Caja): fetch wrapper `x-app` + claim
  post-login (staff.business_id → fallback business_config, sin hardcode). Canario estático OK
  (prod sirve el código nuevo). **Validación viva = servicio de esta noche post-F5 de Nico en
  las PCs** (los contadores sin_claim de orders/print_jobs/customers deben plancharse).
- 🔴 **HALLAZGO (verificación crítica del centro, editor v2): la ZONA 1 de prod tiene el centro
  corrido ~117 m al oeste** (`-35.660574, -63.755207` vs local `-35.6606454, -63.7539181`).
  Zonas 0/2/3/4, Caja y el editor usan el centro correcto; el RPC `match_zone_by_coords` usa el
  centro de cada fila → la franja límite Z1/Z2 se zonifica mal hacia ambos lados desde que esa
  zona existe. **Fix = UPDATE de 1 fila, GATED a dale de Nico** (mueve la zonificación del borde
  → toca plata). El save del editor v2 preserva centros existentes (no pisa en silencio).
- **Editor v2:** Voyager + fill 0.02 confirmados en branch (`bb44b1c`); el centro del editor es
  la constante correcta. Branch `f0/editor-zonas-v2` esperando decisión de merge de Nico.

---

# ADDENDUM 2026-07-03 NOCHE — LOS 3 DALES EJECUTADOS

1. ✅ **EDITOR V2 EN PRODUCCIÓN (v100)** — Nico probó el drag con dedo y dio dale. Antes del push
   se completó el reporte "no puedo modificar": la edición era vía `prompt()` (bloqueado en
   PWA/celular) → **inputs numéricos inline por anillo** (radio y precio): tipear previsualiza en
   vivo sin perder foco, Enter/blur commitea con redondeo 50 m + clamp anti-cruce (borde rojo +
   tooltip con los límites) + manual automático. Hint de modos en la UI ("en Fórmula mandan los 4
   campos; en Manual editás cada anillo"). Los campos de fórmula apagados en Manual = diseño, no
   bug. Caso de uso validado punta a punta en harness: Zona 2 → 1400 m/$3.800 tipeando (con el
   anti-cruce frenando primero contra Zona 1 en 1500 → se achica Z1 y entra). Merge `fa98e82`,
   **bump sw v99→v100 + build-id `2026-07-03-v100`**, canario: build live, editor Zonas VIEJO
   intacto conviviendo con el sub-modo nuevo. Nico: hard refresh en el panel.
2. ✅ **CENTRO ZONA 1 NORMALIZADO** — UPDATE 1 fila: center `[-35.660574, -63.755207]` (corrido
   ~117 m oeste) → `[-35.6606454, -63.7539181]` (local). **Sin análisis retroactivo — decisión
   explícita de Nico: corrige hacia adelante, el pasado no se toca.** Verificación post-fix con
   `match_zone_by_coords` en la franja: este 1400 m→Z1 · este 1600 m→Z2 · oeste 1400 m→Z1 ·
   oeste 1600 m→Z2. Coherente ambos lados. Rollback: el valor viejo quedó en el SQL del UPDATE.
3. ✅ **CUENTA SUPLENTE DESACTIVADA** (`86c56c1a`, tel 2302649797) — pre-check limpio: 0 pedidos
   activos, 0 entregas sin cierre (último cierre 27-jun); `is_active=false` + `driver_status=
   offline` (flag fantasma apagado de paso). **Se reactiva a mano si hace falta para pruebas:**
   `UPDATE staff SET is_active=true WHERE id='86c56c1a-c6e6-4dd2-95a5-5af77ef3a807';`

**Pendiente de la noche:** lectura de contadores `sin_claim` de Caja (orders/print_jobs/customers)
con el tráfico real del servicio post-F5 — deben quedar planchados. Timer armado.

---

# ADDENDUM 2026-07-03 (cont.) — 🏆 PRIMERA DETECCIÓN REAL DEL SHADOW SYSTEM + MIG 88

**Hito de la etapa 1 multi-tenant: el canario cazó su primer gap real.** Los 8 mismatches de
`rls_shadow_violations` (noche 2/3-jul, cascada de los pines de Nico vía el trigger de stats del
cliente) llevaron a la auditoría: **los 2.927 `customers` tenían `business_id` NULL** — la columna
existía pero quedó FUERA del scope del backfill 83 (cubrió las otras 7 tablas) y del estampado 84.
**Ninguna auditoría manual lo había visto — lo detectó el shadow en su primera semana midiendo.**
Es exactamente el caso de uso por el que se construyó (filosofía notify_only aplicada a RLS).

**MIG 88 aplicada (dale de Nico, 3-jul noche):** (a) backfill idempotente 2.927 → `d162fbc2` con
`session_replication_role='replica'` (sin tormenta de `customer_events`/retención/updated_at —
patrón que el propio CONTEXT-PACK reservaba para backfills de customers) · (b) estampado fail-soft
`trg_stamp_business_id` BEFORE INSERT (1º claim de la request — jwt/header, misma extracción que el
shadow —, 2º singleton+WARNING; el shadow es AFTER → siempre ve la fila estampada) · (c) verificado:
**0 NULLs / 2.927**, trigger instalado, smokes con y sin claim OK (single-tenant: ambos caminos
convergen — la distinción se vuelve observable recién con el 2º merchant) y **simulación del
canario: el customer que flageó anoche, actualizado con claim → 0 violaciones nuevas.** Sin la (b),
los NULL se re-acumulaban con cada cliente nuevo y el backfill era maquillaje — verificado ANTES de
aplicar que nada más estampaba customers.

Verificación post-ventana (3-jul 11:10 ART): **0 de 3 piezas ejecutadas** — ingest-location sigue en
v2 del 20-jun sin headers · Caja `main` sigue en `25fe6ee` (branch `f0/headers-caja` sin mergear) ·
mig 87 sin aplicar (origin NULL = 850, sin tabla backup). Las tareas locales `4a18af3d`/`9ce0ae6f`
eran session-only de la sesión del 2-jul → esa sesión murió. La rutina cloud del dry-run 15:33
(`trig_01UvADB6dnWdkWPAG6PfiKX4`) es independiente y debería disparar igual. **El runbook de abajo
queda vigente para re-ejecutar a mano con dale de Nico en una nueva ventana.** Nota: con el fix CORS
de los 4 edges YA deployado (3-jul mediodía), el merge de Caja perdió su mina latente (sus llamadas
a geocode/routes-eta con headers ya no romperían).

**RE-EJECUCIÓN PARTIDA POR RIESGO (decisión Nico 3-jul mediodía):**
- ✅ **MIG 87 APLICADA 3-jul ~12:45 ART** (pieza sin riesgo de servicio — no toca GPS/Caja). Gate
  re-corrido VERDE con drift esperado: delete set **97** (era 96, +1 del 2/3-jul misma mecánica),
  solo `zones`, 0 `coords_effect`, 4 `address_format` intactas, origin NULL 850 exacto (288/562).
  Verificación: sin_origin 0 · backup `_mig87_zones_noise_backup` 97 · restante 0 · total 894→797 ·
  marker backfill en 756 (94 backfilleadas cayeron en el delete: 756+94=850 ✓) · **shadow 0 hits**
  (paso 0 del claim funcionó). Rollback documentado en la mig.
- ⏳ **SÁBADO 4-JUL 09-11 ART (en vivo):** las dos piezas de riesgo — (1) ingest-location:
  merge `f0/ingest-location-headers` + deploy + smoke + verificación con tráfico real de Manuel →
  (2) merge Caja `f0/headers-caja` + canario + F5 de Nico en las PCs. Freno entre piezas.

## VENTANA 3-JUL 09:00-11:00 ART — cadena con dales dados (2-jul noche)

Orden estricto, una pieza a la vez, si algo da raro se frena la cadena:
1. **09:37 — ingest-location**: merge `f0/ingest-location-headers` + deploy edge (verify_jwt=false) + smoke + rollback pre-autorizado ante 4xx.
2. **Merge Caja** `f0/headers-caja` → main (dale dado; NO de noche — Caja es la registradora viva). Verificación completa de contadores recién con tráfico del mediodía.
3. **Mig 87** con GATE BLOQUEANTE re-corrido en la ventana: desglose del delete set (referencia 2-jul noche: 96 filas, todas zones, cero coords_effect, las 3 address_format del 1-jul intactas — VERDE). Si el gate no da verde → ajustar WHERE, commit, diff al reporte.
- **15:33** rutina cloud: dry-run cierre mediodía → commitea reporte.
- **17:41 — REPORTE QUÍNTUPLE**: ingest-location + Caja + mig 87 + dry-run/cron (si COINCIDE → cron.schedule pre-autorizado) + shadow post-v99 vs línea base (69/69/1/5).
- Tareas locales `4a18af3d` (09:37) y `9ce0ae6f` (17:41), session-only — si la sesión muere, este bloque es el runbook para re-ejecutar a mano.

## Preview del gate (leído 2-jul mediodía) + detector aprobado

- **🟢 Primera noche J7 (turno 1/2-jul), Manuel, 11 entregas: cobertura 8/11 = 73%** (vs 2-8 events/día históricos), **0 misfires** (arr_dist 5-48m en todos los would_deliver), 3 dudosos = una sola tanda de afueras con gate `S2_hueco_gps` (llegó igual: arr 14-40m — falsos negativos conservadores, no errores). Bonus verificados en producción: el pin corregido ex-#3485 rindió (`would_deliver ok` 47,7m) y la dirección editada con address_format (`av san martín 175`) geocodeó y el motor la agarró. **Si la semana sostiene esto, el 10-jul la graduación se conversa con números a favor.**
- **Detector "pin sospechoso" APROBADO por Nico** (con umbral parametrizable en `business_config.pin_detector`, default 300m): spec completa en `docs/DETECTOR-PIN-SOSPECHOSO.md`. **NO se construye hasta que el quíntuple del 3-jul esté verde y auditado** — ahí Nico decide si arranca el mismo día.
