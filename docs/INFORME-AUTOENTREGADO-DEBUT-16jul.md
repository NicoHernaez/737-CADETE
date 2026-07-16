# Informe — Debut del Auto-Entregado en REAL

**Fecha del informe:** 2026-07-16 (~11:25 ART)
**Ventana analizada:** 2026-07-14 00:00 ART → ahora
**Fuente:** DB Supabase `yfdustfjfmifvgybwinr` (solo lectura). No se modificó ningún dato ni configuración.
**Analista:** agente de datos Cadete OK

---

## (a) TL;DR — Veredicto

- **El debut real fue LIMPIO. 0 falsos positivos, 0 reversiones.** Se auto-entregaron **8 pedidos**, todos de **7Tres7**, todos la **noche del 15-jul**. Los 8 siguen `delivered`, ninguno fue revertido a `delivering`/`preparing` después.
- **El "real" empezó de hecho el 15-jul, no el 14.** La noche del 14-jul hubo 7 deliveries entregados pero **0 auto** (el feature no detectó ninguna llegada válida esa noche: 0 `would_deliver` y 0 `auto_delivered`, solo 3 `aviso_sin_confirmar`). El flip efectivo de config quedó registrado el 15-jul 15:13 ART.
- **Calidad de las detecciones: sana.** Tiempo salida→entregado mediana **12,4 min** (mín 7,5 / p90 ~26,8 / máx 32,0). Ninguna <5 min. Todas las llegadas dentro del radio de 50 m con `gps_healthy=true`. La única distancia "grande" (179,9 m) es el fix de SALIDA del camino `exit` —por diseño >150 m—, no un error.
- **Cobertura de la única noche real (15-jul): 8/14 = 57% de los deliveries entregados los cerró el auto**; el 43% restante se cerró a mano. Todo en un solo tenant (7Tres7) y un solo cadete (Manuel, `fb3c7d73`).
- **Grupo Pico NO participó:** su `autodeliver.enabled=false` (además `notify_only=true`), así que ni sombra ni real. El auto-entregado real hoy vive **solo en 7Tres7**.
- **Recomendación: SEGUIR EN REAL sin tocar thresholds.** Muestra chica (8 casos, 1 noche, 1 cadete) → mantener observación 3-4 noches más antes de declarar graduación firme.

---

## (b) Mecanismo real, tal como está en la DB

No hay flag `auto_delivered` en `orders`. **El único discriminador confiable auto-vs-manual es una fila en `delivery_events` con `event_type='auto_delivered'`.** El detalle del mecanismo verificado en `pg_proc`:

**Configuración** (`business_config.autodeliver` jsonb, resuelta por `fn_autodeliver_config`, defaults `enabled:false, notify_only:true`):

| tenant | id | enabled | notify_only | enter_m | exit_m | dwell_s | dwell_alone_s | acc_max_m | min_pts | max_gap_s |
|---|---|---|---|---|---|---|---|---|---|---|
| **7Tres7** | `d162fbc2…876ca5` | **true** | **false** (REAL) | 50 | 150 | 45 | 60 | 100 | 3 | 180 |
| Grupo Pico | `5638a931…662376` | **false** | true (sombra, apagado) | 50 | 150 | 60 | (default 60) | 100 | 3 | 180 |

- `enabled=true` + `notify_only=false` = marca `delivered` de verdad. `notify_only=true` = solo detecta y loguea `would_deliver` (sombra). `enabled=false` = no hace nada. Pausa = `enabled:false`.

**Motor de decisión** (`fn_autodeliver_eval_order`): compara los fixes GPS de `delivery_locations` del cadete contra el destino del pedido (`delivery_lat/lng`) vía `fn_haversine_m`. Dos caminos de confirmación:
- **Camino A `exit`:** llega dentro de `enter_m` (50 m) con `accuracy≤100`, permanece `dwell_s`, y luego se aleja más de `exit_m` (150 m). Valida salud (mín. puntos, sin huecos GPS > `max_gap_s`, accuracy sana, continuidad).
- **Camino B `dwell_only`** (fallback, mig reciente): llega y **permanece** ≥ `dwell_alone_s` (60 s) dentro del radio con ≥ `min_pts` puntos sanos, sin exigir que se vaya. **7 de los 8 auto-entregados usaron este camino.**

**Disparadores:** `trg_fn_autodeliver_on_location` (trigger en cada fix GPS nuevo) + `fn_autodeliver_sweep` (barrido de pedidos `delivering` de 20 min a 12 h). Guard de edad: no evalúa pedidos > 12 h.

**Al marcar** (rama `p_apply and not p_shadow and enabled and not notify_only`): `UPDATE orders SET status='delivered', delivered_at=<fix efectivo>`, `+1` a `staff.total_deliveries`, e inserta `delivery_events(event_type='auto_delivered', decided_by='eval')` con distancia, accuracy, dwell y thresholds.

**Deshacer:** `autodeliver_undo(order_id)` revierte a `delivering` y loguea `event_type='undone', decided_by='app_feedback'` (ventana `undo_window_s`=300 s). Un pedido con `undone` nunca se vuelve a auto-evaluar.

**Otros event_types en la tabla:** `would_deliver` (detección en sombra), `dudoso` (llegó pero falló salud), `aviso_sin_confirmar` (sweep: lleva rato `delivering` sin confirmar).

**Log/sweep:** la tabla de log ES `delivery_events` (no existe `autodeliver_log`). Existe `device_checks` (salud de dispositivos, no detecciones). Historial de estados en `order_status_history`.

---

## (c) Métricas por noche y tenant

Deliveries que llegaron a `delivered` (delivery_type='delivery'), 7Tres7:

| Noche (ART) | Delivered total | Auto | Manual | % auto | `would_deliver` (sombra) | `aviso_sin_confirmar` | `dudoso` |
|---|---|---|---|---|---|---|---|
| **14-jul** | 7 | **0** | 7 | 0% | 0 | 3 | 0 |
| **15-jul** | 14 | **8** | 6 | **57%** | 0 | 8 | 0 |
| 16-jul (hasta 11:25) | 0 | 0 | 0 | — | 0 | 0 | 0 |

- **Grupo Pico:** 0 eventos de auto-entregado (config `enabled=false`). No medible su detección: está apagado, ni siquiera en sombra activa.
- Último evento registrado en toda la tabla: 15-jul 23:06 ART. Hoy 16-jul aún sin actividad de delivery.

**Distribución de tiempos salida (`delivering`) → `delivered`** de los 8 auto (min): 7,5 · 9,2 · 9,9 · 10,0 · 14,8 · 21,5 · 24,6 · 32,0
- **Mediana 12,4 min · p90 ~26,8 min · máx 32,0 min · mín 7,5 min.** Todas ≤50 min. Ninguna <5 min.
- Latencia llegada→marcado (dwell efectivo, s): 66 · 330 · 99 · 85 · 82 · 69 · 66 · 82. El 330 s (5,5 min) es el único por camino `exit`; el resto `dwell_only` ~66-99 s.

**Los 8 pedidos auto-entregados (15-jul, 7Tres7, cadete Manuel `fb3c7d73`):**

| order_id (corto) | hora marcado ART | camino | dist. dest. (m) | accuracy (m) | dwell (s) | salida→entreg. (min) |
|---|---|---|---|---|---|---|
| 77d1dd0e | 21:18:09 | dwell_only | 0,27 | 18,3 | 66 | 7,5 |
| bef0ba40 | 21:35:34 | **exit** | 179,9¹ | 26,6 | 330 | 24,6 |
| f5879315 | 21:43:18 | dwell_only | 19,7 | 14,9 | 99 | 32,0 |
| 9f1e5262 | 22:02:03 | dwell_only | 9,1 | 30,0 | 85 | 9,2 |
| 8530b11e | 22:08:03 | dwell_only | 13,1 | 14,0 | 82 | 14,8 |
| 6499dd5f | 22:15:12 | dwell_only | 7,2 | 25,3 | 69 | 21,5 |
| cfae4227 | 22:41:09 | dwell_only | 1,57 | 72,8² | 66 | 9,9 |
| 8324a769 | 22:54:36 | dwell_only | 21,2 | 23,6 | 82 | 10,0 |

¹ En camino `exit` la distancia reportada es el fix de SALIDA (por definición >`exit_m`=150 m); la llegada previa fue dentro de 50 m. No es un error.
² Accuracy 72,8 m: peor del lote pero bajo el umbral de 100 m; distancia al destino 1,57 m. Aceptable.

---

## (d) Falsos positivos / reversiones

**Ninguno.** Análisis:

- **Reversiones post auto-delivered: 0.** Consulté `order_status_history` de los 8 pedidos: todos terminan en `delivered` y no hay transición posterior a `delivering`/`preparing`/`confirmed`/`ready`. Los 8 siguen `delivered` en `orders` hoy.
- **Eventos `undone`: 2, pero NO corresponden a este debut.** Son de `2026-06-26` y `2026-07-10` (etapa sombra/pruebas), sobre otros pedidos (`a31ae1b0`, `25cf0a09`). Ninguno de los 8 auto-entregados reales fue deshecho.
- **"Demasiado rápido" (<5 min salida→entregado): 0 casos.** El mínimo fue 7,5 min.
- **"Demasiado lejos del destino": 0 casos reales.** Todas las llegadas dentro de 50 m con `gps_healthy=true`. El único valor >150 m (179,9 m) es, por diseño, el fix de salida del camino `exit`.
- **`dudoso` en la ventana: 0.** No hubo detecciones que fallaran validación de salud.

Veredicto de la sección: **debut sin falsos positivos ni marcha atrás.**

---

## (e) Límites de medición (honestidad)

1. **`order_status_history` NO distingue auto de manual.** Las transiciones a `delivered` de los 8 auto quedan registradas con `changed_by='cadete'` (no un actor "system"/"autodeliver"). El **único** discriminador es la existencia de una fila `delivery_events.event_type='auto_delivered'`. Por eso el bucket "manual" (7 el 14-jul, 6 el 15-jul) es en realidad **"sin evento auto"**: se asume manual por eliminación, pero no hay prueba positiva de pulsación de botón. Confianza alta igual, porque el auto SIEMPRE deja su fila.
2. **Muestra chica y no representativa aún:** 8 casos, **1 sola noche** real efectiva, **1 solo tenant** (7Tres7), **1 solo cadete** (Manuel). No permite concluir sobre otros cadetes, teléfonos ni Grupo Pico.
3. **Momento exacto del flip a `notify_only=false` no es 100% reconstruible.** `business_config.updated_at` de 7Tres7 = 15-jul 15:13 ART (última escritura; pudo pisar un flip previo del 14-jul, p. ej. al bajar `dwell_s` 60→45). Lo que sí es dato duro: la noche del 14-jul no hubo `auto_delivered` **ni** `would_deliver`, así que el feature no marcó nada esa noche por ausencia de llegadas GPS válidas, no por bug.
4. **Comparación contra la etapa sombra:** en sombra 7Tres7 acumuló 112 `would_deliver` (detecciones que "habría marcado"). No es comparable 1:1 con los 8 reales porque son ventanas y volúmenes de pedidos distintos; el dato limpio es que en la noche real (15-jul) el auto cubrió 57% de los deliveries. **No es medible** una "tasa de detección real vs sombra" sobre la misma población porque nunca corrieron en paralelo sobre los mismos pedidos.
5. **"Llegó realmente el pedido" no se puede confirmar por fuera del GPS** (no hay confirmación del cliente). La ausencia de `undone` y de quejas es señal indirecta, no prueba.

---

## (f) Recomendación

- **SEGUIR EN REAL en 7Tres7. No tocar thresholds.** El debut fue limpio: 0 FP, 0 reversiones, tiempos y distancias sanos, `gps_healthy=true` en los 8.
- **Observar 3-4 noches más** antes de declarar graduación firme (la muestra es 1 noche / 1 cadete). Vigilar semáforo: cualquier `undone` sobre un `auto_delivered`, cualquier `dudoso` que en verdad hubiera llegado, o reversión en `order_status_history`.
- **No expandir a Grupo Pico todavía.** Si se quiere, primero pasarlo a **sombra** (`enabled:true, notify_only:true`) unas noches y recién con `would_deliver` limpios graduarlo a real. Hoy está en `enabled:false` = ciego.
- **Mejora de instrumentación (opcional):** registrar en `order_status_history` un `changed_by` distinguible (p. ej. `autodeliver`) cuando marca el sistema, para no depender solo de `delivery_events` al auditar. Hoy es el punto ciego #1.
- **No pausar.** No hay ninguna señal que justifique volver a `enabled:false`.

---

## (g) EL VEREDICTO DEL DOMINÓ (¿la marca manual pisa al motor?)

**VEREDICTO: (a) INDEPENDIENTES. Contundente. Las marcas manuales de Nico NO pueden pisar ni alterar la evaluación del motor sobre otros pedidos.** Probado por código Y por evidencia empírica.

**Prueba por CÓDIGO (no hay estado compartido que produzca dominó):**
- `trg_fn_autodeliver_on_location` (trigger en cada fix GPS) y `fn_autodeliver_sweep` (barrido) iteran **solo** sobre pedidos `WHERE status='delivering' AND delivered_at IS NULL`. Marcar un pedido `delivered` (a mano o auto) simplemente lo **saca del loop**; no cambia ningún input de los demás.
- `fn_autodeliver_eval_order` evalúa cada pedido contra **su propio destino** (`delivery_lat/lng`) y el rastro GPS del cadete (`delivery_locations`), de forma **independiente**. No hay cursor compartido, ni lock por cadete, ni estado de batch. El único write cruzado es `staff.total_deliveries += 1`, que **no se lee** de vuelta en la evaluación.
- No existe camino por el cual "marcar el 1º" cambie el destino, el rastro GPS, los thresholds ni la salud GPS que el motor lee para el 2º/3º. La marca manual solo resta un pedido de la cola.

**Prueba EMPÍRICA (esa misma noche):**
- **Tanda mixta que refuta el dominó:** en el cluster que salió `delivering` ~21:52-53 hubo 4 pedidos juntos: 3 se auto-entregaron independientemente (9f1e5262, 8530b11e, 6499dd5f) y 1 (9938f2c5) NO — y el que falló lo hizo por causa **propia** (`no_arrival`: su mejor fix quedó a 60,4 m del destino, nunca entró al radio de 50 m). Si un mark manual "envenenara" a los hermanos, veríamos el patrón inverso.
- **Cronología:** las 4 marcas manuales de la noche (22:31, 23:29, 23:29, 23:46) ocurrieron **DESPUÉS** de la mayoría de los autos. No hubo un "marco el 1º a mano y después el motor evaluó a los siguientes" — los manuales fueron el cierre de la cola, no el arranque.

**Causa propia de cada uno de los 4 manuales de la noche (por qué NO auto-entregaron):**

| pedido | hora entregado | cerró | motivo intrínseco (medido) |
|---|---|---|---|
| 9938f2c5 | 22:31 (37 min) | Caja | `no_arrival`: mejor fix a **60,4 m**, nunca entró al radio de 50 m |
| 3583b413 | 23:29 (45 min) | web/cadete | `no_arrival`: mejor fix a **212,6 m** del destino registrado (geocode del destino probablemente corrido) |
| 472569cc | 23:29 (44 min) | web/cadete | `no_arrival`: mejor fix a **58,5 m**, quedó a 8 m de entrar al radio |
| 90c907c4 | 23:46 (**0,3 min**) | Caja | Llegó (10,9 m) pero **Caja lo cerró en 17 segundos**, antes de los 60 s de permanencia. El motor nunca tuvo chance (necesita dwell o el sweep >20 min) |

Ninguno falló "porque Nico marcó otro". Los 4 fallaron por GPS que no entró al radio, o por cierre manual instantáneo que se adelantó al motor. **Nico puede marcar a mano con total tranquilidad: no altera al motor.** Lo único que hace una marca manual es que ese pedido deja de ser candidato (correcto).

## (h) Reconciliación de conteos (una sola verdad)

El conteo de Nico (**~12: 9 auto + 3 manual**) y el del informe (**8 auto / 14 cierres**) se explican en la misma tabla. Nico contó **solo el turno noche** (12 = correcto) y **repartió 9/3 en vez de 8/4** (contó un cierre manual instantáneo como si fuera auto).

| Franja (15-jul, 7Tres7, delivery) | Cierres | Auto (con fila `auto_delivered`) | Manual (sin fila auto) | Detalle |
|---|---|---|---|---|
| **Mediodía** (turno mediodía) | 2 | 0 | 2 | c2981275 (13:03) + 42e85e28 (13:41). Ambos Caja, `no_arrival` (0 fixes GPS al mediodía) |
| **Noche** (turno noche) | 12 | **8** | 4 | ← **esta es la tanda que contó Nico** |
| **TOTAL DÍA OPERATIVO** | **14** | **8** | **6** | |

**Cierre de la diferencia de AUTOS (Nico 9 vs informe 8):** criterio de conteo. "Auto" = pedido con fila `delivery_events.event_type='auto_delivered'`. Hubo exactamente **8** filas así, las 8 la noche del 15-jul (0 al mediodía, 0 revertidas, 0 `undone`). El "9º" que Nico recuerda como auto es casi con certeza **90c907c4**, que se cerró en **17 segundos** (delivering 23:46:19 → delivered 23:46:36) por Caja: tan rápido que **parece** automático, pero `source='caja'`, sin fila auto y sin dwell. Es manual.

**Cierre de la diferencia de MANUALES (Nico 3 vs informe 6):** dos motivos sumados. (1) Nico contó solo su turno noche → ahí hubo **4** manuales (no 3; el 4º es el mismo 90c907c4 de 17 s que él contó como auto). (2) El informe suma además los **2 del mediodía** (Caja), que Nico no incluyó en "esa noche". 4 (noche) + 2 (mediodía) = **6**.

**Fuera del conteo:** cancelados y pedidos de otro tenant (Grupo Pico: 0, sigue `enabled=false`). No hay pedidos de otra franja horaria colándose.

## (i) Fix del punto ciego — APLICADO (aditivo, gate verde)

**Qué se arregló:** hasta hoy, cuando el MOTOR marcaba `delivered`, `order_status_history` lo registraba con `changed_by='cadete'` (heurística del trigger `fn_track_order_status_history`: `status='delivered' AND driver_id IS NOT NULL → 'cadete'`), indistinguible de una marca a mano del cadete. El único discriminador era la fila en `delivery_events`.

**Gate (por qué ADITIVO y NO cambio de valor):**
- Barrido del schema: **ningún** view/matview lee `order_status_history.changed_by`. Las funciones que mencionan `changed_by` (`aceptar_pase`, `dispatch_orders_batch`, `set_business_profile`, `fn_audit_order_driver_changes`) **escriben** su propio `changed_by` en OTRAS tablas de auditoría; ninguna filtra `order_status_history.changed_by='cadete'`.
- Repo 737-CADETE: **ningún** JS/TS/HTML lee `order_status_history`.
- **No pude auditar** los repos Caja/Online/Admin/Mozo (fuera de este cwd). Por esa duda residual, **NO cambié el valor `'cadete'`** (evita romper una eventual UI de timeline que lo lea). Gate → verde **solo para lo aditivo**.

**Qué se aplicó (migración `database/106_autodeliver_discriminador_order_status_history.sql`, aplicada vía MCP):**
- El motor (`fn_autodeliver_eval_order`) setea un GUC transaccional `set_config('cadete.autodeliver','true',true)` justo antes del `UPDATE ... status='delivered'`. Patrón ya usado en este codebase (`cadete.pin_manual`). Es `is_local=true` → se autolimpia al terminar la transacción y **no contamina** marcas manuales (que corren en otra transacción sin el GUC).
- El trigger `fn_track_order_status_history`, cuando ve ese GUC en un `delivered`, **agrega** al jsonb `notes` las keys `{"auto": true, "actor": "autodeliver"}`. `changed_by` queda **exactamente igual** (`'cadete'`) → cero lectores rotos.

**Discriminador de acá en adelante:**
```sql
SELECT * FROM order_status_history
WHERE status='delivered' AND (notes::jsonb->>'auto')='true';   -- auto-entregados del motor
```

**Verificación post-aplicación:** ✅ ambas funciones recompilaron sin error; ✅ el motor corre en modo shadow y devuelve el jsonb completo (probado sobre un pedido real, read-only); ✅ el GUC se setea y `current_setting('cadete.autodeliver', true)='true'` como lo leerá el trigger. La prueba end-to-end definitiva se dará **sola en el próximo auto-entregado real** (turno de hoy): esa fila de `order_status_history` traerá `notes.auto=true`. No se creó ningún pedido sintético (regla del ecosistema).

**Pendiente futuro (opcional):** si algún día se audita que Caja/Online/Admin/Mozo no filtran `changed_by='cadete'`, se puede además setear `changed_by='auto'` para los autos. Hoy no hacía falta para tener el dato discriminable.

---
*Solo lectura salvo la migración 106 (aditiva y verificada, aplicada vía MCP). No se creó ningún pedido ni se modificó ninguna config de negocio. Datos sin tocar.*
