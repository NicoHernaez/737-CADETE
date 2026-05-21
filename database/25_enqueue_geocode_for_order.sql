-- ============================================================
-- Sprint 1.3+ — Helper enqueue_geocode_for_order(p_order_id)
-- ============================================================
-- Variante manual del trigger_assign_zone_on_insert para uso de
-- mantenimiento. Util cuando Vespa o el operador detectan que una
-- direccion debe re-geocodearse (ej: el cliente corrigio la dir
-- post-creacion, una zona se ajusto, etc).
--
-- DECISION DE DISENO: NO esta refactorizado para que el trigger
-- llame a esta helper. Mantenemos las dos rutas independientes:
-- - Trigger usa NEW (in-memory, los datos vienen del INSERT mismo)
-- - Helper hace SELECT por id (la fila ya esta commiteada y puede
--   haber cambiado desde el INSERT original)
-- Mismo gating, diferente fuente de datos. Duplicacion controlada
-- > acoplamiento innecesario.
--
-- DIFERENCIA OPERATIVA con el trigger:
-- - Sin EXCEPTION handler: si geocode_queue falla, el llamador
--   manual debe enterarse. No es fire-and-forget como el trigger.
-- - Devuelve boolean: true=encolado, false=skipped por gating.
--   Permite al llamador saber si la accion tuvo efecto.
-- ============================================================

CREATE OR REPLACE FUNCTION public.enqueue_geocode_for_order(p_order_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_order record;
BEGIN
  SELECT delivery_type, delivery_address, delivery_zone_id
  INTO v_order
  FROM public.orders
  WHERE id = p_order_id;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  IF v_order.delivery_type IS DISTINCT FROM 'delivery' THEN
    RETURN false;
  END IF;

  IF v_order.delivery_address IS NULL OR TRIM(v_order.delivery_address) = '' THEN
    RETURN false;
  END IF;

  IF v_order.delivery_zone_id IS NOT NULL THEN
    RETURN false;
  END IF;

  INSERT INTO public.geocode_queue (order_id, address)
  VALUES (p_order_id, TRIM(v_order.delivery_address))
  ON CONFLICT (order_id) WHERE status IN ('pending', 'processing')
  DO NOTHING;

  RETURN true;
END;
$$;

COMMENT ON FUNCTION public.enqueue_geocode_for_order IS
  'Helper manual para encolar un pedido en geocode_queue. Mismo gating que el trigger pero lee la fila por id. Devuelve true=encolado, false=skipped. Sin exception handler (NO fire-and-forget).';
