-- ============================================================
-- Sprint 1.3 — Trigger assign_zone_on_insert sobre orders
-- ============================================================
-- AFTER INSERT en orders: encola en geocode_queue cuando el pedido
-- es delivery, tiene direccion no vacia y no tiene zone_id manual.
--
-- Decisiones de diseno:
-- - Funcion separada del trigger (trigger_assign_zone_on_insert)
--   para poder invocarla manual desde mantenimiento si hace falta.
-- - AFTER INSERT (no BEFORE): garantiza que NEW.id ya existe y el
--   row es commiteable. Si la transaccion del INSERT rollbackea
--   downstream, el ON DELETE CASCADE limpia la queue solo.
-- - Fire-and-forget: el INSERT en geocode_queue va envuelto en
--   EXCEPTION WHEN OTHERS THEN RAISE WARNING + RETURN NEW. Si la
--   cola esta caida o lockeada, el INSERT en orders completa igual.
--   Caja/Online no pierde el pedido.
-- - ON CONFLICT DO NOTHING sobre el partial unique index. Si Caja
--   reintenta un INSERT por race condition, el segundo se ignora.
-- - SECURITY DEFINER + SET search_path: la funcion corre con
--   privilegios del owner (postgres = BYPASSRLS) para escribir en
--   geocode_queue (RLS enabled, zero policies). search_path
--   hardcoded previene search-path attacks (CVE clasico de
--   SECURITY DEFINER sin set explicito).
-- ============================================================

CREATE OR REPLACE FUNCTION public.trigger_assign_zone_on_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
BEGIN
  -- Gating: solo delivery con direccion no vacia y sin zona manual.
  -- IS DISTINCT FROM maneja NULL correctamente (!= devuelve NULL).
  IF NEW.delivery_type IS DISTINCT FROM 'delivery' THEN
    RETURN NEW;
  END IF;

  IF NEW.delivery_address IS NULL OR TRIM(NEW.delivery_address) = '' THEN
    RETURN NEW;
  END IF;

  IF NEW.delivery_zone_id IS NOT NULL THEN
    RETURN NEW;
  END IF;

  -- Fire-and-forget. Si la cola esta caida, el order se crea igual.
  BEGIN
    INSERT INTO public.geocode_queue (order_id, address)
    VALUES (NEW.id, TRIM(NEW.delivery_address))
    ON CONFLICT (order_id) WHERE status IN ('pending', 'processing')
    DO NOTHING;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'assign_zone_on_insert failed for order %: %', NEW.id, SQLERRM;
  END;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_orders_assign_zone ON public.orders;
CREATE TRIGGER trg_orders_assign_zone
  AFTER INSERT ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.trigger_assign_zone_on_insert();

COMMENT ON FUNCTION public.trigger_assign_zone_on_insert IS
  'Encola en geocode_queue cuando el pedido es delivery, address no vacia y sin zone_id manual. Fire-and-forget. SECURITY DEFINER para bypass de RLS de geocode_queue.';
