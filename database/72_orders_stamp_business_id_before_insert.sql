-- =====================================================================================
-- 72_orders_stamp_business_id_before_insert.sql
-- Tanda 1 · Paso 2 del fix del auto-entregado (ver docs/AUTODELIVER-BUSINESSID-FIX.md).
--
-- Trigger BEFORE INSERT en orders: si business_id viene NULL, lo estampa al merchant único vía
-- fn_singleton_business_id(). Cubre los 3 orígenes que crean pedidos sin business_id hoy:
-- Caja, Online y Mozo (verificado: Mozo crea pedidos de salón sin business_id).
--
-- SECURITY DEFINER: el INSERT lo hace anon (PostgREST); sin definer, si el RLS de business_config
-- bloquea el SELECT, fn_singleton_business_id() devuelve NULL y el bug reaparece. Definer garantiza
-- la lectura. SET search_path = 'public' es obligatorio en definer (mitiga schema hijack).
--
-- Solo actúa con NULL -> idempotente y NO pisa un business_id que el frontend ya mande (clave para
-- cuando Caja/Online empiecen a estampar de verdad — fin de la DEUDA multi-tenant).
--
-- DEUDA multi-tenant (registrada en docs/AUTODELIVER-BUSINESSID-FIX.md): fn_singleton_business_id()
-- es un puente single-tenant; con 2+ merchants agarra el más viejo a ciegas. El RAISE WARNING de
-- abajo lo hace ruidoso EXACTAMENTE cuando eso pase (hoy silencioso: 1 merchant). Fix de raíz =
-- Caja/Online/Mozo estampando business_id en el INSERT.
--
-- Verificado 2026-06-24 (INSERT en tx + ROLLBACK, sin rastro): NULL -> estampa d162fbc2;
-- business_id provisto distinto -> preservado; con 1 merchant no dispara warning.
-- =====================================================================================

CREATE OR REPLACE FUNCTION fn_orders_stamp_business_id()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE v_n_merchants int;
BEGIN
  IF NEW.business_id IS NULL THEN
    NEW.business_id := fn_singleton_business_id();
    SELECT count(*) INTO v_n_merchants FROM business_config;
    IF v_n_merchants > 1 THEN
      RAISE WARNING 'orders.business_id NULL en INSERT (order_number=%): estampado al singleton % por defecto. Con % merchants Caja/Online/Mozo deben estampar el business_id real en el INSERT.',
        NEW.order_number, NEW.business_id, v_n_merchants;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_orders_stamp_business_id ON orders;
CREATE TRIGGER trg_orders_stamp_business_id
  BEFORE INSERT ON orders
  FOR EACH ROW EXECUTE FUNCTION fn_orders_stamp_business_id();
