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

- **A1 · Zonas por tenant (carril Cadete OK)** — EN CURSO 14-jul.
  - Rutear el matcheo de zonas por tenant (patrón `fn_detect_zone_for_business`, ya usado por el auto-entregado).
  - Llamadores: `fn_enforce_zone_turno_rule` (trigger BEFORE UPDATE de orders), edge
    `process-geocode-queue`, edge `cotizar-flete` (tiene el guard multi-tenant anotado, falta cablearlo).
  - **✅ Migración `94_zonas_scope_por_tenant.sql` APLICADA 14-jul** (trigger → `fn_detect_zone_for_business`;
    `match_zone_by_coords` con 3er arg `p_business_id DEFAULT NULL` retrocompatible). Smoke doble verde
    (regresión 15 coords = 0 cambios · tenant ficticio = 0 zonas de 7Tres7) + verificación post-apply en vivo.
  - ⏳ **Pendiente (sub-paso edges, gate propio):** `process-geocode-queue` (primero, async/tolerante) y
    `cotizar-flete` pasan a llamar `match_zone_by_coords(lat,lng,business_id)`. Diff → vista → deploy → verificación con tráfico real por cada uno.
- **A2 · Impresión por tenant (carril Caja)** — mig `93_print_trigger_scope_por_tenant.sql` YA escrita
  y **parqueada** (no aplicada). Se aplica al tocar Caja. Scope `printers WHERE business_id = NEW.business_id`.
  Verificado seguro (las 4 impresoras activas de 7Tres7 tienen `business_id`).
- **A3 · Resto de triggers 7Tres7-específicos** — auditar y guardar: `lucy_addresses`, mesas del salón,
  `vespa_capture`. (El de sorteo ya tiene `WHEN` guard → no dispara para VERDE.)

## Etapa B — Cerrar la observabilidad de la sombra
- **B1 · Headers `x-app`/`x-business-id` en Online, Mozo, Admin** (los 3 que faltan) → cierran el `sin_claim` residual. *(Cross-repo.)*
- **B2 · Leer `v_rls_shadow_daily`** unos días → confirmar residual = solo escritura server-side + 0 cross-tenant.
- **B3 · Confirmar el efecto del pendrive** (print-server actualizado 14-jul) en el shadow del 15-jul.

## Etapa C — RLS: de sombra a enforcing (F0 etapa 2 → 3)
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
