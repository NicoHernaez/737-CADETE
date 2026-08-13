-- ============================================================
-- Migration 138 — guard de la clase "re-marcar un delivered es invisible"
-- 13-ago-2026 · dale de Nico (diagnóstico #5527: WebView suspendido con
-- Realtime muerto → UI cacheada con botón ENTREGADO → pisó delivered_at
-- +37 min y contó doble total_deliveries, sin dejar rastro en ningún lado)
-- ============================================================
-- Tres capas (las de app van en Caja v30 y Cadete v180, mismo cierre):
--   1. DB (esta mig): delivered→delivered con delivered_at distinto →
--      se PRESERVA el timestamp original + evento re_marked RUIDOSO en
--      delivery_events. Cubre APKs viejos que nunca se actualizan.
--   2. App cadete: UPDATE condicional .neq(status,'delivered') + select();
--      0 filas → toast + SIN incremento de total_deliveries.
--   3. Caja markDelivered: ídem condicional + refresh.
-- GATE verificado: deshacer→re-marcar legítimo sigue pasando (el undo deja
-- status≠delivered y delivered_at NULL → el guard no aplica).
--
-- + Sugerencia aprobada "undo de mostrador": delivery_events.delivery_type
--   para que un undone de pickup/salón no vuelva a parecer anomalía de delivery.

alter table delivery_events add column if not exists delivery_type text;
comment on column delivery_events.delivery_type is
  'Tipo del pedido al momento del evento (delivery/pickup/local) — un undone de mostrador no es anomalía de delivery';

-- Undo humano ahora registra el tipo (resto byte-idéntico)
CREATE OR REPLACE FUNCTION public.fn_order_human_undo_capture()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF COALESCE(current_setting('cadete.autodeliver', true), '') = 'true' THEN
    RETURN NEW;
  END IF;
  INSERT INTO delivery_events(order_id, driver_id, business_id, event_type, decided_by, delivery_type, created_at)
  VALUES (NEW.id, NEW.driver_id, NEW.business_id, 'undone', 'human_undo', NEW.delivery_type, clock_timestamp());
  RETURN NEW;
END; $function$;

-- Guard: preservar delivered_at + rastro re_marked
CREATE OR REPLACE FUNCTION public.fn_protect_delivered_at()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
BEGIN
  IF OLD.status = 'delivered' AND NEW.status = 'delivered'
     AND OLD.delivered_at IS NOT NULL
     AND NEW.delivered_at IS DISTINCT FROM OLD.delivered_at THEN
    NEW.delivered_at := OLD.delivered_at;
    BEGIN
      INSERT INTO delivery_events(order_id, driver_id, business_id, event_type, decided_by, delivery_type, created_at)
      VALUES (NEW.id, NEW.driver_id, NEW.business_id, 're_marked', 'db_guard', NEW.delivery_type, clock_timestamp());
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 're_marked event failed for order %: %', NEW.id, SQLERRM;
    END;
  END IF;
  RETURN NEW;
END; $function$;

DROP TRIGGER IF EXISTS trg_orders_protect_delivered ON orders;
CREATE TRIGGER trg_orders_protect_delivered
  BEFORE UPDATE OF status, delivered_at ON orders
  FOR EACH ROW EXECUTE FUNCTION public.fn_protect_delivered_at();

-- Verificación (ejecutada 13-ago, fixture GP draft, residuo cero):
-- re-marca con T2 → delivered_at quedó T1 + evento re_marked (delivery_type ✓)
-- undo (preparing + delivered_at NULL, evento undone con tipo ✓) → re-marca T3
-- → T3 aceptado sin re_marked (flujo legítimo intacto).
