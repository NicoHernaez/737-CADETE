-- =============================================================================
-- Migración 147 — push_tokens: avisos NATIVOS (FCM) al cadete con el APK cerrado
--
-- *** APLICADA 2-sep-2026 (unificación de julio, dale Nico 2-sep: "avancemos igual"). ***
--
-- POR QUÉ EXISTE
--   El push de la mig 129 es Web Push (PWA) y nació huérfano: la flota es >99% APK y el WebView no
--   tiene PushManager. Para el APK el aviso va por Firebase Cloud Messaging: la app registra un
--   TOKEN por dispositivo y el edge push-notify se lo manda a FCM (misma cadena: asignación →
--   trigger pg_net → edge). ~70% del circuito de la 129 se reusa tal cual.
--
-- DISEÑO (espejo de push_subscriptions, mig 129)
--   - RLS ON + CERO policies: solo service_role y las RPC SECURITY DEFINER tocan la tabla.
--   - push_save_token: upsert por token (un teléfono = un token); reactiva si estaba muerto.
--   - push_disable_token: soft (is_active=false), nunca DELETE.
--   - El edge marca UNREGISTERED/NOT_FOUND como is_active=false; otros errores suman error_count.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.push_tokens (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id     uuid NOT NULL REFERENCES public.staff(id) ON DELETE CASCADE,
  business_id  uuid,
  token        text NOT NULL UNIQUE,
  platform     text NOT NULL DEFAULT 'android',
  app_version  text,
  model        text,
  is_active    boolean NOT NULL DEFAULT true,
  error_count  int NOT NULL DEFAULT 0,
  last_error   text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_push_tokens_staff_active ON public.push_tokens(staff_id) WHERE is_active;
ALTER TABLE public.push_tokens ENABLE ROW LEVEL SECURITY;
-- Cero policies a propósito (igual que push_subscriptions).

CREATE OR REPLACE FUNCTION public.push_save_token(
  p_staff_id    uuid,
  p_token       text,
  p_platform    text DEFAULT 'android',
  p_app_version text DEFAULT NULL,
  p_model       text DEFAULT NULL
) RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_staff staff%ROWTYPE;
BEGIN
  IF p_token IS NULL OR length(p_token) < 20 OR length(p_token) > 4096 THEN
    RAISE EXCEPTION 'push_save_token: token invalido';
  END IF;
  SELECT * INTO v_staff FROM staff WHERE id = p_staff_id AND is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'push_save_token: staff inexistente o inactivo';
  END IF;
  INSERT INTO push_tokens (staff_id, business_id, token, platform, app_version, model)
  VALUES (p_staff_id, v_staff.business_id, p_token, left(COALESCE(p_platform, 'android'), 16), left(p_app_version, 40), left(p_model, 80))
  ON CONFLICT (token) DO UPDATE SET
    staff_id     = EXCLUDED.staff_id,
    business_id  = EXCLUDED.business_id,
    platform     = EXCLUDED.platform,
    app_version  = EXCLUDED.app_version,
    model        = EXCLUDED.model,
    is_active    = true,
    error_count  = 0,
    last_error   = NULL,
    last_seen_at = now();
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.push_save_token(uuid, text, text, text, text) FROM public;
GRANT EXECUTE ON FUNCTION public.push_save_token(uuid, text, text, text, text) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.push_disable_token(p_token text)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE push_tokens SET is_active = false, last_seen_at = now() WHERE token = p_token RETURNING true;
$$;
REVOKE ALL ON FUNCTION public.push_disable_token(text) FROM public;
GRANT EXECUTE ON FUNCTION public.push_disable_token(text) TO anon, authenticated, service_role;

COMMENT ON TABLE public.push_tokens IS
  'Tokens FCM del APK Cadete OK (un teléfono = un token). Solo service_role/RPC definer. Soft-delete por is_active.';

-- SMOKE (read-only tras la primera apertura del APK v1.3 por un cadete):
--   SELECT s.name, t.platform, t.app_version, t.model, t.is_active, t.last_seen_at
--   FROM push_tokens t JOIN staff s ON s.id = t.staff_id ORDER BY t.last_seen_at DESC;
-- ROLLBACK: DROP FUNCTION push_save_token(uuid,text,text,text,text); DROP FUNCTION push_disable_token(text); DROP TABLE push_tokens;
