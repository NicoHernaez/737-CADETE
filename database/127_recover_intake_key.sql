-- Migration 127 — Recuperación autenticada de la intake_key (28-jul)
--
-- La key vive HASHEADA (sha256) en merchant_integrations — irrecuperable por
-- diseño. El despacho la recibía UNA vez por URL (?intake_key=) → un negocio
-- que entra por teléfono+PIN en otro dispositivo quedaba sin "Cargar pedido".
--
-- Fix: RPC que ROTA la key con las mismas credenciales del login (teléfono +
-- pin_hash verificado, rol encargado/a activo) y devuelve la nueva UNA vez.
-- El cliente la llama SOLO cuando no tiene key persistida (primer login en un
-- dispositivo nuevo) — rotaciones espontáneas no ocurren; si dos dispositivos
-- se pisan, cada uno se auto-cura al siguiente uso. Rate-limit compartido con
-- el login (login_attempts). Solo toca la integración canónica source='form'
-- del tenant DEL PROPIO staff (cero cross-tenant).

CREATE OR REPLACE FUNCTION recover_intake_key(p_phone text, p_pin_hash text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_digits text := regexp_replace(COALESCE(p_phone, ''), '\D', '', 'g');
  v_suffix text;
  v_recent int;
  v_staff  staff%ROWTYPE;
  v_key    text;
  v_integration uuid;
BEGIN
  IF length(v_digits) < 8 OR COALESCE(trim(p_pin_hash), '') = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'credenciales_invalidas');
  END IF;
  v_suffix := right(v_digits, 10);

  SELECT count(*) INTO v_recent FROM login_attempts la
   WHERE la.phone_norm = v_suffix AND la.at > now() - interval '60 seconds';
  IF v_recent >= 5 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'demasiados_intentos');
  END IF;
  INSERT INTO login_attempts (phone_norm) VALUES (v_suffix);

  SELECT * INTO v_staff FROM staff s
   WHERE right(regexp_replace(COALESCE(s.phone,''), '\D', '', 'g'), 10) = v_suffix
     AND lower(s.role) IN ('encargado', 'encargada')
     AND s.is_active
     AND s.pin_hash = p_pin_hash
   LIMIT 1;
  IF v_staff.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'credenciales_invalidas');
  END IF;

  SELECT id INTO v_integration FROM merchant_integrations
   WHERE business_id = v_staff.business_id AND source = 'form' AND activo
   LIMIT 1;
  IF v_integration IS NULL THEN
    RETURN provision_intake_integration(v_staff.business_id, 'form');
  END IF;

  v_key := 'ck_' || encode(extensions.gen_random_bytes(24), 'hex');
  UPDATE merchant_integrations
     SET api_key_hash = encode(extensions.digest(v_key, 'sha256'), 'hex'),
         api_key_prefix = left(v_key, 10)
   WHERE id = v_integration;

  RETURN jsonb_build_object('ok', true, 'intake_key', v_key);
END
$$;

REVOKE ALL ON FUNCTION recover_intake_key(text, text) FROM public;
GRANT EXECUTE ON FUNCTION recover_intake_key(text, text) TO anon, authenticated, service_role;
