-- ============================================================
-- Sprint 2.5 — RPC set_order_delivery_position (swap automatico)
-- ============================================================
-- Permite a Nico cambiar manualmente la posicion de despacho de
-- un pedido desde el sidebar del detalle en Caja. Si la nueva
-- posicion ya esta ocupada por OTRO pedido del MISMO cadete activo,
-- hace SWAP atomico: el otro pedido recibe la posicion anterior.
--
-- Casos:
-- 1. Pedido A (pos=2) -> nueva pos=5, sin conflicto -> simple UPDATE.
-- 2. Pedido A (pos=2) -> nueva pos=3, conflicto con pedido B (pos=3,
--    mismo cadete, activo) -> SWAP: A pasa a 3, B pasa a 2.
-- 3. Pedido A sin driver_id -> RAISE EXCEPTION (no tiene sentido
--    posicionar sin cadete).
-- 4. Pedido A sin delivery_order previo -> simple UPDATE a nueva
--    posicion (sin swap, ese slot estaba libre).
--
-- Idempotente: si la nueva pos == pos actual, no hace nada (return false).
--
-- SECURITY DEFINER por consistencia con dispatch_orders_batch.
-- ============================================================

CREATE OR REPLACE FUNCTION public.set_order_delivery_position(
  p_order_id uuid,
  p_new_position int
)
RETURNS TABLE (
  changed boolean,
  swapped_with_order_id uuid,
  old_position int,
  new_position int
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_order record;
  v_conflict_id uuid;
  v_conflict_old_pos int;
BEGIN
  SET LOCAL lock_timeout = '5s';

  -- Validacion basica
  IF p_new_position IS NULL OR p_new_position < 1 THEN
    RAISE EXCEPTION 'INVALID_POSITION: la nueva posicion debe ser >= 1';
  END IF;

  -- Lockear el pedido + leer estado actual
  SELECT id, driver_id, delivery_order, delivered_at
  INTO v_order
  FROM public.orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ORDER_NOT_FOUND: pedido % no existe', p_order_id;
  END IF;

  IF v_order.driver_id IS NULL THEN
    RAISE EXCEPTION 'NO_DRIVER: el pedido % no tiene cadete asignado', p_order_id;
  END IF;

  IF v_order.delivered_at IS NOT NULL THEN
    RAISE EXCEPTION 'ALREADY_DELIVERED: no se puede reposicionar un pedido entregado';
  END IF;

  -- Idempotente: si la posicion ya es la pedida, no hace nada
  IF v_order.delivery_order = p_new_position THEN
    RETURN QUERY SELECT false, NULL::uuid, v_order.delivery_order, p_new_position;
    RETURN;
  END IF;

  -- Buscar conflicto: otro pedido del MISMO cadete con esa posicion, activo
  SELECT id, delivery_order
  INTO v_conflict_id, v_conflict_old_pos
  FROM public.orders
  WHERE driver_id = v_order.driver_id
    AND delivery_order = p_new_position
    AND delivered_at IS NULL
    AND id <> p_order_id
  FOR UPDATE;

  IF FOUND THEN
    -- SWAP: liberar primero la posicion del otro pedido para no
    -- violar el UNIQUE index durante la transicion.
    -- Estrategia: setear el conflict a NULL temporalmente, mover
    -- el target, despues setear el conflict al valor antiguo.
    UPDATE public.orders SET delivery_order = NULL WHERE id = v_conflict_id;
    UPDATE public.orders SET delivery_order = p_new_position WHERE id = p_order_id;
    UPDATE public.orders SET delivery_order = v_order.delivery_order WHERE id = v_conflict_id;

    RETURN QUERY SELECT true, v_conflict_id, v_order.delivery_order, p_new_position;
  ELSE
    -- Sin conflicto: UPDATE simple
    UPDATE public.orders SET delivery_order = p_new_position WHERE id = p_order_id;
    RETURN QUERY SELECT true, NULL::uuid, v_order.delivery_order, p_new_position;
  END IF;
END;
$$;

COMMENT ON FUNCTION public.set_order_delivery_position IS
  'Sprint 2.5: cambia delivery_order de un pedido con swap automatico si la posicion esta ocupada por otro pedido activo del mismo cadete. Devuelve (changed, swapped_with_order_id, old_position, new_position). Idempotente.';
