# Plan F0 — Cimiento multi-tenant (Cadete OK → merchant #2 = VERDE)

> Plan multi-sesión. Vive en el repo (no en la conversación) — lección de la spec fantasma.
> Creado 2026-07-14. Estado de partida verificado en DB `yfdustfjfmifvgybwinr`.
>
> **Meta:** que un 2º negocio (VERDE) opere sin que sus pedidos/datos/acciones toquen a 7Tres7,
> y sin baches. Principio de orden: **primero blindar los efectos secundarios cross-tenant
> (triggers), después abrir la puerta (RLS enforcing + puente VERDE)** — nunca al revés.

## Estado de partida (verificado 14-jul-2026)
- **1 merchant** (7Tres7, `business_id d162fbc2-7dfc-4afb-88d0-75c491876ca5`).
- `business_id` ya en las tablas core + las que faltaban (migs 81-88).
- **RLS en modo SHADOW** (loguea, no bloquea): verificado **0 fugas cross-tenant** (`claim_mismatch`)
  desde el 3-jul; residual = `sin_claim` benigno (escrituras server-side + apps sin header aún).
- Triggers compartidos de `orders` **sin scopear por tenant** (una sola DB para todo el ecosistema):
  - Carril **Caja/impresión**: `create_print_jobs_for_order` (imprimiría en cocina de 7Tres7 con pedido ajeno), stats, sorteo, lucy.
  - Carril **Cadete OK**: matcheo de **zonas** (`match_zone_by_coords` es global, sin `business_id`), vespa.

---

## Etapa A — Aislar los triggers compartidos de `orders` por tenant
*Pre-requisito duro: sin esto, un pedido ajeno en `orders` imprime / mis-asigna zona en 7Tres7.*

- **A1 · Zonas por tenant (carril Cadete OK) — ✅ COMPLETO 14-jul-2026.** Las 3 piezas:
  1. **Trigger `fn_enforce_zone_turno_rule`** → rutea a `fn_detect_zone_for_business(lat,lng,business_id)`
     (mig `94_zonas_scope_por_tenant.sql` APLICADA). Smoke doble verde (regresión 15 coords reales = 0
     cambios · tenant ficticio = 0 zonas de 7Tres7) + verificación post-apply en vivo (trigger asignó Zona 0 correcta).
  2. **`match_zone_by_coords`** con 3er arg `p_business_id uuid DEFAULT NULL` (retrocompatible) — el vehículo
     scopeado para los edges (necesitan `outside_max_radius`, que `fn_detect_zone_for_business` no da).
  3. **Edges cableados y deployados**, cada uno con `business_id` explícito:
     - `process-geocode-queue` (v6): `business_id` del pedido en cola (`SELECT` por `order_id`), fail-soft +
       fail-loud (`console.warn` si null/error). Verificado dry_run: matcheó Zona 1 correcta, pedido real intacto.
     - `cotizar-flete` (ACTIVE): `business_id` del request. Verificado 2 http_post: 7Tres7 → Zona 1 + flete 500;
       ficticio → `fuera_de_cobertura` sin filtrar ninguna zona de 7Tres7. Read-only confirmado.
  - **Hallazgo A1 (por qué iba primero):** el guard manual de `cotizar-flete` tenía un **falso negativo latente**
    — con el match GLOBAL, una zona de radio menor de OTRO negocio podía shadowear la cobertura propia y marcar
    `fuera_de_cobertura` de más. Evidencia concreta: sin scoping, el multi-tenant no solo *filtra* mal, *cotiza* mal.
- **A2 · Impresión por tenant (carril Caja)** — mig `93_print_trigger_scope_por_tenant.sql` YA escrita
  y **parqueada** (no aplicada). Se aplica al tocar Caja. Scope `printers WHERE business_id = NEW.business_id`.
  Verificado seguro (las 4 impresoras activas de 7Tres7 tienen `business_id`).
- **A3 · Resto de triggers 7Tres7-específicos — ✅ COMPLETO 14-jul-2026** (mig `95_a3_guards_sorteo_y_lucy.sql`).
  Auditados 4, con veredicto verificado en código:
  - `auto_release_dining_table` → **(a) ya seguro**: guard por `table_id` (VERDE=delivery, `table_id` NULL).
  - `fn_vespa_capture_corrections` → **(a) ya seguro**: el stamp `BEFORE INSERT` (`fn_stamp_merchant_vespa`) deriva `merchant_id` del `business_id` del pedido → corrección de VERDE queda atribuida a VERDE.
  - `fn_notify_sorteo_on_confirmed` → **(b) blindado**: guard por tenant en el `WHEN` (era por campos = implícito).
  - `orders_to_lucy_addresses` → **(b) blindado**: early return antes de la parte Lucy (local/zonas/surcharge
    hardcodeados + tabla sin tenant). El sync a `customers` (Parte 1, genérico) sigue corriendo para todos.
  - Smoke doble verde: NULL (histórico 7Tres7) corre Lucy · VERDE real la saltea.
  - **⚠️ Hallazgo (lo cazó el smoke):** `orders.business_id` NO está backfilleado — **3147 pedidos NULL**
    (feb–jun, todos 7Tres7). Los guards son **NULL-tolerantes** (NULL=7Tres7; solo saltea un tenant
    conocido no-null ≠ d162fbc2). **Backfill de `orders.business_id` = deuda de Etapa C** (RLS enforcing
    lo exige `NOT NULL`; hacerlo con `session_replication_role=replica` para no disparar ~3147 reprints/stats/events).

## Etapa B — Cerrar la observabilidad de la sombra
- **B1 · Headers `x-app`/`x-business-id` en Online, Mozo, Admin** (los 3 que faltan) → cierran el `sin_claim` residual. *(Cross-repo.)*
- **B2 · Leer `v_rls_shadow_daily`** unos días → confirmar residual = solo escritura server-side + 0 cross-tenant.
- **B3 · Confirmar el efecto del pendrive** (print-server actualizado 14-jul) en el shadow del 15-jul.

## Etapa C — RLS: de sombra a enforcing (F0 etapa 2 → 3)
- **C0 · Backfill de `orders.business_id`** (deuda descubierta en A3): **3147 pedidos NULL** (feb–jun, todos
  7Tres7) → `UPDATE orders SET business_id = d162fbc2 WHERE business_id IS NULL` con **`SET LOCAL
  session_replication_role='replica'`** (evita disparar ~3147 reprints/stats/events) → luego `business_id NOT NULL`.
  Pre-requisito de RLS enforcing (las políticas por tenant necesitan la columna poblada). Idéntico patrón al backfill F0 etapa 1.
- **C1 · Doble-login transitorio** en Cadete/Online: phone-login → identidad autenticada
  (Supabase Auth + JWT con `business_id`/membership vía `cadete_business_terms`), sin lockouts.
- **C2 · Políticas RLS de aislamiento** por `business_id` (patrón `auth.jwt()`/header) sobre las tablas core, sin romper el tenant actual.
- **C3 · Flip a enforcing** en ventana supervisada (local cerrado) con rollback listo.

## Etapa D — Onboarding real de VERDE
- **D1 · Alta de VERDE** vía onboarding self-service (`insert_merchant`): business_config + zonas propias + encargado.
- **D2 · El puente VERDE→Cadete OK** (`Verdu-App/docs/PUENTE-CADETE-OK.md`): pedido online confirmado de
  VERDE → evento → edge → `orders` con `business_id` de VERDE → el cadete opera con la app de siempre.
  *Este endpoint de intake ES la Fase 3 del roadmap con el primer caso real.*
- **D3 · Webhook de vuelta** a VERDE (estados) + smoke end-to-end con un pedido real de prueba.

## Etapa E — El cadete multi-negocio (la tesis del producto)
*El plan NO está completo con D (aislamiento entre negocios). Está completo con E (validar la tesis:
el cadete es el motor de adquisición). **Ningún negocio #3 antes de E1.***

- **E1 · Primer cadete multi-negocio real:** con VERDE operando, la flota de 7Tres7 sirve pedidos de
  VERDE en horas muertas → un cadete con **2 relaciones activas en `cadete_business_terms`**, probado con gente propia.
- **E2 · Resolver las fricciones ya identificadas en la auditoría de Fase 2:** headers con un solo
  `x-business-id`, settlements por negocio, vista Fleet, **privacidad entre tenants del mismo cadete**.
- **E3 · Primer cadete independiente externo de Pico** con 2+ negocios asociados — el piloto de la tesis de adquisición.

**Principio:** VERDE valida el **aislamiento** entre negocios; la Etapa E valida la **tesis del producto**
(cadete = motor de adquisición). El norte del plan es E, no D.

---

## Gates (nada pasa sin dale explícito de Nico)
- `A→B`: triggers scopeados + smoke verde.
- `B→C`: shadow 100% limpio + headers completos.
- `C→D`: RLS enforcing sin romper 7Tres7 (ventana supervisada).

## Reglas de riesgo
- Todo cambio de trigger con **smoke transaccional** (BEGIN→ROLLBACK), **cero pedidos sintéticos
  committeados** (disparan print físico — regla `feedback_no_test_orders_en_7tres7`).
- **Smoke doble obligatorio en A1** (y análogo en cambios de zona): (a) pedido fake de business_id
  ficticio → zonifica contra SUS zonas o NULL honesto, **jamás** contra las de 7Tres7; (b) **regresión
  7Tres7**: re-matchear 10-15 coords de pedidos reales de la última semana → zona resultante **idéntica**
  a la asignada, ni un cambio.
- RLS enforcing solo en ventana con local cerrado + rollback listo.
- Cambios cross-repo (headers B1, puente D2) se coordinan con sus repos (Online/Mozo/Admin/Verdu-App).
- Al modificar un cliente/función compartida, listar TODOS sus llamadores (REGLA 4 del CLAUDE.md) — el radio de impacto es la lista de consumidores, no el archivo tocado.

## Criterios (aprendidos en Etapa A — aplican a todo el multi-tenant)
- **Todo trigger/función sobre tablas COMPARTIDAS declara a qué tenant sirve** — guard explícito o
  scoping por `business_id`, **NUNCA implícito** (por campos que "hoy son 7Tres7-only"). Un guard implícito
  es un falso positivo esperando a un 2º tenant.
- **UUID hardcodeado en un guard RESTRICTIVO de un subsistema tenant-específico = correcto y honesto**
  (ej: Lucy/sorteo, que geográfica o funcionalmente SON de 7Tres7). Lo **prohibido** sigue siendo el
  hardcode como **default de estampado** (eso enmascara bugs; ver `feedback_fail_open_enmascara_bugs`).
- **NULL-tolerancia mientras `orders.business_id` no esté backfilleado:** un pedido sin estampar ES del
  tenant único (7Tres7) → los guards tratan `NULL` como 7Tres7 y solo excluyen un tenant CONOCIDO y
  distinto (no-null ≠ d162fbc2). Deja de importar cuando se salde la deuda de backfill (Etapa C).
