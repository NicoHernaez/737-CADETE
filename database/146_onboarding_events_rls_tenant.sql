-- =============================================================================
-- Migración 146 — onboarding_events: lectura scopeada por tenant + integridad del INSERT anónimo
--
-- *** APLICADA 2-sep-2026 (misma sesión que la 145; hallazgos de la revisión de seguridad del commit). ***
--
-- HALLAZGOS QUE CIERRA
--   (1) broken-tenant-isolation: la 145 dejó SELECT `USING (true)` para authenticated → cualquier
--       usuario logueado leía los eventos de TODOS los negocios. Ahora: mismo patrón que el resto
--       del ecosistema (F0-C2): `business_id = (SELECT fn_business_claim())` (jwt.business_id o
--       header x-business-id; sin claim = 0 filas).
--   (2) input-integrity: el INSERT anónimo aceptaba cualquier staff_id/business_id y payload sin
--       tope. Ahora: business_id obligatorio · staff_id NULL o perteneciente a ESE negocio (chequeo
--       por función definer, porque anon no lee `staff`) · topes de tamaño en data/model/brand/build.
--       Queda por diseño (telemetría anónima): un cliente podría inventar eventos con un business_id
--       válido — es ruido, no acceso; se filtra por is_test/volumen si hiciera falta.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.fn_onboarding_staff_ok(p_staff uuid, p_biz uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM staff s
    WHERE s.id = p_staff AND s.business_id = p_biz AND s.is_active IS NOT FALSE
  );
$$;
REVOKE ALL ON FUNCTION public.fn_onboarding_staff_ok(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_onboarding_staff_ok(uuid, uuid) TO anon, authenticated;
COMMENT ON FUNCTION public.fn_onboarding_staff_ok(uuid, uuid) IS
  'onboarding_events: valida que el staff_id declarado pertenezca al business_id declarado (anon no lee staff).';

DROP POLICY IF EXISTS onboarding_events_insert_anon ON public.onboarding_events;
CREATE POLICY onboarding_events_insert_anon ON public.onboarding_events
  FOR INSERT TO anon, authenticated
  WITH CHECK (
    business_id IS NOT NULL
    AND char_length(session_id) BETWEEN 6 AND 64
    AND char_length(paso) <= 32
    AND char_length(evento) <= 48
    AND pg_column_size(data) <= 2048
    AND COALESCE(char_length(model), 0) <= 80
    AND COALESCE(char_length(brand), 0) <= 32
    AND COALESCE(char_length(build), 0) <= 80
    AND COALESCE(char_length(platform), 0) <= 16
    AND (staff_id IS NULL OR public.fn_onboarding_staff_ok(staff_id, business_id))
  );

DROP POLICY IF EXISTS onboarding_events_select_auth ON public.onboarding_events;
DROP POLICY IF EXISTS onboarding_events_select_tenant ON public.onboarding_events;
CREATE POLICY onboarding_events_select_tenant ON public.onboarding_events
  FOR SELECT TO anon, authenticated
  USING (business_id = (SELECT public.fn_business_claim()));

GRANT SELECT ON public.onboarding_events TO anon, authenticated;

-- SMOKE (read-only):
--   BEGIN; SET LOCAL ROLE anon; SELECT count(*) FROM onboarding_events; ROLLBACK;   -- 0 (sin claim)
--   BEGIN; SET LOCAL ROLE anon; SET LOCAL request.headers = '{"x-business-id":"d162fbc2-7dfc-4afb-88d0-75c491876ca5"}';
--          SELECT count(*) FROM onboarding_events; ROLLBACK;                          -- solo 7Tres7
-- ROLLBACK: re-crear las policies de la 145.
