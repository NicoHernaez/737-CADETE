# Pase de Mano entre cadetes — Diseño

> **DRAFT 15-jul-2026 · para auditoría de Nico/orquestador ANTES de codear.**
> Toca plata + flujo vivo → nada de esto está implementado. Es diseño, no código.
> Schema verificado contra Supabase `yfdustfjfmifvgybwinr` el 15-jul (no asumido).

> **✅ ESTADO 15-jul (IMPLEMENTADO — backend live, UI en review):** ver §7 al final.

## Qué resuelve
Un cadete **A** ofrece un pedido **EN CURSO** a un cadete **B**. B **acepta o rechaza**.
La transferencia queda estampada con **timestamp + GPS de ambos**. Al aceptar, la
**responsabilidad y el cobro siguen al pedido** (pasan a B). Pilotable HOY con la flota de 7Tres7.

---

## 1. Modelo de datos — RECOMENDACIÓN

**Tabla dedicada `order_handoffs` (ciclo de la oferta) + `order_driver_changes` (audit del flip final).**

**Por qué NO reusar `order_driver_changes` para la oferta:** es un audit-log inmutable
(old/new_driver_id, source, batch_id, changed_at) — **no tiene estado ni expiry**. La oferta
NECESITA una máquina de estados viva (`ofrecido → aceptado/rechazado/expirado`) + `expires_at` +
GPS de las dos puntas. Meter estado mutable en un log de auditoría lo ensucia y rompe su rol
(el log debe registrar hechos consumados, no intenciones pendientes). `orders.status` tampoco
sirve: su enum es `draft/pending/confirmed/preparing/ready/delivering/delivered/cancelled` —
"ofrecido" no es un estado del PEDIDO, es un estado de la OFERTA (el pedido sigue `delivering`).

**Tabla nueva `order_handoffs`** (born-scoped, RLS enabled):
| Campo | Tipo | Nota |
|---|---|---|
| `id` | uuid PK | |
| `business_id` | uuid NOT NULL | REGLA 6 — scope obligatorio |
| `order_id` | uuid NOT NULL FK orders | |
| `from_driver_id` | uuid NOT NULL FK staff | A (el que ofrece) |
| `to_driver_id` | uuid NOT NULL FK staff | B (el ofrecido) |
| `status` | text NOT NULL | CHECK `('ofrecido','aceptado','rechazado','expirado')`, default `'ofrecido'` |
| `offered_at` | timestamptz NOT NULL default now() | |
| `resolved_at` | timestamptz NULL | se llena en aceptado/rechazado/expirado |
| `expires_at` | timestamptz NOT NULL | `offered_at + intervalo` (config negocio, ver §2) |
| `from_lat/from_lng` | numeric NULL | GPS de A al ofrecer (mejor esfuerzo) |
| `to_lat/to_lng` | numeric NULL | GPS de B al resolver (mejor esfuerzo) |
| `created_at` | timestamptz default now() | |

- **UNIQUE PARCIAL** `(order_id) WHERE status='ofrecido'` → un pedido no puede tener 2 ofertas
  vivas a la vez (evita que A ofrezca el mismo pedido a dos B).
- Índice `(to_driver_id, status)` para el "tengo ofertas pendientes" de B, y `(business_id, status)`.
- GPS: se copia del último fix de `delivery_locations` / `staff.last_location_*` en el momento
  (no bloquea la acción si el GPS está mudo → columnas nullable; ver caso borde F).

**`order_driver_changes` (audit del flip):** cuando B acepta, el UPDATE de `orders.driver_id`
inserta una fila con `source='handoff'` (+ podríamos poner el `handoff.id` en `batch_id` para
correlacionar). **Requiere ALTER del CHECK**: hoy es `source IN ('individual','batch')` → sumar
`'handoff'`. Así el histórico/Vespa ya existente ve el cambio con su semántica correcta, sin
duplicar tablas.

---

## 2. Máquina de estados

```
                 A ofrece (RPC ofrecer_pedido)
   [sin oferta] ─────────────────────────────▶ (ofrecido)
                                                   │
              B acepta ──────────────────────────┤ (RPC aceptar_pase)   → ACEPTADO  ✅ driver_id = B
              B rechaza ─────────────────────────┤ (RPC rechazar_pase)  → RECHAZADO   driver_id = A (queda)
              expires_at vencido ────────────────┘ (sweep/lazy)         → EXPIRADO    driver_id = A (queda)
```

| Transición | La dispara | Efecto en `orders.driver_id` (REGLA 1) |
|---|---|---|
| → **ofrecido** | A (`ofrecer_pedido`) | **NO cambia** — sigue en A. Solo se crea la fila `order_handoffs`. El pedido es de A hasta que B acepte. |
| ofrecido → **aceptado** | B (`aceptar_pase`) | `UPDATE orders SET driver_id = B` (el trigger `trg_sync_assigned_to_from_driver` deriva `assigned_to`). Audit en `order_driver_changes` source='handoff'. |
| ofrecido → **rechazado** | B (`rechazar_pase`) | **NO cambia** — vuelve/queda en A. |
| ofrecido → **expirado** | sistema (`expirar_pases` cron + chequeo lazy en las lecturas) | **NO cambia** — queda en A. |

**Decisión clave (evita el hueco de plata):** `driver_id` recién se mueve **en el aceptar**, no
al ofrecer. Mientras está "ofrecido" el pedido sigue 100% de A (lo ve, lo puede entregar, lo puede
cerrar). Nunca hay un instante donde el pedido no tenga dueño.

**Expiry:** dos capas — (1) cron liviano `expirar_pases` (patrón `autodeliver-sweep`, cada 1–2 min)
que marca `expirado` las ofertas con `expires_at < now()`; (2) **chequeo lazy**: cualquier RPC/lectura
que toque una oferta `ofrecido` vencida la trata como expirada (no confía solo en el cron). Timeout
configurable en `business_config` (p.ej. `handoff.expira_seg`, default sugerido 120s — el que ofrece
está esperando en la calle).

---

## 3. La plata sigue al pedido (sin doble-conteo ni plata perdida)

**Hecho verificado del código (por qué esto es casi gratis):** el settlement **NO congela** quién
hizo la entrega; **lee el `orders.driver_id` VIVO** en los dos caminos:
- **Cierre del cadete** (`index.html`, botón cerrar turno): agrega `state.orders` filtrados por
  `driver_id = session.id` + `delivered_at`. `order_ids`, `cash_collected`, `base_pay`
  (deliveries × `trip_fee` del cadete), `zone_bonuses` (Σ `surcharge` de la zona del pedido) — todo
  sale de los pedidos que en ese momento tienen `driver_id = él`.
- **`auto-close-shifts`** (edge): `SELECT ... FROM orders WHERE delivered_at IN [ventana] AND
  driver_id NOT NULL`, agrupa por `driver_id`.

**Conclusión:** si el flip de `driver_id` A→B ocurre **antes** de que el pedido se entregue/cierre,
el pedido cuenta automáticamente en el cierre de B — fee + surcharge de zona + el cobro
(`cash/transfer/mp_collected` salen de `orders.total` + `payment_method`). No hay que tocar
`delivery_settlements`. **B cobra con SU `trip_fee`** (correcto: la entrega la hizo B).

**Por qué no hay doble-conteo:**
- Solo se puede ofrecer un pedido **EN CURSO = no entregado** (`delivered_at IS NULL`). El cierre del
  cadete solo suma pedidos `delivered_at` → un pedido ofrecido **todavía no puede estar en ningún
  cierre** (ni de A ni de B). El flip pasa mientras nadie lo liquidó.
- Cuando B lo entrega y cierra, `driver_id` ya es B → cuenta **una sola vez**, en B.
- A nunca lo puede reclamar después: su cierre filtra por `driver_id = A`, y ya no lo es.

**Por qué no hay plata perdida:** el flip es **atómico** dentro de `aceptar_pase` (misma transacción:
UPDATE driver_id + UPDATE handoff a `aceptado` + INSERT audit). Si algo falla, rollback → el pedido
queda en A y la oferta sigue `ofrecido`. Nunca queda con `driver_id` nulo ni en tierra de nadie.

**"Aunque A ya haya arrancado" (llegó a pickup, etc.):** los timestamps `accepted_at`/`picked_up_at`/
`arrived_at` del pedido **se conservan** (son hechos del ciclo del PEDIDO, no de quién lo tiene). El
pase es un handoff físico: A le pasa la comida a B. `delivered_at` lo pondrá B. Como el settlement
agrega por `driver_id` y no por quién apretó "pickup", no se genera ni pierde plata. `base_pay` es
por entrega concretada (delivered), así que el que la cierra (B) cobra el viaje completo — que es
lo pactado en un pase (B se hace cargo del viaje y del cobro).

> Nota para la mesa: en un pase, A no cobra medio viaje. El acuerdo es "te lo paso entero". Si algún
> día se quiere partir el fee, es una feature aparte (no la diseñamos acá).

---

## 4. SMOKE OBLIGATORIO (definido, NO corrido)

Harness transaccional en un pedido de prueba (nunca en `orders` reales que disparan print físico —
ver feedback `no_test_orders_en_7tres7`; usar `BEGIN…ROLLBACK` o un pedido sintético marcado y
limpiado). Dos cadetes reales de la flota 7Tres7 (A=Manuel, B=Fernando, mismo `business_id`).

1. **Setup:** pedido P `delivery`, `driver_id = A`, `delivered_at NULL`, zona con surcharge conocido
   (p.ej. Zona 2 +$500), `total` conocido, `payment_method='cash'`. Anotar snapshot de settlements
   de A y B del día.
2. **A ofrece:** `ofrecer_pedido(P, B, business_id)` → fila `order_handoffs` status `ofrecido`,
   `from_lat/lng` de A, `expires_at` futuro. `orders.driver_id` sigue = A. ✔️
3. **B acepta:** `aceptar_pase(handoff_id, business_id)` → handoff `aceptado` + `resolved_at` +
   `to_lat/lng` de B; `orders.driver_id = B` (assigned_to derivado = nombre de B por trigger);
   una fila `order_driver_changes` source='handoff' old=A new=B. ✔️
4. **B entrega:** `UPDATE orders SET delivered_at = now()` (por B).
5. **Ambos cierran turno** (mismo día/shift): correr el cálculo de cierre de A y de B.
6. **Asserts (el corazón del smoke):**
   - Cierre de **B** incluye P: `total_deliveries` +1, `cash_collected` += `P.total`,
     `base_pay` += `trip_fee(B)`, `zone_bonuses` += `+500`, `P.id ∈ order_ids`. ✔️
   - Cierre de **A** **NO** incluye P: `P.id ∉ order_ids`, sus totales sin P. ✔️
   - **Conservación:** `Σ(cash_collected A+B con pase) == Σ(cash_collected A+B si P nunca se hubiera
     movido, contándolo en A)` → el pedido aporta **exactamente una vez**, cero plata perdida, cero
     doblada. (Chequear la identidad sobre `total`, `zone_bonuses` y count.)
7. **Rollback / limpieza:** borrar P, el handoff, la fila de audit y los settlements de prueba.
   Verificar 7Tres7 intacto (settlements reales sin tocar), igual que los smokes previos de Plus.

**Sub-smokes obligatorios (mismos asserts de conservación):**
- **B rechaza** → handoff `rechazado`, `driver_id` sigue A, P cuenta en A.
- **Expira** → cron/lazy marca `expirado`, `driver_id` sigue A, P cuenta en A.
- **Doble-tap de B** (aceptar dos veces) → la 2ª es no-op (guard por status), un solo flip, un solo audit.

---

## 5. RPCs born-scoped (REGLA 6)

Todos `security definer`, reciben y **validan** `p_business_id`. Patrón de validación: la oferta y
el pedido y ambos cadetes deben compartir `business_id`; si no, `RAISE EXCEPTION`.

| RPC | Firma | Guardas |
|---|---|---|
| `ofrecer_pedido` | `(p_order_id, p_to_driver_id, p_business_id)` | `order.business_id = p_business_id` · order `driver_id = caller (A)` · `delivered_at IS NULL` · `status='delivering'` (o confirmado/ready — en curso) · A ≠ B · B es `staff` role cadete `is_active` **del mismo business_id** (mata el caso cross-tenant) · no existe oferta viva del pedido (UNIQUE parcial) · setea `expires_at`. |
| `aceptar_pase` | `(p_handoff_id, p_business_id)` | handoff `business_id = p_business_id` · caller = `to_driver_id (B)` · status `ofrecido` · **no vencido** (lazy expiry) · pedido aún `delivered_at IS NULL` (si ya se entregó → error, ver caso G). Efecto atómico: handoff→`aceptado`, `orders.driver_id = B`, audit source='handoff'. |
| `rechazar_pase` | `(p_handoff_id, p_business_id)` | mismas guardas de identidad; status→`rechazado`, `resolved_at=now()`. |
| `expirar_pases` | `(p_business_id?)` | sistema (cron). Marca `expirado` las `ofrecido` con `expires_at < now()`. Idempotente. |

- El GPS (`from_lat/lng`, `to_lat/lng`) se pasa como parámetro desde el cliente **o** se resuelve
  server-side del último `delivery_locations`/`staff.last_location_*` del cadete. Nullable → nunca
  bloquea la acción.
- Consumo desde el front: mismo cliente Supabase del cadete. **Si se agrega algún header custom al
  cliente, ampliar el allow-list CORS de los edges que invoca (REGLA 4).** Estos son RPCs (PostgREST),
  no edges → sin drama CORS, pero dejarlo anotado.

---

## 6. Casos borde

| # | Caso | Manejo |
|---|---|---|
| A | **A y B de tenants distintos** | Prohibido. `ofrecer_pedido` valida que B ∈ `staff` con mismo `business_id` que el pedido. Cross-tenant = EXCEPTION. |
| B | **B rechaza** | handoff `rechazado`, `driver_id` intacto en A. A sigue siendo el responsable, lo ve en su app. |
| C | **Expiry (timeout)** | `expires_at` vencido → `expirado` (cron + lazy). Vuelve/queda en A. Config `handoff.expira_seg`. |
| D | **A se queda sin señal** después de ofrecer | La oferta ya está persistida (no depende de A online). B la ve y resuelve. Si nadie resuelve → expira → queda en A. El GPS de A quedó capturado al ofrecer (o null si ya estaba mudo). |
| E | **B sin señal** al aceptar | Se acepta igual; `to_lat/lng` quedan NULL (mejor esfuerzo, no bloquea). El pase es válido; la falta de GPS se registra como null, no como error. |
| F | **GPS mudo de ambos** | Columnas GPS nullable → el pase funciona sin GPS (el timestamp + la identidad de las RPC ya prueban el traspaso). El GPS es evidencia extra, no requisito. |
| G | **Pedido entregado mientras estaba `ofrecido`** (A lo entregó antes de que B acepte) | `aceptar_pase` revalida `delivered_at IS NULL`; si ya se entregó → EXCEPTION "el pedido ya fue entregado", handoff se marca `expirado`/`rechazado`. El pedido cuenta en **A** (lo entregó A). Sin doble-conteo: B nunca lo tuvo. |
| H | **A ofrece el mismo pedido a dos B** | UNIQUE parcial `(order_id) WHERE status='ofrecido'` lo bloquea: la 2ª oferta falla mientras haya una viva. |
| I | **Race: dos B intentan aceptar** | La 1ª gana (UPDATE con `WHERE status='ofrecido'` + `FOR UPDATE`); la 2ª ve status ya no `ofrecido` → no-op. Un solo flip. |
| J | **Cadena A→B→C** | Permitido naturalmente: tras aceptar, B es el `driver_id` y puede ofrecer de nuevo (nueva fila handoff). Cada tramo audita por separado. |

---

## Pendiente de decisión de Nico (mesa) — RESUELTO
1. **`handoff.expira_seg`** → **120s** (Decisión 1). `business_config.handoff` jsonb, 7Tres7 seedeado.
2. **¿parte el fee?** → **entero a B** (Decisión 2). Partirlo = feature aparte.
3. **UI** → lista de cadetes **online del mismo negocio ordenados por cercanía** con distancia
   visible (Decisión 4).
4. **ALTER del CHECK** `order_driver_changes.source` sumando `'handoff'` → **confirmado** (Decisión 3).

---

## 7. Estado de implementación (15-jul-2026)

**Migración `database/105_pase_de_mano.sql` APLICADA a `yfdustfjfmifvgybwinr`.** Objetos:
- Columna `business_config.handoff` jsonb (7Tres7 = `{"expira_seg":120}`).
- ALTER del CHECK `order_driver_changes_source_check` → `('individual','batch','handoff')`.
- Tabla `order_handoffs` (born-scoped, RLS enabled + **cero policies** → todo acceso por RPC
  security-definer, patrón `geocode_queue`) + UNIQUE parcial `(order_id) WHERE status='ofrecido'`
  + índices `(to_driver_id,status)` / `(business_id,status)` / `(from_driver_id,status)`.
- RPCs security-definer (validan `p_business_id`, grant anon): `ofrecer_pedido`, `aceptar_pase`,
  `rechazar_pase`, `expirar_pases` + 2 de lectura para polling (`handoff_pendientes`,
  `handoff_mis_ofertas`).
- Cron pg_cron `handoff-expirar` cada 1 min (patrón `autodeliver-sweep`).

**Nota de identidad:** la app cadete aún no tiene JWT propio (etapa 2) → el "quién soy" (A/B) va
como parámetro (`p_from_driver_id` / `p_caller_id`) y se valida contra `orders.driver_id` /
`order_handoffs.to_driver_id`. Mismo modelo de confianza que hoy usa el resto de la app.

**Flip del audit:** el trigger `trg_audit_order_driver_changes` de `orders` se silencia dentro de
`aceptar_pase` (`set_config('cadete.skip_audit_trigger','true',true)`) y se inserta el audit correcto
con `source='handoff'` + `batch_id = handoff.id` (correlación). Un solo flip, un solo audit.

**SMOKE de conservación transaccional (BEGIN…RAISE→ROLLBACK, cadetes reales Manuel=A / Fernando=B,
0 filas committeadas):** TODOS los asserts verdes:
- **(a)** cierre de B incluye P (driver_id vivo = B, delivered, cash+=total, fee B, zona +500).
- **(b)** cierre de A NO incluye P.
- **(c)** conservación: P aporta EXACTAMENTE una vez.
- **(d)** el pedido nunca queda sin dueño (rechazo/expiry → sigue en A).
- **(e)** sub-smokes: rechazo→vuelve a A · expiry (`expirar_pases`)→`expirado` limpio, sigue A ·
  doble-tap de B→no-op (`ok=false, ya_resuelta`, un solo flip/audit) · guard rol (ofrecer a
  no-cadete bloqueado) · guard caso H (2ª oferta viva del mismo pedido bloqueada).
- Producción intacta post-smoke: `order_handoffs`=0, audits `handoff`=0, 0 pedidos de prueba.

**UI (`index.html`) — EN WORKING TREE PARA REVIEW (sin bump sw / sin deploy):**
- Botón "🤝 Pasar pedido a otro cadete" en la card de cada pedido en curso.
- `modal-handoff`: lista cadetes **online del mismo negocio ordenados por cercanía** (haversine
  desde `state.lastKnownPosition` de A) con **distancia visible** ("Fernando · a 400m") → `ofrecer_pedido`.
- `modal-handoff-in`: B recibe la oferta con countdown → Aceptar/Rechazar (`aceptar_pase`/`rechazar_pase`).
- Polling (`handoff_pendientes` para B + `handoff_mis_ofertas` para el desenlace de A) cada 6s, vivo
  toda la sesión, arranca en login y corta en logout. Todo scopeado por `_sessionBusinessId()`.
