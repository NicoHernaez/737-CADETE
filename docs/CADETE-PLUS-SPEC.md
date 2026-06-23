# Cuenta del cadete — "Plus" del mandado · Spec (FASE 0, diseño · NO construir aún)

> Estado: **diseño**. Nada de código ni Supabase hasta el dale de Nico sobre esta spec.
> Última edición: 2026-06-23.
> Decisiones YA tomadas con Nico (no reabrir): tipos de plus a MANO (monto lo pone el cadete, no se
> calcula) · modelo **declara/aprueba** (cadete declara, dueño aprueba antes de pagar) · cálculo
> automático por tiempo = v2 explícito, no se construye.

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

- **`declarado`**: lo cargó el cadete. Visible para ambos. **NO suma al balance todavía.**
- **`aprobado`**: el encargado lo aprobó. **Suma a lo que el cadete cobra** (entra al settlement).
- **`rechazado`**: el encargado lo rechazó. No cuenta. Queda en la tabla (auditoría, no se borra).

El que aprueba es el **encargado** (rol `encargado`/`encargada`). Se audita quién y cuándo
(`approved_by`, `approved_at`).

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
  declared_at  timestamptz not null default now(),
  approved_by  uuid references staff(id),     -- encargado que aprobó/rechazó
  approved_at  timestamptz,
  -- liquidación: a qué cierre entró (NULL = aprobado pero todavía no pagado, ver §6 C1)
  settlement_id uuid references delivery_settlements(id) on delete set null,
  created_at   timestamptz not null default now()
);
create index idx_cadete_plus_cadete_estado on cadete_plus(cadete_id, estado);
create index idx_cadete_plus_order on cadete_plus(order_id);
create index idx_cadete_plus_unsettled on cadete_plus(cadete_id) where estado='aprobado' and settlement_id is null;
alter table cadete_plus enable row level security;
-- SELECT abierto (panel/app leen con anon); INSERT/UPDATE solo vía RPC security definer.
```

**RPCs (para fases de build, NO ahora):**
- `declare_plus(cadete_id, order_id?, tipo, monto, nota?)` → inserta `declarado`. Valida tipo+monto.
- `approve_plus(plus_id, approver_id)` → `estado='aprobado'`, `approved_by`, `approved_at`. Solo encargado.
- `reject_plus(plus_id, approver_id)` → `estado='rechazado'`.
(El audit `approved_by` puede usar el header `x-encargado-id` — REGLA 2 del CLAUDE.md — o pasarse explícito.)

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

### 5.1 App cadete — DECLARAR
- En la card del mandado (activo o entregado del turno): botón **"➕ Agregar plus"**.
- Modal: selector de tipo (manejo de dinero / tiempo / otro) + campo monto + nota opcional → **Declarar**.
- También un **"➕ Plus del turno"** desde la vista de cierre, para un plus sin pedido puntual (`order_id` NULL).
- En el settlement del cadete, los plus se muestran:
  - `declarado` → "⏳ Pendiente de aprobación — no suma todavía" (visible pero NO altera el balance).
  - `aprobado` → línea "Plus: −$X" que baja el balance.
  - `rechazado` → tachado/gris (informativo).

### 5.2 Cierre / panel encargado — APROBAR
- En `encargado.js _openCadeteDetail` (la vista del turno del cadete, donde ya ve entregas + auto-marcas
  + avisos): nueva sección **"Plus declarados"** con, por cada uno: tipo, monto, nota, pedido (#) y
  botones **[Aprobar] / [Rechazar]**.
- Los **aprobados se suman** al balance del cierre en vivo (recalcula `balance − plusAprobado`).
- El encargado aprueba en el momento de reconciliar el efectivo con el cadete (el cierre real es cuando
  el cadete entrega la plata) → ese es el punto natural de aprobación.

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

## 8. Plan de fases (post-dale de esta spec)

| Fase | Qué | Gate |
|---|---|---|
| **0** | **Esta spec** | **← dale de Nico acá** |
| 1 | Backend: tabla `cadete_plus` + RPCs `declare/approve/reject` + columnas `plus_total/plus_ids` en `delivery_settlements`. Aislado, con smoke (crear/aprobar/verificar/borrar). | commit + mostrar |
| 2 | App cadete: botón "agregar plus" + modal + mostrar estado en el settlement (sin alterar balance hasta aprobado). | smoke + mostrar |
| 3 | Panel encargado: sección "Plus declarados" con aprobar/rechazar + recálculo del balance + escritura de `plus_total/plus_ids` al cerrar. **Toca el cálculo del settlement (plata) → smoke cuidadoso.** | mostrar antes de cerrar |

## 9. Lo que esta spec NO toca
- **Settlement actual** (solo auditado; la fórmula se modifica recién en Fase 3, con su dale).
- Auto-entregado, GPS, onboarding, direcciones, ruteo.
- `delivery_settlements` solo recibe 2 columnas aditivas (Fase 1/3); los cierres viejos quedan iguales.
