-- =====================================================================================
-- 71_backfill_business_id_open_orders.sql
-- Tanda 1 · Paso 1 del fix del auto-entregado (ver docs/AUTODELIVER-BUSINESSID-FIX.md).
--
-- CONTEXTO: los 3182 pedidos tienen business_id NULL (única tabla del esquema sin estampar).
-- Por eso fn_autodeliver_config(NULL) cae a defaults (enabled:false) y el auto-entregado nunca
-- pudo dispararse. Este backfill estampa SOLO los pedidos ABIERTOS (los que el evaluador podría
-- necesitar), al único merchant existente (7Tres7 = d162fbc2 = fn_singleton_business_id()).
--
-- ALCANCE DELIBERADO: NO toca los 3147 pedidos cerrados (delivered/cancelled). Esos van en una
-- pasada off-hours aparte (batches + update_orders_updated_at desactivado) por consistencia
-- multi-tenant futura — NO son necesarios para el auto-entregado.
--
-- SEGURIDAD (dry-run 2026-06-24, BEGIN→UPDATE→medir→ROLLBACK sobre los 35 order_ids reales):
--   - 0 print_jobs nuevos  → create_print_jobs_for_order NO reimprime (su guard exige cambio de
--     status; un UPDATE de solo business_id no cambia status).
--   - 0 business_events nuevos → fn_order_to_event NO emite (sus ramas miran status/driver_id/etc).
--   - update_customer_stats NO recalcula (guard: NEW.status='delivered' AND OLD!='delivered').
--   Único efecto colateral: update_orders_updated_at bumpea updated_at en 35 filas + 35 broadcasts
--   realtime (churn despreciable). No toca plata.
--
-- IDEMPOTENTE: el WHERE business_id IS NULL hace que re-correrla no haga nada.
-- =====================================================================================

UPDATE orders
SET business_id = 'd162fbc2-7dfc-4afb-88d0-75c491876ca5'   -- 7Tres7, único merchant = fn_singleton_business_id()
WHERE status IN ('pending','confirmed','preparing','delivering','ready')
  AND business_id IS NULL;

-- Verificación esperada post-apply (correr aparte):
--   select count(*) from orders
--   where status in ('pending','confirmed','preparing','delivering','ready') and business_id is null;
--   -> debe dar 0.
