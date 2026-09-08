-- =============================================================================
-- Migración 149 — delivery_undo: DESHACER ENTREGA (auto Y manual) atado a la sesión
-- 8-sep-2026 · laudo Nico: ventana 15 minutos desde delivered_at · bloqueado si el
-- pedido ya está en un cierre (delivery_settlements.order_ids @> {id}).
--
-- EL AGUJERO QUE CIERRA
--   autodeliver_undo(p_order_id) (mig 65) era SECURITY DEFINER + grant anon SIN verificar
--   quién llama: cualquiera con la anon key podía des-entregar CUALQUIER pedido de
--   CUALQUIER tenant (y descontar total_deliveries del cadete). Se DROPEA acá.
--
-- EL MODELO DE CONFIANZA (mismo que el login / mig 148)
--   · cadete: staff.id + teléfono + session_epoch VIVO (la sesión que reclamó la cuenta)
--     y el pedido tiene que ser SUYO (orders.driver_id).
--   · encargado/a: staff.id + teléfono + mismo business_id que el pedido (re-PIN por
--     apertura, sin epoch — su sesión no lo tiene).
--   · si viaja el claim x-business-id, tiene que coincidir con el negocio del staff.
--
-- REGLAS (RAISE EXCEPTION claro → la app lo muestra en un toast ruidoso)
--   · delivered_at NULL / status ≠ delivered → nada que deshacer
--   · más de 15 min desde delivered_at → NO (pedile al encargado)
--   · ya liquidado en un cierre → NO (regla de plata: un cierre no se toca desde acá)
--
-- QUÉ HACE: status='delivering', delivered_at=NULL, staff.total_deliveries-1 (del driver).
--   El evento delivery_events 'undone' lo inserta el trigger trg_orders_human_undo
--   (mig 119/138) — el motor de auto-entregado NO vuelve a marcar ese pedido (guard
--   undone > rearmed). Por eso la app avisa: "marcá Entregado a mano".
--   Verificado: create_print_jobs_for_order v7 solo imprime en pending/draft →
--   confirmed/preparing → delivered→delivering NO reimprime. trg_orders_protect_delivered
--   (mig 138) solo aplica delivered→delivered → no interfiere.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.delivery_undo(
  p_order_id     uuid,
  p_staff_id     uuid,
  p_phone_digits text,
  p_epoch        integer DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  s        record;
  o        record;
  v_digits text;
  v_claim  uuid;
  v_closed boolean;
  v_age    interval;
BEGIN
  IF p_order_id IS NULL OR p_staff_id IS NULL THEN
    RAISE EXCEPTION 'Sesión incompleta: volvé a entrar a la app';
  END IF;
  v_digits := regexp_replace(COALESCE(p_phone_digits, ''), '[^0-9]', '', 'g');
  IF length(v_digits) < 8 THEN
    RAISE EXCEPTION 'Sesión incompleta: volvé a entrar a la app';
  END IF;

  SELECT id, name, lower(COALESCE(role, '')) AS role, business_id, session_epoch
    INTO s
    FROM staff
   WHERE id = p_staff_id AND is_active = true
     AND regexp_replace(COALESCE(phone, ''), '[^0-9]', '', 'g') = v_digits;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sesión no válida: volvé a entrar a la app';
  END IF;

  IF s.role = 'cadete' THEN
    IF p_epoch IS NULL OR s.session_epoch IS DISTINCT FROM p_epoch THEN
      RAISE EXCEPTION 'Tu sesión venció (entraste desde otro dispositivo). Volvé a entrar.';
    END IF;
  ELSIF s.role NOT IN ('encargado', 'encargada') THEN
    RAISE EXCEPTION 'Solo el cadete del pedido o un encargado pueden deshacer una entrega';
  END IF;

  v_claim := fn_business_claim();
  IF v_claim IS NOT NULL AND v_claim IS DISTINCT FROM s.business_id THEN
    RAISE EXCEPTION 'Sesión de otro negocio: volvé a entrar a la app';
  END IF;

  SELECT id, order_number, driver_id, business_id, status, delivered_at
    INTO o
    FROM orders
   WHERE id = p_order_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pedido no encontrado';
  END IF;
  IF o.business_id IS DISTINCT FROM s.business_id THEN
    RAISE EXCEPTION 'Ese pedido no es de tu negocio';
  END IF;
  IF s.role = 'cadete' AND o.driver_id IS DISTINCT FROM s.id THEN
    RAISE EXCEPTION 'El pedido #% no es tuyo (lo tiene otro cadete)', o.order_number;
  END IF;
  IF o.delivered_at IS NULL OR o.status::text <> 'delivered' THEN
    RAISE EXCEPTION 'El pedido #% no figura entregado — no hay nada que deshacer', o.order_number;
  END IF;

  v_age := now() - o.delivered_at;
  IF v_age > interval '15 minutes' THEN
    RAISE EXCEPTION 'Pasaron más de 15 minutos desde la entrega del #% (hace % min) — pedile al encargado que lo corrija',
      o.order_number, floor(extract(epoch FROM v_age) / 60)::int;
  END IF;

  SELECT EXISTS (SELECT 1 FROM delivery_settlements ds WHERE ds.order_ids @> ARRAY[o.id]) INTO v_closed;
  IF v_closed THEN
    RAISE EXCEPTION 'El pedido #% ya está en un cierre de turno — no se puede deshacer', o.order_number;
  END IF;

  UPDATE orders SET status = 'delivering', delivered_at = NULL WHERE id = o.id;
  -- 'undone' lo inserta trg_orders_human_undo (mig 119/138): el motor no re-marca este pedido.

  IF o.driver_id IS NOT NULL THEN
    UPDATE staff SET total_deliveries = greatest(COALESCE(total_deliveries, 0) - 1, 0) WHERE id = o.driver_id;
  END IF;

  RETURN jsonb_build_object('ok', true, 'order_id', o.id, 'order_number', o.order_number,
                            'undone_by', s.id, 'role', s.role);
END;
$$;

REVOKE ALL ON FUNCTION public.delivery_undo(uuid, uuid, text, integer) FROM public;
GRANT EXECUTE ON FUNCTION public.delivery_undo(uuid, uuid, text, integer) TO anon, authenticated, service_role;

COMMENT ON FUNCTION public.delivery_undo(uuid, uuid, text, integer) IS
  'Deshacer entrega (auto o manual) — 15 min desde delivered_at, bloqueado si está en un cierre; caller = driver del pedido (sesión viva) o encargado del mismo negocio. Mig 149.';

-- La RPC vieja sin verificación del caller se RETIRA (único llamador: app cadete, que pasa a delivery_undo en v188).
DROP FUNCTION IF EXISTS public.autodeliver_undo(uuid);

-- SMOKE (ejecutado 8-sep dentro de un DO con RAISE final = rollback total, fixture ZZTEST en grupo-pico):
--   teléfono/epoch falsos → "Sesión no válida" · otro cadete → "no es tuyo" · >15 min → rechazo con minutos ·
--   en cierre → rechazo · OK → delivering + delivered_at NULL + undone en delivery_events + total_deliveries-1.
-- ROLLBACK: recrear autodeliver_undo de la mig 65 (sin el INSERT de undone, mig 119) y DROP delivery_undo.
