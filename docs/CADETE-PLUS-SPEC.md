# Cuenta del cadete — "Plus" del mandado · Spec (FASE 0, diseño · NO construir aún)

> Estado: **diseño v2 (DOS MODELOS)** — esperando dale de Nico antes de ajustar la Fase 1.
> Última edición: 2026-06-23 (corregida a dos modelos de negocio).
> Decisiones YA tomadas con Nico (no reabrir): tipos de plus a MANO (monto lo pone el cadete, no se
> calcula) · cálculo automático por tiempo = v2 explícito, no se construye · el plus aprobado va del lado
> de base_pay en el balance · **el plus sirve a DOS modelos (negocio-céntrico / cadete-céntrico) con un
> mismo motor — ver §0.5**.

> ⚠️ **OJO — estado de construcción:** la **Fase 1 (migración 69) YA fue aplicada sobre el modelo viejo**
> (flag `plus_approval_mode` solo en `business_config`, CHECK `manual|auto`, RPC `declarar_plus` que lee
> ese flag). El cambio a dos modelos la afecta → ver **§10 "Ajuste pendiente a la Fase 1 ya aplicada"**.
> NO construir el ajuste hasta que Nico apruebe esta spec corregida.

---

## 0. Qué es y para quién

El **plus** es un monto extra que el cadete suma a un mandado por algo que excede el reparto normal
(fue al banco con plata del local, esperó al cliente, etc.). Producto pensado para el **cadete
independiente** — el que labura para varios negocios, vector de crecimiento del marketplace.

**Principio rector (modelo marketplace):** el cadete **DECLARA** el plus; el dueño/encargado lo **VE y
lo APRUEBA** antes de que se pague. Un dueño no le da la app a un cadete que no es su empleado fijo si
ese cadete puede auto-cargarse plata sin control. "Declara y aprueba" es lo que sostiene el modelo
cadete-multi-negocio.

---

## 0.5 Dos modelos de negocio (un solo motor, modos distintos)

El plus sirve a **dos mundos**, según quién es el **centro** de la relación. **NO son dos features:** la
tabla `cadete_plus` y la integración al settlement (§4) son las mismas; lo único que cambia es **cómo se
alcanza el estado `aprobado`** (la transición) y **quién controla el modo**.

### MODELO A — NEGOCIO-CÉNTRICO (ej. 7Tres7: Nico dueño, Manuel su cadete/empleado)
- El **negocio es el patrón**. El cadete declara; el **dueño aprueba** (o auto-aprueba).
- Es el control del que paga el sueldo sobre lo que su empleado se auto-carga.
- Modos: **`manual`** (el dueño aprueba a mano) · **`auto`** (se aprueba solo, cadete de confianza).

### MODELO B — CADETE-CÉNTRICO (el cadete independiente es el centro; los negocios son SUS CLIENTES)
- El **cadete es el centro**. Los negocios son clientes a los que les presta servicio (como un plomero o
  remisero independiente).
- El cadete **DECLARA y COBRA — NO pide permiso**. El plus entra directo a lo que él le factura al negocio.
- El negocio-cliente lo **VE con TRANSPARENCIA** (en su detalle de cuenta) pero **NO lo bloquea ni aprueba**.
  Es transparencia, no control. Paga o discute por fuera, como con cualquier proveedor.
- Modo: **`cobro_directo`** (el plus declarado cuenta automático; el negocio lo ve, no lo aprueba).

### Resumen de las transiciones por modo
| Modo | Quién es el centro | `declarado` → … | `approved_via` | El negocio… |
|---|---|---|---|---|
| `manual` | negocio | queda `declarado` → encargado lo pasa a `aprobado` | `manual` | **aprueba/rechaza** |
| `auto` | negocio | pasa directo a `aprobado` (confianza) | `auto` | (ya aprobado, lo ve) |
| `cobro_directo` | cadete | pasa directo a `aprobado` | `cobro_directo` | **solo lo VE** (transparencia, sin botones) |

`auto` y `cobro_directo` ambos llegan a `aprobado` sin intervención, **pero significan cosas distintas**
(auto = el dueño confía y delega; cobro_directo = el cadete cobra y el negocio no manda) → por eso se
distinguen en `approved_via`, y la UI del negocio es distinta (aprobar/rechazar vs solo ver).

---

## 0.6 ¿Dónde vive el flag del modo? (el nudo — propuesta)

El modo **NO puede vivir solo en `business_config`** (serviría a A pero no a B) **ni solo en el cadete**
(un cadete independiente tiene un modo DISTINTO con cada cliente). **Vive en la RELACIÓN cadete↔negocio.**

**Propuesta: tabla de términos de la relación + default del negocio como fallback.**

**Tabla de relación cadete↔negocio** (la base del marketplace: muchos cadetes × muchos negocios). Nombre
propuesto `cadete_business_terms` (alias conceptual: `cadete_negocio` / `courier_business_link`):

```sql
create table cadete_business_terms (
  id            uuid primary key default gen_random_uuid(),
  cadete_id     uuid not null references staff(id),
  business_id   uuid not null references business_config(id),
  plus_mode     text not null check (plus_mode in ('manual','auto','cobro_directo')),
  -- HOOK Modelo B (precio por negocio): tarifa base que ESTE cadete le cobra a ESTE negocio.
  -- NULL = usa la tarifa del negocio (staff.trip_fee del modelo A). Se diseña ahora, se usa en el
  -- settlement recién en Fase 3 (no toca plata todavía).
  base_trip_fee numeric,
  set_by        uuid references staff(id),   -- quién fijó el término (dueño en A, cadete en B)
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (cadete_id, business_id)
);
```

Por qué incluir `base_trip_fee` acá: en el Modelo A la tarifa la pone el negocio (`staff.trip_fee`); en
el Modelo B **cada relación tiene su precio** (el cadete le cobra distinto a la pizzería que a la
farmacia). El vínculo es el único lugar que captura "precio de ESTE cadete con ESTE negocio". Se deja
el campo listo; su uso en el balance es Fase 3 (igual que `plus_total`).

- **Resolución del modo al declarar un plus** (cadete X, negocio Y):
  1. Si existe `cadete_business_terms(X, Y)` → usar su `plus_mode`. *(autoritativo)*
  2. Si no → caer al **default del negocio** `business_config.plus_approval_mode` (`manual`/`auto`). *(Modelo A
     puro: el cadete es staff del negocio, sin término explícito → el negocio manda.)*
  3. Si nada → `manual` (lo más conservador).
- **Quién fija el término:**
  - **Modelo A:** lo fija el **negocio** (dueño). Para sus propios staff alcanza el default de
    `business_config`; el término por-cadete es un override opcional (ej. "a Manuel sí le auto-apruebo").
  - **Modelo B:** lo fija el **cadete** (es el centro) con cada cliente → crea un término `cobro_directo`
    para esa relación. El negocio-cliente no necesita tocar nada.
- **Por qué la relación y no el cadete o el negocio:** un mismo cadete puede ser empleado de 7Tres7
  (relación A, manual/auto) **y** prestador independiente de otra pizzería (relación B, cobro_directo)
  **al mismo tiempo**. Solo la relación captura eso. Es el patrón correcto para el marketplace.

> `business_config.plus_approval_mode` (que ya existe de la Fase 1) **se queda** como el **default del
> negocio** para sus staff (Modelo A sin término explícito). La tabla de términos es la capa que habilita
> Modelo B y los overrides. Nada se tira; se generaliza.

---

## 1. Tipos de plus (v1 — todos MONTO A MANO)

El cadete elige **tipo + escribe el monto + (opcional) nota**. El sistema NO calcula nada en v1.

| Tipo (`tipo`) | Cuándo | Ejemplo |
|---|---|---|
| `manejo_dinero` | Movió plata del negocio/cliente | Fue al banco a depositar, pagó la luz, hizo un trámite con efectivo |
| `tiempo` | Esperó (al cliente o a que el local tuviera el pedido) | "Ficha de espera" del remís, pero monto a mano en v1 |
| `otro` | Caso no previsto | Campo libre: motivo (nota) + monto |

Se asocia a un **mandado/pedido específico** (`order_id`), o puede ser un **plus general del turno**
(`order_id` nulo — ver §6 C3).

---

## 2. Estados y control (declara → aprueba)

```
declarado (pendiente)  ──aprobar──►  aprobado   (cuenta para la plata)
                       ──rechazar─►  rechazado  (NO cuenta)
```

- **`declarado`**: lo cargó el cadete. **NO suma al balance todavía.** (Solo se llega acá en modo `manual`.)
- **`aprobado`**: **suma a lo que el cadete cobra** (entra al settlement). Se llega de 3 formas según el
  modo de la relación (§0.5/§0.6): `manual` (encargado lo aprueba a mano) · `auto` (directo, dueño confía) ·
  `cobro_directo` (directo, el cadete cobra y el negocio solo lo ve).
- **`rechazado`**: el encargado lo rechazó. No cuenta. Queda en la tabla (auditoría, no se borra). Solo
  aplica en modo `manual`.

**Auditoría:** `approved_via` (`manual`/`auto`/`cobro_directo`) distingue CÓMO se aprobó; `approved_by`
guarda QUIÉN (el encargado en `manual`; **NULL** en `auto` y `cobro_directo` porque no hubo persona).
En `manual`/`rechazado` el aprobador debe ser rol `encargado`/`encargada`.

---

## 3. Schema nuevo: `cadete_plus` (tabla nueva, no toca operativas)

```sql
create table cadete_plus (
  id           uuid primary key default gen_random_uuid(),
  cadete_id    uuid not null references staff(id),
  order_id     uuid references orders(id) on delete set null,  -- a qué mandado (NULL = plus general del turno)
  business_id  uuid,                          -- scoping multi-tenant
  tipo         text not null check (tipo in ('manejo_dinero','tiempo','otro')),
  monto        numeric not null check (monto >= 0),   -- a mano, lo pone el cadete
  nota         text,
  estado       text not null default 'declarado' check (estado in ('declarado','aprobado','rechazado')),
  approved_via text check (approved_via in ('manual','auto','cobro_directo')),  -- CÓMO se aprobó (auditoría)
  declared_at  timestamptz not null default now(),
  approved_by  uuid references staff(id),     -- QUIÉN aprobó (encargado en manual; NULL en auto/cobro_directo)
  approved_at  timestamptz,
  -- liquidación: a qué cierre entró (NULL = aprobado pero todavía no pagado, ver §6 C1)
  settlement_id uuid references delivery_settlements(id) on delete set null,
  created_at   timestamptz not null default now()
);
-- + tabla cadete_business_terms (§0.6): define el modo por relación cadete↔negocio (habilita Modelo B).
create index idx_cadete_plus_cadete_estado on cadete_plus(cadete_id, estado);
create index idx_cadete_plus_order on cadete_plus(order_id);
create index idx_cadete_plus_unsettled on cadete_plus(cadete_id) where estado='aprobado' and settlement_id is null;
alter table cadete_plus enable row level security;
-- SELECT abierto (panel/app leen con anon); INSERT/UPDATE solo vía RPC security definer.
```

**RPCs (nombres reales ya en la Fase 1 + lo que falta):**
- `declarar_plus(cadete_id, tipo, monto, order_id?, nota?)` → **resuelve el modo de la relación** (§0.6:
  término cadete↔negocio → si no, default `business_config`): `manual` inserta `declarado`; `auto` y
  `cobro_directo` insertan `aprobado` con el `approved_via` correspondiente (sin persona). *(En la Fase 1
  aplicada solo resuelve `manual`/`auto` desde `business_config` — falta el lookup de la relación + `cobro_directo`.)*
- `aprobar_plus(plus_id, approver_id)` / `rechazar_plus(plus_id, approver_id)` → solo `manual`, solo encargado. ✅ ya construidas.
- `cadete_plus_pendientes(cadete_id)` → aprobados sin liquidar (caso C1). ✅ ya construida.
- **Falta (este ajuste):** RPC para fijar el término de la relación (`set_cadete_business_terms(cadete_id,
  business_id, plus_mode, base_trip_fee?, set_by)`) y, para la transparencia del Modelo B, una lectura
  `negocio_plus_view(business_id)` (cargos del cadete que el negocio VE, sin aprobar — ver §5.3).

---

## 4. Integración al settlement (CON CUIDADO — toca plata)

### 4.1 Cómo es HOY (auditado, NO se modifica en Fase 0)

En `index.html renderSettlement` + el INSERT a `delivery_settlements`, y en `encargado.js
_openCadeteDetail`:

```
cashTotal   = Σ total de pedidos cobrados en EFECTIVO
basePay     = cantidad_entregas × trip_fee
zoneBonuses = Σ surcharge de zona de los pedidos entregados
balance     = cashTotal − basePay − zoneBonuses
```
- `balance > 0` → "Debe al local" (el cadete rinde ese efectivo).
- `balance < 0` → "El local te debe".
- `basePay` y `zoneBonuses` se **restan** del efectivo → son **plata del cadete**.

### 4.2 Dónde entra el plus (cambio propuesto)

El plus aprobado es **plata que el local le debe al cadete** → va del **mismo lado que `basePay`** (se
resta). Una sola línea nueva:

```
plusAprobado = Σ monto de cadete_plus  WHERE cadete_id=X AND estado='aprobado'
               AND settlement_id IS NULL  AND (del turno/día que se cierra)
balance = cashTotal − basePay − zoneBonuses − plusAprobado     ← única modificación a la fórmula
```

- El **`declarado` NO entra** (solo `aprobado`). El **`rechazado` NO entra**.
- Al cerrar el turno: los plus aprobados-y-no-liquidados se marcan con el `settlement_id` del cierre
  (quedan "pagados") y su suma se guarda.

### 4.3 Cambios a `delivery_settlements` (aditivos)

```sql
alter table delivery_settlements add column if not exists plus_total numeric not null default 0;
alter table delivery_settlements add column if not exists plus_ids uuid[];   -- trazabilidad
```
El `balance` guardado pasa a incluir `− plus_total`. **Backward-compatible:** cierres viejos tienen
`plus_total=0` → su balance no cambia. La UI muestra una línea nueva "Plus aprobados: −$X" solo si > 0
(mismo patrón que la fila de zona, que se oculta si es 0).

---

## 5. Flujo en la app

### 5.1 App cadete — DECLARAR (igual en los 3 modos)
- En la card del mandado (activo o entregado del turno): botón **"➕ Agregar plus"**.
- Modal: selector de tipo (manejo de dinero / tiempo / otro) + campo monto + nota opcional → **Declarar**.
- También un **"➕ Plus del turno"** desde la vista de cierre, para un plus sin pedido puntual (`order_id` NULL).
- El cadete carga IGUAL en los 3 modos; lo que cambia es el estado resultante (declarado vs aprobado) y
  el copy: en `cobro_directo`/`auto` el plus aparece ya como "✅ cobrado"; en `manual` como "⏳ pendiente".
- En el settlement del cadete:
  - `declarado` (modo manual) → "⏳ Pendiente de aprobación — no suma todavía" (visible, no altera balance).
  - `aprobado` → línea "Plus: −$X" que baja el balance (igual venga de manual/auto/cobro_directo).
  - `rechazado` → tachado/gris (informativo).

### 5.2 Modelo A — panel encargado APRUEBA (modo `manual`)
- En `encargado.js _openCadeteDetail`: sección **"Plus declarados"** con tipo, monto, nota, pedido (#) y
  botones **[Aprobar] / [Rechazar]** por cada uno.
- Los aprobados se suman al balance del cierre en vivo. El encargado aprueba al reconciliar el efectivo.
- En modo `auto` esta sección muestra los plus ya aprobados (sin botones — el dueño renunció a revisar).

### 5.3 Modelo B — el negocio-cliente VE con TRANSPARENCIA (modo `cobro_directo`, SIN aprobar)
- El negocio NO tuvo nunca derecho a aprobar (el cadete es un proveedor que cobra su servicio). Ve un
  **listado read-only "Cargos del cadete"** en su detalle de cuenta: fecha, cadete, tipo, monto, nota,
  pedido — **sin botones de aprobar/rechazar**. Solo consulta. Total del período visible.
- Origen: lectura `negocio_plus_view(business_id)` = `cadete_plus` con `approved_via='cobro_directo'` de
  ese negocio. (El negocio "paga o discute por fuera", como con cualquier proveedor.)
- Diferencia visual clave con el Modelo A: **A tiene botones (control); B es solo lectura (transparencia)**.
  La UI elige una u otra según el modo de la relación (§0.6).

---

## 6. Casos borde (cada uno resuelto, sin perder plata)

| # | Caso | Manejo |
|---|---|---|
| **C1** | **Plus declarado pero el turno se cierra sin aprobar** | El `declarado` NO entra al cierre (no aprobado). **NO se pierde:** queda `declarado` en la tabla. El encargado lo puede aprobar después → queda `aprobado` con `settlement_id IS NULL` = **"aprobado, pendiente de liquidar"**. El índice parcial lo trackea; se muestra como pendiente y **se incluye/paga en el próximo cierre** (o por ajuste manual). Regla de oro: un plus nunca desaparece sin que un humano lo apruebe o rechace. **Flujo ideal: aprobar ANTES de cerrar** (el encargado cierra reconciliando); C1 es la red de seguridad si el cadete se autocierra primero. |
| **C2** | **Plus en un mandado que después se cancela** | `order_id` con `ON DELETE SET NULL` (los pedidos no se borran, pasan a `cancelled`). El plus **sobrevive**; en el panel se muestra con el aviso "pedido cancelado" y el encargado decide [aprobar/rechazar] (el cadete pudo haber hecho el trámite igual). NO se auto-borra ni auto-rechaza. |
| **C3** | **Plus sin `order_id` (general del turno)** | Permitido (`order_id` nullable). Es un plus a nivel turno (ej. "fui al banco una vez por todo el turno"). Se aprueba igual; entra al settlement del turno como cualquier otro aprobado. |
| **C4** | **Cadete carga 2 plus al mismo mandado** | Permitido (no hay unique en order_id). Cada uno se aprueba/rechaza por separado. |
| **C5** | **Monto 0 o negativo** | `check (monto >= 0)`. El front exige > 0 para declarar. |
| **C6** | **Doble liquidación** | El cierre solo toma plus `aprobado AND settlement_id IS NULL` y les setea el `settlement_id` → no se pagan dos veces. Idempotente con el anti-duplicado de cierre ya existente. |
| **C7** | **Plus declarado por cadete A en pedido reasignado a B** | El plus queda atado al `cadete_id` que lo declaró (A). Si el reparto se reasignó, el encargado lo ve y juzga. (Caso raro; no se auto-reasigna el plus.) |

---

## 7. v2 — FUTURO (anotado, NO se construye)

**Cálculo automático por tiempo (tipo taxímetro).** Cuando la cobertura GPS de la flota mejore (hoy
~8%, no confiable para cobrar — ver spec auto-entregado), el plus `tiempo` se podría **calcular** en vez
de a mano, usando **`orders.arrived_at`** (que YA existe, lo popula el auto-entregado) vs el momento de
salida: tiempo de espera real × tarifa/minuto. **La base ya está** (`arrived_at`), solo falta que el GPS
sea confiable. En v1 el monto sigue siendo a mano. No construir hasta v2.

---

## 8. Plan de fases

| Fase | Qué | Estado / Gate |
|---|---|---|
| **0** | Spec (v1 un modelo) | ✅ aprobada |
| **1** | Backend modelo A: `cadete_plus` + RPCs declarar/aprobar/rechazar/pendientes + `plus_approval_mode` (manual/auto) en `business_config` + columnas dormidas en `delivery_settlements`. | ✅ **aplicada** (migración 69), smoke OK, plata intacta |
| **0b** | **Esta spec corregida (2 modelos)** | **← dale de Nico acá** |
| **1b** | Generalizar el backend al Modelo B (ver §10): tabla `cadete_business_terms`, `cobro_directo` en CHECKs, resolución del modo por relación en `declarar_plus`, `set_cadete_business_terms`, `negocio_plus_view`. Smoke con limpieza, plata intacta. | commit + mostrar |
| 2 | App cadete: botón "agregar plus" + modal + estado en el settlement (los 3 modos, sin alterar balance). | smoke + mostrar |
| 3 | Panel encargado (A: aprobar/rechazar) + vista transparencia (B: solo lectura) + integración real al balance (`− plusAprobado`) + `base_trip_fee` por relación. **Toca plata → smoke cuidadoso.** | mostrar antes de cerrar |

## 9. Lo que esta spec NO toca
- **Settlement actual** (solo auditado; la fórmula se modifica recién en Fase 3, con su dale).
- Auto-entregado, GPS, onboarding, direcciones, ruteo.
- `delivery_settlements` solo recibe 2 columnas aditivas (dormidas); los cierres viejos quedan iguales.

---

## 10. Ajuste pendiente a la Fase 1 ya aplicada (migración 69) — para la Fase 1b

La Fase 1 quedó construida sobre el modelo viejo (un solo eje, flag en `business_config`). Para los 2
modelos hay que generalizar (NADA se tira; todo es aditivo):

1. **Nueva tabla `cadete_business_terms`** (§0.6) — el modo (y `base_trip_fee`) por relación cadete↔negocio.
2. **`cobro_directo` a los CHECKs:** ampliar `business_config.plus_approval_mode` (hoy `manual|auto`) y/o
   mover la autoridad a la relación; el `approved_via` de `cadete_plus` ya admite `auto`/`manual` →
   agregar `cobro_directo`. *(Requiere `ALTER ... DROP/ADD CONSTRAINT` del CHECK — aditivo, sin perder data.)*
3. **`declarar_plus` resuelve el modo por relación primero** (término cadete↔negocio → fallback
   `business_config` → `manual`), y para `cobro_directo` inserta `aprobado` con `approved_via='cobro_directo'`.
4. **RPC `set_cadete_business_terms`** (fija el término; en A lo llama el dueño, en B el cadete) +
   **lectura `negocio_plus_view`** (transparencia Modelo B, §5.3).
5. La integración al balance y `base_trip_fee` siguen DORMIDOS hasta Fase 3.

> Migración 69 NO se revierte (su tabla/RPCs/columnas sirven). La 1b es un **delta aditivo** encima.
