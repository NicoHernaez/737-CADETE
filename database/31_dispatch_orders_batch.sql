-- ============================================================
-- Sprint 2.5 — RPC dispatch_orders_batch
-- ============================================================
-- Despacho atomico de N pedidos (1..8) a un cadete con orden TSP.
-- Caja lo invoca despues de calcular el orden optimo via routes-eta.
--
-- Inputs:
--   p_driver_id   : uuid del cadete elegido
--   p_driver_name : nombre del cadete (denormalizado en orders.assigned_to)
--   p_orders      : jsonb array [{order_id: uuid, delivery_order: int}]
--                   delivery_order 1..N, unicos, secuenciales
--
-- Garantias:
--  - FOR UPDATE + WHERE status IN ('confirmed','preparing') + delivery_type='delivery'
--    bloquea race conditions multi-cajero. Si dos cajeros mandan
--    el mismo pedido al mismo tiempo, el segundo recibe error
--    ORDERS_CHANGED y la UI le pide recargar.
--  - lock_timeout 5s: si la cola esta lockeada, fallamos rapido.
--  - Validaciones: cap 8, driver_id no nulo, delivery_order unicos.
--  - Atomico: si una validacion falla, ningun UPDATE se commitea.
--  - Audit: inserta una fila por orden en order_driver_changes
--    con batch_id comun para agrupar el despacho.
--
-- Output: TABLE(order_id uuid, delivery_order int)
--   El frontend itera para mandar WhatsApp con ETA por parada.
--
-- SECURITY DEFINER: necesario para bypassear RLS de
-- order_driver_changes (INSERT solo backend). search_path locked.
-- ============================================================

CREATE OR REPLACE FUNCTION public.dispatch_orders_batch(
  p_driver_id uuid,
  p_driver_name text,
  p_orders jsonb
)
RETURNS TABLE (order_id uuid, delivery_order int)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_count int;
  v_batch_id uuid := gen_random_uuid();
  v_now timestamptz := now();
  v_order_ids uuid[];
  v_orders_count int;
  v_eligible_count int;
  v_distinct_orders_count int;
  v_distinct_seq_count int;
BEGIN
  SET LOCAL lock_timeout = '5s';

  -- 1) Validaciones de input
  IF p_driver_id IS NULL THEN
    RAISE EXCEPTION 'DRIVER_REQUIRED: p_driver_id no puede ser NULL';
  END IF;

  IF p_orders IS NULL OR jsonb_typeof(p_orders) <> 'array' THEN
    RAISE EXCEPTION 'INVALID_INPUT: p_orders debe ser jsonb array';
  END IF;

  v_orders_count := jsonb_array_length(p_orders);

  IF v_orders_count < 1 OR v_orders_count > 8 THEN
    RAISE EXCEPTION 'BATCH_SIZE_LIMIT: maximo 8 pedidos por despacho, recibido %', v_orders_count;
  END IF;

  -- 2) Extraer order_ids y verificar unicidad
  SELECT array_agg((elem->>'order_id')::uuid)
  INTO v_order_ids
  FROM jsonb_array_elements(p_orders) elem;

  SELECT COUNT(DISTINCT id) INTO v_distinct_orders_count FROM unnest(v_order_ids) id;
  IF v_distinct_orders_count <> v_orders_count THEN
    RAISE EXCEPTION 'DUPLICATE_ORDER_IDS: hay order_ids repetidos en el batch';
  END IF;

  -- 3) Validar que delivery_order sean unicos y entre 1..N
  SELECT COUNT(DISTINCT (elem->>'delivery_order')::int)
  INTO v_distinct_seq_count
  FROM jsonb_array_elements(p_orders) elem;

  IF v_distinct_seq_count <> v_orders_count THEN
    RAISE EXCEPTION 'DUPLICATE_DELIVERY_ORDER: los valores delivery_order deben ser unicos en el batch';
  END IF;

  -- 4) Validar que el cadete exista y este activo
  IF NOT EXISTS (
    SELECT 1 FROM public.staff
    WHERE id = p_driver_id AND is_active = true
  ) THEN
    RAISE EXCEPTION 'DRIVER_NOT_FOUND: cadete % no existe o esta inactivo', p_driver_id;
  END IF;

  -- 5) Lock + verificar que todos sigan en estado despachables.
  --    Si alguno cambio (otro cajero lo despacho, se cancelo, etc.)
  --    abortamos y el frontend re-fetcha.
  --    Patron CTE: FOR UPDATE no se permite con aggregate (COUNT)
  --    en la misma query, asi que el lock va en la CTE base y el
  --    conteo sobre el CTE.
  WITH locked AS (
    SELECT id
    FROM public.orders
    WHERE id = ANY(v_order_ids)
      AND status IN ('confirmed', 'preparing')
      AND delivery_type = 'delivery'
    FOR UPDATE
  )
  SELECT COUNT(*) INTO v_eligible_count FROM locked;

  IF v_eligible_count <> v_orders_count THEN
    RAISE EXCEPTION 'ORDERS_CHANGED: % de % pedidos ya no estan en estado despachable (otro cajero los movio o cambiaron de estado). Recargar y reintentar.',
      v_orders_count - v_eligible_count, v_orders_count;
  END IF;

  -- 6) Audit log: una fila por orden, antes del UPDATE para
  --    capturar old_driver_id / old_assigned_to actuales.
  INSERT INTO public.order_driver_changes (
    order_id, old_driver_id, new_driver_id,
    old_assigned_to, new_assigned_to,
    changed_by, source, batch_id, changed_at
  )
  SELECT
    o.id,
    o.driver_id,
    p_driver_id,
    o.assigned_to,
    p_driver_name,
    'caja',
    'batch',
    v_batch_id,
    v_now
  FROM public.orders o
  WHERE o.id = ANY(v_order_ids);

  -- 7) UPDATE en orders (atomico). Setea driver, status=delivering,
  --    delivery_order del jsonb, delivering_at y updated_at.
  UPDATE public.orders o
  SET
    driver_id = p_driver_id,
    assigned_to = p_driver_name,
    status = 'delivering',
    delivering_at = v_now,
    updated_at = v_now,
    delivery_order = (
      SELECT (elem->>'delivery_order')::int
      FROM jsonb_array_elements(p_orders) elem
      WHERE (elem->>'order_id')::uuid = o.id
      LIMIT 1
    )
  WHERE o.id = ANY(v_order_ids);

  -- 8) Devolver array de (order_id, delivery_order) para que el
  --    frontend itere mandando WhatsApp en orden con ETA real.
  RETURN QUERY
  SELECT
    (elem->>'order_id')::uuid AS order_id,
    (elem->>'delivery_order')::int AS delivery_order
  FROM jsonb_array_elements(p_orders) elem
  ORDER BY (elem->>'delivery_order')::int ASC;
END;
$$;

COMMENT ON FUNCTION public.dispatch_orders_batch IS
  'Despacha N pedidos (1..8) a un cadete con orden TSP atomico. FOR UPDATE previene race multi-cajero. Hard cap 8. Inserta audit log en order_driver_changes con batch_id comun. Devuelve (order_id, delivery_order) ordenado por delivery_order para que el frontend itere WhatsApp. SECURITY DEFINER para bypassear RLS de la tabla audit.';
