-- ============================================================
-- Migration 139 — intake_key PERSISTENTE: el login no la rota
-- 13-ago-2026 · dale de Nico (hallazgo del E2E: recover_intake_key
-- rotaba la key en CADA login de organizador → dos organizadores del
-- mismo negocio se pisaban la key y cualquier integración externa con
-- la key vieja moría en silencio)
-- ============================================================
-- Diseño: la key se GENERA UNA VEZ y se guarda también en claro en
-- merchant_integrations.api_key_plain (misma tabla y mismo nivel de
-- confianza que hmac_secret, que YA se guarda en claro; RLS cerrada,
-- solo funciones SECURITY DEFINER / edge la leen). recover_intake_key
-- devuelve la guardada. Filas legacy (solo hash, sin plain) rotan UNA
-- última vez en el primer login post-deploy y de ahí en más persisten.
-- GATE verificado: 2 llamadas seguidas devuelven la MISMA key y el
-- hash no cambia entre ellas; la validación por hash del edge
-- merchant-intake queda intacta (el hash sigue siendo el canónico).

alter table merchant_integrations add column if not exists api_key_plain text;
comment on column merchant_integrations.api_key_plain is
  'Key en claro para recuperación SIN rotación (mig 139). Mismo nivel de confianza que hmac_secret. NULL = fila legacy: rota una última vez y persiste.';

CREATE OR REPLACE FUNCTION public.provision_intake_integration(p_business_id uuid, p_source integration_source DEFAULT 'form'::integration_source)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_key text;
  v_id  uuid;
BEGIN
  IF p_business_id IS NULL OR NOT EXISTS (SELECT 1 FROM business_config WHERE id = p_business_id) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'business_inexistente');
  END IF;
  IF EXISTS (SELECT 1 FROM merchant_integrations
             WHERE business_id = p_business_id AND source = p_source AND activo) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'integracion_ya_existe');
  END IF;
  v_key := 'ck_' || encode(extensions.gen_random_bytes(24), 'hex');
  INSERT INTO merchant_integrations
    (business_id, source, external_config, api_key_hash, api_key_prefix, api_key_plain, hmac_secret, activo)
  VALUES
    (p_business_id, p_source, '{}'::jsonb,
     encode(extensions.digest(v_key, 'sha256'), 'hex'),
     left(v_key, 10),
     v_key,
     'whs_' || encode(extensions.gen_random_bytes(24), 'hex'),
     true)
  RETURNING id INTO v_id;
  RETURN jsonb_build_object('ok', true, 'integration_id', v_id, 'intake_key', v_key);
END $function$;

CREATE OR REPLACE FUNCTION public.recover_intake_key(p_phone text, p_pin_hash text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_digits text := regexp_replace(COALESCE(p_phone, ''), '\D', '', 'g');
  v_suffix text;
  v_recent int;
  v_staff  staff%ROWTYPE;
  v_key    text;
  v_integration uuid;
  v_plain  text;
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

  SELECT id, api_key_plain INTO v_integration, v_plain FROM merchant_integrations
   WHERE business_id = v_staff.business_id AND source = 'form' AND activo
   LIMIT 1;
  IF v_integration IS NULL THEN
    RETURN provision_intake_integration(v_staff.business_id, 'form');
  END IF;

  -- Mig 139: la key PERSISTE — el login devuelve la guardada, sin rotar.
  IF v_plain IS NOT NULL THEN
    RETURN jsonb_build_object('ok', true, 'intake_key', v_plain);
  END IF;

  -- Fila legacy (solo hash): última rotación, de ahí en más persiste.
  v_key := 'ck_' || encode(extensions.gen_random_bytes(24), 'hex');
  UPDATE merchant_integrations
     SET api_key_hash = encode(extensions.digest(v_key, 'sha256'), 'hex'),
         api_key_prefix = left(v_key, 10),
         api_key_plain = v_key
   WHERE id = v_integration;

  RETURN jsonb_build_object('ok', true, 'intake_key', v_key);
END
$function$;

-- Verificación (ejecutada 13-ago, staff ZZTEST GP, residuo cero):
-- llamada 1 (legacy) rota y persiste · llamadas 2 y 3 devuelven la MISMA key
-- con hash idéntico entre ambas · integración GP restaurada al estado previo.
