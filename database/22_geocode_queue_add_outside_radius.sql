-- ============================================================
-- Sprint 1.2 (prep) — Columna result_outside_max_radius
-- ============================================================
-- Flag boolean para marcar pedidos cuyo punto cayo al fallback de
-- la zona mas grande (es decir: esta FUERA de toda zona circular
-- activa). Senal para Vespa: revisar si esos pedidos deberian
-- aceptarse o no.
--
-- Por que columna y no last_error='OUT_OF_COVERAGE':
-- - Query-friendly: COUNT(*) FILTER (WHERE result_outside_max_radius)
-- - No mezcla flag con campo de error (last_error queda libre para
--   errores reales de la edge: timeouts, status Google != OK, etc).
-- - Vespa puede filtrar sin parsear strings.
-- ============================================================

ALTER TABLE public.geocode_queue
  ADD COLUMN IF NOT EXISTS result_outside_max_radius boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.geocode_queue.result_outside_max_radius IS
  'TRUE cuando el geocoder dio coords pero ninguna zona activa contiene el punto -> fallback a la zona mas grande. Senal para Vespa: pedido potencialmente fuera de cobertura.';
