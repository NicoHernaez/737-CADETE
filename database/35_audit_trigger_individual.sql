-- ============================================================================
-- Migration 35 — Audit trigger individual + coordinacion con dispatch batch
-- Sprint 3 Vector C.
-- ============================================================================
-- Razon: order_driver_changes solo se llenaba via dispatch_orders_batch
-- (Sprint 2.5). Las reasignaciones individuales desde Caja (UPDATE directo
-- a driver_id o assigned_to) no quedaban auditadas. Este trigger AFTER
-- UPDATE OF driver_id, assigned_to escribe source='individual' cuando hay
-- cambio real (IS DISTINCT FROM). Coordinado con el RPC batch via GUC
-- "cadete.skip_audit_trigger" para evitar duplicar filas batch+individual
-- en el mismo despacho.
--
-- Smoke tests aplicados:
--   (a) UPDATE driver_id NULL->Manuel       -> 1 row source='individual' OK
--   (b) UPDATE status only                  -> 0 rows nuevos OK
--   (c) UPDATE assigned_to NULL->Cami       -> +1 row, old/new assigned_to OK
--   (d) DO con SET LOCAL skip + UPDATE      -> 0 rows nuevos OK (skip funciona)
--   (e) Cleanup -> orden + audit a estado original
--
-- Verificacion e2e pendiente: primera invocacion real de dispatch_orders_batch
-- desde Caja debe escribir source='batch' y CERO source='individual' para
-- los mismos order_ids.

-- ---- 1. Funcion del trigger -------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_audit_order_driver_changes()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
BEGIN
  IF current_setting('cadete.skip_audit_trigger', true) = 'true' THEN
    RETURN NEW;
  END IF;

  IF (OLD.driver_id IS DISTINCT FROM NEW.driver_id)
     OR (OLD.assigned_to IS DISTINCT FROM NEW.assigned_to) THEN
    INSERT INTO public.order_driver_changes (
      order_id, old_driver_id, new_driver_id,
      old_assigned_to, new_assigned_to,
      changed_by, source, changed_at
    ) VALUES (
      NEW.id, OLD.driver_id, NEW.driver_id,
      OLD.assigned_to, NEW.assigned_to,
      COALESCE(NULLIF(current_setting('cadete.current_user_id', true), ''), 'caja'),
      'individual',
      now()
    );
  END IF;

  RETURN NEW;
END;
$$;

-- ---- 2. Trigger -------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_audit_order_driver_changes ON public.orders;
CREATE TRIGGER trg_audit_order_driver_changes
AFTER UPDATE OF driver_id, assigned_to ON public.orders
FOR EACH ROW
EXECUTE FUNCTION public.fn_audit_order_driver_changes();

-- ---- 3. dispatch_orders_batch redefinido con SET LOCAL skip -----------------
-- Cuerpo identico a Migration 31, unica diferencia: la linea SET LOCAL del
-- nuevo GUC justo despues del lock_timeout.
CREATE OR REPLACE FUNCTION public.dispatch_orders_batch(p_driver_id uuid, p_driver_name text, p_orders jsonb)
 RETURNS TABLE(order_id uuid, delivery_order integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
DECLARE
  v_batch_id uuid := gen_random_uuid();
  v_now timestamptz := now();
  v_order_ids uuid[];
  v_orders_count int;
  v_eligible_count int;
  v_distinct_orders_count int;
  v_distinct_seq_count int;
BEGIN
  SET LOCAL lock_timeout = '5s';
  SET LOCAL "cadete.skip_audit_trigger" = 'true';   -- Sprint 3 Vector C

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

  SELECT array_agg((elem->>'order_id')::uuid)
  INTO v_order_ids
  FROM jsonb_array_elements(p_orders) elem;

  SELECT COUNT(DISTINCT id) INTO v_distinct_orders_count FROM unnest(v_order_ids) id;
  IF v_distinct_orders_count <> v_orders_count THEN
    RAISE EXCEPTION 'DUPLICATE_ORDER_IDS: hay order_ids repetidos en el batch';
  END IF;

  SELECT COUNT(DISTINCT (elem->>'delivery_order')::int)
  INTO v_distinct_seq_count
  FROM jsonb_array_elements(p_orders) elem;

  IF v_distinct_seq_count <> v_orders_count THEN
    RAISE EXCEPTION 'DUPLICATE_DELIVERY_ORDER: los valores delivery_order deben ser unicos en el batch';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.staff
    WHERE id = p_driver_id AND is_active = true
  ) THEN
    RAISE EXCEPTION 'DRIVER_NOT_FOUND: cadete % no existe o esta inactivo', p_driver_id;
  END IF;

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

  INSERT INTO public.order_driver_changes (
    order_id, old_driver_id, new_driver_id,
    old_assigned_to, new_assigned_to,
    changed_by, source, batch_id, changed_at
  )
  SELECT
    o.id, o.driver_id, p_driver_id,
    o.assigned_to, p_driver_name,
    'caja', 'batch', v_batch_id, v_now
  FROM public.orders o
  WHERE o.id = ANY(v_order_ids);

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

  RETURN QUERY
  SELECT
    (elem->>'order_id')::uuid AS order_id,
    (elem->>'delivery_order')::int AS delivery_order
  FROM jsonb_array_elements(p_orders) elem
  ORDER BY (elem->>'delivery_order')::int ASC;
END;
$function$;
