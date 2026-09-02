-- =============================================================================
-- Migración 148 — push_save_token / push_save_subscription atadas a la SESIÓN del cadete
--
-- *** APLICADA 2-sep-2026 (hallazgo de la revisión de seguridad del commit de la mig 147: IDOR / notification hijacking). ***
--
-- EL AGUJERO
--   Las dos RPC aceptaban cualquier p_staff_id (anon). Los ids de staff son obtenibles (wizard_equipo_staff los
--   devuelve por negocio) → un tercero podía registrar SU teléfono como si fuera un cadete y recibir sus avisos
--   (número de pedido + dirección del cliente). La 129 (Web Push) tenía el mismo agujero; se cierra acá también.
--
-- EL CIERRE (mismo modelo de confianza que el login del cadete, mig 131)
--   Registrar un destino de avisos exige lo mismo que iniciar sesión: el TELÉFONO del cadete (credencial) y el
--   `session_epoch` VIVO (la sesión que reclamó la cuenta por última vez). Una sesión expulsada o inventada no
--   puede registrar avisos. Las firmas viejas se DROPEAN (no quedan puertas abiertas).
--   push_disable_token / push_deactivate_subscription no cambian: exigen el token/endpoint, que solo conoce
--   el propio dispositivo.
-- =============================================================================

DROP FUNCTION IF EXISTS public.push_save_token(uuid, text, text, text, text);
CREATE OR REPLACE FUNCTION public.push_save_token(
  p_staff_id     uuid,
  p_token        text,
  p_phone_digits text,
  p_epoch        integer,
  p_platform     text DEFAULT 'android',
  p_app_version  text DEFAULT NULL,
  p_model        text DEFAULT NULL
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
  SELECT * INTO v_staff FROM staff
  WHERE id = p_staff_id AND is_active = true
    AND regexp_replace(COALESCE(phone, ''), '[^0-9]', '', 'g') = COALESCE(p_phone_digits, '')
    AND session_epoch = COALESCE(p_epoch, -1);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'push_save_token: sesion no valida para ese cadete';
  END IF;
  INSERT INTO push_tokens (staff_id, business_id, token, platform, app_version, model)
  VALUES (p_staff_id, v_staff.business_id, p_token, left(COALESCE(p_platform, 'android'), 16), left(p_app_version, 40), left(p_model, 80))
  ON CONFLICT (token) DO UPDATE SET
    staff_id = EXCLUDED.staff_id, business_id = EXCLUDED.business_id, platform = EXCLUDED.platform,
    app_version = EXCLUDED.app_version, model = EXCLUDED.model,
    is_active = true, error_count = 0, last_error = NULL, last_seen_at = now();
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.push_save_token(uuid, text, text, integer, text, text, text) FROM public;
GRANT EXECUTE ON FUNCTION public.push_save_token(uuid, text, text, integer, text, text, text) TO anon, authenticated, service_role;

DROP FUNCTION IF EXISTS public.push_save_subscription(uuid, text, text, text, text);
CREATE OR REPLACE FUNCTION public.push_save_subscription(
  p_staff_id     uuid,
  p_endpoint     text,
  p_p256dh       text,
  p_auth         text,
  p_phone_digits text,
  p_epoch        integer,
  p_ua           text DEFAULT NULL
) RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_staff staff%ROWTYPE;
BEGIN
  IF p_endpoint IS NULL OR length(p_endpoint) < 20 OR p_p256dh IS NULL OR p_auth IS NULL THEN
    RAISE EXCEPTION 'push_save_subscription: suscripcion invalida';
  END IF;
  SELECT * INTO v_staff FROM staff
  WHERE id = p_staff_id AND is_active = true
    AND regexp_replace(COALESCE(phone, ''), '[^0-9]', '', 'g') = COALESCE(p_phone_digits, '')
    AND session_epoch = COALESCE(p_epoch, -1);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'push_save_subscription: sesion no valida para ese cadete';
  END IF;
  INSERT INTO push_subscriptions (staff_id, business_id, endpoint, p256dh, auth, ua)
  VALUES (p_staff_id, v_staff.business_id, p_endpoint, p_p256dh, p_auth, left(p_ua, 300))
  ON CONFLICT (endpoint) DO UPDATE SET
    staff_id = EXCLUDED.staff_id, business_id = EXCLUDED.business_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth,
    ua = EXCLUDED.ua, is_active = true, error_count = 0, last_error = NULL, last_seen_at = now();
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.push_save_subscription(uuid, text, text, text, text, integer, text) FROM public;
GRANT EXECUTE ON FUNCTION public.push_save_subscription(uuid, text, text, text, text, integer, text) TO anon, authenticated, service_role;

-- SMOKE (read-only, como anon): con teléfono o epoch equivocados → EXCEPTION "sesion no valida"; con los reales → true.
-- ROLLBACK: re-crear las firmas de las migs 129 y 147.
