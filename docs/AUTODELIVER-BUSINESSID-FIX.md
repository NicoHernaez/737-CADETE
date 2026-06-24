# Auto-entregado · Fix del `business_id` NULL + encendido por capas

> Doc de trabajo de la sesión 2026-06-24. Fuente de verdad del fix; el CONTEXT-PACK
> resume, el detalle vive acá. **No borrar hasta cerrar Tanda 2.**

## Causa raíz (certera, verificada en código + datos)

El auto-entregado (migración 65, activado 23-jun) **nunca pudo dispararse para ningún
pedido** desde su activación. Cadena:

1. `orders.business_id` está en **NULL en los 3182 pedidos** de la base (única tabla del
   esquema sin estampar — `delivery_zones`, `staff` y `business_config` ya son `d162fbc2`).
2. `fn_autodeliver_config(NULL)` → `select ... where id = NULL` → no encuentra → **cae a
   defaults**, que traen `enabled:false`.
3. En `fn_autodeliver_eval_order` con `p_apply`, **todas** las ramas que marcan o loguean
   exigen `v_enabled = true`. Con `false`, ninguna dispara → `delivery_events` vacía, 0 marcas.

→ No es el GPS: la feature estaba **apagada para el 100% de los pedidos** por el FK faltante.

El flag vive en `business_config.id = d162fbc2-7dfc-4afb-88d0-75c491876ca5` (7Tres7, único
merchant). Ningún pedido lo referenciaba.

## Notificación (estado real)

- **Cadete OK SÍ avisa** (realtime en `orders` → barra "Deshacer" + tira "Auto-entregados
  hoy" leyendo `delivery_events`; panel encargado suma banner).
- **Caja NO** tiene código de auto-entregado. El mecanismo es 100% DB-side (trigger + sweep);
  el pedido solo cae a "Entregados" por el realtime genérico de status.

## Plan por capas

### Tanda 1 — destrabar sin riesgo (en curso)

1. **Backfill SOLO 35 pedidos abiertos** (`pending/confirmed/preparing/delivering/ready`) a
   `business_id = d162fbc2`. Migración `71_backfill_business_id_open_orders.sql`.
   Dry-run (24-jun): UPDATE de solo `business_id` → **0 print_jobs, 0 business_events** (guards
   de `create_print_jobs_for_order` y `update_customer_stats` exigen cambio de status; acá no
   cambia). Los 3147 cerrados NO entran (van a housekeeping off-hours, ver abajo).
2. **Trigger `BEFORE INSERT` en `orders`**: si `business_id` NULL → `fn_singleton_business_id()`.
   Cubre los 3 orígenes (Caja, Online, **Mozo** — verificado: Mozo crea pedidos de salón sin
   business_id). NO literal hardcodeado.
3. **`fn_autodeliver_config` → plpgsql con `RAISE WARNING`** ante `business_id` NULL.
   **Fail-loud, NO auto-cura** (descartado el safety-net "usá el único merchant si es NULL").
4. **Encender en `notify_only`** (loguea `would_deliver`, NO marca). Junta telemetría real:
   cuántos `would_deliver`/día, cuántos serían misfire por flush. Auto-marca real = gate de Nico,
   recién después de Tanda 2.

### Tanda 2 — fix-time (NO ahora, workstream propio, post-telemetría de notify_only)

`delivery_locations` solo guarda `created_at` (cuándo posteó), **no el timestamp del fix**.
Con cortes de datos, Transistorsoft bufferea y flushea tarde → puntos de muchos momentos reales
caen con el mismo `created_at` (verificado en #3223: 20 puntos en 33s con saltos físicamente
imposibles). El eval mide huecos/orden/dwell por `created_at` → lee huecos falsos y mezcla el
orden temporal. **El "0% falsos" del shadow NO es garantía para el vivo bajo pérdida de
conectividad** (el shadow también midió por `created_at`).

- Columna `fixed_at`/`recorded_at`, postear `location.timestamp` de Transistorsoft, dedup de
  bursts de flush, reescribir eval para medir/ordenar por **fix-time**.
- Re-correr shadow Fase 2 sobre fix-time → validar 0% sobre data con cortes → recién ahí
  habilitar auto-marca real. También limpia retroactivamente el baseline de huecos GPS.

## DEUDA registrada

- **Multi-tenant — `fn_singleton_business_id()` es puente single-tenant.** Tanto el backfill
  como el trigger `BEFORE INSERT` asumen UN merchant. Cuando entre el **merchant 2**,
  `fn_singleton_business_id()` (= `business_config` más viejo) **contamina**: estampa todos los
  pedidos nuevos con el merchant equivocado. **Fix de raíz pendiente (aparte):** que **Caja /
  Online / Mozo estampen `business_id` en el `INSERT`** desde su sesión/merchant. Hasta
  entonces, el trigger es el bridge. (Hoy: `fn_order_to_event` ya usa `fn_singleton_business_id()`
  para `business_events`, mismo supuesto.)

- **Paso 4 — filtro de edad del evaluador.** Al estampar `business_id` a los 35 colgados (p.ej.
  #2707 trabado en `delivering` desde el 12-jun, 10 `confirmed` viejos), pasan a ser candidatos
  del evaluador. **Mitigación existente:** el trigger `trg_fn_autodeliver_on_location` y
  `fn_autodeliver_sweep` YA filtran `created_at >= now() - 18h` → los 35 (el más nuevo, #3202,
  del 21-jun) **ya quedan excluidos hoy**. **Acción Tanda 1 paso 4:** endurecer ese N y, como
  defensa en profundidad, agregar un **guard de edad interno en `fn_autodeliver_eval_order`**
  (rechazar si `win_start` es más viejo que N) para que ni una llamada directa evalúe basura
  histórica. **N propuesto: 12h** (una entrega real cierra en <1h; 12h cubre toda una franja
  mediodía/noche con margen y es más ajustado que las 18h actuales). 6h arriesga cortar pedidos
  agendados (`scheduled_for`).

- **Residual accuracy (Tanda 2).** `acc_max=100` es generoso para el punto de llegada; evaluar
  endurecer a ~50-60m solo para el fix de llegada. No bloquea.

## Housekeeping operativo (BACKLOG — NO en esta tanda)

Los 35 colgados son ruido real y hay que decidir su **estado real**: #2707 trabado 12 días en
`delivering`, 24 `pending` desde febrero (#3–#20 = pruebas del lanzamiento), 10 `confirmed`
viejos. Pasada de limpieza para marcarlos `cancelled`/cerrado según corresponda. Decisión de
Nico, fuera del scope del fix de auto-entregado.

## GPS background (pregunta 2) — señal, no cerrado

La firma de batería de los puntos nativos de Manuel (battery no-null = motor Transistorsoft, y
baja a batería toda la noche: 89→85→82) es **señal fuerte de posteo en background**. NO se
declara cerrado: `delivery_locations` no guarda estado de pantalla → falta la observación de
campo de Nico **con pantalla apagada confirmada**. Congelado como señal a favor.
