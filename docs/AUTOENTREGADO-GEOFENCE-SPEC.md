# Auto-entregado por geofence — Spec (FASE 0, diseño · NO construir aún)

> Estado: **diseño**. Nada de código ni Supabase hasta el dale de Nico sobre esta spec.
> Última edición: 2026-06-23.
> Decisiones de arquitectura YA tomadas con Nico (no reabrir): server-side autoritativo · app = capa
> rápida de feedback · conservador + aviso (nunca marca con GPS dudoso) · regla determinística sin IA ·
> activable por merchant · log de todo.

---

## 0. Objetivo y principio rector

Marcar un pedido como `delivered` **automáticamente** cuando el cadete llega al destino y se va, **sin
que nadie toque el teléfono** — la frutilla de Nico. Pero con una regla de oro que sale de toda la saga
GPS:

> **La verdad vive del lado sólido (servidor), no del cliente frágil (app que se duerme). Y ante la
> duda, NO marca: pide mano. En el peor caso molesta, nunca miente.**

El caso Manuel (TCL T506A, 21-jun: GPS mudo 36 min, revivió en el local lejos de los destinos que sí
había entregado) es el contraejemplo que esta spec tiene que sobrevivir: **un GPS así NO debe disparar
ninguna marca automática** — debe caer en "dudoso → aviso".

---

## 1. Arquitectura (server-side autoritativo)

### 1.1 Quién decide

| Capa | Rol | Gana si discrepan |
|---|---|---|
| **Supabase** (función SQL + disparo) | **Fuente de verdad.** Mira los puntos que YA llegaron a `delivery_locations` y decide. No depende de que la app esté viva. | ✅ **SIEMPRE** |
| **App cadete** (`index.html`/`geofence.js`) | **Capa rápida de feedback.** Cuando el cadete está activo, da el ✓ inmediato y el "Deshacer". Acelera la experiencia. | ❌ nunca decide |

Si la app marcó y el server no confirma (o viceversa), **manda el server**. La app puede mostrar un
estado optimista, pero el `delivered_at` real lo escribe (o revierte) el server.

### 1.2 Disparo — doble vía (fast path + barrido)

El motor nativo postea cada fix directo a `delivery_locations` (POST nativo, `autoSync`). Dos
mecanismos, complementarios:

1. **Fast path — `TRIGGER AFTER INSERT ON delivery_locations`** → llama `fn_autodeliver_eval(driver_id)`.
   Evalúa los pedidos activos de ese cadete con el punto recién llegado. Fire-and-forget, envuelto en
   `EXCEPTION WHEN OTHERS THEN RETURN NEW` (jamás romper la inserción del GPS). Es lo que da la latencia
   baja cuando el GPS está sano y fluyendo.
2. **Barrido — `pg_cron` cada 1 min → `fn_autodeliver_sweep()`** → recorre TODOS los pedidos activos en
   `delivering` de todos los cadetes y: (a) cierra los que cumplen la regla pero cuyo "alejarse" no
   generó trigger (porque el cadete dejó de postear), (b) emite los **avisos de "dudoso"** (pedidos que
   llevan mucho en `delivering` sin poder confirmarse). El cron es la red que ataja los casos donde el
   trigger no alcanza — justo el modo de falla de la saga GPS.

> Nota técnica: con el motor nativo, **`delivery_locations.active_order_ids` viene NULL** (no lo popula
> Transistorsoft). Por eso la asociación punto→pedido **NO** se hace por esa columna, sino por
> **`driver_id` + ventana temporal (`point.created_at` entre `order.delivering_at` y ahora) + proximidad
> al `order.delivery_lat/lng`**. Esto es central para los casos borde (§6).

### 1.3 Qué escribe

- `orders.status='delivered'`, `orders.delivered_at = <timestamp del punto de salida>` (no `now()`: el
  momento real de la entrega es cuando se cumplió la condición, no cuando el cron lo procesó).
- Una fila en **`delivery_events`** por CADA decisión (entrada, salida, marca, aviso, skip) — §4.
- Idempotente: si ya está `delivered`, no hace nada.

---

## 2. La regla (determinística, sin IA)

Por cada `order` en estado `delivering`, con `delivery_lat/lng` no nulos, del merchant con el flag ON:

```
sea D = destino (order.delivery_lat/lng)
sea P(t) = puntos GPS del cadete (order.driver_id) con created_at >= order.delivering_at

1. ARRIVED:  el primer P(t) con haversine(P, D) <= ENTER_M (50 m) y accuracy <= ACC_MAX
             → registrar arrived_at = t  (delivery_events: 'arrived')

2. DELIVERED: existe un P(t2) con t2 > arrived_at tal que
                haversine(P(t2), D) > EXIT_M (150 m)   (se alejó)
              Y (t2 - arrived_at) >= DWELL_S (60 s)     (estuvo el tiempo mínimo)
              Y gps_sano(order, arrived_at, t2) == true (§3)
             → marcar delivered, delivered_at = t2  (delivery_events: 'auto_delivered')

3. DUDOSO:   cumple geometría (llegó y se alejó) PERO gps_sano == false
             → NO marca. delivery_events: 'dudoso' + aviso al encargado/cadete.

4. (nada):   sigue dentro del radio / no pasó el dwell / sin arrived_at → esperar.
```

- **Histéresis 50/150 m** → evita flapping del GPS oscilante en el borde (no marca y desmarca).
- **Dwell 60 s desde `arrived_at`** → filtra al cadete que pasa por al lado yendo a otro pedido (no se
  queda).
- **Timestamp de la entrega = el punto de salida** (`t2`), el instante real, no el de proceso.

### 2.1 Umbrales (ajustables, NO hardcodeados)

Viven en config por merchant (§5), con estos defaults **a calibrar en Fase 2 (shadow), no elegidos a
dedo**:

| Umbral | Default propuesto | Qué controla |
|---|---|---|
| `ENTER_M` | 50 m | radio de llegada |
| `EXIT_M` | 150 m | radio de salida (histéresis) |
| `DWELL_S` | 60 s | tiempo mínimo en zona |
| `ACC_MAX` | 100 m | descarta puntos imprecisos (triangulación WiFi da ~2000 m) |
| (criterio GPS sano, §3) | ver §3 | |

---

## 3. "GPS sano" vs "GPS dudoso" (lo nuevo que aporta la saga GPS)

El auto-marca **solo procede si hay cobertura GPS razonable alrededor de la entrega**. Criterio concreto
y ajustable — **TODOS deben cumplirse** para declarar `gps_sano`:

| # | Condición (default) | Por qué | Param |
|---|---|---|---|
| S1 | **≥ `MIN_PTS` (3) puntos** en la ventana `[arrived_at, t2]` | que no sea "1 punto y desaparezco" | `MIN_PTS` |
| S2 | **Ningún hueco > `MAX_GAP_S` (180 s)** entre puntos consecutivos en `[delivering_at, t2]` | mata el caso Manuel (hueco de 36 min) | `MAX_GAP_S` |
| S3 | **El punto de salida `t2` tiene `accuracy <= ACC_MAX`** | que el "se alejó" sea real, no un salto de imprecisión | `ACC_MAX` |
| S4 | **El punto de llegada (arrived) tiene `accuracy <= ACC_MAX`** | que el "llegó" sea real | `ACC_MAX` |
| S5 | **El último punto antes de `t2` está < `EXIT_M`** (hubo continuidad dentro→fuera, no teleport) | evita revivir lejos y marcar | `EXIT_M` |

**Si falla cualquiera → `gps_dudoso` → NO marca, emite aviso.** Ejemplo Manuel: S2 falla (hueco de 36
min) **y** S5 falla (revive en el local, no hubo transición continua dentro→fuera del destino) → dudoso
→ aviso "no pude auto-confirmar #3189/#3191, revisá" → se marcan a mano. **Exactamente el comportamiento
que queremos.**

> El criterio es deliberadamente conservador: preferimos un "dudoso→aviso" de más (molesta, pedís mano)
> que un "auto_delivered" de menos mal puesto (miente sobre plata/entrega). Fase 2 dirá si hay que
> aflojarlo.

---

## 4. Schema nuevo: `delivery_events` (tabla nueva, no toca las operativas)

Log de TODO. Una fila por evento de la máquina de estados del auto-entregado.

```sql
create table delivery_events (
  id            uuid primary key default gen_random_uuid(),
  order_id      uuid not null references orders(id) on delete cascade,
  driver_id     uuid references staff(id),
  business_id   uuid,                 -- merchant (multi-tenant)
  event_type    text not null,        -- 'arrived' | 'left' | 'auto_delivered' | 'dudoso'
                                       -- | 'skipped' | 'undone' | 'cancelled_midway'
  -- geometría / evidencia de la decisión
  point_lat     numeric,
  point_lng     numeric,
  dist_to_dest_m numeric,             -- haversine punto→destino en el evento
  accuracy      numeric,
  arrived_at    timestamptz,          -- cuando aplica
  dwell_s       integer,              -- segundos en zona al decidir
  -- diagnóstico GPS sano/dudoso (para auditar y calibrar)
  gps_healthy   boolean,
  health_detail jsonb,                -- {pts, max_gap_s, acc_arrival, acc_exit, reason_failed:'S2'...}
  -- contexto
  decided_by    text,                 -- 'trigger' | 'sweep' | 'app_feedback'
  thresholds    jsonb,                -- snapshot de umbrales usados (auditoría)
  created_at    timestamptz not null default now()
);
create index idx_delivery_events_order on delivery_events(order_id);
create index idx_delivery_events_created on delivery_events(created_at desc);
-- RLS: SELECT abierto para panel/reportes; INSERT solo service_role (como order_driver_changes).
```

`delivery_events` es **append-only** y **no toca** `orders`/`delivery_settlements`/`delivery_locations`.
La única escritura sobre tablas operativas es el `UPDATE orders SET status, delivered_at` del auto-marca.

---

## 5. Flag por merchant (vendible)

En `business_config` (un row por merchant), columna/clave nueva:

```jsonc
// business_config.autodeliver  (jsonb)
{
  "enabled": false,            // master switch del auto-marca (default OFF)
  "notify_only": true,         // modo conservador: AVISA pero NO marca (Fase 3 arranca acá)
  "enter_m": 50,
  "exit_m": 150,
  "dwell_s": 60,
  "acc_max_m": 100,
  "min_pts": 3,
  "max_gap_s": 180,
  "undo_window_s": 300         // ventana de "Deshacer" del cadete (5 min)
}
```

- `enabled=false` → la función ni corre para ese merchant. Cero impacto.
- `enabled=true, notify_only=true` → **modo conservador**: evalúa, loguea en `delivery_events`, **emite
  el aviso "podría marcarse #X"** pero **no escribe `delivered`**. Es el primer escalón de producción
  (Fase 3a) para ver que decide bien sin tocar plata.
- `enabled=true, notify_only=false` → auto-marca real (Fase 3b).
- Umbrales por merchant → un comercio en zona de casas pegadas puede querer `enter_m` menor; uno en
  barrios abiertos, mayor.

---

## 6. Casos borde (cada uno con su manejo explícito)

| # | Caso | Manejo |
|---|---|---|
| C1 | **Cadete pasa cerca yendo a otro pedido** | El `DWELL_S` (60 s) lo filtra: pasa y sigue → no acumula 60 s en zona → no marca. Si frena <50 m por >60 s y se va, es indistinguible de una entrega real por GPS → se marca (es el comportamiento correcto: estuvo ahí). |
| C2 | **GPS oscila en el borde (45↔55 m)** | Histéresis 50/150: entra a 50, recién sale a 150 → no flapping. Un punto suelto a 160 m por jitter no dispara salida salvo que S5 (continuidad) y el dwell se cumplan. |
| C3 | **GPS mudo (caso Manuel)** | S2 (hueco > `MAX_GAP_S`) y/o S5 (sin transición continua dentro→fuera) fallan → **dudoso → aviso, NO marca**. Es el caso que define la spec. |
| C4 | **Cadete vuelve al mismo punto** (vuelve al local que está cerca de un destino) | Una vez `delivered`, idempotente: no re-evalúa. Antes de entregar, volver a entrar/salir solo actualiza `arrived_at`; marca cuando se cumple salida+dwell+sano (correcto). |
| C5 | **Dos pedidos al mismo destino** (mismo edificio/cliente) | La asociación punto→pedido es por proximidad+tiempo, no exclusiva: el mismo tramo GPS satisface AMBOS. Al salir+dwell+sano → se marcan **los dos** `delivered` con el mismo `t2`. Correcto (entregó los dos juntos). `delivery_events` loguea ambos. |
| C6 | **Pedido cancelado a mitad** | Si `status` cambia a `cancelled` mientras está en `delivering`, la función lo saltea (solo opera sobre `delivering`). Evento `cancelled_midway` para traza. Nunca marca `delivered` algo cancelado. |
| C7 | **`delivery_lat/lng` nulo** (no geocodeado) | No se puede evaluar → `skipped` + (opcional) aviso "sin coordenadas, marcá a mano". No bloquea nada. |
| C8 | **Cadete marca a mano mientras el server evalúa** | Gana el primero que escribe `delivered`; idempotencia evita doble marca. Si fue la app, el server al evaluar lo ve ya entregado y solo loguea. |
| C9 | **Reasignación de cadete a mitad** (`driver_id` cambia) | La ventana de puntos se evalúa por el `driver_id` actual desde `delivering_at`; si cambió, puede quedar dudoso (faltan puntos del nuevo) → aviso. Aceptable (caso raro). |

---

## 7. App como capa rápida de feedback (al final, Fase final)

- Cuando el cadete está activo y `geofence.js` detecta salida del destino → muestra el toast optimista
  **"Marcamos #X como entregado · Deshacer (5 min)"**.
- El "Deshacer" hace `UPDATE orders SET status='delivering', delivered_at=null` + `delivery_events`
  (`undone`) dentro de `undo_window_s`.
- **Pero la decisión la siguió tomando el server**: la app no escribe `delivered` por su cuenta en el
  modelo final; refleja lo que el server marcó (vía Realtime) y ofrece el undo. Si la app está dormida,
  no pasa nada — el server marcó igual. Esto es lo que rompe la dependencia del cliente frágil.

---

## 8. Fase 2 — SHADOW para calibrar umbrales (antes de producción)

**No elegir 50/150/60 a dedo.** Correr la regla EN SOMBRA sobre las entregas REALES históricas:

- **Input:** `orders` ya `delivered` (con su `delivered_at` manual real) + sus puntos en
  `delivery_locations` (por `driver_id` y ventana `[delivering_at, delivered_at + margen]`).
- **Proceso:** replay de la máquina de estados (§2+§3) con un set de umbrales, **sin escribir nada**
  (solo computa qué habría hecho).
- **Métricas por corrida de umbrales:**
  - `auto_ok`: habría auto-marcado y el `t2` cae dentro de ±`T` min del `delivered_at` real.
  - `auto_tarde`: marcó pero `t2` muy posterior al real (cadete se quedó / siguió ruta).
  - `auto_mal`: marcó cuando NO correspondía (destino lejos del real, o marcó algo no entregado).
  - `dudoso`: cayó en aviso (no marcó) — y de esos, cuántos eran entregas reales (falsos dudosos).
  - `sin_datos`: sin puntos suficientes para evaluar.
- **Objetivo:** maximizar `auto_ok`, **`auto_mal` ≈ 0** (es el que miente sobre plata), `dudoso`
  tolerable. Barrer combinaciones (ej. `enter_m` ∈ {40,50,60}, `dwell_s` ∈ {45,60,90},
  `max_gap_s` ∈ {120,180,300}) y elegir con la data, como se hizo con la capa de direcciones (shadow
  read-only sobre `geocode_cache`).
- **Entregable Fase 2:** tabla de resultados + recomendación de umbrales por defecto + cuántas de las
  entregas históricas de Nico habrían sido auto vs aviso.

> Caveat de honestidad para Fase 2: el histórico tiene mezcla de APKs (web `watchPosition` viejo + motor
> nativo nuevo). El shadow debe **segmentar por tipo de tracking / densidad de puntos** o se contamina la
> calibración. Los umbrales útiles salen de las entregas con motor nativo (densas), que es lo que habrá
> en producción.

---

## 9. Plan de fases y gates

| Fase | Qué | Gate |
|---|---|---|
| **0** | **Esta spec** (diseño en doc) | **← dale de Nico acá** |
| 1 | Lógica server-side aislada (`fn_autodeliver_eval`/`_sweep` + `delivery_events` + flag) **+ tests**, sin enchufar al trigger/cron | commit + mostrar |
| 2 | **Shadow** sobre data real → calibrar umbrales (§8) | dale de Nico (umbrales) |
| 3a | Enchufe en **modo conservador** (`notify_only=true`): avisa, NO marca | observar avisos en vivo |
| 3b | Activar **auto-marca** (`notify_only=false`) | dale de Nico |
| 4 | **App feedback** (toast optimista + Deshacer) | — |

**No se construye nada** (ni `delivery_events`, ni funciones, ni flag) hasta el dale sobre esta spec.

---

## 10. Lo que esta spec NO toca

- **GPS de Manuel** (verificación de su próxima ruta sigue pendiente; plan J7 aparte).
- **Capa de direcciones** (deployada en la edge `geocode`).
- **Ruteo / "Ordenar viajes"**.
- Tablas operativas (`orders` solo recibe el `UPDATE status/delivered_at`; el resto es `delivery_events`
  nuevo).
