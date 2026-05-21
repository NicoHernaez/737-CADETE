-- ============================================================
-- Sprint 2.5 — UNIQUE PARTIAL INDEX sobre (driver_id, delivery_order)
-- ============================================================
-- Defensa DB-level contra duplicacion de posiciones de despacho
-- dentro del mismo cadete. Filtra solo pedidos ACTIVOS (no
-- entregados) para que pedidos historicos con delivery_order
-- repetido no bloqueen.
--
-- WHERE clause completo:
-- - driver_id IS NOT NULL : solo pedidos asignados
-- - delivery_order IS NOT NULL : solo los que tienen posicion
-- - delivered_at IS NULL : solo los activos (no entregados)
--
-- Garantia: para cualquier cadete con N pedidos activos, los N
-- delivery_order son unicos. Si dispatch_orders_batch o el RPC
-- de swap intentan crear duplicado, el INSERT/UPDATE falla con
-- unique_violation y el frontend muestra error claro.
--
-- No hay backfill necesario porque al momento de aplicar esta
-- migration:
-- - delivery_order es columna recien creada (migration 29)
-- - todos los valores son NULL excepto smoke test ya cleaneado
-- - pedidos historicos pre-Sprint 2.5 tienen delivery_order NULL,
--   no entran al filtro WHERE
-- ============================================================

CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_driver_delivery_position_active
  ON public.orders (driver_id, delivery_order)
  WHERE driver_id IS NOT NULL
    AND delivery_order IS NOT NULL
    AND delivered_at IS NULL;

COMMENT ON INDEX public.idx_orders_driver_delivery_position_active IS
  'Sprint 2.5: garantiza unicidad de delivery_order por cadete entre pedidos activos. Permite duplicados en pedidos historicos entregados (delivered_at IS NOT NULL).';
