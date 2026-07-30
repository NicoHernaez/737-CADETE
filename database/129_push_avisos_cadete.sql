-- ============================================================
-- Migration 129 — Avisos push al cadete (Web Push PWA) + badge
-- 30-jul-2026
-- ============================================================
--
-- Obra registrada en ESTADO-REAL 28-jul como "(c) push PWA = obra
-- siguiente". Circuito completo:
--
--   Caja/despacho/app asigna pedido (orders.driver_id cambia)
--     → trigger AFTER INSERT/UPDATE OF driver_id (fire-and-forget pg_net)
--     → edge function push-notify (service role)
--     → Web Push (VAPID, @negrel/webpush) a las suscripciones ACTIVAS
--       del cadete en push_subscriptions
--     → sw.js muestra la notificación si la app NO está visible
--       (Android pone solo el globito en el ícono por notificación
--       no leída; setAppBadge se usa además donde el browser lo expone).
--
-- Seguridad / decisiones:
-- - push_subscriptions: RLS ON + CERO policies (solo service_role y
--   las RPC SECURITY DEFINER de acá tocan la tabla).
-- - El edge NO confía en el body: relee el pedido y verifica que
--   driver_id coincida antes de mandar nada (anti-spoof sin secreto).
-- - Claves VAPID en Supabase Vault (secret 'cadete_push_vapid',
--   creado out-of-band el 30-jul — NUNCA en el repo). push_get_vapid()
--   las expone SOLO a service_role.
-- - Soft-delete siempre (regla robusto-no-parche): las suscripciones
--   muertas se marcan is_active=false, no se borran.
-- - Fallo del pg_net en el trigger: RAISE WARNING (ruidoso en logs)
--   pero JAMÁS bloquea la asignación del pedido.
-- ============================================================

-- ── Tabla de suscripciones push ─────────────────────────────
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id     uuid NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  business_id  uuid,
  endpoint     text NOT NULL UNIQUE,
  p256dh       text NOT NULL,
  auth         text NOT NULL,
  ua           text,
  is_active    boolean NOT NULL DEFAULT true,
  error_count  int NOT NULL DEFAULT 0,
  last_error   text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_push_subs_staff_active
  ON push_subscriptions(staff_id) WHERE is_active;

ALTER TABLE push_subscriptions ENABLE ROW LEVEL SECURITY;
-- Cero policies a propósito: acceso solo vía service_role + RPCs.

-- ── RPC: guardar/renovar suscripción (la llama la app post-permiso) ──
CREATE OR REPLACE FUNCTION push_save_subscription(
  p_staff_id uuid,
  p_endpoint text,
  p_p256dh   text,
  p_auth     text,
  p_ua       text DEFAULT NULL
) RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_staff staff%ROWTYPE;
BEGIN
  IF p_endpoint IS NULL OR length(p_endpoint) < 20
     OR p_p256dh IS NULL OR p_auth IS NULL THEN
    RAISE EXCEPTION 'push_save_subscription: suscripcion invalida';
  END IF;

  SELECT * INTO v_staff FROM staff WHERE id = p_staff_id AND is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'push_save_subscription: staff inexistente o inactivo';
  END IF;

  INSERT INTO push_subscriptions (staff_id, business_id, endpoint, p256dh, auth, ua)
  VALUES (p_staff_id, v_staff.business_id, p_endpoint, p_p256dh, p_auth, left(p_ua, 300))
  ON CONFLICT (endpoint) DO UPDATE SET
    staff_id     = EXCLUDED.staff_id,
    business_id  = EXCLUDED.business_id,
    p256dh       = EXCLUDED.p256dh,
    auth         = EXCLUDED.auth,
    ua           = EXCLUDED.ua,
    is_active    = true,
    error_count  = 0,
    last_error   = NULL,
    last_seen_at = now();

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION push_save_subscription(uuid, text, text, text, text) FROM public;
GRANT EXECUTE ON FUNCTION push_save_subscription(uuid, text, text, text, text)
  TO anon, authenticated, service_role;

-- ── RPC: desactivar suscripción (logout / opt-out). Soft, nunca DELETE. ──
CREATE OR REPLACE FUNCTION push_deactivate_subscription(p_endpoint text)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE push_subscriptions
  SET is_active = false, last_seen_at = now()
  WHERE endpoint = p_endpoint
  RETURNING true;
$$;

REVOKE ALL ON FUNCTION push_deactivate_subscription(text) FROM public;
GRANT EXECUTE ON FUNCTION push_deactivate_subscription(text)
  TO anon, authenticated, service_role;

-- ── RPC: claves VAPID desde Vault — SOLO service_role (edge push-notify) ──
CREATE OR REPLACE FUNCTION push_get_vapid()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT decrypted_secret
  FROM vault.decrypted_secrets
  WHERE name = 'cadete_push_vapid'
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION push_get_vapid() FROM public;
REVOKE ALL ON FUNCTION push_get_vapid() FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION push_get_vapid() TO service_role;

-- ── Trigger: pedido asignado → avisar al edge (fire-and-forget) ──
CREATE OR REPLACE FUNCTION fn_orders_notify_driver_push()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Solo cuando el pedido QUEDA asignado a alguien (alta ya asignada o cambio de mano)
  IF NEW.driver_id IS NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.driver_id IS NOT DISTINCT FROM NEW.driver_id THEN
    RETURN NEW;
  END IF;
  -- Pedidos ya cerrados no avisan
  IF NEW.status IN ('delivered', 'cancelled') OR NEW.delivered_at IS NOT NULL THEN
    RETURN NEW;
  END IF;
  IF COALESCE(NEW.delivery_type, '') <> 'delivery' THEN RETURN NEW; END IF;

  BEGIN
    PERFORM net.http_post(
      url := 'https://yfdustfjfmifvgybwinr.supabase.co/functions/v1/push-notify',
      headers := jsonb_build_object('Content-Type', 'application/json'),
      body := jsonb_build_object('order_id', NEW.id, 'driver_id', NEW.driver_id)
    );
  EXCEPTION WHEN OTHERS THEN
    -- Ruidoso en logs, pero JAMÁS bloquea la asignación (patrón trigger 24)
    RAISE WARNING '[push-notify] http_post fallo para order %: %', NEW.id, SQLERRM;
  END;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_orders_notify_driver_push ON orders;
CREATE TRIGGER trg_orders_notify_driver_push
  AFTER INSERT OR UPDATE OF driver_id ON orders
  FOR EACH ROW
  EXECUTE FUNCTION fn_orders_notify_driver_push();

-- ----------------------------------------------------------------
-- Verificación post-apply (referencia):
--
-- 1) SELECT COUNT(*) FROM push_subscriptions;             -- 0
-- 2) SELECT tgname FROM pg_trigger WHERE tgname = 'trg_orders_notify_driver_push';
-- 3) push_get_vapid() como service_role devuelve el JSON;
--    como anon debe fallar por falta de EXECUTE.
-- ----------------------------------------------------------------
