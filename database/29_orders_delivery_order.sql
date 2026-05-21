-- ============================================================
-- Sprint 2.5 — Columna orders.delivery_order
-- ============================================================
-- Orden de despacho dentro de un batch (TSP). NULL para pedidos
-- despachados individualmente o sin batch. Cuando Caja invoca el
-- RPC dispatch_orders_batch (migration 31), se setea el indice
-- 1..N segun el orden optimo calculado por la edge routes-eta.
--
-- Usos:
-- - App cadete (737-CADETE) ordena su lista de pendientes por
--   delivery_order ASC. Pedidos individuales sin orden (NULL)
--   quedan al final via COALESCE.
-- - Vespa Sprint 4 lo va a usar como training data: comparar el
--   orden TSP de Google vs el orden real en que Nico lo despacho
--   o el cadete lo entrego.
--
-- Sin indice: las queries siempre filtran primero por driver_id
-- (que ya tiene su indice), el sort es sobre ~5 filas max por
-- cadete activo. No vale agregar overhead de escritura por un
-- ordenamiento sobre tan poca data.
-- ============================================================

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS delivery_order INT;

COMMENT ON COLUMN public.orders.delivery_order IS
  'Posicion 1..N en el batch de despacho TSP (dispatch_orders_batch). NULL para pedidos despachados individualmente. La app cadete ordena su lista por este campo con COALESCE al final para los sin orden.';
