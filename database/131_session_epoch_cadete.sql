-- ============================================================
-- Migration 131 — Sesiones en paralelo (§8-ter): una sesión viva por CADETE
-- 30-jul-2026
-- ============================================================
--
-- LAUDO Nico 30-jul: HÍBRIDO POR ROL.
-- - CADETE: la sesión nueva INVALIDA la anterior (patrón session_epoch,
--   last-login-wins). Protege el estado vivo: GPS/driver_status pisándose,
--   turno/settlements dobles (familia del caso "dos teléfonos corrompen GPS").
-- - ORGANIZADOR/ENCARGADO: multi-sesión PERMITIDA (celu+compu del despacho es
--   uso legítimo de Nico; no trackea GPS ni cierra turno propio). Sin cambios.
--
-- Mecánica:
-- 1. staff.session_epoch (int, default 0).
-- 2. Al entrar un CADETE por /entrar, la RPC cadete_claim_session bumpea el
--    epoch y lo devuelve; la sesión persistida lo guarda.
-- 3. La app compara su epoch contra la DB (boot + foreground + cada 60s).
--    Distinto = otra sesión tomó la cuenta → logout a /entrar?otra_sesion=1
--    (sin marcar offline: el que está online es el dispositivo NUEVO).
-- 4. Sesiones legacy (sin epoch guardado) ADOPTAN el epoch actual en el próximo
--    boot — nadie de la flota 7Tres7 se desloguea por el deploy.
--
-- Seguridad: la RPC exige staff_id + teléfono coincidente + rol cadete activo.
-- Equivale a la barrera del login actual (cadete entra con teléfono, sin PIN):
-- quien conoce el teléfono ya podía loguearse y tomar la cuenta.
-- Fail-soft: si la RPC falla, el login sigue (sesión sin epoch = comportamiento
-- viejo) — el candado de sesión JAMÁS rompe una entrada legítima.
-- ============================================================

ALTER TABLE staff ADD COLUMN IF NOT EXISTS session_epoch integer NOT NULL DEFAULT 0;

CREATE OR REPLACE FUNCTION cadete_claim_session(p_staff_id uuid, p_phone_digits text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_epoch integer;
BEGIN
  UPDATE staff
  SET session_epoch = session_epoch + 1
  WHERE id = p_staff_id
    AND is_active = true
    AND lower(role) = 'cadete'
    AND regexp_replace(COALESCE(phone, ''), '[^0-9]', '', 'g') = p_phone_digits
  RETURNING session_epoch INTO v_epoch;
  -- NULL si no matchea (id/teléfono/rol): el caller lo trata como fail-soft.
  RETURN v_epoch;
END;
$$;

REVOKE ALL ON FUNCTION cadete_claim_session(uuid, text) FROM public;
GRANT EXECUTE ON FUNCTION cadete_claim_session(uuid, text) TO anon, authenticated, service_role;

-- ----------------------------------------------------------------
-- Verificación post-apply (referencia):
-- 1) SELECT session_epoch FROM staff LIMIT 1;  -- 0 en todos
-- 2) SELECT cadete_claim_session(id, phone) FROM staff WHERE lower(role)='cadete' LIMIT 1; -- 1
-- 3) Con teléfono equivocado devuelve NULL (no excepción).
-- ----------------------------------------------------------------
